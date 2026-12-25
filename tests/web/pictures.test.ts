import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { ISLANDS } from "../../src/shared/islands.ts";
import { ARRIVAL_LIGHTS, ARRIVAL_SCENES, FILE_ART, SPOTS, THINGS, fileArt, softwareArt, SOFTWARE_ART } from "../../src/web/lib/pictures.ts";

const assets = path.resolve(import.meta.dirname, "../../src/web/assets");
const listed = (folder: string) => (existsSync(path.join(assets, folder)) ? readdirSync(path.join(assets, folder)).sort() : []);
const kilobytes = (file: string) => statSync(path.join(assets, file)).size / 1024;

/** Width and height, read from the start of a WebP file. */
function size(file: string): [number, number] {
  const b = readFileSync(path.join(assets, file));
  assert.equal(b.toString("latin1", 0, 4) + b.toString("latin1", 8, 12), "RIFFWEBP", `${file} is a WebP picture`);
  const kind = b.toString("latin1", 12, 16);
  if (kind === "VP8X") return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === "VP8L") { const bits = b.readUInt32LE(21); return [1 + (bits & 0x3fff), 1 + ((bits >> 14) & 0x3fff)]; }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

/** Width and height, read from the "ispe" box of an AVIF file. */
function avifSize(file: string): [number, number] {
  const b = readFileSync(path.join(assets, file)), at = b.indexOf("ispe", 0, "latin1");
  assert.ok(b.toString("latin1", 4, 12) === "ftypavif" && at > 0, `${file} is an AVIF picture`);
  return [b.readUInt32BE(at + 8), b.readUInt32BE(at + 12)];
}

test("every island has a moonlit picture and a lantern-light picture, and nothing is left over", () => {
  const wanted = Object.values(ISLANDS).flat().flatMap((name) => [`${name}.light.webp`, `${name}.webp`]).sort();
  assert.deepEqual(listed("islands"), wanted);
});

test("both pictures of an island are the same size, so the light falls in the right place", () => {
  for (const name of Object.values(ISLANDS).flat()) {
    assert.deepEqual(size(`islands/${name}.webp`), [720, 540], name);
    assert.deepEqual(size(`islands/${name}.light.webp`), [720, 540], `${name} light`);
  }
});

test("a page full of islands stays quick to load", () => {
  const pairs = Object.values(ISLANDS).flat().map((name) => ({ name, kb: kilobytes(`islands/${name}.webp`) + kilobytes(`islands/${name}.light.webp`) }));
  for (const { name, kb } of pairs) assert.ok(kb <= 150, `${name} is ${Math.round(kb)} KB`);
  const usual = pairs.reduce((sum, p) => sum + p.kb, 0) / pairs.length;
  assert.ok(usual <= 100, `an island is ${Math.round(usual)} KB on average`);
});

test("every small scene for an empty screen has its picture, and nothing is left over", () => {
  assert.deepEqual(listed("spots"), SPOTS.map((name) => `${name}.webp`).sort());
  for (const name of SPOTS) assert.ok(kilobytes(`spots/${name}.webp`) <= 60, name);
});

test("every kind of software has its object, and nothing is left over", () => {
  assert.deepEqual(listed("software"), SOFTWARE_ART.map((name) => `${name}.webp`).sort());
  for (const name of SOFTWARE_ART) assert.ok(kilobytes(`software/${name}.webp`) <= 16, name);
});

test("the dimensions and the machine have their objects, and nothing is left over", () => {
  assert.deepEqual(listed("things"), THINGS.map((name) => `${name}.webp`).sort());
  for (const name of THINGS) assert.ok(kilobytes(`things/${name}.webp`) <= 16, name);
});

test("every kind of file has its object, and nothing is left over", () => {
  assert.deepEqual(listed("files"), FILE_ART.map((name) => `${name}.webp`).sort());
  for (const name of FILE_ART) assert.ok(kilobytes(`files/${name}.webp`) <= 16, name);
});

