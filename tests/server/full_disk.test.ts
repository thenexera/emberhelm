// A disk that is full must not cost anybody a file that was there before, and is told of in plain words.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import fsPromises from "node:fs/promises";
import path from "node:path";
import fsExtra from "fs-extra";
import { SANDBOX, bob, exists, loadPanelModule, localServer, owner, read, readJson, startPanel, write } from "../helpers/panel.ts";

write("users.json", [owner, bob]);
write("servers.json", [localServer("one", { type: "PAPER", version: "1.21.4" })]);
const panel = await startPanel();
const db = await loadPanelModule("src/server/store/db.ts");
const ask = (method: string, route: string, body?: any, form?: FormData) => panel.request(method, `/api/servers/one${route}`, { as: bob, body, form });
const inFolder = () => fs.readdirSync(path.join(SANDBOX, ".data/servers/one")).sort();
const FULL = /no room left on the disk/;

const full = () => Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
/** The disk takes three more letters and then no more. */
const fillUp = (t: any) =>
  t.mock.method(fsExtra, "writeFile", async (fd: number, data: Buffer) => {
    fs.writeSync(fd, data, 0, 3);
    throw full();
  });

test.beforeEach(() => {
  fs.rmSync(path.join(SANDBOX, ".data/servers/one"), { recursive: true, force: true });
  write("servers/one/server.properties", "motd=what was there");
});

test("a file that cannot be saved in full keeps what it held", async (t) => {
  fillUp(t);
  const { status, body } = await ask("POST", "/files/save", { filePath: "/server.properties", content: "motd=something longer than before" });
  assert.equal(status, 500);
  assert.match(body.error, FULL);
  assert.equal(read("servers/one/server.properties"), "motd=what was there");
  assert.deepEqual(inFolder(), ["server.properties"], "nothing half done stays behind");
});

test("a new file that cannot be saved in full is not there at all", async (t) => {
  fillUp(t);
  await ask("POST", "/files/save", { filePath: "/new.txt", content: "hello, world" });
  assert.deepEqual(inFolder(), ["server.properties"]);
});

test("saving keeps who may do what with a file", { skip: process.platform === "win32" }, async () => {
  const script = path.join(SANDBOX, ".data/servers/one/start.sh");
  write("servers/one/start.sh", "#!/bin/sh");
  fs.chmodSync(script, 0o750);
  assert.equal((await ask("POST", "/files/save", { filePath: "/start.sh", content: "#!/bin/sh\necho hi" })).status, 200);
  assert.equal(read("servers/one/start.sh"), "#!/bin/sh\necho hi");
  assert.equal(fs.statSync(script).mode & 0o777, 0o750);
});

/** A part of a file that is sent as the page does it, ten letters at a time. */
const part = (index: number, letters = "0123456789") => {
  const form = new FormData();
  for (const [key, value] of Object.entries({ uploadId: "u1", chunkIndex: index, totalChunks: 3, offset: index * 10, fileName: "big.jar", path: "/" })) form.append(key, String(value));
  form.append("chunk", new Blob([letters]), "blob");
  return ask("POST", "/files/upload-chunk", undefined, form);
};
const finish = (size: number) => ask("POST", "/files/upload-complete", { uploadId: "u1", fileName: "big.jar", path: "/", totalChunks: 3, size });

test("an upload in parts that does not fit takes its parts away again", async (t) => {
  assert.equal((await part(0)).status, 200);
  assert.deepEqual(inFolder(), ["big.jar.u1.part", "server.properties"]);
  fillUp(t);
  const { status, body } = await part(1);
  assert.equal(status, 500);
  assert.match(body.error, FULL);
  assert.deepEqual(inFolder(), ["server.properties"]);
});

test("a part that is sent twice, because its answer got lost, is in the file once", async () => {
  await part(0);
  await part(1, "abcdefghij");
  assert.equal((await part(1, "abcdefghij")).status, 200);
  assert.equal((await part(2, "end")).status, 200);
  assert.equal((await finish(23)).status, 200);
  assert.equal(read("servers/one/big.jar"), "0123456789abcdefghijend");
  assert.deepEqual(inFolder(), ["big.jar", "server.properties"]);
});

test("an upload whose parts are gone or not all there is not taken for a whole file", async () => {
  const lost = await part(1);
  assert.equal(lost.status, 409);
  assert.equal(lost.body.startAgain, true);
  assert.deepEqual(inFolder(), ["server.properties"]);

  await part(0);
  assert.equal((await part(2, "end")).status, 409, "the part in the middle is missing");
  const short = await finish(23);
  assert.equal(short.status, 409);
  assert.equal(short.body.startAgain, true);
  assert.ok(!exists("servers/one/big.jar"));
});

test("a backup stops before the disk is full, or the servers that run could not save their worlds", async (t) => {
  write("servers/one/world/r.0.0.mca", randomBytes(20 * 1024 * 1024)); // nothing that a zip could make smaller
  let looks = 0;
  t.mock.method(fsPromises, "statfs", async () => ({ bsize: 4096, blocks: 1_000_000, bavail: ++looks < 2 ? 500_000 : 1000 }));
  const { status, body } = await ask("POST", "/backups");
  assert.equal(status, 500);
  assert.match(body.error, FULL);
  assert.equal(looks, 2, "it stops as soon as it sees that");
  assert.deepEqual(fs.readdirSync(path.join(SANDBOX, ".data/backups/one")), []);
});

test("what the panel keeps about itself is not left in pieces", async (t) => {
  write("settings.json", { panelName: "Home" });
  t.mock.method(fsExtra, "writeFile", async (file: string) => {
    fs.writeFileSync(file, "{");
    throw full();
  });
  await assert.rejects(db.updateJSON("settings.json", (now: any) => ({ ...now, panelName: "Other" })), /ENOSPC/);
  await assert.rejects(db.writeJSON("settings.json", {}), /ENOSPC/);
  assert.deepEqual(readJson("settings.json"), { panelName: "Home" });
  assert.deepEqual(fs.readdirSync(path.join(SANDBOX, ".data")).filter((name) => name.endsWith(".tmp")), []);
});

test("a list that cannot be read for the moment is not taken for an empty one", async (t) => {
  write("servers.json", [localServer("one")]);
  const reading = t.mock.method(fsExtra, "readJson", async () => { throw Object.assign(new Error("EMFILE: too many open files, open"), { code: "EMFILE" }); });
  await assert.rejects(db.updateJSON("servers.json", (now: any) => [...(now ?? []), localServer("two")]), /EMFILE/);
  reading.mock.restore();
  assert.equal(readJson("servers.json").length, 1);
});
