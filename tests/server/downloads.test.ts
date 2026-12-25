// The panel fetches server software and add-ons from other machines. The connection can break off at any moment.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { Readable } from "node:stream";
import axios from "axios";
import { SANDBOX, exists, loadPanelModule, read, write } from "../helpers/panel.ts";

const { downloadJar } = await loadPanelModule("src/server/game/jarDownloader.ts");
const { getVersions } = await loadPanelModule("src/server/game/versions.ts");
const { fetchInto } = await loadPanelModule("src/server/game/addons/download.ts");
const { saveDownload } = await loadPanelModule("src/server/files/download.ts");
const folder = path.join(SANDBOX, ".data/servers/one");
const inFolder = () => fs.readdirSync(folder).sort();

/** What comes over a connection: some of the file and then, for one that breaks off, nothing more. */
const arrives = (size: number, breaksOff: boolean) => {
  let sent = false;
  return new Readable({
    read() {
      if (!sent) {
        sent = true;
        this.push(Buffer.alloc(size, "PK\x03\x04"));
      } else if (breaksOff) this.destroy(Object.assign(new Error("aborted"), { code: "ECONNRESET" }));
      else this.push(null);
    },
  });
};
const answerWith = (stream: () => Readable) => {
  axios.defaults.adapter = async (config) => {
    if (config.responseType !== "stream") throw new Error("not there");
    return { data: stream(), status: 200, statusText: "OK", headers: {}, config } as any;
  };
};

test.beforeEach(() => {
  fs.rmSync(folder, { recursive: true, force: true });
  write("servers/one/server.properties", "motd=hello");
});

test("software whose download breaks off is not there, instead of half of it or a wait without an end", { timeout: 20_000 }, async () => {
  answerWith(() => arrives(600 * 1024, true));
  await assert.rejects(downloadJar("purpur", "1.21.4", path.join(folder, "server.jar")), /Purpur 1\.21\.4 could not be downloaded/);
  assert.deepEqual(inFolder(), ["server.properties"]);
});

test("an add-on whose download breaks off leaves the one alone that is there", { timeout: 20_000 }, async () => {
  write("servers/one/plugins/map.jar", "the old one");
  answerWith(() => arrives(600 * 1024, true));
  await assert.rejects(fetchInto(folder, path.join(folder, "plugins"), "https://cdn.modrinth.com/map.jar", "map.jar", ".jar"));
  assert.equal(read("servers/one/plugins/map.jar"), "the old one");
  assert.deepEqual(fs.readdirSync(path.join(SANDBOX, ".data/temp")), []);
});

test("what was left of a download when the panel was stopped goes with the next one", async () => {
  write("servers/one/server.jar.tmp.1798158615228", "half of it");
  answerWith(() => arrives(600 * 1024, false));
  await downloadJar("purpur", "1.21.4", path.join(folder, "server.jar"));
  assert.deepEqual(inFolder(), ["server.jar", "server.properties"]);
});

test("a download from which nothing comes any more is given up", { timeout: 20_000 }, async () => {
  const silent = new Readable({ read() {} });
  silent.push("the beginning");
  await assert.rejects(saveDownload(silent, path.join(folder, "silent.jar"), { patience: 100 }), /broke off/);
  assert.ok(!exists("servers/one/silent.jar"));
});

/** What the makers of Paper have. The newest Paper is still being tried out: they call its builds a beta. */
const HAVE = {
  paper: { "26.4": ["26.4.1", "26.4", "26.4-rc-2"], "26.3": ["26.3", "26.3-rc-3"], "26.1": ["26.1.2"], "1.21": ["1.21.11", "1.21.11-pre5", "1.21.4"] },
  folia: { "26.3": ["26.3"], "26.1": ["26.1.2"], "1.21": ["1.21.11", "1.21.8"] },
  velocity: { "4.0.0": ["4.4.2-SNAPSHOT", "4.4.1", "4.4.0"], "3.0.0": ["3.5.1", "3.3.0-SNAPSHOT"] },
  waterfall: { "1.20": ["1.21", "1.20"] },
} as Record<string, object>;

/** The makers' lists and files, as far as they are there. Each file says where it came from. */
const makers = (there: RegExp) => {
  const builds = (url: string) => ({ id: 7, channel: /paper\/versions\/26\.4/.test(url) ? "BETA" : "STABLE", downloads: { "server:default": { url: `https://fill-data.papermc.io/${/projects\/(\w+)/.exec(url)![1]}-${/versions\/([^/]+)/.exec(url)![1]}.jar` } } });
  axios.defaults.adapter = async (config) => {
    const url = String(config.url);
    const answer = (data: unknown) => ({ data, status: 200, statusText: "OK", headers: {}, config }) as any;
    if (!there.test(url)) throw new Error("not there");
    if (config.responseType === "stream") return answer(Readable.from([Buffer.from(/api\.|\/v2\/projects/.test(url) && !/purpur/.test(url) ? "<html>" : `PK\x03\x04 ${url}`)]));
    if (/fill\.papermc\.io\/v3\/projects\/\w+$/.test(url)) return answer({ versions: HAVE[url.split("/").pop()!] });
    if (/fill\.papermc\.io\/v3\/.*\/builds\/latest$/.test(url)) return answer(builds(url));
    if (/loader\/[\d.]+$/.test(url)) return answer([{ loader: { version: "0.20.1" } }]);
    if (url.endsWith("version_manifest_v2.json")) return answer({ versions: [{ id: "1.21.4", url: "https://piston-meta.mojang.com/1.21.4.json" }] });
    if (url.endsWith("1.21.4.json")) return answer({ downloads: { server: { url: "https://piston-data.mojang.com/server.jar" } } });
    throw new Error("not there");
  };
};
const got = async (type: string, version: string) => {
  fs.rmSync(path.join(folder, "server.jar"), { force: true });
  await downloadJar(type, version, path.join(folder, "server.jar"));
  return read("servers/one/server.jar").replace("PK\x03\x04 ", "");
};

