// The program of a server can put links into its own folder, and so can an archive that somebody uploads. The
// panel works there as an administrator of the machine, so following a link out would open everything on it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import { SANDBOX, bob, exists, loadPanelModule, localServer, owner, read, readJson, startPanel, write } from "../helpers/panel.ts";

const SECRET = "only for the owner of the machine";
write("users.json", [owner, bob]);
write("servers.json", [localServer("one", { type: "PAPER", version: "1.21.4" })]);

const panel = await startPanel();
const { staysWithin, openWithin } = await loadPanelModule("src/server/files/serverFolder.ts");
const ask = (method: string, route: string, body?: any, form?: FormData) =>
  panel.request(method, `/api/servers/one${route}`, { as: bob, body, form });

const at = (relative: string) => path.join(SANDBOX, ".data", relative);
function link(from: string, to: string) {
  fs.rmSync(at(from), { recursive: true, force: true });
  fs.symlinkSync(to, at(from));
}

test.beforeEach(() => {
  for (const folder of ["servers/one", "outside", "backups/one"]) fs.rmSync(at(folder), { recursive: true, force: true });
  write("outside/secret.txt", SECRET);
  write("outside/old.log.gz", SECRET);
  write("servers/one/real.txt", "real");
  write("servers/one/config/inner.txt", "inner");
  link("servers/one/leak.txt", at("outside/secret.txt"));
  link("servers/one/leakdir", "../../outside");
  link("servers/one/alias.txt", "real.txt");
  link("servers/one/aliasdir", "config");
});

/** Nothing outside the server's folder was changed, added or taken away. */
test.afterEach(() => {
  assert.deepEqual(fs.readdirSync(at("outside")).sort(), ["old.log.gz", "secret.txt"]);
  for (const name of ["old.log.gz", "secret.txt"]) assert.equal(read(`outside/${name}`), SECRET);
});

/** Sends a small file as the Files page does: in one piece that then gets its name. */
const sendPiece = (to: string, fileName: string, chunkIndex = "0") => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ uploadId: "u", chunkIndex, fileName, path: to })) form.append(key, value);
  form.append("chunk", new Blob(["mine"]), "blob");
  return ask("POST", "/files/upload-chunk", undefined, form);
};
const finish = (to: string, fileName: string) => ask("POST", "/files/upload-complete", { uploadId: "u", fileName, path: to });

/** Everything that the files in a zip hold. */
const packed = (zip: Buffer) => new AdmZip(zip).getEntries().map((entry) => `${entry.entryName}: ${entry.getData()}`).join("\n");

test("a link that leads out of a server's folder opens nothing", async () => {
  for (const route of ["/files?path=/leak.txt", "/files?path=/leakdir", "/files?path=/leakdir/secret.txt", "/files/download?path=/leak.txt", "/files/download?path=/leakdir/secret.txt", "/files/download?path=/leakdir"]) {
    const { status, raw } = await ask("GET", route);
    assert.equal(status, 403, route);
    assert.ok(!raw.includes(SECRET), route);
  }
  const several = await ask("GET", "/files/download?paths=/leak.txt,/leakdir,/real.txt");
  assert.equal(packed(several.raw), "real.txt: real");
});

test("a folder with a link that leads out or nowhere can still be looked at", async () => {
  link("servers/one/nowhere.txt", "gone.txt");
  const { status, body } = await ask("GET", "/files?path=/");
  assert.equal(status, 200);
  assert.deepEqual(body.map((file: any) => file.name).sort(), ["alias.txt", "aliasdir", "config", "leak.txt", "leakdir", "nowhere.txt", "real.txt"]);
  assert.ok(body.find((file: any) => file.name === "leak.txt").size !== SECRET.length, "not even the size of what is outside");
});