test("every surface and view the styles ask for is there, and nothing is left over", () => {
  const styles = readFileSync(path.join(assets, "../index.css"), "utf8");
  const asked = new Set([...styles.matchAll(/url\("\.\/assets\/textures\/([^"]+)"\)/g)].map((found) => found[1]));
  assert.deepEqual(listed("textures"), [...asked].sort());
});

test("the view behind every page and the clouds under the islands load quickly", () => {
  for (const [name, most] of [["vista", 260], ["sea", 70]] as const) {
    const kb = Math.round(kilobytes(`textures/${name}.avif`));
    assert.ok(kb <= most, `the ${name} is ${kb} KB`);
  }
});

/** The moonlit picture of a scene in one shape, and one picture for each group of its lanterns. */
const layers = (scene: string, shape: string) => [`${scene}-${shape}.avif`, ...Array.from({ length: ARRIVAL_LIGHTS }, (_, i) => `${scene}-${shape}.light${i + 1}.avif`)];

test("signing in and creating an account each have a scene, wide and for a phone, with every group of lanterns, and nothing is left over", () => {
  assert.deepEqual([...ARRIVAL_SCENES], ["village", "castle"]);
  assert.deepEqual(listed("arrival"), ARRIVAL_SCENES.flatMap((scene) => ["wide", "phone"].flatMap((shape) => layers(scene, shape))).sort());
});

test("the lantern light of a scene fits its moonlit picture", () => {
  for (const scene of ARRIVAL_SCENES) for (const [shape, expected] of [["wide", [1920, 1200]], ["phone", [960, 720]]] as const) {
    for (const file of layers(scene, shape)) assert.deepEqual(avifSize(`arrival/${file}`), expected, file);
  }
});

test("a scene arrives quickly", () => {
  for (const scene of ARRIVAL_SCENES) for (const [shape, most] of [["wide", 500], ["phone", 200]] as const) {
    const total = Math.round(layers(scene, shape).reduce((sum, file) => sum + kilobytes(`arrival/${file}`), 0));
    assert.ok(total <= most, `the ${shape} ${scene} is ${total} KB`);
  }
});

test("software is recognised however its name is written, and anything unknown gets the plain block", () => {
  assert.equal(softwareArt("PAPER"), "paper");
  assert.equal(softwareArt("nodejs"), "nodejs");
  assert.equal(softwareArt("NODE"), "nodejs");
  assert.equal(softwareArt("PYTHON3"), "python");
  assert.equal(softwareArt("WATERFALL"), "bungeecord");
  assert.equal(softwareArt("BUKKIT"), "spigot");
  assert.equal(softwareArt("VANILLA"), "vanilla");
  assert.equal(softwareArt("something new"), "vanilla");
  assert.equal(softwareArt(undefined), "vanilla");
});

test("a file gets the object that says what it is, however its name is written", () => {
  const cases: [string, string][] = [
    ["server.jar", "jar"], ["world-backup.zip", "box"], ["logs.TAR.GZ", "box"], ["pack.mrpack", "box"], ["ViaVersion.jar.disabled", "jar"],
    ["eula.txt", "book"], ["latest.log", "book"], ["README.md", "book"],
    ["server.properties", "cog"], ["CONFIG.YML", "cog"], ["ops.json", "cog"], ["start.sh", "cog"],
    ["server-icon.png", "painting"], ["level.dat", "stone"], ["LICENSE", "stone"], [".gitignore", "stone"], ["", "stone"],
  ];
  for (const [name, art] of cases) assert.equal(fileArt(name, false), art, name);
});

test("a folder is a chest, and a folder that holds a world is that world", () => {
  const cases: [string, string][] = [
    ["plugins", "chest"], ["logs", "chest"], ["old.zip", "chest"], ["worldedit", "chest"],
    ["world", "overworld"], ["world_nether", "nether"], ["survival_nether", "nether"], ["DIM-1", "nether"], ["world_the_end", "end"], ["DIM1", "end"],
  ];
  for (const [name, art] of cases) assert.equal(fileArt(name, true), art, name);
});