test("a server gets the software that was chosen, from where it is made", async () => {
  makers(/./);
  assert.equal(await got("PAPER", "1.21.4"), "https://fill-data.papermc.io/paper-1.21.4.jar");
  assert.equal(await got("PAPER", "26.1"), "https://fill-data.papermc.io/paper-26.1.2.jar");
  assert.equal(await got("PAPER", "latest"), "https://fill-data.papermc.io/paper-26.3.jar", "the newest that is finished");
  assert.equal(await got("PAPER", "26.4.1"), "https://fill-data.papermc.io/paper-26.4.1.jar", "who chooses the newer one gets it");
  assert.equal(await got("FOLIA", "1.21.4"), "https://fill-data.papermc.io/folia-1.21.4.jar");
  assert.equal(await got("VELOCITY", "3.3.0-SNAPSHOT"), "https://fill-data.papermc.io/velocity-3.3.0-SNAPSHOT.jar");
  assert.equal(await got("VELOCITY", "latest"), "https://fill-data.papermc.io/velocity-4.4.1.jar", "the newest finished one");
  assert.equal(await got("FABRIC", "1.21.4"), "https://meta.fabricmc.net/v2/versions/loader/1.21.4/0.20.1/1.0.1/server/jar", "its starter is a small file");
  assert.equal(await got("VANILLA", "1.21.4"), "https://piston-data.mojang.com/server.jar");
  assert.match(await got("PURPUR", "1.21.4"), /purpurmc\.org.*1\.21\.4/);
  assert.match(await got("SPIGOT", "1.21.4"), /spigot-1\.21\.4\.jar$/);
  assert.match(await got("BUNGEECORD", "latest"), /BungeeCord\.jar$/);
  assert.equal(await got("WATERFALL", "latest"), "https://fill-data.papermc.io/waterfall-1.21.jar");
});

test("the versions of Paper and Folia on offer are those that their makers have, the newest finished one first", async (t) => {
  let time = 1000;
  t.mock.method(performance, "now", () => time);
  const inOrder = ["26.3", "26.4.1", "26.4", "26.1.2", "1.21.11", "1.21.4"];
  makers(/projects\/\w+$/); // which of them are finished is not to be had
  assert.deepEqual(await getVersions("PAPER"), ["26.4.1", "26.4", "26.3", "26.1.2", "1.21.11", "1.21.4"]);
  makers(/^(?!.*(26\.4\/|1\.21\.11))/); // two versions are in the list, but have no builds
  assert.deepEqual(await getVersions("PAPER"), inOrder);

  makers(/nothing/);
  assert.deepEqual(await getVersions("PAPER"), inOrder, "they are not asked again for every page that is opened");
  time += 11 * 60_000;
  assert.deepEqual(await getVersions("PAPER"), inOrder, "what they said last still counts while they cannot be reached");
  makers(/./);
  assert.deepEqual(await getVersions("FOLIA"), ["26.3", "26.1.2", "1.21.11", "1.21.8"]);
});

test("the newest finished version is found although another one in the list has no builds", async () => {
  makers(/^(?!.*3\.5\.1)/);
  assert.equal(await got("VELOCITY", "latest"), "https://fill-data.papermc.io/velocity-4.4.1.jar");
});

test("whoever opens the menu does not wait for a maker's website that hardly answers", { timeout: 30_000 }, async (t) => {
  const dripping = http.createServer((_, res) => {
    const drops = setInterval(() => res.write(" "), 200);
    res.on("close", () => clearInterval(drops));
  });
  t.after(() => { dripping.closeAllConnections(); dripping.close(); });
  await new Promise<void>((ready) => dripping.listen(0, "127.0.0.1", ready));
  const real = axios.getAdapter("http");
  axios.defaults.adapter = (config) => real({ ...config, url: `http://127.0.0.1:${(dripping.address() as any).port}/` });
  const begun = Date.now();
  assert.equal((await getVersions("PURPUR"))[0], "26.3", "the list the panel comes with");
  assert.ok(Date.now() - begun < 7000, `it took ${Date.now() - begun} ms`);
});

test("when it is not to be had, no other software is put in its place", async () => {
  makers(/purpurmc|md-5/);
  for (const [type, version] of [["PAPER", "1.21.4"], ["FOLIA", "1.21.4"], ["VELOCITY", "latest"], ["VELOCITY", "3.3.0-SNAPSHOT"], ["FABRIC", "1.21.4"], ["VANILLA", "1.21.4"], ["SPIGOT", "1.21.4"]]) {
    await assert.rejects(got(type, version), /could not be downloaded/, `${type} ${version}`);
    assert.deepEqual(inFolder(), ["server.properties"]);
  }
});

test("what has to be installed first is not run as something else: it needs its container", async () => {
  makers(/./);
  for (const type of ["FORGE", "NEOFORGE", "QUILT"]) await assert.rejects(got(type, "1.21.4"), /only runs in a Docker container/, type);
  assert.deepEqual(inFolder(), ["server.properties"]);
});
