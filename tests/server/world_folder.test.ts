import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import { SANDBOX, alice, bob, exists, localServer, owner, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const { skip } = await startEngine();
const panel = await startPanel();

// bob owns "mine" and may edit its server.properties. "victim" belongs to alice.
beforeEach(() => {
  write("users.json", [owner, bob, alice]);
  write("servers.json", [localServer("mine"), localServer("victim", { owner: alice.id })]);
  write("servers/mine/keep.txt", "mine");
  write("servers/victim/secret.txt", "alice's data");
  write("servers/victim/DIM-1/region.mca", "alice's nether");
  write("servers/victim/DIM1/region.mca", "alice's end");
  write("servers/victim/datapacks/pack.zip", "alice's pack");
  write("servers/victim/session.lock", "alice's lock");
  write("servers/victim_nether/region.mca", "alice's paper nether");
});
const setLevelName = (name: string) => write("servers/mine/server.properties", `level-name=${name}\n`);

for (const levelName of ["../victim", "../../tools", "..", ".", "world/../../victim"]) {
  test(`export refuses level-name=${levelName}`, async () => {
    setLevelName(levelName);
    const res = await panel.request("GET", "/api/servers/mine/world/export", { as: bob });
    assert.equal(res.status, 400, "a zip from outside the world folder was served");
    assert.match(res.body.error, /level-name/);
  });
}

for (const dimension of ["overworld", "nether", "end"]) {
  test(`resetting the ${dimension} cannot delete another server's files`, async () => {
    setLevelName("../victim");
    const res = await panel.request("POST", "/api/servers/mine/world/reset", { as: bob, body: { dimension } });
    assert.equal(res.status, 400);
    for (const file of ["victim/secret.txt", "victim/DIM-1/region.mca", "victim/DIM1/region.mca", "victim_nether/region.mca"]) {
      assert.equal(exists(`servers/${file}`), true, `${file} was deleted`);
    }
  });
}

test("resetting with level-name=. does not delete the whole server", async () => {
  setLevelName(".");
  const res = await panel.request("POST", "/api/servers/mine/world/reset", { as: bob, body: { dimension: "overworld" } });
  assert.equal(res.status, 400);
  assert.equal(exists("servers/mine/keep.txt"), true);
});

test("world info does not describe another server", async () => {
  setLevelName("../victim");
  const res = await panel.request("GET", "/api/servers/mine/world/info", { as: bob });
  assert.equal(res.status, 400);
});

test("datapack removal cannot reach another server", async () => {
  setLevelName("../victim");
  const res = await panel.request("DELETE", "/api/servers/mine/addons/pack.zip?kind=datapack", { as: bob });
  assert.equal(exists("servers/victim/datapacks/pack.zip"), true, "alice's datapack was deleted");
  assert.equal(res.status, 400);
});

test("datapack updates answer instead of hanging when level-name is refused", async () => {
  setLevelName("../victim");
  const res = await panel.request("POST", "/api/servers/mine/addons/update", { as: bob, body: { kind: "datapack", updates: [] } });
  assert.equal(res.status, 400);
});

test("clearing the session lock cannot reach another server", async () => {
  setLevelName("../victim");
  const res = await panel.request("POST", "/api/servers/mine/diagnostics/fix", { as: bob, body: { fixAction: "clear_session_lock" } });
  assert.equal(exists("servers/victim/session.lock"), true, "alice's lock was deleted");
  assert.equal(res.status, 400);
});

test("before a start, only the locks of the server's own worlds are cleared", { skip }, async () => {
  const power = (action: string) => panel.request("POST", `/api/servers/mine/${action}`, { as: bob });
  write("servers.json", [localServer("mine", { type: "PAPER", version: "1.21.4", runtimeType: "docker" })]);
  write("servers/mine/server.jar", "so nothing is downloaded");
  setLevelName("world");
  const world = path.join(SANDBOX, ".data/servers/mine/world");
  fs.rmSync(world, { recursive: true, force: true });
  fs.symlinkSync("../victim", world);
  assert.equal((await power("start")).status, 200);
  assert.equal(exists("servers/victim/session.lock"), true, "alice's lock was deleted");
  await power("stop");
  fs.unlinkSync(world);

  setLevelName("survival");
  for (const folder of ["survival", "survival_nether", "survival_the_end"]) write(`servers/mine/${folder}/session.lock`, "left over");
  assert.equal((await power("start")).status, 200);
  for (const folder of ["survival", "survival_nether", "survival_the_end"]) assert.equal(exists(`servers/mine/${folder}/session.lock`), false, folder);
  await power("stop");
});

test("diagnostics do not measure folders outside the server", async () => {
  setLevelName("../victim");
  const res = await panel.request("GET", "/api/servers/mine/diagnostics", { as: bob });
  assert.equal(res.status, 200);
  assert.equal(res.body.storage.worldsBytes, 0);
});

for (const levelName of ["world", "My World", "worlds/main"]) {
  test(`a world inside the server still exports and resets: ${levelName}`, async () => {
    setLevelName(levelName);
    write(`servers/mine/${levelName}/level.dat`, "bob's world");

    const zip = await panel.request("GET", "/api/servers/mine/world/export", { as: bob });
    assert.equal(zip.status, 200);
    assert.deepEqual(new AdmZip(zip.raw).getEntries().filter((e) => !e.isDirectory).map((e) => e.entryName), [`${path.basename(levelName)}/level.dat`]);

    const reset = await panel.request("POST", "/api/servers/mine/world/reset", { as: bob, body: { dimension: "overworld" } });
    assert.equal(reset.status, 200);
    assert.equal(exists(`servers/mine/${levelName}`), false);
    assert.equal(exists("servers/mine/keep.txt"), true);
  });
}
