import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { PROJECT_ROOT, SANDBOX, listen, loadPanelModule, onClose, write } from "../helpers/panel.ts";

const put = (relative: string, content: string) => {
  fs.mkdirSync(path.dirname(path.join(SANDBOX, relative)), { recursive: true });
  fs.writeFileSync(path.join(SANDBOX, relative), content);
};
put("index.html", "<!doctype html><title>live source</title><script type=module src=/src/web/main.js></script>");
put("src/web/main.js", "export const live = 'live module';");
put("dist/index.html", "<!doctype html><title>Emberhelm</title>built panel");
put("dist/assets/app.js", "/* built asset */");
write("users.json", "private-content users");
write(".jwt_secret", "private-content key");
put(".backup/old/users.json", "private-content backup");
put("crash.log", "private-content log");

const { createDeveloperPanel } = await loadPanelModule("src/server/http/frontend.ts");
const dev = await createDeveloperPanel(SANDBOX);
onClose(() => dev.close());
const express = (await import("express")).default;
const app = express();
app.use(dev.handler);
const url = await listen(app);

const get = async (route: string, remote = false) => {
  const res = await fetch(url + route, { headers: remote ? { "x-forwarded-for": "203.0.113.7" } : {} });
  return { status: res.status, text: await res.text() };
};

const root = SANDBOX.replace(/\\/g, "/").replace(/^\/?/, "/");
const secrets = ["/.data/users.json", "/.data/.jwt_secret", "/.backup/old/users.json", "/crash.log"];
const disguises = (route: string) => [
  route, `${route}?raw`, `${route}?import&raw`, `${route}?url`, `${route}?inline`, `/@fs${root}${route}`, `/@fs${root}${route}?raw`,
  `/@id${route}?raw`, `/src/..%2f${route.slice(1)}`, route.replace(".", "%2e"), route.toUpperCase(),
];

for (const remote of [false, true]) {
  test(`private files are not served to a ${remote ? "remote" : "local"} visitor`, async () => {
    for (const secret of secrets) {
      for (const route of disguises(secret)) {
        const res = await get(route, remote);
        assert.ok(!res.text.includes("private-content"), `${route} returned private data`);
      }
    }
  });
}

test("a remote visitor gets the built panel, never the Vite dev server", async () => {
  assert.match((await get("/", true)).text, /built panel/);
  assert.match((await get("/servers/abc/backups", true)).text, /built panel/, "page links must keep working");
  assert.match((await get("/assets/app.js", true)).text, /built asset/);
  for (const route of ["/@vite/client", "/src/web/main.js", "/@id/__vite-browser-external:x", "/server.ts"]) {
    assert.match((await get(route, true)).text, /built panel/, `${route} reached Vite`);
  }
});

test("a developer on the same machine still gets live source from Vite", async () => {
  assert.match((await get("/")).text, /live source[\s\S]*|@vite\/client/);
  assert.match((await get("/src/web/main.js")).text, /live module/);
  assert.match((await get("/@vite/client")).text, /import/);
  assert.match((await get("/servers/abc/backups")).text, /live source/);
});

test("Vite's hot reload socket listens on this machine only", async () => {
  const host = dev.vite.config.server.hmr.host;
  assert.equal(net.isIP(host) !== 0 && (host === "127.0.0.1" || host === "::1"), true, `hot reload is bound to ${host}`);
});

test("a remote visitor is told what to do when the panel was never built", async () => {
  fs.renameSync(path.join(SANDBOX, "dist"), path.join(SANDBOX, "dist-away"));
  try {
    const res = await get("/", true);
    assert.equal(res.status, 503);
    assert.match(res.text, /npm run build/);
  } finally {
    fs.renameSync(path.join(SANDBOX, "dist-away"), path.join(SANDBOX, "dist"));
  }
});

test("the installed Vite has the fix for GHSA-p4f5-76q4-ffq7", () => {
  const { version } = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "node_modules/vite/package.json"), "utf8"));
  const [major, minor, patch] = version.split(".").map(Number);
  assert.ok(major > 6 || (major === 6 && (minor > 4 || (minor === 4 && patch >= 6))), `Vite ${version} is vulnerable`);
});

test("src/server/index.ts serves pages only through these handlers", () => {
  const source = fs.readFileSync(path.join(PROJECT_ROOT, "src/server/index.ts"), "utf8");
  assert.match(source, /createDeveloperPanel\(/);
  assert.doesNotMatch(source, /createViteServer|vite\.middlewares/);
});
