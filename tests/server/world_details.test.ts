import test, { before } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { gzipSync } from "node:zlib";
import AdmZip from "adm-zip";
import nbt from "prismarine-nbt";
import { bob, localServer, owner, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();

// The same fields, in the same layout, as the level.dat that Paper 1.21.10 writes.
const levelDat = gzipSync(nbt.writeUncompressed({
  type: "compound",
  name: "",
  value: {
    Data: {
      type: "compound",
      value: {
        LevelName: { type: "string", value: "My World" },
        DataVersion: { type: "int", value: 4556 },
        Version: { type: "compound", value: { Name: { type: "string", value: "1.21.10" } } },
        WorldGenSettings: { type: "compound", value: { seed: { type: "long", value: [-1500061708, -1085824191] } } },
      },
    },
  },
} as any));

before(() => {
  write("users.json", [owner, bob]);
  write("servers.json", [localServer("mine")]);
  write("servers/mine/server.properties", "level-name=world\n");
  write("servers/mine/world/level.dat", levelDat);
  const zip = new AdmZip();
  zip.addFile("MyWorld/level.dat", levelDat);
  zip.addFile("MyWorld/region/r.0.0.mca", Buffer.from("region"));
  write("servers/mine/upload.zip", zip.toBuffer());
});

// Since 26 level.dat holds little more than the name. The seed is in a file of its own, and Paper keeps that in another folder.
for (const [software, folder] of [["plain Minecraft", "data/minecraft"], ["Paper", "dimensions/minecraft/overworld/data/minecraft"]]) {
  test(`the seed of a world of 26 or newer is found (${software})`, async () => {
    const pack = (value: object) => gzipSync(nbt.writeUncompressed({ type: "compound", name: "", value } as any));
    write("servers.json", [localServer("mine"), localServer("new")]);
    write("servers/new/world/level.dat", pack({ Data: { type: "compound", value: { LevelName: { type: "string", value: "world" }, DataVersion: { type: "int", value: 4900 } } } }));
    write(`servers/new/world/${folder}/world_gen_settings.dat`, pack({
      DataVersion: { type: "int", value: 4900 },
      data: { type: "compound", value: { seed: { type: "long", value: [-638690379, -1550498552] }, bonus_chest: { type: "byte", value: 0 } } },
    }));
    const { body } = await panel.request("GET", "/api/servers/new/world/info", { as: bob });
    assert.equal(body.seed, "-2743154287330376440");
    write("servers.json", [localServer("mine")]);
    fs.rmSync(".data/servers/new", { recursive: true });
  });
}

test("world info shows the version, name and seed", async () => {
  const { status, body } = await panel.request("GET", "/api/servers/mine/world/info", { as: bob });
  assert.equal(status, 200);
  assert.deepEqual(
    { version: body.worldVersion, name: body.worldName, seed: body.seed },
    { version: "1.21.10", name: "My World", seed: "-6442715974632758463" }
  );
});
