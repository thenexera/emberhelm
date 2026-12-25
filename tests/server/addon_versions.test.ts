/** Add-ons are taken for the version a server really runs. The catalogue here is a small stand-in for Modrinth's. */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { Readable } from "node:stream";
import axios from "axios";
import { closestGameVersion, findFitting } from "../../src/shared/modrinth.ts";
import { SANDBOX, bob, emptyData, localServer, owner, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel(); // first: a file whose first tests are over while it still loads would end here
const RELEASES = ["1.21.4", "1.21.11", "26.1", "26.1.1", "26.1.2", "26.2", "26.3", "26.4", "26.4.1"];

test("files are taken for the server's own version, or else for the nearest older release of its line", () => {
  assert.equal(closestGameVersion(RELEASES, "26.1.2"), "26.1.2");
  assert.equal(closestGameVersion(["1.21.4", "26.1", "26.1.1", "26.2"], "26.1.2"), "26.1.1");
  assert.equal(closestGameVersion(["26.1.2", "26.2"], "26.3"), "26.2");
  assert.equal(closestGameVersion(["1.21.9", "1.21.2", "1.21.10"], "1.21.11"), "1.21.10");
});

test("another line, a newer version or a snapshot is never the answer", () => {
  assert.equal(closestGameVersion(["1.21.4", "1.21.11"], "26.1.2"), null);
  assert.equal(closestGameVersion(["26.2", "26.4-rc-1"], "26.1.2"), null);
  assert.equal(closestGameVersion(["26.4-rc-1", "26w14a", "26.3"], "26.4"), "26.3");
  assert.equal(closestGameVersion(["1.20", "1.2"], "1.21.4"), null);
  assert.equal(closestGameVersion([], "1.21.4"), null);
});

let count = 0;
/** One published version, the way Modrinth writes it. The list is newest first. */
const made = (number: string, games: string[], extra: object = {}) => ({
  id: `v-${number}`, project_id: "p", version_number: number, name: number, game_versions: games, loaders: ["paper"], version_type: "release",
  date_published: new Date(Date.UTC(2026, 11, 20) - ++count * 3600_000).toISOString(), downloads: 1, dependencies: [],
  files: [{ url: `https://cdn.modrinth.com/${number}.jar`, filename: `${number}.jar`, primary: true, size: 100, hashes: {} }], ...extra,
});
const read = (v: any) => ({ ...v, gameVersions: v.game_versions, versionType: v.version_type });

test("what a server can load goes by its software too", () => {
  const list = [made("fabric-2", ["26.1.2"], { loaders: ["fabric"] }), made("paper-1", ["26.1.1"]), made("pack-1", ["26.1.2"], { loaders: ["datapack"] })].map(read);
  const names = (type: string, kind: any, version = "26.1.2") => {
    const fit = findFitting(list, type, version, kind);
    return fit && [fit.gameVersion, fit.exact, ...fit.versions.map((v: any) => v.id)];
  };
  assert.deepEqual(names("PAPER", "plugin"), ["26.1.1", false, "v-paper-1"]);
  assert.deepEqual(names("FABRIC", "mod"), ["26.1.2", true, "v-fabric-2"]);
  assert.deepEqual(names("PAPER", "datapack"), ["26.1.2", true, "v-pack-1"], "a mod's file is no datapack");
  assert.equal(names("FORGE", "mod"), null);

  const proxy = [made("via-1", ["1.8"], { loaders: ["velocity"] })].map(read);
  assert.deepEqual(findFitting(proxy, "VELOCITY", "", "plugin")?.versions.length, 1, "a proxy takes players of any version");
});

/* ── Through the panel ─────────────────────────────────────────────────── */

const PROJECTS: Record<string, any[]> = {
  fits: [made("2.1-beta", ["26.1.2"], { version_type: "beta" }), made("2.0", ["26.1.1", "26.1.2"]), made("1.9-old", ["1.21.4"])],
  behind: [made("3.0", ["1.21.4"]), made("2.9", ["26.1", "26.1.1"])],
  gone: [made("1.0", ["1.21.4", "1.21.11"])],
};
PROJECTS.needy = [made("5.0", ["26.1.2"], { dependencies: [{ project_id: "fits", dependency_type: "required" }, { project_id: "gone", dependency_type: "required" }] })];

axios.defaults.adapter = async (config) => {
  const url = String(config.url);
  const answer = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config });
  if (url.startsWith("https://cdn.modrinth.com/")) return answer(Readable.from([Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(200)])]));
  if (url.endsWith("/tag/game_version")) return answer([{ version: "26.5-rc-1", version_type: "snapshot" }, ...[...RELEASES].reverse().map((version) => ({ version, version_type: "release" }))]);
  if (url.endsWith("/search")) return answer({ hits: Object.keys(PROJECTS).map((id) => ({ project_id: id, slug: id, title: id, versions: PROJECTS[id].flatMap((v) => v.game_versions) })) });
  const [, id, versions] = /\/project\/([^/]+)(\/version)?$/.exec(url) ?? [];
  if (versions && PROJECTS[id]) return answer(PROJECTS[id]);
  if (id) return answer({ title: `The ${id} plugin` });
  const [, version] = /\/version\/([^/]+)$/.exec(url) ?? [];
  const found = Object.values(PROJECTS).flat().find((v) => v.id === version);
  if (found) return answer(found);
  throw new Error(`not in the catalogue: ${url}`);
};

