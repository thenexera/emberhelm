// Another version of the game, chosen in the settings or brought by a modpack: a backup first, and when it fails nothing has changed.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import { gzipSync } from "node:zlib";
import AdmZip from "adm-zip";
import axios from "axios";
import nbt from "prismarine-nbt";
import { SANDBOX, bob, loadPanelModule, owner, read, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { containers, skip } = engine;
const panel = await startPanel();
const { holding } = await loadPanelModule("src/server/game/serverLock.ts");

const dataPath = (relative: string) => path.join(SANDBOX, ".data", relative);
const record = () => readJson("servers.json")[0];
const ask = (method: string, route: string, body?: object) => panel.request(method, `/api/servers/s/${route}`, { as: owner, body });
const change = (version: string, extra: object = {}) => ask("PUT", "version", { version, ...extra });
const installPack = () => ask("POST", "modpacks/install", { projectId: "pack" });
const files = (folder = "") => fs.readdirSync(dataPath(`servers/s/${folder}`)).sort();
const backups = () => (fs.existsSync(dataPath("backups/s")) ? fs.readdirSync(dataPath("backups/s")) : []);
const level = (version: string) => gzipSync(nbt.writeUncompressed({ type: "compound", name: "", value: { Data: { type: "compound", value: {
  Version: { type: "compound", value: { Name: { type: "string", value: version } } } } } } } as any));
const server = (version: string, extra: object = {}) =>
  write("servers.json", [{ id: "s", name: "s", owner: bob.id, type: "PAPER", version, ram: 2, cpu: 100, disk: 10, port: 25565, runtimeType: "docker", containerId: "old", status: "offline", ...extra }]);

/** The catalogue has one modpack, for Fabric 1.21.1. */
const pack = new AdmZip();
const madeFor = (loader: object) => Buffer.from(JSON.stringify({ dependencies: { minecraft: "1.21.1", ...loader }, files: [] }));
pack.addFile("modrinth.index.json", madeFor({ "fabric-loader": "0.16.0" }));
pack.addFile("overrides/server.properties", Buffer.from("motd=The pack's own\nallow-flight=true\n"));
pack.addFile("overrides/config/pack.toml", Buffer.from("speed = 2\n".repeat(20)));
/** How many notes the server has whenever something else is to be downloaded. */
let notesAtDownload: number[] = [];
axios.defaults.adapter = async (config) => {
  const url = String(config.url);
  if (!url.includes("modrinth")) notesAtDownload.push(record().notes?.length ?? 0);
  const answer = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config });
  if (url.startsWith("https://cdn.modrinth.com/")) return answer(Readable.from([pack.toBuffer()]));
  if (url.endsWith("/project/pack/version")) return answer([{ id: "v1", project_id: "pack", version_number: "1.0", name: "1.0", game_versions: ["1.21.1"], loaders: ["fabric"], version_type: "release",
    date_published: "2026-12-01T00:00:00Z", downloads: 1, dependencies: [], files: [{ url: "https://cdn.modrinth.com/pack.mrpack", filename: "pack.mrpack", primary: true, size: 100, hashes: {} }] }]);
  throw new Error(`not to be had: ${url}`);
};

beforeEach(() => {
  containers.clear();
  containers.set("old", { id: "old", running: false, made: { name: "emberhelm-server-s", Image: "sha256:itzg/minecraft-server:java25", Env: ["TYPE=PAPER", "VERSION=26.3"] } });
  engine.before = undefined;
  notesAtDownload = [];
  engine.images = ["itzg/minecraft-server:java25", "itzg/minecraft-server:java21"];
  for (const folder of ["servers/s", "servers/other", "backups"]) fs.rmSync(dataPath(folder), { recursive: true, force: true });
  write("users.json", [owner, bob]);
  server("26.3");
  write("servers/s/server.properties", "motd=Mine\nlevel-name=survival\n");
  write("servers/s/spigot.yml", "mine: true\n");
  write("servers/s/config/pack.toml", "mine");
  write("servers/s/survival/level.dat", level("26.3"));
  write("servers/s/survival/region/r.0.0.mca", "built for months");
});

