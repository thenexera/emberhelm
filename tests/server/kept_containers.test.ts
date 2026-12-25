// What a game saved inside its container survives the changes that need a new one, and a stop gives it the time to save.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SANDBOX, bob, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { containers, skip } = engine;
const panel = await startPanel();
const FACTORIO = "factoriotools/factorio:stable";
const PAPER = "itzg/minecraft-server:java21";

const record = () => readJson("servers.json")[0];
const call = (method: string, route: string, body?: object) => panel.request(method, `/api/servers/s${route}`, { as: owner, body });
const ask = async (method: string, route: string, body?: object) => {
  const answer = await call(method, route, body);
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  return answer.body;
};
/** A server that ran in this image and was stopped again. Gives its container, which goes by its id from here on. */
const ran = async (image: string, extra: object = {}): Promise<string> => {
  containers.clear();
  write("servers.json", [{ id: "s", name: "Factory", owner: bob.id, type: "PAPER", version: "1.21.4", javaVersion: "21", ram: 2, cpu: 100, disk: 10, port: 25565, runtimeType: "docker",
    dockerImage: image === FACTORIO ? image : undefined, containerId: null, status: "offline", ...extra }]);
  await ask("POST", "/start");
  await ask("POST", "/stop");
  return record().containerId;
};
const container = () => containers.get(record().containerId)!;

beforeEach(() => {
  containers.clear();
  engine.before = undefined;
  engine.processors = 4;
  engine.images = ["itzg/minecraft-server:java25", "itzg/minecraft-server:java21", "node:20-alpine", FACTORIO, "factoriotools/factorio:2.0"];
  write("users.json", [owner, bob]);
  write("audit.json", []);
});

test("what a game saved inside a container with an image of its own stays there", { skip }, async () => {
  const old = await ran(FACTORIO);
  await ask("PUT", "/resources", { ram: 3, cpu: 100, disk: 10 });
  await ask("POST", "/start");
  assert.equal(record().containerId, old, "after a change of memory");

  await ask("POST", "/stop");
  engine.before = (call) => call === `POST /containers/${old}/start` &&
    { status: 500, message: "driver failed programming external connectivity on endpoint x: Bind for 0.0.0.0:25565 failed: port is already allocated" };
  const { body } = await call("POST", "/start");
  engine.before = undefined;
  assert.match(body.error, /25565/);
  await ask("POST", "/start");
  assert.equal(record().containerId, old, "after a port that was taken");
  assert.equal(containers.get(old)!.cutOff, false, "it runs, but nobody can reach it");
});

test("a new container for such a server leaves the old one there, and the page says where", { skip }, async () => {
  const old = await ran(FACTORIO);
  await ask("PUT", "/version", { version: "1.21.4", type: "PAPER", dockerImage: "factoriotools/factorio:2.0" });
  assert.notEqual(record().containerId, old);
  const kept = containers.get(old)!.made.name;
  assert.match(kept, /^emberhelm-server-s-until-/);
  const { issues } = await ask("GET", "/diagnostics");
  assert.match(issues[0].detail, new RegExp(`${kept}.*docker cp`));
  assert.ok(readJson("audit.json").some((entry: any) => entry.details.includes(kept)));

  await ask("POST", "/diagnostics/fix", { fixAction: issues[0].fixAction });
  assert.deepEqual((await ask("GET", "/diagnostics")).issues, [], "somebody has read it");
});

test("a container that holds nothing of its own is not kept", { skip }, async () => {
  const old = await ran(PAPER);
  await ask("PUT", "/resources", { ram: 3, cpu: 100, disk: 10 });
  await ask("POST", "/start");
  assert.equal(containers.has(old), false);
  assert.equal(containers.size, 1);
});

test("a server gets no more processors than the machine has, and starts", { skip }, async () => {
  await ran(PAPER, { cpu: 800 });
  const given = () => container().made.HostConfig.NanoCpus;
  assert.equal(given(), 4e9);
  await ask("PUT", "/resources", { ram: 2, cpu: 1600, disk: 10 });
  assert.equal(given(), 4e9, "after a change as well");
});

test("a stop leaves a game the time to save its world, and an app the little that it needs", { skip }, async () => {
  await ran(PAPER);
  assert.equal(container().stopWait, "60");
  await ran("node:20-alpine", { type: "NODEJS", version: "20" });
  assert.equal(container().stopWait, "10");
});

