import express from "express";
import fs from "fs";
import path from "path";
import { promisify } from "util";
import { gzip } from "zlib";
import { displayPanelName } from "../../shared/brand.js";
import { readJSON } from "../store/db.js";
import { isLocalRequest } from "../panel/localRequest.js";

const pack = promisify<Buffer, { level: number }, Buffer>(gzip);

/** Serves the built interface from dist/. */
export function createBuiltPanel(root: string) {
  const distPath = path.join(root, "dist");
  const assetsPath = path.join(distPath, "assets");
  const router = express.Router();
  // Scripts and styles travel at about a quarter of their size. Each is packed once, when it is first asked for.
  const packed = new Map<string, Promise<Buffer>>();
  router.get(/^\/assets\/([\w.-]+\.(?:js|css))$/, (req, res, next) => {
    const name = req.params[0];
    res.vary("Accept-Encoding");
    if (!req.acceptsEncodings("gzip")) return next();
    if (!packed.has(name)) packed.set(name, fs.promises.readFile(path.join(assetsPath, name)).then((file) => pack(file, { level: 9 })));
    packed.get(name)!.then(
      (file) => res.set({ "Content-Encoding": "gzip", "Cache-Control": "public, max-age=31536000, immutable" }).type(path.extname(name)).send(file),
      () => { packed.delete(name); next(); },
    );
  });
  // The build puts a hash of each file's contents in its name, so a copy never goes out of date.
  router.use("/assets", express.static(assetsPath, { immutable: true, maxAge: "1y" }), (_req, res) => {
    res.status(404).type("text").send("Not found");
  });
  // The build also puts the server's own program here. So only what a page is made of is sent, never whatever lies in the folder.
  const files = express.static(distPath);
  router.use((req, res, next) => (/\.(svg|png|jpe?g|webp|avif|ico|txt|webmanifest|sh)$/i.test(req.path) ? files(req, res, next) : next()));
  router.get("*", async (_req, res) => {
    const page = await fs.promises.readFile(path.join(distPath, "index.html"), "utf8").catch(() => "");
    if (!page) return res.status(503).type("text").send("The panel interface has not been built yet. Run: npm run build");
    // The panel's own name goes in on the way out. Written into the file, it would be gone after the next build.
    const name = displayPanelName((await readJSON("settings.json"))?.panelName).replace(/&/g, "&amp;").replace(/</g, "&lt;");
    res.set("Cache-Control", "no-cache").type("html").send(page.replace(/<title>.*<\/title>/, () => `<title>${name}</title>`));
  });
  return router;
}

/**
 * Developer panel: live source through Vite for this machine only.
 *
 * Vite's dev server can read project files and run code, and is not meant to
 * face a network, so visitors from elsewhere get the built interface. To use
 * live source from another computer, connect through an SSH tunnel.
 */
export async function createDeveloperPanel(root: string) {
  const { createServer } = await import("vite"); // only the developer panel needs it
  const vite = await createServer({
    root,
    appType: "spa",
    server: {
      middlewareMode: true,
      hmr: { host: "127.0.0.1" }, // its websocket would otherwise listen on every interface
      fs: {
        // Setting deny replaces Vite's defaults, so the first four repeat them.
        deny: [".env", ".env.*", "*.{crt,pem}", "**/.git/**", "**/.data/**", "**/.backup/**", "**/.logs/**", "*.log"],
      },
    },
  });
  const built = createBuiltPanel(root);
  const handler: express.RequestHandler = (req, res, next) =>
    isLocalRequest(req) ? vite.middlewares(req, res, next) : built(req, res, next);
  return { handler, vite, close: () => vite.close() };
}
