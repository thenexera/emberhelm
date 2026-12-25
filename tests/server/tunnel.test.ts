// A tunnel gives a server a public address. Its key opens somebody's account at playit.gg.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import axios from "axios";
import { SANDBOX, bob, emptyData, localServer, owner, read, readJson, startPanel, write } from "../helpers/panel.ts";

axios.defaults.adapter = async () => { throw new Error("not there"); }; // the agent is not fetched here
const panel = await startPanel();
const KEY = "5ec7e7".repeat(10) + "abcd";

beforeEach(() => {
  emptyData();
  write("users.json", [owner, bob]);
  write("servers.json", [localServer("one", { playitSecretKey: KEY })]);
  write("servers/one/index.js", "// mine");
});

test("the key is not in the backup before a change of version, which still brings the old settings back", async () => {
  assert.equal((await panel.request("PUT", "/api/servers/one/version", { as: bob, body: { type: "NODEJS", version: "22" } })).status, 200);
  const folder = path.join(SANDBOX, ".data/backups/one");
  const [backup] = fs.readdirSync(folder);
  for (const entry of new AdmZip(path.join(folder, backup)).getEntries()) assert.ok(!entry.getData().includes(KEY), entry.entryName);
  assert.equal(readJson("servers.json")[0].version, "22");
  assert.equal((await panel.request("POST", `/api/servers/one/backups/${backup}/restore`, { as: bob })).status, 200);
  const [server] = readJson("servers.json");
  assert.deepEqual([server.version, server.type, server.playitSecretKey], ["20", "NODEJS", KEY]);
});

test("no tunnel is opened while tunnels are turned off", async () => {
  for (const settings of [{}, { enablePlayit: false }]) {
    write("settings.json", settings);
    for (const [route, body] of [["start", { secretKey: "f".repeat(64) }], ["start", {}], ["prepare", {}]] as const) {
      const answer = await panel.request("POST", `/api/servers/one/playit/${route}`, { as: bob, body });
      assert.equal(answer.status, 403, route);
      assert.match(answer.body.error, /turned off/);
    }
    assert.equal(readJson("servers.json")[0].playitSecretKey, KEY);
  }
  write("settings.json", { enablePlayit: true });
  assert.notEqual((await panel.request("POST", "/api/servers/one/playit/start", { as: bob, body: {} })).status, 403);
});

test("turning tunnels off ends those that are open", { skip: process.platform === "win32" }, async () => {
  const said = path.join(SANDBOX, "pm2.txt");
  const pm2 = path.join(SANDBOX, "node_modules/.bin/pm2");
  fs.mkdirSync(path.dirname(pm2), { recursive: true });
  fs.writeFileSync(pm2, `#!/bin/sh\necho "$@" >> "${said}"\n`, { mode: 0o755 });
  write("playit/servers/one/playit.log", "");
  write("playit/global/playit.log", "");
  write("settings.json", { enablePlayit: true });
  assert.equal((await panel.request("PUT", "/api/system/settings", { as: owner, body: { panelName: "Mill" } })).status, 200);
  assert.ok(!fs.existsSync(said));
  assert.equal((await panel.request("PUT", "/api/system/settings", { as: owner, body: { enablePlayit: false } })).status, 200);
  for (let i = 0; i < 80 && (!fs.existsSync(said) || !/global[^]*save/.test(fs.readFileSync(said, "utf8"))); i++) await new Promise((go) => setTimeout(go, 25));
  const words = fs.readFileSync(said, "utf8");
  assert.match(words, /delete \S*one/);
  assert.match(words, /delete \S*global/);
});

test("a request cannot slip an option in for the tunnel program, such as somebody else's key", { skip: process.platform === "win32" }, async () => {
  write("settings.json", { enablePlayit: true });
  write("playit/playit-agent", `#!/bin/sh\necho "$@" >> "$(dirname "$0")/said"\nexit\n${"#".repeat(100_000)}`); // a small file counts as a broken download
  fs.chmodSync(path.join(SANDBOX, ".data/playit/playit-agent"), 0o755);
  const prepare = (body: object) => panel.request("POST", "/api/servers/one/playit/prepare", { as: bob, body });
  assert.equal((await prepare({ portType: "udp", name: "Mill" })).status, 200);
  assert.match(read("playit/said"), /--name Mill udp 1\n/);
  const { status, body } = await prepare({ portType: "--secret_path=.data/playit/global/playit.toml" });
  assert.equal(status, 400, JSON.stringify(body));
  assert.doesNotMatch(read("playit/said"), /global/);
});

test("keys that are given and taken away at the same moment do not undo each other", async () => {
  write("settings.json", { enablePlayit: true });
  const ids = Array.from({ length: 8 }, (_, i) => `s${i}`);
  write("servers.json", ids.map((id) => localServer(id)));
  await Promise.all(ids.map((id) => panel.request("POST", `/api/servers/${id}/playit/start`, { as: bob, body: { secretKey: `key-of-${id}` } })));
  assert.deepEqual(readJson("servers.json").map((s: any) => s.playitSecretKey), ids.map((id) => `key-of-${id}`));
  await Promise.all(ids.map((id) => panel.request("POST", `/api/servers/${id}/playit/reset`, { as: bob })));
  assert.deepEqual(readJson("servers.json").filter((s: any) => s.playitSecretKey), []);
});
