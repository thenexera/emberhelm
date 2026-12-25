/** A server that runs directly on the machine, from the first start until it is taken away. */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { SANDBOX, loadPanelModule } from "../helpers/panel.ts";

const { createLocalServer, startLocalServer, stopLocalServer, killLocalServer, getLocalServerStatus, getLocalServerStats, getLocalServerLogs } =
  await loadPanelModule("src/server/game/local.ts");
const server = { id: "lifecycle", name: "Lifecycle", type: "NODEJS", version: "20", port: 39876, ram: 1, runtimeType: "local", owner: "user-bob" };
const file = (name: string) => path.join(SANDBOX, ".data", "servers", server.id, name);
const isRunning = async () => (await getLocalServerStatus(server.id)).State.Running;

test("a new Node.js server gets files to begin with, and does not run yet", async () => {
  await createLocalServer(server);
  assert.ok(existsSync(file("index.js")));
  assert.ok(existsSync(file("package.json")));
  assert.equal(await isRunning(), false);
});

test("it starts, says how much it uses and what it printed, and stops", async () => {
  await startLocalServer(server);
  assert.equal(await isRunning(), true);
  const { cpu, ram } = await getLocalServerStats(server.id);
  assert.equal(typeof cpu, "number");
  assert.equal(typeof ram, "number");
  assert.equal(typeof await getLocalServerLogs(server.id), "string");
  await stopLocalServer(server.id);
  assert.equal(await isRunning(), false);
});

test("it can be started again, and ended at once", async () => {
  await startLocalServer(server);
  assert.equal(await isRunning(), true);
  await killLocalServer(server.id);
  assert.equal(await isRunning(), false);
  assert.ok(readFileSync(file("index.js"), "utf8").length > 0, "its files stay");
});
