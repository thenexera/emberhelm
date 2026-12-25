// Where a world's dimensions are on the disk depends on the software and its version.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsExtra from "fs-extra";
import AdmZip from "adm-zip";
import { bob, exists, localServer, owner, read, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();
const ask = (method: string, route: string, body?: object) => panel.request(method, `/api/servers/w/world/${route}`, { as: bob, body });
const world = (file: string) => `servers/w/${file}`;

const LAYOUTS = {
  "Paper before 26": { nether: "world_nether/DIM-1", end: "world_the_end/DIM1", overworld: "world" },
  "Fabric, Forge and Vanilla before 26": { nether: "world/DIM-1", end: "world/DIM1", overworld: "world" },
  "26 and newer": { nether: "world/dimensions/minecraft/the_nether", end: "world/dimensions/minecraft/the_end", overworld: "world/dimensions/minecraft/overworld" },
};

beforeEach(() => {
  fs.rmSync(".data/servers/w", { recursive: true, force: true });
  fs.rmSync(".data/backups/w", { recursive: true, force: true });
  write("users.json", [owner, bob]);
  write("servers.json", [localServer("w")]);
  write(world("server.properties"), "level-name=world\n");
  write(world("world/level.dat"), "level");
});

for (const [software, folders] of Object.entries(LAYOUTS)) {
  test(`a reset removes the Nether, and only it (${software})`, async () => {
    for (const dimension of Object.values(folders)) write(world(`${dimension}/region/r.0.0.mca`), "123456789");

    const { dimensions } = (await ask("GET", "info")).body;
    assert.deepEqual([dimensions.nether.exists, dimensions.nether.sizeBytes], [true, 9]);
    assert.deepEqual([dimensions.end.exists, dimensions.end.sizeBytes], [true, 9]);

    assert.equal((await ask("POST", "reset", { dimension: "nether" })).status, 200);
    assert.equal(exists(world(folders.nether)), false, "the Nether is still there");
    assert.equal((await ask("GET", "info")).body.dimensions.nether.exists, false);
    for (const other of [folders.overworld, folders.end]) assert.equal(exists(world(`${other}/region/r.0.0.mca`)), true, `${other} is gone too`);

    assert.equal((await ask("POST", "reset", { dimension: "end" })).status, 200);
    assert.equal(exists(world(folders.end)), false, "The End is still there");
    assert.equal(exists(world("world/level.dat")), true);
  });
}

test("a server whose saved status is out of date can still have its world reset", async () => {
  write("servers.json", [localServer("w", { status: "online" })]); // it crashed a moment ago
  assert.equal((await ask("POST", "reset", { dimension: "overworld" })).status, 200);
  assert.equal(exists(world("world")), false);
});

const upload = (files: string[], targetFolderName?: string) => {
  const zip = new AdmZip();
  for (const file of files) zip.addFile(file, Buffer.from(file));
  write(world("up.zip"), zip.toBuffer());
  return ask("POST", "import", { zipPath: "/up.zip", targetFolderName });
};

test("a world of 26 or newer is imported whole", async () => {
  const { status, body } = await upload(["Mine/level.dat", "Mine/data/minecraft/scoreboard.dat", "Mine/players/data/a.dat",
    ...["overworld", "the_nether", "the_end"].flatMap((d) => ["region/r.0.0.mca", "entities/r.0.0.mca", "poi/r.0.0.mca", "data/raids.dat"].map((f) => `Mine/dimensions/minecraft/${d}/${f}`))]);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(read(world("world/level.dat")), "Mine/level.dat");
  assert.equal(exists(world("world/dimensions/minecraft/the_nether/region/r.0.0.mca")), true);
  assert.equal(exists(world("world/players/data/a.dat")), true);
});

test("a Paper world brings its Nether and End along, and nothing of the old ones is left", async () => {
  write(world("world_nether/DIM-1/region/old.mca"), "old");
  write(world("world_the_end/DIM1/region/old.mca"), "old");
  const { status, body } = await upload(["survival/level.dat", "survival/region/r.0.0.mca", "survival_nether/level.dat", "survival_nether/DIM-1/region/r.0.0.mca"]);
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(read(world("world/level.dat")), "survival/level.dat");
  assert.equal(exists(world("world_nether/DIM-1/region/r.0.0.mca")), true, "the Nether of the upload was thrown away");
  assert.equal(exists(world("world_nether/DIM-1/region/old.mca")), false);
  assert.equal(exists(world("world_the_end")), false, "The End of the old world does not belong to the new one");
  assert.deepEqual(fs.readdirSync(".data/servers/w").filter((f) => f.startsWith("temp_")), []);
});

for (const [software, folders] of Object.entries(LAYOUTS)) {
  test(`the panel's own download of a world can be imported again with all that is in it (${software})`, async () => {
    for (const dimension of Object.values(folders)) write(world(`${dimension}/region/r.0.0.mca`), dimension);
    const download = await panel.request("GET", "/api/servers/w/world/export", { as: bob });
    assert.equal(download.status, 200);
    fs.rmSync(".data/servers/w", { recursive: true });
    write(world("server.properties"), "level-name=world\n");
    for (const dimension of Object.values(folders)) write(world(`${dimension}/region/r.0.0.mca`), "played on since");

    write(world("up.zip"), download.raw);
    const { status, body } = await ask("POST", "import", { zipPath: "/up.zip" });
    assert.equal(status, 200, JSON.stringify(body));
    for (const dimension of Object.values(folders)) assert.equal(read(world(`${dimension}/region/r.0.0.mca`)), dimension);
    assert.equal(read(world("world/level.dat")), "level");
  });
}

test("the copy from before an import holds everything but the archive with the new world", async () => {
  for (const folder of ["", "worlds/"]) {
    fs.rmSync(".data/backups/w", { recursive: true, force: true });
    write(world(`${folder}notes.txt`), "which is which");
    const zip = new AdmZip();
    zip.addFile("Mine/level.dat", Buffer.from("the new one"));
    write(world(`${folder}up.zip`), zip.toBuffer());
    const { status, body } = await ask("POST", "import", { zipPath: `/${folder}up.zip` });
    assert.equal(status, 200, JSON.stringify(body));
    const copy = new AdmZip(`.data/backups/w/${fs.readdirSync(".data/backups/w")[0]}`).getEntries().map((entry) => entry.entryName);
    for (const kept of ["server.properties", "world/level.dat", `${folder}notes.txt`]) assert.ok(copy.includes(kept), `${kept} is missing`);
    assert.ok(!copy.includes(`${folder}up.zip`), `${folder}up.zip is in there: a world of 5 GB would take that room a second time`);
  }
});

test("a download that cannot be finished leaves nothing behind", async () => {
  write(world("world_nether/DIM-1/region/r.0.0.mca"), "nether");
  const fsPromises = (await import("node:fs/promises")).default;
  const { mock } = await import("node:test");
  mock.method(fsPromises, "statfs", async () => ({ bsize: 4096, blocks: 1_000_000, bavail: 10 }));
  const { status } = await ask("GET", "export");
  mock.restoreAll();
  assert.equal(status, 500);
  assert.deepEqual(fs.readdirSync(".data/temp").filter((name) => name.startsWith("world_")), []);
});

test("without a backup of the old world it is not replaced", async () => {
  write("backups/w", "a file where the folder of backups should be");
  const { status } = await upload(["Mine/level.dat", "Mine/region/r.0.0.mca"]);
  assert.equal(status, 500);
  assert.equal(read(world("world/level.dat")), "level");
  assert.deepEqual(fs.readdirSync(".data/servers/w").filter((f) => f.startsWith("temp_")), []);
});

test("when the new world cannot be put in its place, the old one stays", async (t) => {
  write(world("world_nether/DIM-1/region/old.mca"), "old nether");
  const move = fsExtra.move;
  for (const fails of ["Mine", "Mine_nether"]) {
    t.mock.method(fsExtra, "move", async (from: string, to: string, ...more: any[]) => {
      if (!from.endsWith(fails) || !/servers[\\/]w[\\/]world/.test(to)) return move(from, to, ...more);
      fs.mkdirSync(to, { recursive: true });
      fs.writeFileSync(`${to}/level.dat`, "half of the new one");
      throw Object.assign(new Error("ENOSPC: no space left on device"), { code: "ENOSPC" });
    });
    const { status, body } = await upload(["Mine/level.dat", "Mine/region/r.0.0.mca", "Mine_nether/DIM-1/region/new.mca"]);
    assert.equal(status, 500);
    assert.match(body.error, /old world is still in its place/);
    assert.equal(read(world("world/level.dat")), "level", `${fails}: the old world is gone`);
    assert.equal(exists(world("world/region/r.0.0.mca")), false, "and nothing of the new one is mixed into it");
    assert.equal(read(world("world_nether/DIM-1/region/old.mca")), "old nether");
    assert.equal(exists(world("world_nether/level.dat")), false);
    t.mock.restoreAll();
  }
  assert.deepEqual(fs.readdirSync(".data/servers/w").filter((name) => /^world/.test(name)).sort(), ["world", "world_nether"]);
});

test("a world can not take the place of the whole server", async () => {
  assert.equal((await upload(["Mine/level.dat"], ".")).status, 400);
  assert.equal(exists(world("server.properties")), true);
});
