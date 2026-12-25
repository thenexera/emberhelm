import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { buildCreateServerPayload } from "../../src/web/lib/createServerPayload.ts";
import { bob, owner, readJson, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();

beforeEach(() => {
  write("users.json", [owner, { ...bob, quota: { maxDiskGb: 20 } }]);
  write("servers.json", []);
  write("settings.json", { defaultRuntime: "local" });
});

// What the deploy wizard holds when its last step is confirmed.
const wizard = (changes: object = {}) => ({
  name: "Survival", desc: "", ram: 2, cpu: 150, disk: 10, ip: "", port: 30100, runtimeType: "local",
  owner: owner.id, software: "NODEJS", version: "20", ...changes,
});
const create = (body: object) => panel.request("POST", "/api/servers", { as: owner, body });
const basics = { name: "Survival", ram: 2, port: 30100, type: "NODEJS", version: "20" };

test("the CPU limit, disk limit and description chosen in the wizard are saved", async () => {
  const { status, body } = await create(buildCreateServerPayload(wizard({ cpu: 250, disk: 40, desc: "  Friends only  " })));
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual({ cpu: body.cpu, disk: body.disk, description: body.description }, { cpu: 250, disk: 40, description: "Friends only" });
  const [saved] = readJson("servers.json");
  assert.deepEqual({ cpu: saved.cpu, disk: saved.disk, description: saved.description }, { cpu: 250, disk: 40, description: "Friends only" });
});

test("the saved limits are the ones the server then reports", async () => {
  const { body } = await create(buildCreateServerPayload(wizard({ cpu: 300, disk: 25 })));
  const stats = (await panel.request("GET", `/api/servers/${body.id}/stats`, { as: owner })).body;
  assert.deepEqual({ cpu: stats.limitCpu, disk: stats.limitDisk }, { cpu: 300, disk: 25 });
});

test("the wizard's disk limit counts against the owner's quota", async () => {
  const { status, body } = await create(buildCreateServerPayload(wizard({ owner: bob.id, disk: 50 })));
  assert.equal(status, 403, "a 50 GB server was created for a user limited to 20 GB");
  assert.match(body.error, /may use 20 GB of disk space/);
  assert.deepEqual(readJson("servers.json"), []);
});

test("limits left out fall back to 100% CPU and 10 GB", async () => {
  const { body } = await create(basics);
  assert.deepEqual({ cpu: body.cpu, disk: body.disk }, { cpu: 100, disk: 10 });
});

for (const [field, value] of [["cpu", "lots"], ["cpu", 0], ["cpu", -50], ["disk", "big"], ["disk", 0], ["disk", -3]] as const) {
  test(`${field}=${JSON.stringify(value)} is refused instead of being stored or replaced`, async () => {
    const { status, body } = await create({ ...basics, [field]: value });
    assert.equal(status, 400, JSON.stringify(body));
    assert.match(body.error, field === "cpu" ? /CPU limit/ : /disk limit/i);
    assert.deepEqual(readJson("servers.json"), []);
  });
}

for (const [type, name] of [["FORGE", "Forge"], ["neoforge", "NeoForge"], ["QUILT", "Quilt"]] as const) {
  test(`${name} is refused where servers run without Docker, because only its container can install it`, async () => {
    const { status, body } = await create({ ...basics, type, version: "1.21.4" });
    assert.equal(status, 400, JSON.stringify(body));
    assert.match(body.error, new RegExp(`^${name} only runs in a Docker container\\.`));
    assert.deepEqual(readJson("servers.json"), []);
    write("settings.json", { defaultRuntime: "docker" });
    assert.match((await create({ ...basics, type, version: "1.21.4" })).body.error, /^Docker is switched off/, "in a container it could run");
  });
}

test("a CPU limit too small for Docker to enforce is raised to 25%", async () => {
  const { body } = await create({ ...basics, cpu: 10 });
  assert.equal(body.cpu, 25);
});