const plugins = () => { try { return fs.readdirSync(path.join(SANDBOX, ".data/servers/s1/plugins")).sort(); } catch { return []; } };
const install = (projectId: string, extra: object = {}) =>
  panel.request("POST", "/api/servers/s1/addons/install", { as: bob, body: { kind: "plugin", projectId, title: projectId, ...extra } });
const serve = (extra: object = {}) => write("servers.json", [localServer("s1", { type: "PAPER", version: "26.1.2", ...extra })]);

beforeEach(() => {
  emptyData();
  write("users.json", [owner, bob]);
  serve();
});

test("the catalogue says for which version each project has something", async () => {
  const { body } = await panel.request("GET", "/api/servers/s1/addons/search?kind=plugin&q=x", { as: bob });
  assert.equal(body.gameVersion, "26.1.2");
  assert.deepEqual(Object.fromEntries(body.results.map((hit: any) => [hit.id, hit.madeFor])), { fits: "26.1.2", behind: "26.1.1", gone: null, needy: "26.1.2" });
});

test("a server set to 'latest' is asked what it really runs", async () => {
  const asked = async () => (await panel.request("GET", "/api/servers/s1/addons/search?kind=plugin&q=x", { as: bob })).body.gameVersion;
  serve({ version: "latest", runtimeType: "docker" });
  assert.equal(await asked(), "26.4.1", "never started: it will get the newest release");
  write("servers/s1/logs/latest.log", "[22:47:35] [Server thread/INFO]: Starting minecraft server version 26.3\n[22:47:36] [Server thread/INFO]: Loading properties\n");
  assert.equal(await asked(), "26.3");
  serve({ type: "VELOCITY", version: "latest" });
  assert.equal(await asked(), "", "a proxy has no game version of its own");
});

test("install takes the newest finished file for the server's own version", async () => {
  const { status, body } = await install("fits");
  assert.equal(status, 200, body?.error);
  assert.deepEqual(plugins(), ["2.0.jar"]);
});

test("a file for an older release of the line is offered and not installed by itself", async () => {
  const { status, body } = await install("behind");
  assert.equal(status, 409);
  assert.match(body.error, /26\.1\.2/);
  assert.deepEqual(body.older, { gameVersion: "26.1.1", versionId: "v-2.9", versionNumber: "2.9" });
  assert.deepEqual(plugins(), []);

  assert.equal((await install("behind", { versionId: body.older.versionId })).status, 200);
  assert.deepEqual(plugins(), ["2.9.jar"]);
});

test("nothing is installed when there is only something for another line", async () => {
  const { status, body } = await install("gone");
  assert.equal(status, 409);
  assert.equal(body.older, undefined);
  assert.match(body.error, /26\.1\.2.*26\.x/);
  assert.deepEqual(plugins(), []);
});

