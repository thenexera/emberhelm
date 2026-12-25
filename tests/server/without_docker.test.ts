// A server without Docker gets the time it needs to save, and there are never two of it.
import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { Readable } from "node:stream";
import axios from "axios";
import { PROJECT_ROOT, SANDBOX, localServer, write } from "../helpers/panel.ts";
import { ask, begin, end, linux, needs, notes, startedByAnotherPanel, status } from "../helpers/program.ts";

beforeEach(begin);
afterEach(end);

test("a server is not cut off while it saves", { skip: process.platform === "win32" }, async () => {
  write("servers.json", [localServer("w", { port: 26100 }), localServer("game", { port: 26101, type: "paper", startupCommand: "node index.js" })]);
  write("servers/game/server.jar", "PK");
  process.env.JAVA_BIN = process.execPath; // no Java here, and the start command does not need it
  needs(6);
  needs(12, "game");
  for (const action of ["start", "stop"]) {
    const answers = await Promise.all([ask(action), ask(action, "game")]);
    assert.deepEqual(answers.map((answer) => answer.status), [200, 200]);
  }
  delete process.env.JAVA_BIN;
  assert.deepEqual([notes(), notes("game")], [["started", "saved"], ["started", "saved"]]);
});

test("each software only gets the options it knows, because most of them give up on another one", { skip: process.platform === "win32" }, async () => {
  const java = path.join(SANDBOX, "java");
  fs.writeFileSync(java, '#!/bin/sh\necho "$@" > options.txt\nexec sleep 30\n', { mode: 0o755 });
  process.env.JAVA_BIN = java;
  const known = { paper: "nogui --nojline", purpur: "nogui --nojline", folia: "nogui --nojline", spigot: "nogui --nojline", vanilla: "nogui", fabric: "nogui", velocity: "", bungeecord: "", waterfall: "" };
  for (const [type, options] of Object.entries(known)) {
    write("servers.json", [localServer("w", { port: 26100, type: type.toUpperCase() })]);
    write("servers/w/server.jar", "PK");
    assert.equal((await ask("start")).status, 200, type);
    assert.equal(fs.readFileSync(path.join(SANDBOX, ".data/servers/w/options.txt"), "utf8").trim().split("-jar server.jar")[1].trim(), options, type);
    await ask("kill");
  }
  delete process.env.JAVA_BIN;
});

test("PM2 does not cut a server off when it stops the panel", () => {
  // It tells everything that the panel has started to stop, and cuts off what is left after kill_timeout. The panel
  // itself tells its servers instead, and is back at once. The developer panel is started by npm, so there PM2 waits.
  const [main, developer] = createRequire(import.meta.url)(path.join(PROJECT_ROOT, "ecosystem.config.cjs")).apps;
  assert.equal(main.treekill, false);
  assert.ok(developer.kill_timeout > 60_000);
});

test("a forced stop does not wait for that, and the server can be started again at once", linux, async () => {
  needs(30);
  await ask("start");
  const stopping = ask("stop");
  await new Promise((next) => setTimeout(next, 300));
  const asked = Date.now();
  assert.equal((await ask("kill")).status, 200);
  assert.ok(Date.now() - asked < 3000);
  await stopping;
  assert.equal((await ask("start")).status, 200);
  await new Promise((next) => setTimeout(next, 500));
  assert.equal(await status(), "online", "the end of the first one was taken for that of the second one");
  assert.deepEqual(notes(), ["started", "started"]);
});

test("a server that the other panel starts during the download is not started a second time", linux, async () => {
  write("servers.json", [localServer("w", { port: 26100, type: "purpur", version: "1.21.4", startupCommand: "node index.js" })]);
  write("servers/w/server.jar", "<html>Not found</html>"); // so that it is fetched in the middle of the start
  needs(1);
  const adapter = axios.defaults.adapter;
  process.env.JAVA_BIN = process.execPath;
  axios.defaults.adapter = async (config) => {
    write("servers.json", [localServer("w", { port: 26100 })]); // which needs no download there
    await startedByAnotherPanel();
    return { data: Readable.from([Buffer.from("PK"), Buffer.alloc(600 * 1024)]), status: 200, statusText: "OK", headers: {}, config } as any;
  };
  const answer = await ask("start");
  axios.defaults.adapter = adapter;
  delete process.env.JAVA_BIN;
  assert.match(JSON.stringify(answer.body), /already running/);
  assert.deepEqual(notes(), ["started"]);
});

test("a small server.jar is used as it is, and something that is no program is fetched again", linux, async () => {
  write("servers.json", [localServer("w", { port: 26100, type: "fabric", version: "1.21.4", startupCommand: "node index.js" })]);
  needs(1);
  const adapter = axios.defaults.adapter;
  process.env.JAVA_BIN = process.execPath;
  const fetched: string[] = [];
  axios.defaults.adapter = async (config) => { fetched.push(config.url!); throw new Error("there is no internet"); };
  write("servers/w/server.jar", Buffer.concat([Buffer.from("PK"), Buffer.alloc(168 * 1024)])); // as big as Fabric's starter
  const small = await ask("start");
  const fetchedForSmall = [...fetched];
  await ask("stop");
  write("servers/w/server.jar", "<html>Not found</html>".padEnd(600 * 1024));
  const page = await ask("start");
  axios.defaults.adapter = adapter;
  delete process.env.JAVA_BIN;
  assert.deepEqual([small.status, fetchedForSmall], [200, []]);
  assert.ok(page.status !== 200 && fetched.length, "a page was taken for a program");
});

test("somebody who only looks around in the folder of a server is not taken for it", linux, async () => {
  needs(1);
  const visitor = spawn("sleep", ["30"], { cwd: path.join(SANDBOX, ".data/servers/w"), stdio: "ignore" });
  assert.equal(await status(), "offline");
  assert.equal((await ask("start")).status, 200);
  assert.equal((await ask("stop")).status, 200);
  assert.equal(visitor.exitCode, null);
  assert.equal(visitor.signalCode, null);
  visitor.kill();
});
