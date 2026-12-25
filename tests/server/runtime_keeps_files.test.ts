import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import axios from "axios";
import AdmZip from "adm-zip";
import { SANDBOX, bob, emptyData, exists, localServer, owner, read, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

// No test may download a real server.jar.
axios.defaults.adapter = async () => { throw new Error("network is off in tests"); };

const engine = await startEngine();
const panel = await startPanel();
const oldJar = Buffer.alloc(600 * 1024, "old");
const minecraft = (extra: object = {}) => localServer("s1", { type: "PAPER", version: "1.20.4", ...extra });

beforeEach(() => {
  emptyData();
  write("users.json", [owner, bob]);
  write("servers.json", [localServer("s1")]);
  write("servers/s1/world/level.dat", "irreplaceable");
  write("servers/s1/plugins/config.yml", "hand written");
});
const assertFilesKept = () => {
  assert.equal(exists("servers/s1/world/level.dat"), true, "the world was deleted");
  assert.equal(read("servers/s1/world/level.dat"), "irreplaceable");
  assert.equal(read("servers/s1/plugins/config.yml"), "hand written");
};

test("changing a local server's version keeps its files", async () => {
  const res = await panel.request("PUT", "/api/servers/s1/version", { as: bob, body: { version: "22" } });
  assert.equal(res.status, 200);
  assertFilesKept();
  assert.equal(readJson("servers.json")[0].version, "22");
});

test("the backup made before a version change contains the world", async () => {
  await panel.request("PUT", "/api/servers/s1/version", { as: bob, body: { version: "22" } });
  const dir = path.join(SANDBOX, ".data/backups/s1");
  const [zip] = fs.readdirSync(dir);
  const names = new AdmZip(path.join(dir, zip)).getEntries().map((e) => e.entryName);
  assert.ok(names.includes("world/level.dat"), `backup only holds: ${names.join(", ") || "nothing"}`);
});

test("the backup's name cannot place it outside the backup folder", async () => {
  write("servers.json", [localServer("s1", { version: "/../../../../escaped" })]);
  await panel.request("PUT", "/api/servers/s1/version", { as: bob, body: { version: "22" } });
  assert.deepEqual(fs.readdirSync(SANDBOX).filter((n) => n.startsWith("escaped")), []);
  assert.equal(fs.readdirSync(path.join(SANDBOX, ".data/backups/s1")).length, 1);
});

test("saving a startup command keeps a local server's files", async () => {
  const res = await panel.request("PUT", "/api/servers/s1/version", {
    as: bob, body: { version: "20", type: "NODEJS", startupCommand: "node app.js" },
  });
  assert.equal(res.status, 200);
  assertFilesKept();
  assert.equal(readJson("servers.json")[0].startupCommand, "node app.js");
});

test("moving a local server to Docker keeps its files", { skip: engine.skip }, async () => {
  process.env.PANEL_TYPE = "dev"; // only the developer panel offers this
  try {
    const res = await panel.request("PUT", "/api/servers/s1/migrate-runtime", { as: bob, body: { targetRuntime: "docker" } });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assertFilesKept();
    assert.equal(readJson("servers.json")[0].runtimeType, "docker");
  } finally {
    delete process.env.PANEL_TYPE;
  }
});

test("an old server.jar is not left behind under a new version", async () => {
  write("servers.json", [minecraft()]);
  write("servers/s1/server.jar", oldJar);
  assert.equal((await panel.request("PUT", "/api/servers/s1/version", { as: bob, body: { version: "1.21.4" } })).status, 200);
  assertFilesKept();
  assert.equal(exists("servers/s1/server.jar"), false, "the 1.20.4 jar would start as 1.21.4");
});

test("when the same version is installed again and cannot be downloaded, the server.jar that is there stays", async () => {
  write("servers.json", [minecraft()]);
  write("servers/s1/server.jar", oldJar);
  const body = { version: "1.20.4", type: "paper", startupCommand: "java -jar server.jar" };
  assert.equal((await panel.request("PUT", "/api/servers/s1/version", { as: bob, body })).status, 200);
  assert.equal(exists("servers/s1/server.jar"), true);
});

test("deleting a server still removes its files", async () => {
  const res = await panel.request("DELETE", "/api/servers/s1", { as: owner });
  assert.equal(res.status, 200);
  assert.equal(exists("servers/s1"), false);
});
