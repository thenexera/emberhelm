// A Node.js app starts the way its package.json says, and without a start script it is looked for.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { loadPanelModule, localServer, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const { containers, skip } = await startEngine();
const panel = await startPanel();
const { createServerContainer } = await loadPanelModule("src/server/game/docker/containers.ts");
const { panelEvents } = await loadPanelModule("src/server/panel/events.ts");
const app = (id: string, files: Record<string, unknown>) => {
  for (const [file, content] of Object.entries(files)) write(`servers/${id}/${file}`, content);
};
const prints = (word: string) => `console.log("RUNS ${word}")`;

const APPS: [string, Record<string, unknown>, RegExp][] = [
  ["the file named in main", { "package.json": { main: "src/web/bot.js" }, "src/web/bot.js": prints("bot"), "index.js": prints("index") }, /RUNS bot/],
  ["index.js when main is not there", { "package.json": { main: "gone.js" }, "index.js": prints("index"), "app.js": prints("app") }, /RUNS index/],
  ["server.js", { "package.json": { main: "index.js" }, "server.js": prints("server") }, /RUNS server/],
  ["app.js", { "app.js": prints("app"), "server.js": prints("server") }, /RUNS app/],
];

/** Runs what the container would run, in the server's own folder. */
const inContainer = async (id: string) => {
  const { made } = containers.get(await createServerContainer({ id, name: id, type: "NODEJS", version: "20", ram: 1, port: 30400 }))!;
  const [shell, ...args] = made.Cmd;
  const { stdout, stderr, status } = spawnSync(shell, args, { cwd: path.join(".data", "servers", id), encoding: "utf8", timeout: 30_000, env: { ...process.env, npm_config_offline: "true" } });
  return { text: stdout + stderr, status };
};

for (const [what, files, expected] of APPS) {
  test(`without a start script it runs ${what}`, { skip: skip || process.platform === "win32" }, async () => {
    const id = what.replace(/\W+/g, "-");
    app(id, files);
    const { text, status } = await inContainer(id);
    assert.match(text, expected);
    assert.equal(status, 0, text);
  });
}

test("where npm would take server.js, so does the panel", { skip: skip || process.platform === "win32" }, async () => {
  // The panel puts an index.js of its own into a new server. Who uploads a server.js means that one.
  app("npm", { "package.json": { main: "index.js" }, "server.js": prints("server"), "index.js": prints("the panel's sample") });
  assert.match((await inContainer("npm")).text, /RUNS server/);
});

test("a start script goes first", { skip: skip || process.platform === "win32" }, async () => {
  app("script", { "package.json": { main: "index.js", scripts: { start: "node run.js" } }, "run.js": prints("run"), "index.js": prints("index") });
  assert.match((await inContainer("script")).text, /RUNS run/);
});

test("when there is nothing to run, one plain line says what is missing", { skip: skip || process.platform === "win32" }, async () => {
  app("empty", { "package.json": { main: "index.js" } });
  const { text, status } = await inContainer("empty");
  assert.match(text, /There is nothing to run yet/);
  assert.doesNotMatch(text, /Missing script|MODULE_NOT_FOUND/);
  assert.notEqual(status, 0);
});

const inHere = async (id: string) => {
  let text = "";
  panelEvents.on("log", (from: string, line: string) => { if (from === id) text += line; });
  write("users.json", [owner]);
  write("servers.json", [localServer(id, { port: 30401 })]);
  const { status, body } = await panel.request("POST", `/api/servers/${id}/start`, { as: owner });
  for (let i = 0; i < 60 && !text.includes("exited"); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  return { text, status, error: body?.error };
};

for (const [what, files, expected] of APPS) {
  test(`straight on this machine it runs ${what} too`, async () => {
    const id = `local-${what.replace(/\W+/g, "-")}`;
    app(id, files);
    assert.match((await inHere(id)).text, expected);
  });
}

test("straight on this machine the missing file is named as well", async () => {
  app("local-empty", { "package.json": { main: "index.js" } });
  const { text, status, error } = await inHere("local-empty");
  assert.match(text, /There is nothing to run yet/);
  assert.equal(status, 500);
  assert.match(error, /There is nothing to run yet/);
  assert.equal(readJson("servers.json")[0].status, "offline");
  assert.ok(fs.existsSync(".data/servers/local-empty/package.json"));
});