test("nothing is written through a link that leads out", async () => {
  const tries: [string, Promise<any>][] = [
    ["save a file", ask("POST", "/files/save", { filePath: "/leak.txt", content: "mine" })],
    ["save a new file", ask("POST", "/files/save", { filePath: "/leakdir/new.txt", content: "mine" })],
    ["make a file", ask("POST", "/files/create", { filePath: "/leakdir/new.txt" })],
    ["make a folder", ask("POST", "/files/mkdir", { filePath: "/leakdir/new" })],
    ["send a file", sendPiece("/leakdir", "new.txt")],
    ["finish an upload", finish("/leakdir", "new.txt")],
    ["pack into", ask("POST", "/files/zip", { dirPath: "/leakdir", fileNames: ["secret.txt"], outputName: "new.zip" })],
  ];
  for (const [what, answer] of tries) assert.equal((await answer).status, 403, what);
});

test("an upload does not go through a link that waits under its name", async () => {
  link("servers/one/big.bin.u.part", at("outside/secret.txt"));
  assert.notEqual((await sendPiece("/", "big.bin", "1")).status, 200);
  assert.equal((await sendPiece("/", "leak.txt")).status, 200);
  assert.equal((await finish("/", "leak.txt")).status, 200);
  assert.equal(read("servers/one/leak.txt"), "mine", "the link itself is replaced");
});

test("nothing is moved or deleted behind a link that leads out, but the link itself can go", async () => {
  assert.equal((await ask("POST", "/files/rename", { oldPath: "/leakdir/secret.txt", newPath: "/mine.txt" })).status, 403);
  assert.equal((await ask("POST", "/files/rename", { oldPath: "/real.txt", newPath: "/leakdir/new.txt" })).status, 403);
  assert.equal((await ask("DELETE", "/files", { paths: ["/leakdir/secret.txt"] })).status, 403);

  assert.equal((await ask("POST", "/files/rename", { oldPath: "/leak.txt", newPath: "/renamed.txt" })).status, 200);
  assert.ok(fs.lstatSync(at("servers/one/renamed.txt")).isSymbolicLink());
  write("servers/one/config/deep/file.txt", "x");
  link("servers/one/config/deep/out", at("outside"));
  assert.equal((await ask("DELETE", "/files", { paths: ["/renamed.txt", "/leakdir", "/config"] })).status, 200);
  assert.deepEqual(fs.readdirSync(at("servers/one")).sort(), ["alias.txt", "aliasdir", "real.txt"]);
});

test("a new zip does not take the place of something that is there", async () => {
  write("servers/one/photos.zip", "the only copy");
  const zip = (outputName: string) => ask("POST", "/files/zip", { dirPath: "/", fileNames: ["real.txt"], outputName });
  const { status, body } = await zip("photos.zip");
  assert.equal(status, 409);
  assert.equal(body.error, "There is already something with this name.");
  assert.equal(read("servers/one/photos.zip"), "the only copy");
  assert.equal((await zip("config")).status, 409);
  assert.equal((await zip("leak.txt")).status, 409, "not even in the place of a link");
  const both = await Promise.all([zip("new.zip"), zip("new.zip")]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409], "two at the same moment");
  assert.deepEqual(fs.readdirSync(at("temp")), []);
});

test("only a backup that is there can be deleted, fetched or put back, not all of them at once", async () => {
  write("backups/one/monday.zip", "monday");
  write("backups/one/tuesday.zip", "tuesday");
  for (const name of ["./", "../", "../../users.json", "wednesday.zip"]) {
    const route = `/backups/${encodeURIComponent(name)}`;
    assert.equal((await ask("DELETE", route)).status, 404, name);
    assert.equal((await ask("GET", route)).status, 404, name);
    assert.equal((await ask("POST", `${route}/restore`)).status, 404, name);
  }
  assert.deepEqual(fs.readdirSync(at("backups/one")).sort(), ["monday.zip", "tuesday.zip"]);
  assert.equal((await ask("DELETE", "/backups/monday.zip")).status, 200);
  assert.deepEqual(fs.readdirSync(at("backups/one")), ["tuesday.zip"]);
});

