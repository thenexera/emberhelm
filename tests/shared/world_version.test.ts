import test from "node:test";
import assert from "node:assert/strict";
import { worldAge } from "../../src/shared/worldVersion";

test("a world is compared with the server number by number, the first one first", () => {
  assert.equal(worldAge("1.21.10", "1.21.10"), "same");
  assert.equal(worldAge("1.20.4", "1.21.10"), "older");
  assert.equal(worldAge("1.21.10", "1.20.4"), "newer");
  // Minecraft counts by year since 26.1. The second number alone says the opposite of what is true here.
  assert.equal(worldAge("1.21.10", "26.3"), "older");
  assert.equal(worldAge("26.2", "1.21.10"), "newer");
  assert.equal(worldAge("26.1", "26.1"), "same");
});

test("the last number counts too: a world cannot go back to an earlier patch either", () => {
  assert.equal(worldAge("1.21.4", "1.21.10"), "older");
  assert.equal(worldAge("1.21.10", "1.21.4"), "newer");
  assert.equal(worldAge("1.21", "1.21.0"), "same");
  assert.equal(worldAge("1.21.1", "1.21"), "newer");
});

test("nothing is claimed about a version that has no numbers to compare", () => {
  assert.equal(worldAge("Unknown", "1.21.10"), "unknown");
  assert.equal(worldAge("25w14a", "1.21.10"), "unknown");
  assert.equal(worldAge("1.21.10", "latest"), "unknown");
  assert.equal(worldAge(undefined, undefined), "unknown");
});
