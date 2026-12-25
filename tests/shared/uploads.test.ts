import test from "node:test";
import assert from "node:assert/strict";
import { CHUNK_SIZE, bytesSent, chunksIn, newUploadId, partName, partOf } from "../../src/shared/uploads";

test("a file is sent in pieces of ten megabytes, and even an empty one is sent", () => {
  assert.equal(chunksIn(CHUNK_SIZE), 1);
  assert.equal(chunksIn(CHUNK_SIZE + 1), 2);
  assert.equal(chunksIn(1), 1);
  assert.equal(chunksIn(0), 1); // the server refuses an upload of no pieces
});

test("no more is shown as sent than the file holds", () => {
  const size = CHUNK_SIZE + 3_000_000; // the second piece is the short one
  assert.equal(bytesSent(0, 0, size), 0);
  assert.equal(bytesSent(0, 4_000_000, size), 4_000_000);
  assert.equal(bytesSent(1, 0, size), CHUNK_SIZE);
  assert.equal(bytesSent(2, 0, size), size);
  assert.equal(bytesSent(1, 3_000_400, size), size); // what travels is a little more than the piece itself
});

test("the unfinished file says which file it becomes and which upload it is of", () => {
  const part = partName("my.world.zip", "0123abcd".repeat(4));
  assert.equal(part, "my.world.zip.0123abcd.part");
  assert.deepEqual(partOf(part), { file: "my.world.zip", id: "0123abcd" });
  assert.equal(partName("my.world.zip", partOf(part)!.id!), part, "to send it again under that id takes its place");
  assert.deepEqual(partOf("my.world.zip.part"), { file: "my.world.zip", id: undefined }, "from an older panel");
  assert.equal(partName("a", "../../x"), "a.x.part");
});

test("an upload gets its id on a panel opened over plain http, where crypto.randomUUID does not exist", () => {
  const { randomUUID } = Crypto.prototype;
  delete (Crypto.prototype as any).randomUUID;
  try {
    const ids = Array.from({ length: 200 }, newUploadId);
    assert.ok(ids.every((id) => /^[0-9a-f]{32}$/.test(id)), ids[0]);
    assert.equal(new Set(ids).size, 200);
  } finally {
    Crypto.prototype.randomUUID = randomUUID;
  }
});
