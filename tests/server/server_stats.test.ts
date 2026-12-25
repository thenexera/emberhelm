import test, { before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SANDBOX, bob, localServer, owner, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const panel = await startPanel();
const MB = 1024 * 1024;
const stats = async (id: string) => (await panel.request("GET", `/api/servers/${id}/stats`, { as: bob })).body;

before(async () => {
  write("users.json", [owner, bob]);
  write("servers.json", [
    localServer("stopped", { disk: 5 }),
    localServer("in-docker", { disk: 20, runtimeType: "docker", containerId: "container-in-docker" }),
    localServer("fresh", { containerId: null }),
    localServer("linked"),
  ]);
  write("servers/stopped/world/region/r.0.0.mca", Buffer.alloc(3 * MB));
  write("servers/stopped/server.properties", "x".repeat(1000));
  write("servers/in-docker/big.bin", Buffer.alloc(7 * MB));
  write("servers/fresh/eula.txt", "eula=true\n");
  write("servers/linked/own.txt", "x".repeat(500));
  write("outside/huge.bin", Buffer.alloc(4 * MB));
  engine.containers.set("container-in-docker", { id: "container-in-docker", made: { name: "emberhelm-server-in-docker" }, running: true, startedAt: new Date().toISOString() });
});

test("a stopped server still reports the space its files use", async () => {
  const body = await stats("stopped");
  assert.equal(body.diskBytes, 3 * MB + 1000);
  assert.equal(body.disk, (3 * MB + 1000) / 1024 ** 3, "disk is in GB, like limitDisk");
  assert.equal(body.limitDisk, 5);
});

test("a running Docker server reports its real disk use, not a fixed number", { skip: engine.skip }, async () => {
  const body = await stats("in-docker");
  assert.equal(body.isRunning, true);
  assert.equal(body.diskBytes, 7 * MB);
  assert.equal(body.disk, 7 / 1024);
});

test("a server that has no container yet reports its files too", async () => {
  assert.equal((await stats("fresh")).diskBytes, 10);
});

test("links pointing outside the server are not counted", async (t) => {
  try {
    fs.symlinkSync(path.join(SANDBOX, ".data", "outside"), path.join(SANDBOX, ".data", "servers", "linked", "escape"), "junction");
  } catch {
    return t.skip("cannot create links here");
  }
  assert.equal((await stats("linked")).diskBytes, 500);
});

test("the host's disk reading is a real percentage", async () => {
  const { status, body } = await panel.request("GET", "/api/system/stats", { as: owner });
  assert.equal(status, 200);
  assert.ok(body.diskTotal > 0, "total size is known");
  assert.ok(body.diskUsed > 0 && body.diskUsed <= body.diskTotal, `used ${body.diskUsed} of ${body.diskTotal}`);
  assert.ok(Number.isInteger(body.diskUsage) && body.diskUsage >= 1 && body.diskUsage <= 100, `diskUsage is ${body.diskUsage}`);
  assert.ok(Math.abs(body.diskUsage - (body.diskUsed / body.diskTotal) * 100) <= 10, "percentage matches used and total");
});
