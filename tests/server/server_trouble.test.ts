// What stands in the way of a server, said so that somebody can act on it.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { loadPanelModule, onClose, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { skip } = engine;
const panel = await startPanel();
const ask = (method: string, route: string, body?: object) => panel.request(method, `/api/servers${route}`, { as: owner, body });

const other = net.createServer();
await new Promise<void>((resolve) => other.listen(0, "0.0.0.0", resolve));
onClose(() => other.close());
const { port } = other.address() as net.AddressInfo;

beforeEach(() => {
  engine.before = undefined;
  write("users.json", [owner]);
  write("servers.json", [{ id: "s", name: "s", owner: owner.id, type: "NODEJS", version: "20", ram: 1, cpu: 100, disk: 10, port: 30100, runtimeType: "docker", containerId: null, status: "offline" }]);
});

test("a port that another program uses is not called free", async () => {
  assert.equal((await ask("GET", `/check-port?port=${port}`)).body.inUse, true);
  assert.equal((await ask("GET", "/check-port?port=30100")).body.inUse, true, "the port of another server");
  assert.equal((await ask("GET", "/check-port?port=30222")).body.inUse, false);
  assert.equal((await ask("GET", "/check-port?port=70000")).status, 400);
});

test("no server is created on a port that another program uses", { skip }, async () => {
  const { status, body } = await ask("POST", "", { name: "new", ram: 1, port, type: "NODEJS", version: "20" });
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.error, new RegExp(`Port ${port} is already used by another program`));
  assert.equal(readJson("servers.json").length, 1);
});

test("a start that fails because of the port names the port, not Docker's insides", { skip }, async () => {
  engine.before = (call) => (call.endsWith("/start") ? { status: 500, message: "failed to set up container networking: driver failed programming external connectivity on endpoint emberhelm-server-s (b3d8): failed to bind host port 0.0.0.0:30100/tcp: address already in use" } : undefined);
  const { status, body } = await ask("POST", "/s/start");
  assert.equal(status, 500);
  assert.match(body.error, /Port 30100 is already used by another program/);
  assert.doesNotMatch(body.error, /driver failed|HTTP code/);

  // Docker has taken the container off its network by now, and would start it later without one: nobody could reach the server.
  engine.before = undefined;
  const { containerId } = readJson("servers.json")[0];
  assert.equal(engine.containers.get(containerId)!.cutOff, false);
  assert.equal((await ask("POST", "/s/start")).status, 200);
  assert.equal(readJson("servers.json")[0].containerId, containerId, "and it keeps what is in it");
});

test("a command that nobody hears is not called sent", { skip }, async () => {
  const say = () => ask("POST", "/s/command", { command: "op bob" });
  await ask("POST", "/s/start");
  await ask("POST", "/s/stop");
  const { status, body } = await say();
  assert.equal(status, 409, JSON.stringify(body));
  assert.match(body.error, /not running.*Start it first/);
});

test("advice follows the last start, not the log of an earlier one", { skip }, async () => {
  const wrongJava = "java.lang.UnsupportedClassVersionError: x has been compiled by a more recent version of the Java Runtime (class file version 61.0)";
  const problems = async () => (await ask("GET", "/m/diagnostics")).body.issues.map((issue: any) => issue.id);
  write("servers.json", [{ ...readJson("servers.json")[0], id: "m", type: "PAPER", version: "1.20.1", port: 30101 }]);
  write("servers/m/server.jar", "present, so nothing is downloaded");
  await ask("POST", "/m/start");
  const container = engine.containers.get(readJson("servers.json")[0].containerId)!;

  // With the wrong Java the game never gets as far as opening its own log file.
  write("servers/m/logs/latest.log", "[12:00:00 INFO]: Done (3.2s)! For help, type help");
  container.log = `[init] Starting the Minecraft server...\n${wrongJava}\n`;
  assert.deepEqual(await problems(), ["java_mismatch"]);

  // What the container said before this start is over and done with.
  container.log = "";
  write("servers/m/logs/latest.log", wrongJava);
  const file = path.join(".data", "servers", "m", "logs", "latest.log");
  fs.utimesSync(file, new Date(0), new Date(Date.parse(container.startedAt!) - 60_000));
  assert.deepEqual(await problems(), [], "advice from a log that is older than the start");
  fs.utimesSync(file, new Date(), new Date());
  assert.deepEqual(await problems(), ["java_mismatch"]);
});

test("the advice names the Java version that the server really needs", async () => {
  const { analyzeServerLogs } = await loadPanelModule("src/server/game/diagnostics.ts");
  const needs = (log: string) => analyzeServerLogs(log, {})[0]?.suggestedJava;
  const compiled = (n: number) => `java.lang.UnsupportedClassVersionError: net/minecraft/server/Main has been compiled by a more recent version of the Java Runtime (class file version ${n}.0), this version of the Java Runtime only recognizes class file versions up to 52.0`;
  assert.equal(needs(compiled(61)), "17");
  assert.equal(needs(compiled(65)), "21");
  assert.equal(needs(compiled(69)), "25");
  assert.equal(needs("This server requires at least Java 21 to run"), "21");
});

test("advice says in plain words what is wrong and what helps", async () => {
  const { analyzeServerLogs } = await loadPanelModule("src/server/game/diagnostics.ts");
  const said = (log: string, server: object = {}) => {
    const { title, detail, fixLabel } = analyzeServerLogs(log, server)[0];
    return [title, detail, fixLabel];
  };
  assert.deepEqual(said("class file version 61", { javaVersion: "8" }), ["This server needs Java 17", "It runs on Java 8. Choose Java 17 in its settings, then start it again.", "Choose Java 17"]);
  assert.equal(said("class file version 61")[1], "It runs on the version the panel chose. Choose Java 17 in its settings, then start it again.");
  assert.deepEqual(said("Unknown/missing dependency plugins: [Vault]"), ["A plugin needs Vault", "Vault is not installed, so at least one plugin did not load.", "Find Vault"]);
  assert.deepEqual(said("FAILED TO BIND TO PORT", { port: 25565 }), ["Port 25565 is already taken", "Another program on this machine uses it. Stop that program, then start this server again.", undefined]);
  assert.deepEqual(said("java.lang.OutOfMemoryError", { ram: 2 }), ["The server ran out of memory", "It may use 2 GB. Give it more, or remove heavy plugins and mods.", undefined]);
});
