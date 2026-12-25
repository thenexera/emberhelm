// The whole panel, started as a program of its own.
import test from "node:test";
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { PROJECT_ROOT, SANDBOX, bob, localServer, onClose, owner } from "../helpers/panel.ts";
import { linux, program } from "../helpers/program.ts";

const freePort = () => new Promise<number>((resolve) => {
  const probe = net.createServer().listen(0, "127.0.0.1", () => { const { port } = probe.address() as any; probe.close(() => resolve(port)); });
});
async function start(home: string, env: object = {}) {
  const port = await freePort();
  const child: ChildProcess = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), path.join(PROJECT_ROOT, "src/server/index.ts")], {
    cwd: home, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, NODE_ENV: "production", PANEL_TYPE: "main", PORT: String(port), SFTP_PORT: String(await freePort()), ENABLE_DOCKER: "false", ...env },
  });
  let log = "";
  child.stdout!.on("data", (part) => (log += part));
  child.stderr!.on("data", (part) => (log += part));
  onClose(() => child.kill("SIGKILL"));
  const ended = new Promise<number | null>((resolve) => child.once("exit", resolve));
  const isUp = async () => {
    for (const until = Date.now() + 30_000; Date.now() < until; await new Promise((next) => setTimeout(next, 100))) {
      if (await fetch(`http://127.0.0.1:${port}/`).then((answer) => answer.ok, () => false)) return;
      if (child.exitCode !== null) break;
    }
    assert.fail(`the panel did not come up:\n${log}`);
  };
  return { child, port, ended, isUp, log: () => log };
}
/** A folder with a built panel in it. */
const home = (name: string) => {
  const folder = path.join(SANDBOX, name);
  fs.mkdirSync(path.join(folder, "dist"), { recursive: true });
  fs.mkdirSync(path.join(folder, ".data"));
  fs.writeFileSync(path.join(folder, "dist/index.html"), "<!doctype html><title>Emberhelm</title>");
  return folder;
};
const records = (folder: string) => fs.readdirSync(path.join(folder, ".data")).filter((name) => /\.json(\.last)?$/.test(name)).sort()
  .map((name) => { const { mtimeMs, ino } = fs.statSync(path.join(folder, ".data", name)); return [name, mtimeMs, ino]; });

test("a start that fails ends the panel at once", async () => {
  const folder = home("broken");
  fs.rmSync(path.join(folder, "dist"), { recursive: true });
  fs.writeFileSync(path.join(folder, "crash.log"), "");
  // Something in the panel fails while it starts, before it can open its port.
  fs.writeFileSync(path.join(folder, "fails.mjs"), `import http from "node:http"; http.Server.prototype.listen = () => { throw new Error("something is wrong with this version"); };`);
  const panel = await start(folder, { NODE_OPTIONS: `--import=${new URL(`file://${path.join(folder, "fails.mjs").replace(/\\/g, "/")}`).href}` });
  const code = await Promise.race([panel.ended, new Promise((resolve) => setTimeout(() => resolve("still there after 20 seconds"), 20_000).unref())]);
  assert.equal(code, 1, panel.log());
  assert.match(fs.readFileSync(path.join(folder, "crash.log"), "utf8"), /something is wrong with this version/);
});

test("a panel that starts closes its folder, and the copies from updates, to the other people on the machine", { ...linux, timeout: 55_000 }, async () => {
  const folder = home("open to all"), kept = [".data", ".backup"].map((name) => path.join(folder, name));
  fs.mkdirSync(kept[1]); // the updater of an earlier version made it
  for (const place of kept) fs.chmodSync(place, 0o755);
  await (await start(folder)).isUp();
  assert.deepEqual(kept.map((place) => (fs.statSync(place).mode & 0o777).toString(8)), ["700", "700"]);
});

test("the second panel on a folder creates and overwrites nothing when it starts", { timeout: 55_000 }, async () => {
  const folder = home("shared");
  const first = await start(folder);
  await first.isUp();
  assert.deepEqual(["users.json", "servers.json", "settings.json"].map((name) => JSON.parse(fs.readFileSync(path.join(folder, ".data", name), "utf8"))), [[], [], {}]);

  // What is missing now is missing for a reason that the second panel does not know.
  fs.writeFileSync(path.join(folder, ".data/users.json"), JSON.stringify([bob]));
  fs.writeFileSync(path.join(folder, ".data/servers.json"), JSON.stringify([{ ...localServer("a"), island: undefined }]));
  for (const name of ["settings.json", "settings.json.last"]) fs.rmSync(path.join(folder, ".data", name), { force: true });
  await new Promise((next) => setTimeout(next, 300));
  const before = records(folder);
  const second = await start(folder, { PANEL_TYPE: "dev", EMBERHELM_OWNER_USER: owner.username, EMBERHELM_OWNER_PASS: "typed at installation" });
  await second.isUp();
  await new Promise((next) => setTimeout(next, 500));
  assert.match(second.log(), /Another panel in this folder/);
  assert.deepEqual(records(folder), before);
});

test("a panel that PM2 restarts is back at once, and its servers without Docker have their time to save", { ...linux, timeout: 55_000 }, async () => {
  const folder = home("restarted"), server = path.join(folder, ".data/servers/w");
  fs.mkdirSync(server, { recursive: true });
  fs.writeFileSync(path.join(server, "index.js"), program(9));
  const put = (name: string, content: unknown) => fs.writeFileSync(path.join(folder, ".data", name), JSON.stringify(content));
  put("users.json", [bob]);
  put("servers.json", [localServer("w", { status: "online", port: 26140 })]);
  put("running_servers.json", { ids: ["w"] });
  const notes = () => { try { return fs.readFileSync(path.join(server, "notes.txt"), "utf8").trim().split("\n").map((line) => line.split(" ")); } catch { return []; } };
  onClose(() => { for (const [, pid] of notes()) try { process.kill(Number(pid), "SIGKILL"); } catch {} });
  const until = async (count: number, what: string) => {
    for (const end = Date.now() + 25_000; notes().length < count; await new Promise((next) => setTimeout(next, 50))) if (Date.now() > end) assert.fail(`never happened: ${what}`);
  };

  const byPM2 = { treekill: "false" }; // PM2 lets a program know its settings, and these are in ecosystem.config.cjs
  const first = await start(folder, byPM2);
  await until(1, "the server runs");
  const asked = Date.now();
  first.child.kill("SIGINT");
  await first.ended;
  assert.ok(Date.now() - asked < 4000, `the panel needed ${Date.now() - asked} ms to end`);
  const second = await start(folder, byPM2);
  await second.isUp();
  assert.deepEqual(notes().map(([what]) => what), ["started"], "the panel was away until its server had saved");
  await until(2, "the server has saved");
  assert.ok(Date.now() - asked < 14_000, "nobody told the server to stop before the second panel did");
  await until(3, "the server is started again");
  assert.deepEqual(notes().map(([what]) => what), ["started", "saved", "started"]);
});
