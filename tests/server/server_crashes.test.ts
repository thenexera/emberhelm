// A crash is written down, also when Docker starts the server again before anybody looks.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { exists, loadPanelModule, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const { containers, skip } = await startEngine();
const panel = await startPanel();
const { lookForCrashes } = await loadPanelModule("src/server/game/crashes.ts");
let id = 0; // a server that was stopped a moment ago is left alone for a while, so each test has one of its own
const ask = async (route: string) => assert.equal((await panel.request("POST", `/api/servers/s${id}/${route}`, { as: owner })).status, 200);
const container = () => containers.get(readJson("servers.json")[0].containerId)!;
const crashes = () => (exists("audit.json") ? readJson("audit.json") : []).filter((entry: any) => entry.action === "server_crash").map((entry: any) => entry.details).reverse();
/** What Docker does with a crashed server that starts again by itself. */
const crash = () => { container().restarts = (container().restarts ?? 0) + 1; container().startedAt = new Date().toISOString(); };

beforeEach(async () => {
  containers.clear();
  write("users.json", [owner]);
  write("audit.json", []);
  write("servers.json", [{ id: `s${++id}`, name: "Survival", owner: owner.id, type: "NODEJS", version: "20", ram: 1, cpu: 100, disk: 10, port: 30100, runtimeType: "docker", autoRestart: true, containerId: null, status: "offline" }]);
  await lookForCrashes();
});

test("one entry for each crash that Docker answered with a new start", { skip }, async () => {
  await ask("start");
  await lookForCrashes();
  assert.deepEqual(crashes(), []);
  crash();
  await lookForCrashes();
  await lookForCrashes();
  assert.deepEqual(crashes(), ['Server "Survival" crashed and was started again.']);
  crash(); crash();
  await lookForCrashes();
  assert.equal(crashes().length, 3);
  assert.equal(readJson("servers.json")[0].status, "online");
});

test("no entry for a restart that somebody asked for", { skip }, async () => {
  await ask("start");
  crash();
  await lookForCrashes();
  for (const action of ["restart", "stop", "start"]) {
    await ask(action);
    await lookForCrashes();
  }
  assert.equal(crashes().length, 1);
  crash(); // the count begins at 0 again with every start
  await lookForCrashes();
  assert.equal(crashes().length, 2);
});

test("a server that Docker gives up on has its last crash written down too", { skip }, async () => {
  await ask("start");
  crash(); crash(); crash();
  Object.assign(container(), { running: false, exitCode: 1 });
  await lookForCrashes();
  await lookForCrashes();
  assert.deepEqual(crashes(), [...Array(3).fill('Server "Survival" crashed and was started again.'), 'Server "Survival" stopped unexpectedly (exit code 1).']);
  assert.equal(readJson("servers.json")[0].status, "offline");
});

test("crashes from before the panel was started are not written down again", { skip }, async () => {
  await ask("start");
  const yesterday = new Date(Date.now() - 86_400_000).toISOString();
  write("servers.json", [{ ...readJson("servers.json")[0], startedAt: yesterday }]);
  Object.assign(container(), { restarts: 2, startedAt: yesterday });
  await lookForCrashes();
  assert.deepEqual(crashes(), []);
  crash();
  await lookForCrashes();
  assert.equal(crashes().length, 1);
});
