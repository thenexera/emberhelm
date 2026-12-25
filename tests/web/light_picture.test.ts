import test from "node:test";
import assert from "node:assert/strict";
import { firstUnder, sizeWithin } from "../../src/web/lib/lightPicture.ts";

test("a picture larger than needed is made smaller and keeps its shape", () => {
  assert.deepEqual(sizeWithin(6000, 4000, 2560), { width: 2560, height: 1707 });
  assert.deepEqual(sizeWithin(3000, 4000, 2560), { width: 1920, height: 2560 });
});

test("a small picture is never made larger", () => {
  assert.deepEqual(sizeWithin(1280, 720, 2560), { width: 1280, height: 720 });
});

test("the best quality that stays under the weight is taken", () => {
  const asked: number[] = [];
  const picture = firstUnder(500, (quality) => { asked.push(quality); return "x".repeat(Math.round(quality * 1000)); });
  assert.ok(picture.length <= 500, `${picture.length} characters`);
  assert.deepEqual(asked, [...asked].sort((a, b) => b - a), "the best quality is tried first");
  assert.equal(asked.length, new Set(asked).size);
  assert.ok(asked.slice(0, -1).every((quality) => quality * 1000 > 500), "it stops at the first that is light enough");
});

test("a picture that is never light enough is still a picture", () => {
  assert.equal(firstUnder(10, () => "a picture that stays heavy"), "a picture that stays heavy");
});
