import test from "node:test";
import assert from "node:assert/strict";
import { isBeta, isStepDown, versionLines } from "../../src/web/lib/versionLines.ts";

/** The lines as they read in the open menu: "26.x: 26.4 26.3". */
const read = (software: string, versions: string[]) =>
  versionLines(software, versions).map((line) => `${line.label}: ${line.versions.join(" ")}`);

test("the newest version stands first, whatever order the list came in", () => {
  assert.deepEqual(read("paper", ["26.3", "26.1", "26.1.2", "26.4.1", "26.4", "1.21.9", "1.21.10", "1.21"]), [
    "26.x: 26.4.1 26.4 26.3 26.1.2 26.1",
    "1.21.x: 1.21.10 1.21.9 1.21",
  ]);
});

test("everything from 1.7 to 1.11 shares one group, and each line names its Java", () => {
  assert.deepEqual(read("spigot", ["1.12.2", "1.11.2", "1.10.2", "1.8.8", "1.7.10"]), [
    "1.12.x: 1.12.2",
    "1.7 to 1.11: 1.11.2 1.10.2 1.8.8 1.7.10",
  ]);
  assert.deepEqual(versionLines("fabric", ["1.16.5", "1.21.1", "26.3", "1.8.8"]).map((line) => line.java), ["Java 25+", "Java 21", "Java 8 or 11", "Java 8"]);
});

test("a line that is newer than this panel gets a group of its own, not the one for the oldest", () => {
  assert.deepEqual(read("paper", ["26.3", "27.1", "1.8.8"]), ["27.x: 27.1", "26.x: 26.3", "1.7 to 1.11: 1.8.8"]);
});

test("a proxy or another app has no Minecraft lines: its own versions stay one list", () => {
  for (const [software, versions] of [
    ["velocity", ["latest", "3.3.0-SNAPSHOT"]],
    ["bungeecord", ["latest"]],
    ["nodejs", ["22", "20"]],
    ["PYTHON", ["3.12", "3.9"]],
  ] as const) assert.deepEqual(versionLines(software, [...versions]), [], software);
});

test("'latest' is no line of its own, and when it is all there is it is not hidden in one", () => {
  assert.deepEqual(read("paper", ["latest", "26.3"]), ["26.x: 26.3"]);
  assert.deepEqual(versionLines("paper", ["latest"]), []);
});

test("only a change to an older Minecraft is a step down", () => {
  const change = (from: [string, string], to: [string, string]) => isStepDown({ type: from[0], version: from[1] }, { type: to[0], version: to[1] });
  assert.ok(change(["PAPER", "1.21.10"], ["PURPUR", "1.21.9"]));
  assert.ok(change(["FABRIC", "26.3"], ["FABRIC", "1.21.11"]));
  assert.ok(!change(["PAPER", "1.21.9"], ["PAPER", "1.21.10"]));
  assert.ok(!change(["PAPER", "1.21.4"], ["FABRIC", "1.21.4"]));
  assert.ok(!change(["VELOCITY", "3.4.0"], ["PAPER", "1.21.4"]), "the version of a proxy says nothing about a world");
  assert.ok(!change(["PAPER", "latest"], ["PAPER", "1.21.4"]) && !change(["PAPER", "1.21.4"], ["PAPER", ""]));
});

test("the panel lists the newest finished version first, so whatever is newer than that is a beta", () => {
  const betas = (versions: string[]) => versions.filter((version) => isBeta(versions, version));
  assert.deepEqual(betas(["26.3", "26.4.1", "26.4", "26.1.2", "1.21.10"]), ["26.4.1", "26.4"]);
  assert.deepEqual(betas(["1.21.10", "26.1", "1.21.9"]), ["26.1"]);
  assert.deepEqual(betas(["26.3", "26.2", "1.8.8"]), []);
  assert.deepEqual(betas(["latest", "3.3.0-SNAPSHOT"]), []);
});
