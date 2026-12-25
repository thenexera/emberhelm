// A machine that restarts takes its servers with it. The panel brings back those that ran, and only those.
import test, { before } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { SANDBOX, bob, exists, loadPanelModule, localServer, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const panel = await startPanel();
const running = await loadPanelModule("src/server/game/runningServers.ts");
const { holding } = await loadPanelModule("src/server/game/serverLock.ts");
const socket = process.env.DOCKER_SOCKET_PATH;
write("no-socket", "nobody listens here");

const docker = (id: string, extra: object = {}) => localServer(id, { runtimeType: "docker", containerId: null, ...extra });
const remembered = (): string[] => (exists("running_servers.json") ? readJson("running_servers.json").ids : []);
const record = (id: string) => readJson("servers.json").find((s: any) => s.id === id);
const container = (id: string) => engine.containers.get(record(id).containerId)!;
const runs = (id: string) => Boolean(engine.containers.get(record(id).containerId)?.running);
const post = (id: string, action: string) => panel.request("POST", `/api/servers/${id}/${action}`, { as: owner });
/** What a reboot leaves behind: nothing runs any more, whatever the records say. */
const machineRestarts = (...ids: string[]) => ids.forEach((id) => { container(id).running = false; });
const dockerAnswers = (does: boolean) => { process.env.DOCKER_SOCKET_PATH = does ? socket : path.join(SANDBOX, ".data", "no-socket"); };
/** Carries something out while the panel starts a server, once. */
const whenStarting = (id: string, work: () => unknown) => {
  engine.before = async (call) => {
    if (call !== `POST /containers/${record(id).containerId}/start`) return;
    engine.before = undefined;
    return await work();
  };
};

before(() => {
  write("users.json", [owner, bob]);
  write("servers.json", ["survival", "creative", "lobby", "flaky", "found", "doomed", "frozen", "late"].map((id) => docker(id)));
});

test("a server started from the panel is remembered as running", async () => {
  assert.equal((await post("survival", "start")).status, 200);
  assert.ok(remembered().includes("survival"));
});

test("after a restart of the machine, a server that was running is started again", async () => {
  machineRestarts("survival");
  const result = await running.resumeRunningServers();

  assert.deepEqual(result.started, ["survival"]);
  assert.ok(runs("survival"), "the server is running again");
  assert.equal(record("survival").status, "online");
  assert.ok(Date.parse(record("survival").startedAt) > Date.now() - 60_000, "its uptime counts from the new start");
  assert.ok(
    readJson("audit.json").some((e: any) => e.targetId === "survival" && e.action === "server_start" && /again/i.test(e.details)),
    "the activity list says the panel started it again"
  );
});

test("a server the panel had already marked as stopped during shutdown still comes back", async () => {
  // The panel can notice the container going down a moment before it is stopped itself.
  machineRestarts("survival");
  const servers = readJson("servers.json");
  Object.assign(servers.find((s: any) => s.id === "survival"), { status: "offline", startedAt: null });
  write("servers.json", servers);

  await running.resumeRunningServers();
  assert.ok(runs("survival"));
  assert.equal(record("survival").status, "online");
});

test("a server that is still running is left alone", async () => {
  const { startedAt } = record("survival");
  assert.deepEqual((await running.resumeRunningServers()).started, []);
  assert.equal(record("survival").startedAt, startedAt);
});

test("while it is started again, nobody else can do something to it, and the other way round", async () => {
  machineRestarts("survival");
  await holding("survival", async () => {
    assert.deepEqual((await running.resumeRunningServers()).started, [], "somebody is at it already");
  });

  let meanwhile = 0;
  whenStarting("survival", async () => { meanwhile = (await post("survival", "start")).status; });
  assert.deepEqual((await running.resumeRunningServers()).started, ["survival"]);
  assert.equal(meanwhile, 409);
  assert.equal((await post("survival", "restart")).status, 200, "afterwards it is free again");
});

test("a server that somebody stops while others are started again stays stopped", async () => {
  assert.equal((await post("creative", "start")).status, 200);
  machineRestarts("survival", "creative");
  whenStarting("survival", async () => assert.equal((await post("creative", "stop")).status, 200));
  assert.deepEqual((await running.resumeRunningServers()).started, ["survival"]);
  assert.ok(!runs("creative"));
});

test("a server stopped from the panel is forgotten at once and stays stopped", async () => {
  await post("creative", "start");
  assert.ok(remembered().includes("creative"));
  assert.equal((await post("creative", "stop")).status, 200);
  assert.ok(!remembered().includes("creative"));

  assert.ok(!(await running.resumeRunningServers()).started.includes("creative"));
  assert.ok(!runs("creative"), "it was stopped on purpose, so it stays stopped");
});

test("a killed server and a deleted server are forgotten too", async () => {
  await post("lobby", "start");
  await post("lobby", "kill");
  assert.ok(!remembered().includes("lobby"));

  await post("doomed", "start");
  assert.ok(remembered().includes("doomed"));
  assert.equal((await panel.request("DELETE", "/api/servers/doomed", { as: owner })).status, 200);
  assert.ok(!remembered().includes("doomed"));
});

test("a restarted server is still remembered", async () => {
  await post("lobby", "start");
  assert.equal((await post("lobby", "restart")).status, 200);
  assert.ok(remembered().includes("lobby"));
});

test("a server that goes down on its own is forgotten only after it stays down for two checks", async () => {
  await post("flaky", "start");
  container("flaky").running = false; // crashed, or somebody typed /stop in the game

  await running.observeRunningServers();
  assert.ok(remembered().includes("flaky"), "one look is not enough: this is also what a shutdown looks like");
  await running.observeRunningServers();
  assert.ok(!remembered().includes("flaky"));
  assert.ok(!(await running.resumeRunningServers()).started.includes("flaky"));
});

test("a server that comes back between checks is not forgotten", async () => {
  await post("flaky", "start");
  for (const isUp of [false, true, false]) {
    container("flaky").running = isUp;
    await running.observeRunningServers();
  }
  assert.ok(remembered().includes("flaky"), "the count of failed checks starts over once it has been seen running");
});

test("a server found running is remembered even though the panel did not start it", async () => {
  await post("found", "start");
  write("running_servers.json", { ids: remembered().filter((id) => id !== "found") }); // for example restarted by Docker
  await running.observeRunningServers();
  assert.ok(remembered().includes("found"));
});

test("a server still winding down after Stop is not remembered again", async () => {
  await post("creative", "start");
  await post("creative", "stop");
  container("creative").running = true; // the container needs a few more seconds to save the world
  await running.observeRunningServers();
  assert.ok(!remembered().includes("creative"), "the stop was on purpose; seeing it alive for a moment changes nothing");
  container("creative").running = false;
});

test("a remembered server that no longer exists is dropped quietly", async () => {
  write("running_servers.json", { ids: [...remembered(), "ghost"] });
  assert.ok(!(await running.resumeRunningServers()).started.includes("ghost"));
  assert.ok(!remembered().includes("ghost"));
});

test("while Docker does not answer nothing is forgotten, and its servers start as soon as it does", async () => {
  await post("late", "start");
  machineRestarts("late");
  dockerAnswers(false);
  const first = await running.resumeRunningServers({ waitMs: 60, pollMs: 20 });
  assert.ok(first.waiting.includes("late"));
  assert.deepEqual(first.started, []);
  for (let i = 0; i < 3; i++) await running.observeRunningServers();
  assert.ok(remembered().includes("late"), "still waiting, still remembered");

  dockerAnswers(true);
  await running.observeRunningServers();
  assert.ok(runs("late"));
  assert.equal(record("late").status, "online");
});

test("a Docker that takes a while to come up is waited for", async () => {
  machineRestarts("late");
  dockerAnswers(false);
  setTimeout(() => dockerAnswers(true), 150);
  assert.ok((await running.resumeRunningServers({ waitMs: 5000, pollMs: 20 })).started.includes("late"));
});

test("a server that fails to start is written down and the others still start", async () => {
  await post("frozen", "start");
  write("running_servers.json", { ids: ["frozen", "survival"] });
  machineRestarts("frozen", "survival");
  whenStarting("frozen", () => ({ status: 500, message: "no space left on device" }));
  const result = await running.resumeRunningServers();
  assert.deepEqual(result.failed, ["frozen"]);
  assert.deepEqual(result.started, ["survival"]);
  assert.ok(!runs("frozen"));
  assert.equal(readJson("audit.json").find((e: any) => e.targetId === "frozen").action, "server_start_failed");
});

test("while the panel is shutting down nothing is forgotten", async () => {
  await post("frozen", "start");
  running.freezeRunningServers();
  machineRestarts("frozen"); // the machine is going down and takes the servers with it
  for (let i = 0; i < 3; i++) await running.observeRunningServers();
  assert.ok(remembered().includes("frozen"));
});
