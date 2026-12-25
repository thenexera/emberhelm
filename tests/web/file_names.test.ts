import test from "node:test";
import assert from "node:assert/strict";
import { archiveProblem, freeName, inOrder, nameTaken } from "../../src/web/lib/fileNames.ts";

const folder = (name: string) => ({ name, isDirectory: true });
const file = (name: string) => ({ name, isDirectory: false });
const here = [file("eula.txt"), folder("plugins"), file("server10.log"), file("server2.log"), folder("World")];

test("a name that something in the folder already has is refused, and the message says what it is", () => {
  assert.equal(nameTaken("plugins", here), "There is already a folder called plugins here.");
  assert.equal(nameTaken("  eula.txt ", here), "There is already a file called eula.txt here.");
  assert.equal(nameTaken("plugins/", here), "There is already a folder called plugins here.");
});

test("capitals do not make it another name, because on Windows they are the same file", () => {
  assert.equal(nameTaken("world", here), "There is already a folder called World here.");
});

test("a new name is fine, and so is one inside a folder", () => {
  assert.equal(nameTaken("mods", here), "");
  assert.equal(nameTaken("plugins/Shop", here), "");
  assert.equal(nameTaken("", here), "");
});

test("renaming something may keep its own name or change its capitals", () => {
  assert.equal(nameTaken("world", here, "World"), "");
  assert.equal(nameTaken("plugins", here, "World"), "There is already a folder called plugins here.");
});

test("the name offered for a zip is one that is still free", () => {
  assert.equal(freeName("archive.zip", here), "archive.zip");
  assert.equal(freeName("archive.zip", [file("archive.zip"), file("Archive-2.zip")]), "archive-3.zip");
});

test("folders come first, then files, and numbers count as numbers", () => {
  assert.deepEqual(inOrder(here).map((item) => item.name), ["plugins", "World", "eula.txt", "server2.log", "server10.log"]);
});

test("only an archive can be imported, and a dropped folder is told to be zipped first", () => {
  for (const name of ["castle.zip", "Castle.ZIP", "castle.tar", "castle.tar.gz", "castle.tgz"]) assert.equal(archiveProblem(name), "", name);
  assert.equal(archiveProblem("castle.rar"), "castle.rar cannot be unpacked here. Use a .zip, .tar, .gz or .tgz file.");
  assert.equal(archiveProblem("level.dat"), "level.dat cannot be unpacked here. Use a .zip, .tar, .gz or .tgz file.");
  assert.equal(archiveProblem("castle", true), "castle is a folder. Zip it first, then drop the .zip here.");
  assert.equal(archiveProblem("castle.zip", true), "castle.zip is a folder. Zip it first, then drop the .zip here.");
});
