import test from "node:test";
import assert from "node:assert/strict";
import { addonsOf, chosenJava, versionToShow, withOwnVersion } from "../../src/shared/softwareChoice.ts";

test("a server keeps its own version, also when the catalogue does not list it", () => {
  assert.equal(versionToShow(["1.21.11", "1.21.9"], "1.21.10", "1.21.10"), "1.21.10");
  assert.equal(versionToShow(["latest", "3.4.0-SNAPSHOT"], "3.4.0", "3.4.0"), "3.4.0");
  assert.equal(versionToShow([], "1.21.10", "1.21.10"), "1.21.10");
  assert.deepEqual(withOwnVersion(["latest", "3.3.0"], "3.4.0"), ["latest", "3.3.0", "3.4.0"], "the first one is what the panel recommends");
  assert.deepEqual(withOwnVersion(["1.21.11", "1.21.10"], "1.21.10"), ["1.21.11", "1.21.10"]);
});

test("back on its own software the server shows its own version again", () => {
  assert.equal(versionToShow(["1.21.11", "1.21.10"], "3.4.0", "1.21.10"), "1.21.10");
});

test("other software keeps the chosen version if it has it, or offers its newest", () => {
  assert.equal(versionToShow(["1.21.11", "1.21.10"], "1.21.10", null), "1.21.10");
  assert.equal(versionToShow(["3.4.0", "3.3.0"], "1.21.10", null), "3.4.0");
  assert.equal(versionToShow([], "1.21.10", null), "", "nothing is known about it, so nothing is chosen");
});

test("only a Java that somebody picked counts as picked", () => {
  assert.equal(chosenJava({ type: "PAPER", version: "1.21.10", javaVersion: "21" }), "", "the panel sets this one itself");
  assert.equal(chosenJava({ type: "PAPER", version: "1.21.10" }), "");
  assert.equal(chosenJava({ type: "PAPER", version: "1.21.10", javaVersion: "25" }), "25");
});

test("the panel knows what a server loads, so it can say what a change leaves behind", () => {
  assert.equal(addonsOf("paper"), "plugins");
  assert.equal(addonsOf("FABRIC"), "mods");
  assert.equal(addonsOf("VANILLA"), "");
});
