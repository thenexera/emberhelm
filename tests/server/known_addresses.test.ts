// The panel fetches add-ons itself. It goes only where the catalogue keeps its files, never to an address somebody made up:
// from the machine it runs on, it reaches services that nobody outside can.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { Readable } from "node:stream";
import axios from "axios";
import path from "node:path";
import { SANDBOX, alice, emptyData, exists, listen, loadPanelModule, localServer, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();
const { fetchInto } = await loadPanelModule("src/server/game/addons/download.ts");
const JAR = Buffer.concat([Buffer.from("PK\x03\x04"), Buffer.alloc(200)]);
const asked: string[] = [];
const inside = await listen((req, res) => { asked.push(String(req.url)); res.end(JAR); });
const real = axios.defaults.adapter;
const folder = path.join(SANDBOX, ".data/servers/one");
const fetched = (address: unknown) => fetchInto(folder, path.join(folder, "plugins"), address, "a.jar", ".jar");
const FROM_THE_CATALOGUE = /only fetches add-ons from the catalogue/;

beforeEach(() => {
  axios.defaults.adapter = real;
  asked.length = 0;
  emptyData();
  write("users.json", [alice]);
  write("servers.json", [localServer("one", { type: "PAPER", version: "1.21.4", subUsers: [{ userId: alice.id, permissions: ["plugins"] }] })]);
  write("servers/one/server.properties", "motd=hello");
});

test("an address that somebody sends along is not opened: what counts is what the catalogue says", async () => {
  const opened: string[] = [];
  axios.defaults.adapter = async (config) => {
    opened.push(String(config.url));
    if (config.responseType === "stream") return { data: Readable.from([JAR]), status: 200, statusText: "OK", headers: {}, config } as any;
    const file = { url: "https://cdn.modrinth.com/data/abc/a.jar", filename: "a.jar", primary: true, size: 204 };
    return { data: [{ id: "v1", version_number: "1", version_type: "release", game_versions: ["1.21.4"], loaders: ["paper"], files: [file], dependencies: [], date_published: "2026-01-01" }], status: 200, statusText: "OK", headers: {}, config } as any;
  };
  const wish = { kind: "plugin", projectId: "abc", versionId: "v1", fileUrl: `${inside}/zip`, downloadUrl: `${inside}/zip` };
  const { status, body } = await panel.request("POST", "/api/servers/one/addons/install", { as: alice, body: wish });
  assert.equal(status, 200, JSON.stringify(body));
  assert.ok(exists("servers/one/plugins/a.jar"));
  assert.ok(opened.every((url) => /^https:\/\/(api|cdn)\.modrinth\.com\//.test(url)), opened.join(" "));
  assert.deepEqual(asked, []);
});

test("only known addresses count, and only over a safe connection", async () => {
  const opened: string[] = [];
  axios.defaults.adapter = async (config) => {
    opened.push(String(config.url));
    return { data: Readable.from([JAR]), status: 200, statusText: "OK", headers: {}, config } as any;
  };
  for (const address of [
    `${inside}/zip`, "http://cdn.modrinth.com/a.jar", "https://cdn.modrinth.com.evil.test/a.jar", "https://evil.test/cdn.modrinth.com/a.jar", "https://cdn.modrinth.com@evil.test/a.jar",
    "https://cdn.modrinth.com:8443/a.jar", "https://169.254.169.254/latest/meta-data", "file:///etc/passwd", "https://localhost/a.jar", "not an address", { href: "x" },
  ]) await assert.rejects(fetched(address), FROM_THE_CATALOGUE, String(address));
  assert.deepEqual(opened, []);
  assert.equal(await fetched("https://cdn.modrinth.com/data/abc/a.jar"), "a.jar");
  assert.ok(exists("servers/one/plugins/a.jar"));
});

test("a known address can not lead on to another machine", async () => {
  let goesOn: ((to: object) => void) | undefined;
  axios.defaults.adapter = async (config) => {
    goesOn = (config as any).beforeRedirect;
    return { data: Readable.from([JAR]), status: 200, statusText: "OK", headers: {}, config } as any;
  };
  await fetched("https://github.com/somebody/map/releases/download/1/a.jar");
  assert.throws(() => goesOn!({ href: `${inside}/zip` }), FROM_THE_CATALOGUE);
  assert.throws(() => goesOn!({ href: "http://127.0.0.1:2375/containers/json" }));
  goesOn!({ href: "https://release-assets.githubusercontent.com/a.jar" });
});