/** Both ways to another version, one after the other. */
const both = async (check: (answer: any, what: string) => void) => {
  check(await change("1.21.4"), "version");
  check(await installPack(), "modpack");
};
const asBefore = (answer: any, what: string) => {
  assert.equal(answer.status, 500, what);
  assert.deepEqual([record().version, record().type, record().containerId], ["26.3", "PAPER", "old"], what);
  assert.equal(read("servers/s/survival/region/r.0.0.mca"), "built for months", what);
  assert.deepEqual([read("servers/s/spigot.yml"), read("servers/s/config/pack.toml")], ["mine: true\n", "mine"], what);
  assert.match(read("servers/s/server.properties"), /^motd=Mine$/m, what);
};

test("without the backup that is promised, nothing is changed", { skip }, async () => {
  write("backups", "a file in the way");
  await both((answer, what) => {
    asBefore(answer, what);
    assert.match(answer.body.error, /Nothing was changed.*backup/, what);
    assert.equal(containers.has("old"), true, what);
  });
});

test("a version that cannot be had leaves everything as it was", { skip }, async () => {
  engine.images = ["itzg/minecraft-server:java25"];
  await both((answer, what) => {
    asBefore(answer, what);
    assert.match(answer.body.error, /no image called itzg\/minecraft-server:java21/, what);
    assert.equal(containers.has("old"), true, what);
  });
});

test("so does a change that fails halfway", { skip }, async () => {
  for (const attempt of [() => change("1.21.4"), installPack]) {
    const saved = read("servers.json");
    engine.before = (call) => {
      if (call === "POST /containers/create") write("servers.json", "no list any more"); // so the new version cannot be saved
    };
    const answer = await attempt();
    write("servers.json", saved);
    asBefore(answer, String(attempt));
  }
});

test("a step down from 26 puts the world aside, whatever it is called", { skip }, async () => {
  assert.equal((await change("1.21.4")).status, 200);
  const [aside] = files().filter((name) => name.startsWith("world_archive_26.3_"));
  assert.equal(read(`servers/s/${aside}/region/r.0.0.mca`), "built for months");
  assert.equal(files().includes("survival"), false);
  assert.match(backups().join(), /^pre-version-26\.3-\d+\.zip$/);
  assert.match(record().notes[0].detail, new RegExp(aside));
});

test("it says so before it downloads the program, because the panel may be stopped meanwhile", { skip }, async () => {
  server("26.3", { runtimeType: "local", containerId: "local-s" });
  assert.equal((await change("1.21.4")).status, 200);
  assert.ok(notesAtDownload.length > 0);
  assert.equal(notesAtDownload.at(-1), 1);
});

test("a world that the new version can open stays", { skip }, async () => {
  assert.equal((await change("27.1")).status, 200);
  assert.equal(files().includes("survival"), true, "saved by an older version");

  write("servers/s/survival/level.dat", level("1.21.4"));
  assert.equal((await change("1.21.4")).status, 200);
  assert.equal(files().includes("survival"), true, "a world from before 26 that was restored");
});

test("folders of an app are its own", { skip }, async () => {
  engine.images = ["node:20-alpine", "node:22-alpine"];
  server("20", { type: "NODEJS" });
  for (const folder of ["cache", "libraries", "patches"]) write(`servers/s/${folder}/mine.txt`, "mine");
  assert.equal((await change("22")).status, 200);
  for (const folder of ["cache", "libraries", "patches"]) assert.equal(read(`servers/s/${folder}/mine.txt`), "mine");
});

test("a link to another server's files is not followed", { skip }, async () => {
  write("servers/other/world/data/random_sequences.dat", "theirs");
  write("servers/other/config/paper-global.yml", "theirs");
  for (const [link, to] of [["world", "world"], ["config", "config"]]) {
    fs.rmSync(dataPath(`servers/s/${link}`), { recursive: true, force: true });
    fs.symlinkSync(dataPath(`servers/other/${to}`), dataPath(`servers/s/${link}`));
  }
  write("servers/s/server.properties", "level-name=world\n");
  await change("26.2");
  assert.equal(read("servers/other/world/data/random_sequences.dat"), "theirs");
  assert.equal(read("servers/other/config/paper-global.yml"), "theirs");
});