test("links that stay inside the folder keep working", async () => {
  assert.equal((await ask("GET", "/files?path=/alias.txt")).body.content, "real");
  assert.equal((await ask("GET", "/files/download?path=/alias.txt")).raw.toString(), "real");
  assert.deepEqual((await ask("GET", "/files?path=/aliasdir")).body.map((file: any) => file.name), ["inner.txt"]);
  assert.equal((await ask("POST", "/files/save", { filePath: "/alias.txt", content: "changed" })).status, 200);
  assert.equal(read("servers/one/real.txt"), "changed");
  assert.ok(fs.lstatSync(at("servers/one/alias.txt")).isSymbolicLink());
  assert.equal((await sendPiece("/aliasdir", "new.txt")).status, 200);
  assert.equal((await finish("/aliasdir", "new.txt")).status, 200);
  assert.equal(read("servers/one/config/new.txt"), "mine");
});

test("what is packed holds links as links, not what they lead to", async () => {
  write("servers/one/world/level.dat", "level");
  link("servers/one/world/leak.txt", at("outside/secret.txt"));

  const { body } = await ask("POST", "/backups");
  const backup = packed((await ask("GET", `/backups/${body.filename}`)).raw);
  assert.match(backup, /world\/level\.dat: level/);
  assert.match(backup, /alias\.txt: real\.txt/, "a link is kept as a link");
  assert.ok(!backup.includes(SECRET));

  assert.equal((await ask("POST", "/files/zip", { dirPath: "/", fileNames: ["leak.txt", "leakdir", "world", "real.txt"], outputName: "all.zip" })).status, 200);
  const zipped = packed(fs.readFileSync(at("servers/one/all.zip")));
  assert.match(zipped, /world\/level\.dat: level/);
  assert.ok(!zipped.includes(SECRET));

  const folder = packed((await ask("GET", "/files/download?path=/world")).raw);
  assert.match(folder, /world\/level\.dat: level/);
  assert.ok(!folder.includes(SECRET));
  assert.ok(!packed((await ask("GET", "/world/export")).raw).includes(SECRET));

  link("servers/one/world", "../../outside");
  const world = await ask("GET", "/world/export");
  assert.equal(world.status, 400);
  assert.ok(!world.raw.includes(SECRET));
});

type Entry = { name: string; content?: string; to?: string; type?: string };

/** A zip with exactly these names and links; the library would tidy them up. */
function zip(entries: Entry[]): Buffer {
  const made = new AdmZip();
  const placeholders = entries.map(({ name, content, to }, i) => {
    const placeholder = `@${i}`.padEnd(name.length, "@");
    made.addFile(placeholder, Buffer.from(to ?? content ?? ""));
    if (to) made.getEntry(placeholder)!.attr = (0o120777 << 16) >>> 0;
    return placeholder;
  });
  let raw = made.toBuffer().toString("latin1");
  entries.forEach(({ name }, i) => { raw = raw.replaceAll(placeholders[i], name); });
  return Buffer.from(raw, "latin1");
}

/** A tar with exactly these entries. Types: "1" a second name for a file, "2" a link, "6" a pipe. */
function tar(entries: Entry[]): Buffer {
  const blocks = entries.flatMap(({ name, content = "", to = "", type = to ? "2" : "0" }) => {
    const head = Buffer.alloc(512);
    const put: [string, number][] = [[name, 0], ["0000644\0", 100], ["0000000\0", 108], ["0000000\0", 116], [content.length.toString(8).padStart(11, "0") + "\0", 124], ["00000000000\0", 136], ["        ", 148], [type, 156], [to, 157], ["ustar\x0000", 257]];
    for (const [text, offset] of put) head.write(text, offset, "latin1");
    head.write(head.reduce((sum, byte) => sum + byte, 0).toString(8).padStart(6, "0") + "\0 ", 148);
    const body = Buffer.alloc(Math.ceil(content.length / 512) * 512);
    body.write(content);
    return [head, body];
  });
  return Buffer.concat([...blocks, Buffer.alloc(1024)]);
}

const nasty: Entry[] = [
  { name: "good.txt", content: "good" },
  { name: "through", to: "../../outside" },
  { name: "through/planted.txt", content: "planted" },
  { name: "stolen.txt", to: at("outside/secret.txt") },
  { name: "../../outside/planted.txt", content: "planted" },
  { name: at("outside/planted.txt"), content: "planted" },
  { name: "leakdir/planted.txt", content: "planted" },
];

