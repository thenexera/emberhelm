// "Docker does not answer" is not the same as "this server is stopped": work on the files of a server that may be running waits.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import AdmZip from "adm-zip";
import { bob, exists, owner, read, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { skip } = engine;
process.env.PANEL_TYPE = "dev"; // only the developer panel offers to run a server in another way
const panel = await startPanel();
const w = (file: string) => `servers/w/${file}`;
const ask = (method: string, route: string, body?: object) => panel.request(method, `/api/servers/w${route}`, { as: owner, body });
const zip = new AdmZip();
zip.addFile("Mine/level.dat", Buffer.from("new"));
zip.addFile("Mine/region/r.0.0.mca", Buffer.from("new"));

beforeEach(() => {
  engine.before = undefined;
  engine.containers.clear();
  engine.containers.set("c1", { id: "c1", made: { name: "emberhelm-server-w", Image: "itzg/minecraft-server:java21", Env: [], Labels: {} }, running: true });
  fs.rmSync(".data/servers/w", { recursive: true, force: true });
  fs.rmSync(".data/backups/w", { recursive: true, force: true });
  write("users.json", [owner, bob]);
  write("servers.json", [{ id: "w", name: "w", owner: bob.id, type: "PAPER", version: "1.21.11", ram: 1, port: 25565, runtimeType: "docker", containerId: "c1", status: "online" }]);
  write(w("server.properties"), "level-name=world\n");
  write(w("world/level.dat"), "what was there");
  write(w("world_nether/DIM-1/region/r.0.0.mca"), "nether");
  write(w("up.zip"), zip.toBuffer());
  write("backups/w/old.zip", zip.toBuffer());
});

const WORK: Record<string, () => Promise<any>> = {
  "resetting a dimension": () => ask("POST", "/world/reset", { dimension: "nether" }),
  "importing a world": () => ask("POST", "/world/import", { zipPath: "/up.zip" }),
  "putting back a backup": () => ask("POST", "/backups/old.zip/restore"),
  "another Java": () => ask("PUT", "/version", { version: "1.21.11", javaVersion: "17" }),
  "another version": () => ask("PUT", "/version", { version: "1.21.4" }),
  "a modpack": () => ask("POST", "/modpacks/install", { projectId: "pack" }),
  "running it without Docker": () => ask("PUT", "/migrate-runtime", { targetRuntime: "local" }),
};
for (const [name, work] of Object.entries(WORK)) {
  test(`${name} is refused while Docker does not say whether the server runs`, { skip }, async () => {
    engine.before = (call) => (/^GET \/containers\/[^/]+\/json$/.test(call) ? { status: 500, message: "the engine is starting" } : undefined);
    const { status, body } = await work();
    assert.equal(status, 500, JSON.stringify(body));
    assert.match(body.error, /^Docker does not answer/);
    assert.equal(read(w("world/level.dat")), "what was there");
    assert.equal(exists(w("world_nether/DIM-1/region/r.0.0.mca")), true);
    assert.equal(readJson("servers.json")[0].runtimeType, "docker");
    assert.equal(readJson("servers.json")[0].javaVersion, undefined);
  });
}

test("a server whose container is gone is not running", { skip }, async () => {
  engine.containers.clear();
  assert.equal((await WORK["resetting a dimension"]()).status, 200);
  assert.equal(exists(w("world_nether")), false);
});

test("a server that runs is still told so", { skip }, async () => {
  const { status, body } = await WORK["resetting a dimension"]();
  assert.equal(status, 400);
  assert.match(body.error, /Stop the server/);
});

test("a server is not deleted while its container cannot be removed", { skip }, async () => {
  engine.before = (call) => (call.startsWith("DELETE /containers/") ? { status: 500, message: "the engine is starting" } : undefined);
  const { status, body } = await ask("DELETE", "");
  assert.equal(status, 500, JSON.stringify(body));
  assert.match(body.error, /^The server was not deleted/);
  assert.equal(readJson("servers.json").length, 1, "nobody could stop the container that still runs");
  assert.equal(read(w("world/level.dat")), "what was there");

  engine.before = undefined;
  engine.containers.clear(); // somebody removed it by hand
  assert.equal((await ask("DELETE", "")).status, 200);
  assert.deepEqual([readJson("servers.json"), exists(w("world"))], [[], false]);
});

test("a server can be deleted on a machine from which Docker was removed", { skip }, async (t) => {
  const socket = process.env.DOCKER_SOCKET_PATH;
  t.after(() => { process.env.DOCKER_SOCKET_PATH = socket; });
  process.env.DOCKER_SOCKET_PATH = "/nowhere/docker.sock";
  const { status, body } = await ask("DELETE", "");
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(readJson("servers.json"), []);
});