test("a server without a container does not become what only a container can install", { skip }, async (t) => {
  server("26.3", { runtimeType: "local", containerId: "local-s" });
  const before = [record(), files()];
  const refused = await change("1.21.1", { type: "NEOFORGE" });
  assert.equal(refused.status, 400, JSON.stringify(refused.body));
  assert.match(refused.body.error, /^NeoForge only runs in a Docker container\./);
  assert.deepEqual([[record(), files()], backups()], [before, []]);

  pack.updateFile("modrinth.index.json", madeFor({ forge: "52.0.0" }));
  t.after(() => pack.updateFile("modrinth.index.json", madeFor({ "fabric-loader": "0.16.0" })));
  assert.match((await installPack()).body.error, /^Forge only runs in a Docker container\./);
  assert.deepEqual([record(), files()], before);
  assert.equal(read("servers/s/config/pack.toml"), "mine", "the pack's files are taken out again");

  server("1.21.1", { type: "FORGE" });
  process.env.PANEL_TYPE = "dev"; // only the developer panel offers this
  t.after(() => { delete process.env.PANEL_TYPE; });
  const { status, body } = await ask("PUT", "migrate-runtime", { targetRuntime: "local" });
  assert.deepEqual([status, body.error, record().runtimeType], [400, "Forge only runs in a Docker container.", "docker"]);
});

test("a modpack changes the version like the settings do", { skip }, async () => {
  await holding("s", async () => assert.equal((await installPack()).status, 409, "somebody else is at it"));
  containers.get("old")!.running = true;
  assert.equal((await installPack()).status, 400, "whatever the record says");
  containers.get("old")!.running = false;

  const answer = await installPack();
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  assert.deepEqual([record().type, record().version, record().javaVersion], ["FABRIC", "1.21.1", "21"]);
  assert.ok(containers.get(record().containerId)!.made.Env.includes("VERSION=1.21.1"));
  assert.equal(backups().length, 1);
  assert.match(files().join(" "), /world_archive_26\.3_\d+/);
  assert.match(read("servers/s/config/pack.toml"), /speed = 2/);
  const [aboutWorld, aboutPack] = record().notes.map(({ detail }: any) => detail);
  assert.match(aboutWorld, /world_archive/);
  assert.match(aboutPack, /Paper 26\.3.*backup/i);

  const properties = read("servers/s/server.properties");
  assert.match(properties, /^motd=Mine$/m, "what was set on this server stays");
  assert.match(properties, /^allow-flight=true$/m, "what only the pack says is taken");
});

const restore = (backup: string) => ask("POST", `backups/${backup}/restore`);

test("the backup from before a change of version brings that version back too", { skip }, async () => {
  write("servers/s/server_config_snapshot.json", JSON.stringify({ startupCommand: "something of somebody who may change files" }));
  assert.equal((await change("1.21.4")).status, 200);
  assert.equal(record().javaVersion, "21");
  const { status, body } = await restore(backups()[0]);
  assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual([record().version, record().type, record().javaVersion ?? null, record().startupCommand ?? null], ["26.3", "PAPER", null, null]);
  assert.equal(read("servers/s/survival/region/r.0.0.mca"), "built for months");
  assert.equal(files().includes("server_config_snapshot.json"), false);
  assert.equal((await ask("POST", "start")).status, 200);
  assert.ok(containers.get(record().containerId)!.made.Env.includes("VERSION=26.3"));
});

test("a restored world that this version cannot open is not started without a word", { skip }, async () => {
  const nightly = new AdmZip();
  nightly.addFile("server.properties", Buffer.from("level-name=survival\n"));
  nightly.addFile("survival/level.dat", level("26.3"));
  for (const [version, says] of [["1.21.4", true], ["26.3", false], ["27.1", false]] as const) {
    write("backups/s/nightly.zip", nightly.toBuffer());
    server(version);
    assert.equal((await restore("nightly.zip")).status, 200);
    const words = (record().notes ?? []).map(({ detail }: any) => detail).join();
    assert.equal(/26\.3.*1\.21\.4 cannot open/.test(words), says, `${version}: ${words}`);
  }
});

test("a server behind BungeeCord or Waterfall stays behind it", { skip }, async () => {
  write("servers/s/spigot.yml", "settings:\n  debug: true\n  bungeecord: true # by hand\n");
  assert.equal((await change("26.4")).status, 200);
  assert.equal(read("servers/s/spigot.yml"), "settings:\n  bungeecord: true\n", "without it, every player would be a new one to the server");
  assert.equal((await change("26.4", { type: "VANILLA" })).status, 200);
  assert.ok(!files().includes("spigot.yml"));
});
