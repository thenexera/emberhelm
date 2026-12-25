/**
 * Runs the panel's real API routes against a throwaway folder.
 *
 * The panel keeps all state in <cwd>/.data and some modules capture that path
 * when they load, so importing this helper moves the process into a fresh
 * sandbox first. Load panel code only through startPanel() or loadPanelModule().
 */
import { after } from "node:test";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const PROJECT_ROOT = path.resolve(import.meta.dirname, "../..");
export const SANDBOX = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "emberhelm-test-")));
process.chdir(SANDBOX);

for (const name of ["PORT", "PANEL_TYPE", "JWT_SECRET", "DOCKER_HOST"]) delete process.env[name];
process.env.NODE_ENV = "production";
process.env.ENABLE_DOCKER = "false";

if (!process.env.TEST_VERBOSE) console.log = console.warn = console.error = () => {};

const closers: Array<() => unknown> = [];
export const onClose = (fn: () => unknown) => void closers.push(fn);
after(async () => {
  for (const close of closers.reverse()) await close();
  process.chdir(os.tmpdir());
  try {
    fs.rmSync(SANDBOX, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {} // Windows can hold a lock for a while; a leftover temp folder is not a test failure
});

export const loadPanelModule = (relative: string): Promise<any> =>
  import(pathToFileURL(path.join(PROJECT_ROOT, relative)).href);

const dataPath = (relative: string) => path.join(SANDBOX, ".data", relative);
export const exists = (relative: string) => fs.existsSync(dataPath(relative));
export const read = (relative: string) => fs.readFileSync(dataPath(relative), "utf8");
export const readJson = (relative: string) => JSON.parse(read(relative));
export function write(relative: string, content: unknown) {
  fs.mkdirSync(path.dirname(dataPath(relative)), { recursive: true });
  fs.writeFileSync(
    dataPath(relative),
    typeof content === "string" || Buffer.isBuffer(content) ? content : JSON.stringify(content)
  );
}

/** Takes away all data before a test. */
export function emptyData() {
  for (let tries = 5, isEmpty = false; !isEmpty; tries--) {
    try {
      fs.rmSync(path.join(SANDBOX, ".data"), { recursive: true, force: true });
      isEmpty = true;
    } catch (error: any) {
      if (!tries || error.code !== "ENOTEMPTY") throw error; // something was being saved, which Node does not look for again
    }
  }
  // The second copy of what the test before has saved may still be on its way. It stands in for a record that is not there.
  for (const list of ["audit", "schedules", "api_keys", "sftp_users"]) write(`${list}.json`, []);
  write("settings.json", {});
}

export const owner = { id: "owner-1", username: "boss", role: "owner", passwordVersion: 0 };
export const bob = { id: "user-bob", username: "bob", role: "user", passwordVersion: 0 };
export const alice = { id: "user-alice", username: "alice", role: "user", passwordVersion: 0 };

/** A stopped Node.js server that runs directly on the host and belongs to bob. */
export const localServer = (id: string, extra: object = {}) => ({
  id, name: id, owner: bob.id, type: "NODEJS", version: "20", ram: 1, port: 25565,
  runtimeType: "local", containerId: `local-${id}`, status: "offline", ...extra,
});

export async function startPanel() {
  const express = (await import("express")).default;
  const jwt = (await import("jsonwebtoken")).default;
  const { getJwtSecret } = await loadPanelModule("src/server/accounts/jwt.ts");
  const { api } = await loadPanelModule("src/server/http/api.ts");
  const { readBody } = await loadPanelModule("src/server/http/middleware/body.ts");

  const app = express();
  app.set("trust proxy", "loopback, linklocal, uniquelocal"); // same as src/server/index.ts
  app.use(readBody);
  app.use("/api", api);
  const url = await listen(app);
  const tokenOf = (person: object) => jwt.sign(person, getJwtSecret(), { expiresIn: "5m" });

  return {
    tokenOf,
    async request(method: string, route: string, opts: { as?: any; body?: any; form?: FormData; headers?: Record<string, string> } = {}) {
      const headers: Record<string, string> = { ...(opts.form ? {} : { "content-type": "application/json" }), ...opts.headers };
      if (opts.as) headers.authorization = `Bearer ${tokenOf(opts.as)}`;
      const res = await fetch(url + route, { method, headers, body: opts.form ?? (opts.body && JSON.stringify(opts.body)) });
      const raw = Buffer.from(await res.arrayBuffer());
      let body: any = null;
      try { body = JSON.parse(raw.toString("utf8")); } catch {}
      return { status: res.status, headers: res.headers, body, raw };
    },
  };
}

/** Serves a handler on a free loopback port until the test file ends. */
export async function listen(handler: http.RequestListener): Promise<string> {
  const server = http.createServer(handler);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  onClose(() => new Promise((resolve) => { server.close(resolve); server.closeAllConnections(); }));
  return `http://127.0.0.1:${(server.address() as any).port}`;
}

/** Git for Windows ships the POSIX tools the panel gets on Linux; null when missing. */
export function posixShell(name: "sh" | "bash"): string | null {
  if (process.platform !== "win32") return `/bin/${name}`;
  const candidate = path.join(process.env.ProgramFiles || "C:/Program Files", "Git", "bin", `${name}.exe`);
  return fs.existsSync(candidate) ? candidate : null;
}