for (const [name, archive] of [
  ["pack.zip", () => zip(nasty)],
  ["pack.tar", () => tar([...nasty, { name: "second-name.txt", to: at("outside/secret.txt"), type: "1" }, { name: "pipe", type: "6" }])],
] as [string, () => Buffer][]) {
  test(`unpacking ${name} leaves nothing outside and no way out`, async () => {
    write(`servers/one/${name}`, archive());
    write("servers/one/good.txt", "older");
    await ask("POST", "/files/unzip", { path: `/${name}` });
    for (const file of ["through/secret.txt", "stolen.txt", "second-name.txt", "leakdir/secret.txt"]) {
      assert.ok(!(await ask("GET", `/files/download?path=/${file}`)).raw.includes(SECRET), file);
    }
    assert.ok(!exists("servers/one/pipe"));
  });
}

test("an archive with ordinary files and links is unpacked over what is there", async () => {
  const entries: Entry[] = [{ name: "config/inner.txt", content: "newer" }, { name: "config/deep/more.txt", content: "more" }, { name: "short", to: "config/inner.txt" }];
  for (const [name, archive] of [["pack.zip", zip(entries)], ["pack.tar", tar(entries)]] as [string, Buffer][]) {
    write(`servers/one/${name}`, archive);
    write("servers/one/config/inner.txt", "older");
    write("servers/one/config/keep.txt", "keep");
    assert.equal((await ask("POST", "/files/unzip", { path: `/${name}` })).status, 200, name);
    assert.equal(read("servers/one/config/inner.txt"), "newer");
    assert.equal(read("servers/one/config/keep.txt"), "keep");
    assert.equal(read("servers/one/config/deep/more.txt"), "more");
    assert.equal(read("servers/one/short"), "newer");
  }
  assert.deepEqual(fs.readdirSync(at("temp")).filter((name) => name.startsWith("unpack-")), [], "nothing is left lying around");
});

test("a world that is imported or restored brings no way out", async () => {
  write("servers/one/world.zip", zip([{ name: "world/region/r.0.0.mca", content: "chunks" }, { name: "world/level.dat", to: at("outside/secret.txt") }, { name: "world/players", to: "../../../outside" }]));
  assert.equal((await ask("POST", "/world/import", { zipPath: "world.zip" })).status, 200);
  assert.equal(read("servers/one/world/region/r.0.0.mca"), "chunks");
  assert.ok(!exists("servers/one/world/level.dat") && !exists("servers/one/world/players"));

  write("backups/one/backup-1.zip", zip([{ name: "real.txt", content: "from the backup" }, { name: "out", to: at("outside") }, { name: "out/planted.txt", content: "planted" }]));
  await ask("POST", "/backups/backup-1.zip/restore");
  assert.ok(!exists("servers/one/out/secret.txt"));
});

test("what the panel reads and writes on its own does not follow a link out either", async () => {
  write("outside/users.json", [{ name: SECRET }]);
  write("outside/server.properties", `level-name=world\nresource-pack=${SECRET}\n`);
  try {
    link("servers/one/ops.json", at("outside/users.json"));
    link("servers/one/server.properties", at("outside/server.properties"));
    link("servers/one/panel.log", at("outside/secret.txt"));
    link("servers/one/logs", at("outside"));
    link("servers/one/plugins", at("outside"));
    link("servers/one/mods", at("outside"));
    link("servers/one/world_nether", at("outside"));
    link("servers/one/eula.txt", at("outside/secret.txt"));
    link("servers/one/.emberhelm-addons.json", at("outside/users.json"));
    fs.symlinkSync(at("outside/secret.txt"), at("outside/latest.log"));

    for (const route of ["/players", "/logs", "/diagnostics", "/resource-pack", "/world/info", "/addons/installed?kind=plugin", "/addons/installed?kind=mod"]) {
      const { raw } = await ask("GET", route);
      assert.ok(!raw.includes(SECRET) && !raw.includes("secret.txt"), `${route}: ${raw.toString().slice(0, 300)}`);
    }
    const { storage } = (await ask("GET", "/diagnostics")).body;
    assert.deepEqual([storage.logsBytes, storage.addonsBytes, storage.worldsBytes], [0, 0, 0]);
    assert.equal((await ask("GET", "/world/info")).body.dimensions.nether.sizeBytes, 0);

    await ask("POST", "/logs/prune");
    await ask("POST", "/diagnostics/fix", { fixAction: "accept_eula" });
    await ask("DELETE", "/resource-pack");
    await ask("DELETE", "/addons/installed", { kind: "plugin", filename: "secret.txt" });
    assert.match(read("outside/server.properties"), new RegExp(SECRET));
    assert.deepEqual(readJson("outside/users.json"), [{ name: SECRET }]);
  } finally {
    for (const name of ["users.json", "server.properties", "latest.log"]) fs.rmSync(at(`outside/${name}`), { force: true });
  }
});