test("what an add-on needs follows the same rule, and what is missing is told", async () => {
  const { body } = await install("needy");
  assert.deepEqual(plugins(), ["2.0.jar", "5.0.jar"]);
  assert.deepEqual(body.installedDependencies, ["2.0.jar"]);
  assert.deepEqual(body.missingDependencies, ["The gone plugin"]);
});

test("an update is a newer file for this server, never one for another version or an older one", async () => {
  const updates = async () => (await panel.request("GET", "/api/servers/s1/addons/updates?kind=plugin", { as: bob })).body.updates;
  await install("fits");
  assert.deepEqual(await updates(), [], "a beta is no update for a finished version");
  await install("fits", { versionId: "v-2.1-beta" });
  assert.deepEqual(await updates(), [], "going back is no update");
  await install("fits", { versionId: "v-1.9-old" });
  assert.deepEqual((await updates()).map((u: any) => [u.currentVersion, u.latestVersion, u.madeFor]), [["1.9-old", "2.0", undefined]]);

  write("servers/s1/.emberhelm-addons.json", [{ filename: "2.0.jar", kind: "plugin", source: "modrinth", projectId: "behind", versionId: "x", versionNumber: "2.0", title: "behind" }]);
  assert.deepEqual((await updates()).map((u: any) => [u.latestVersion, u.madeFor]), [["2.9", "26.1.1"]]);
});

test("an update leaves what is switched off switched off, and brings back nothing that was removed", async () => {
  const updates = async () => (await panel.request("GET", "/api/servers/s1/addons/updates?kind=plugin", { as: bob })).body.updates;
  const toggle = (filename: string) => panel.request("POST", "/api/servers/s1/addons/toggle", { as: bob, body: { kind: "plugin", filename } });
  const update = async (list: object[]) => (await panel.request("POST", "/api/servers/s1/addons/update", { as: bob, body: { kind: "plugin", updates: list } })).body;
  const again = async () => {
    fs.rmSync(path.join(SANDBOX, ".data/servers/s1"), { recursive: true, force: true });
    assert.equal((await install("fits", { versionId: "v-1.9-old" })).status, 200);
  };

  await again();
  await toggle("1.9-old.jar");
  await update(await updates());
  assert.deepEqual(plugins(), ["2.0.jar.disabled"], "switched off before the updates were looked for");

  await again();
  const list = await updates();
  await toggle("1.9-old.jar");
  await update(list);
  assert.deepEqual(plugins(), ["2.0.jar.disabled"], "switched off since");

  await again();
  await panel.request("DELETE", "/api/servers/s1/addons/1.9-old.jar?kind=plugin", { as: bob });
  assert.deepEqual((await update(list)).updated, []);
  assert.deepEqual(plugins(), [], "removed since");

  await again();
  assert.deepEqual((await update(list)).updated, ["2.0.jar"]);
  assert.deepEqual(plugins(), ["2.0.jar"]);
});

test("only a file that is installed can be removed or switched, not the folder and nothing around it", async () => {
  await install("fits");
  write("servers/s1/plugins/fits/config.yml", "mine");
  write("servers/s1/server.properties", "motd=hello");
  for (const name of ["./", "../", "fits", "missing.jar"]) {
    assert.equal((await panel.request("DELETE", `/api/servers/s1/addons/${encodeURIComponent(name)}?kind=plugin`, { as: bob })).status, 404, name);
    assert.equal((await panel.request("POST", "/api/servers/s1/addons/toggle", { as: bob, body: { kind: "plugin", filename: name } })).status, 404, name);
  }
  assert.deepEqual(plugins(), ["2.0.jar", "fits"]);
  assert.deepEqual(fs.readdirSync(path.join(SANDBOX, ".data/servers/s1")).sort().filter((name) => !name.startsWith(".")), ["plugins", "server.properties"]);
  assert.equal((await panel.request("DELETE", "/api/servers/s1/addons/2.0.jar?kind=plugin", { as: bob })).status, 200);
  assert.deepEqual(plugins(), ["fits"]);
});