test("a stop reaches a server that is still being prepared at once", { skip }, async () => {
  await ran(PAPER);
  await ask("POST", "/start");
  const stopped = () => engine.calls.splice(0).filter((call) => /\/(stop|kill)$/.test(call)).map((call) => call.split("/").pop());
  // The scripts of the images do not hear a stop: the game or the proxy would start after them, and be cut off after a minute.
  for (const script of ["/bin/bash /image/scripts/start-deployPaper", "/bin/bash /usr/bin/run-bungeecord.sh"]) {
    container().program = script;
    stopped();
    await ask("POST", "/stop");
    assert.deepEqual(stopped(), ["kill"], script);
    await ask("POST", "/start");
  }
  container().program = "mc-server-runner --stop-duration 60s -- java -jar server.jar";
  await ask("POST", "/stop");
  assert.deepEqual(stopped(), ["stop"], "the game is there and saves its world first");
});

test("a server that was stopped stays down when the machine starts again, also with auto-restart", { skip }, async () => {
  await ran(PAPER, { autoRestart: true });
  // Docker itself starts a container again after a reboot when it is to come back after a crash and did not end with 0.
  const policy = () => container().made.HostConfig.RestartPolicy.Name;
  for (const end of ["stop", "kill"]) {
    await ask("POST", "/start");
    assert.equal(policy(), "on-failure");
    await ask("POST", `/${end}`);
    assert.equal(policy(), "no", end);
  }
  await ask("POST", "/start");
  await ask("PUT", "/auto-restart", { autoRestart: false });
  assert.equal(policy(), "no", "Docker keeps the old rule when it is given an empty name");
});

test("a game that is still loading is asked to stop until it hears it", { skip }, async (t) => {
  await ran(PAPER);
  await ask("POST", "/start");
  let letGo = () => {};
  const waiting = new Promise<void>((reached) => {
    engine.before = (call) => call.endsWith("/stop") ? new Promise<void>((resolve) => { letGo = resolve; reached(); }) : undefined;
  });
  t.mock.timers.enable({ apis: ["setInterval"] });
  const stopping = ask("POST", "/stop");
  await waiting;
  for (const times of [1, 2]) {
    t.mock.timers.tick(10_000);
    for (let i = 0; i < 100 && (container().asked ?? 0) < times; i++) await new Promise((resolve) => setTimeout(resolve, 10));
    assert.equal(container().asked, times);
  }
  letGo();
  await stopping;
  t.mock.timers.tick(30_000);
  await new Promise((resolve) => setTimeout(resolve, 50));
  assert.equal(container().asked, 2, "and not any more once it has stopped");
});

test("a server whose container was removed gets a new one from a restart too", { skip }, async () => {
  const old = await ran(PAPER);
  containers.clear();
  await ask("POST", "/restart");
  assert.equal(container().running, true);
  assert.notEqual(record().containerId, old);
});

test("running without Docker does not throw away what a game saved inside its container", { skip }, async (t) => {
  process.env.PANEL_TYPE = "dev"; // only the developer panel offers this
  t.after(() => { delete process.env.PANEL_TYPE; });
  let old = await ran(FACTORIO);
  await ask("PUT", "/migrate-runtime", { targetRuntime: "local" });
  assert.equal(record().runtimeType, "local");
  assert.match(containers.get(old)?.made.name ?? "", /^emberhelm-server-s-until-/);
  assert.match(record().notes[0].detail, /emberhelm-server-s-until-/);

  old = await ran(PAPER);
  await ask("PUT", "/migrate-runtime", { targetRuntime: "local" });
  assert.equal(containers.has(old), false, "this one held nothing of its own");

  old = await ran(PAPER);
  engine.before = (call) => (call === "GET /images/sha256:itzg/minecraft-server:java21/json" ? { status: 500, message: "the engine is starting" } : undefined);
  await call("PUT", "/migrate-runtime", { targetRuntime: "local" });
  assert.equal(containers.has(old), true, "nobody knows what it holds");
});

test("a server behind a proxy says that it has to be connected again when it runs in another way", { skip }, async (t) => {
  process.env.PANEL_TYPE = "dev";
  t.after(() => { delete process.env.PANEL_TYPE; });
  await ran(PAPER);
  write("servers/s/config/paper-global.yml", "proxies:\n  velocity:\n    enabled: true\n    online-mode: true\n    secret: 'known'\n");
  t.after(() => fs.rmSync(path.join(SANDBOX, ".data/servers/s/config"), { recursive: true, force: true }));
  await ask("PUT", "/migrate-runtime", { targetRuntime: "local" });
  assert.match(record().notes?.[0]?.title ?? "", /connect.*proxy/i);
});