test("a pipe that nobody writes into does not hold up the panel", { timeout: 20_000, skip: process.platform === "win32" }, async () => {
  const { execFileSync } = await import("node:child_process");
  for (const name of ["server.properties", "pipe.txt", "ops.json"]) execFileSync("mkfifo", [at(`servers/one/${name}`)]);
  // Each of these would keep one of the few threads busy that all file work of the panel shares.
  for (let i = 0; i < 3; i++) for (const route of ["/files?path=/pipe.txt", "/files/download?path=/pipe.txt", "/world/info", "/players", "/diagnostics"]) await ask("GET", route);
  assert.equal((await ask("GET", "/files?path=/real.txt")).body.content, "real");
});

test("where a path leads is found out with every link on the way followed", () => {
  const base = at("servers/one");
  link("servers/one/up", "..");
  link("servers/one/config/loop", "loop");
  link("servers/one/later.txt", "not-there-yet.txt");
  link("servers/one/planned.txt", "../../outside/not-there-yet.txt");
  link("servers/one/config/tricky", "../up/one/../../../outside"); // reads as if it stayed inside
  const leads = (name: string) => staysWithin(base, path.join(base, name));
  assert.deepEqual(["real.txt", "new/folder/file.txt", "alias.txt", "aliasdir/inner.txt", "later.txt", "leakdir/../real.txt"].map(leads), Array(6).fill(true));
  assert.deepEqual(["leak.txt", "leakdir", "leakdir/new.txt", "up", "up/other", "config/loop", "planned.txt", "config/tricky"].map(leads), Array(8).fill(false));
});

test("a file that is swapped for a link after it was looked at is not opened", { skip: process.platform !== "linux" }, async () => {
  const base = at("servers/one");
  const target = path.join(base, "config", "inner.txt");
  const seen = new Set<string>();
  let stop = false;
  // What a hostile program does: the folder is a real one and a link by turns, as fast as it can.
  const swapping = (async () => {
    while (!stop) {
      fs.renameSync(path.join(base, "config"), path.join(base, "aside"));
      fs.symlinkSync(at("outside"), path.join(base, "config"));
      await new Promise(setImmediate);
      fs.unlinkSync(path.join(base, "config"));
      fs.renameSync(path.join(base, "aside"), path.join(base, "config"));
      await new Promise(setImmediate);
    }
  })();
  write("outside/inner.txt", SECRET);
  try {
    for (let i = 0; i < 400; i++) {
      const { raw } = await ask("GET", "/files/download?path=/config/inner.txt");
      seen.add(raw.includes(SECRET) ? "secret" : raw.toString() === "inner" ? "inner" : "refused");
      await ask("POST", "/files/save", { filePath: "/config/inner.txt", content: "inner" });
    }
    assert.equal(read("outside/inner.txt"), SECRET);
  } finally {
    stop = true;
    await swapping;
    fs.rmSync(at("outside/inner.txt"));
  }
  assert.ok(!seen.has("secret"));
  assert.equal(fs.readFileSync(openWithin(base, target), "utf8"), "inner");
});
