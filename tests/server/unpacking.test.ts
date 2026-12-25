// Unpacking always comes to an end, says why it failed, and leaves the server as it was.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import AdmZip from "adm-zip";
import fsExtra from "fs-extra";
import { SANDBOX, bob, exists, localServer, owner, read, startPanel, write } from "../helpers/panel.ts";

// As the real `unzip` on a full disk: it asks whether to go on, and waits for an answer that nobody gives.
const tools = path.join(SANDBOX, "tools");
fs.mkdirSync(tools);
fs.writeFileSync(path.join(tools, "unzip"), '#!/bin/sh\necho "unzip: write error (disk full?).  Continue? (y/n/^C)" >&2\nread answer\nexit 50\n', { mode: 0o755 });
process.env.PATH = tools + path.delimiter + process.env.PATH;

const panel = await startPanel();
const within = <T>(work: Promise<T>): Promise<T> =>
  Promise.race([work, new Promise<never>((_, fail) => setTimeout(() => fail(new Error("no answer after 10 seconds")), 10_000).unref())]);
const ask = (method: string, route: string, body?: object) => within(panel.request(method, `/api/servers/w${route}`, { as: bob, body }));
const inFolder = (folder: string) => (fs.readdirSync(`.data/${folder}`, { recursive: true }) as string[]).filter((f) => fs.statSync(`.data/${folder}/${f}`).isFile()).sort();
const BEFORE = ["index.js", "server.properties", "world/level.dat"];

beforeEach(() => {
  fs.rmSync(".data/servers/w", { recursive: true, force: true });
  fs.rmSync(".data/backups/w", { recursive: true, force: true });
  write("users.json", [owner, bob]);
  write("servers.json", [localServer("w", { port: 26100 })]);
  write("servers/w/index.js", "setInterval(() => {}, 1000)");
  write("servers/w/server.properties", "level-name=world\n");
  write("servers/w/world/level.dat", "what was there");
});

const zipOf = (files: Record<string, string | Buffer>) => {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content as any));
  return zip.toBuffer();
};
/** One name that no disk takes, between two that are fine. */
const ODD = { "Mine/level.dat": "new", [`Mine/${"a".repeat(300)}.txt`]: "x".repeat(100), "Mine/region/r.0.0.mca": "new" };
/** The disk that holds the panel's folder has no room any more. */
const full = (t: any) => t.mock.method(fsPromises, "statfs", async () => ({ bsize: 4096, blocks: 1_000_000, bavail: 10 }));
/** The server can be used again: nobody holds on to it. */
const canBeUsed = async () => {
  assert.equal((await ask("POST", "/start")).status, 200, "the server is still locked");
  assert.equal((await ask("POST", "/kill")).status, 200);
};

const WAYS: [string, (zip: Buffer) => Promise<any>][] = [
  ["the file manager", (zip) => { write("servers/w/up.zip", zip); return ask("POST", "/files/unzip", { path: "/up.zip" }); }],
  ["the import of a world", (zip) => { write("servers/w/up.zip", zip); return ask("POST", "/world/import", { zipPath: "/up.zip" }); }],
  ["putting back a backup", (zip) => { write("backups/w/old.zip", zip); return ask("POST", "/backups/old.zip/restore"); }],
];
for (const [name, unpack] of WAYS) {
  test(`${name} says so when a file in the archive has a name that the disk does not take`, { skip: process.platform === "win32" }, async () => {
    const { status, body } = await unpack(zipOf(ODD));
    assert.equal(status, 500);
    assert.match(body.error, /name that is too long/);
    assert.doesNotMatch(body.error, /damaged|ENAMETOOLONG|\.data/);
    assert.deepEqual(inFolder("servers/w").filter((file) => file !== "up.zip"), BEFORE);
    assert.equal(read("servers/w/world/level.dat"), "what was there");
    assert.deepEqual(fs.readdirSync(".data/temp"), []);
    await canBeUsed();
  });

  test(`${name} stops before the disk is full`, { skip: process.platform === "win32" }, async (t) => {
    if (name !== "putting back a backup") write("backups/w/.keep", "");
    const zip = zipOf({ "Mine/level.dat": "new", "Mine/region/r.0.0.mca": "new" });
    if (name === "the import of a world") write("servers/w/up.zip", zip);
    full(t);
    const { status, body } = await unpack(zip);
    assert.equal(status, 500);
    assert.match(body.error, /no room left on the disk/);
    assert.doesNotMatch(body.error, /damaged/);
    assert.deepEqual(inFolder("servers/w").filter((file) => file !== "up.zip"), BEFORE);
    assert.deepEqual(fs.readdirSync(".data/temp"), []);
    await canBeUsed();
  });
}

test("a backup that cannot be put in place in full leaves the server as it was", async (t) => {
  write("servers/w/plugins/a.jar", "a plugin");
  write("backups/w/old.zip", zipOf({ "server.properties": "level-name=other\n", "world/level.dat": "old", "zz/last.txt": "last" }));
  const rename = fsExtra.rename.bind(fsExtra) as any;
  t.mock.method(fsExtra, "rename", async (from: string, to: string) => {
    if (path.basename(to) === "zz") throw Object.assign(new Error("EIO: i/o error, rename"), { code: "EIO" });
    return rename(from, to);
  });
  const { status, body } = await ask("POST", "/backups/old.zip/restore");
  assert.equal(status, 500);
  assert.match(body.error, /Nothing on the server was changed/);
  assert.deepEqual(inFolder("servers/w"), [...BEFORE.slice(0, 1), "plugins/a.jar", ...BEFORE.slice(1)]);
  assert.equal(read("servers/w/world/level.dat"), "what was there");
  assert.deepEqual(fs.readdirSync(".data/temp"), []);
  await canBeUsed();
});

test("a backup that is put back takes the place of everything", async () => {
  write("servers/w/plugins/a.jar", "a plugin");
  write("backups/w/old.zip", zipOf({ "index.js": "setInterval(() => {}, 1000)", "world/level.dat": "old" }));
  assert.equal((await ask("POST", "/backups/old.zip/restore")).status, 200);
  assert.deepEqual(inFolder("servers/w"), ["index.js", "world/level.dat"]);
  assert.equal(read("servers/w/world/level.dat"), "old");
  assert.equal(exists("servers/w/plugins"), false);
});
