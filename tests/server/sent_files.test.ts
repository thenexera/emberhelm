// A file on its way to a server waits in .data/temp. Nobody may fill the disk there.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SANDBOX, alice, bob, emptyData, localServer, read, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();
const temp = path.join(SANDBOX, ".data/temp");
const MB = 1024 * 1024;
const inFolder = () => fs.readdirSync(path.join(SANDBOX, ".data/servers/one")).sort();

beforeEach(() => {
  emptyData();
  fs.mkdirSync(temp, { recursive: true });
  write("users.json", [bob, alice]);
  write("servers.json", [localServer("one")]);
  write("servers/one/index.js", "");
});

const send = (server: string, as: object, fields: object = {}, size = 3 * MB) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ uploadId: "u", chunkIndex: "0", offset: "0", fileName: "a.bin", path: "/", ...fields })) form.set(name, value);
  form.set("chunk", new Blob([new Uint8Array(size)]), "a.bin");
  return panel.request("POST", `/api/servers/${server}/files/upload-chunk`, { as, form });
};
/** What still waits there a moment after the answer. */
const left = async () => {
  for (let i = 0; i < 40 && fs.readdirSync(temp).length; i++) await new Promise((go) => setTimeout(go, 25));
  return fs.readdirSync(temp);
};

test("a piece is not even taken from somebody who may not change the server's files", async (t) => {
  const taken = t.mock.method(fs, "createWriteStream");
  assert.equal((await send("one", alice)).status, 403);
  assert.equal((await send("no-such-server", alice)).status, 404);
  assert.equal(taken.mock.callCount(), 0);
  assert.deepEqual(await left(), []);
});

test("what is refused later does not stay behind", async () => {
  assert.equal((await send("one", bob, { path: "/../../.." })).status, 403);
  assert.equal((await send("one", bob, { chunkIndex: "4", offset: "99" })).status, 409);
  assert.deepEqual(await left(), []);
});

test("one request can not bring more than a hundred megabytes", async () => {
  const { status, body } = await send("one", bob, {}, 100 * MB + 1);
  assert.equal(status, 413);
  assert.match(body.error, /too large to send in one go/);
  assert.deepEqual(await left(), []);
  assert.deepEqual(inFolder(), ["index.js"]);
  assert.equal((await send("one", bob, {}, 11 * MB)).status, 200);
});

/** A piece of a file as the page sends it, a thousand letters long. */
const piece = (uploadId: string, index: number, letter: string) => {
  const form = new FormData();
  for (const [name, value] of Object.entries({ uploadId, chunkIndex: String(index), offset: String(index * 1000), fileName: "a.bin", path: "/" })) form.set(name, value);
  form.set("chunk", new Blob([letter.repeat(1000)]), "blob");
  return panel.request("POST", "/api/servers/one/files/upload-chunk", { as: bob, form });
};
const finish = (uploadId: string) => panel.request("POST", "/api/servers/one/files/upload-complete", { as: bob, body: { uploadId, fileName: "a.bin", path: "/", totalChunks: 2, size: 2000 } });

test("two files of the same name that are sent at once do not get into each other", async () => {
  const [mine, theirs] = ["0a".repeat(16), "0b".repeat(16)];
  for (const [index, id, letter] of [[0, mine, "A"], [0, theirs, "B"], [1, mine, "A"], [1, theirs, "B"]] as const) {
    assert.equal((await piece(id, index, letter)).status, 200, `piece ${index} of ${letter}`);
  }
  assert.equal((await finish(mine)).status, 200);
  assert.ok(read("servers/one/a.bin") === "A".repeat(2000));
  assert.equal((await finish(theirs)).status, 200);
  assert.ok(read("servers/one/a.bin") === "B".repeat(2000), "who finishes last wins, with a whole file");
  assert.deepEqual(inFolder(), ["a.bin", "index.js"]);
});

test("what an upload left there that nobody goes on with goes when the file is sent again, and nothing else does", async () => {
  const [now, other, own] = ["a.bin.4567cdef.part", "b.bin.0123abcd.part", "a.bin.notes.part"];
  const old = Array.from({ length: 40 }, (_, i) => `a.bin.0123ab${i + 10}.part`);
  const [anHourAgo, twoDaysAgo] = [1, 48].map((hours) => new Date(Date.now() - hours * 3_600_000));
  const forgotten = "world-import-1798158615228.zip.0123abcd.part"; // of a name that never comes again
  write(`servers/one/${forgotten}`, "half");
  write("servers/one/notes.part", "somebody's own");
  for (const name of [forgotten, "notes.part"]) fs.utimesSync(path.join(SANDBOX, ".data/servers/one", name), twoDaysAgo, twoDaysAgo);
  for (const name of [...old, now, other, own]) {
    write(`servers/one/${name}`, "half");
    if (name !== now) fs.utimesSync(path.join(SANDBOX, ".data/servers/one", name), anHourAgo, anHourAgo);
  }
  const begun = await Promise.all(["0a", "0b", "0c", "0d", "0e", "0f"].map((id) => piece(id.repeat(16), 0, id)));
  for (const { status, body } of begun) assert.equal(status, 200, JSON.stringify(body));
  assert.deepEqual(inFolder(), [...["0a", "0b", "0c", "0d", "0e", "0f"].map((id) => `a.bin.${id.repeat(4)}.part`), now, own, other, "index.js", "notes.part"].sort());
});
