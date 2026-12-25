// Where the world of a server is, and what its files say about it.
import fs from "fs-extra";
import path from "path";
import nbt from "prismarine-nbt";
import { sizeWithin } from "../files/diskUse.js";
import { resolveWithin } from "../files/pathSafe.js";
import { readTextWithin, readWithin, removeWithin, writeWithin } from "../files/serverFolder.js";
import { Refused } from "../panel/refused.js";

const BAD_NAME = "The level-name in server.properties must be a folder inside this server.";

async function getLevelName(serverDir: string): Promise<string> {
  const properties = await readTextWithin(serverDir, path.join(serverDir, "server.properties")) ?? "";
  return properties.match(/^level-name=(.*)$/m)?.[1].trim() || "world";
}

export async function setLevelName(serverDir: string, name: string): Promise<void> {
  const file = path.join(serverDir, "server.properties");
  const properties = await readTextWithin(serverDir, file) ?? "";
  await writeWithin(serverDir, file, /^level-name=.*$/m.test(properties)
    ? properties.replace(/^level-name=.*$/m, () => `level-name=${name}`)
    : `${properties}${properties && !properties.endsWith("\n") ? "\n" : ""}level-name=${name}\n`);
}

/**
 * The folders of the world with this name. Paper before 26 keeps the Nether and The End beside it. Anybody who may
 * change files can write any name into server.properties, so this gives null unless it is a folder inside the server's.
 */
export function resolveWorldDirs(serverDir: string, name: string) {
  const world = resolveWithin(serverDir, name);
  if (!world || world === path.resolve(serverDir)) return null;
  return { world, nether: `${world}_nether`, end: `${world}_the_end` };
}
type WorldDirs = NonNullable<ReturnType<typeof resolveWorldDirs>>;

/** The folders of the world that a server is set to, or null when its settings name none that can be used. */
export const findWorldDirs = async (serverDir: string): Promise<WorldDirs | null> => resolveWorldDirs(serverDir, await getLevelName(serverDir));

/** The same for work that cannot go on without them. */
export async function worldDirsOf(serverDir: string): Promise<WorldDirs> {
  const dirs = await findWorldDirs(serverDir);
  if (!dirs) throw new Refused(400, BAD_NAME);
  return dirs;
}

/** A world left locked by a server that was cut off would keep it from starting again. */
export async function clearSessionLocks(serverDir: string): Promise<void> {
  for (const folder of Object.values(await findWorldDirs(serverDir) ?? {})) await removeWithin(serverDir, path.join(folder, "session.lock")).catch(() => {});
}

/** Every folder that the Nether or The End can be in: beside the world (Paper before 26), or inside it (the others, and since 26 all). */
const dimensionDirs = (dirs: WorldDirs, dimension: "nether" | "end"): string[] => dimension === "nether"
  ? [dirs.nether, path.join(dirs.world, "DIM-1"), path.join(dirs.world, "dimensions", "minecraft", "the_nether")]
  : [dirs.end, path.join(dirs.world, "DIM1"), path.join(dirs.world, "dimensions", "minecraft", "the_end")];

/** Deletes a dimension of a stopped server, or its whole world folder. The game makes it anew. */
export async function deleteDimension(serverDir: string, dimension: "world" | "nether" | "end"): Promise<void> {
  const dirs = await worldDirsOf(serverDir);
  for (const dir of dimension === "world" ? [dirs.world] : dimensionDirs(dirs, dimension)) await removeWithin(serverDir, dir);
}

/** What is in a level.dat, or nothing when it cannot be read. Do not promisify nbt.parse: that gives something else. */
async function readLevel(file: Buffer | null): Promise<any> {
  if (!file) return undefined;
  const level: any = await nbt.parse(file).then(({ parsed }) => parsed, () => null);
  return level?.value?.Data?.value;
}

/** A 64-bit number the way the game writes it: two halves. */
const seedText = (raw: any): string =>
  Array.isArray(raw) ? ((BigInt.asIntN(32, BigInt(raw[0])) << 32n) | BigInt.asUintN(32, BigInt(raw[1]))).toString() : String(raw ?? "");

/** Since 26 the seed has a file of its own. Paper keeps it with the overworld, the others beside level.dat. */
async function seedOfItsOwnFile(serverDir: string, world: string): Promise<string> {
  for (const folder of ["data", "dimensions/minecraft/overworld/data"]) {
    const file = await readWithin(serverDir, path.join(world, folder, "minecraft", "world_gen_settings.dat"));
    const settings: any = file && await nbt.parse(file).then(({ parsed }) => parsed, () => null);
    const seed = settings?.value?.data?.value?.seed;
    if (seed) return seedText(seed.value);
  }
  return "";
}

/** The version of the game that last saved the server's world: undefined when its files do not say, null when there is no world yet. */
export async function savedWorldVersion(serverDir: string): Promise<string | undefined | null> {
  const dirs = await findWorldDirs(serverDir);
  const file = dirs && await readWithin(serverDir, path.join(dirs.world, "level.dat"));
  return file ? (await readLevel(file))?.Version?.value?.Name?.value : null;
}

/** What the world page shows. */
export async function worldDetails(serverDir: string) {
  const dirs = await worldDirsOf(serverDir);
  const level = await readLevel(await readWithin(serverDir, path.join(dirs.world, "level.dat")));
  const placeOf = (dir: string) => path.relative(serverDir, dir).split(path.sep).join("/");
  const partIn = async (places: string[]) => {
    const found = places.filter((dir) => fs.existsSync(dir));
    const sizes = await Promise.all(found.map((dir) => sizeWithin(serverDir, dir)));
    return { folder: placeOf(found[0] ?? places[0]), exists: found.length > 0, sizeBytes: sizes.reduce((sum, size) => sum + size, 0) };
  };
  const [overworld, nether, end] = await Promise.all([partIn([dirs.world]), partIn(dimensionDirs(dirs, "nether")), partIn(dimensionDirs(dirs, "end"))]);
  return {
    levelName: await getLevelName(serverDir),
    worldName: level?.LevelName?.value || placeOf(dirs.world),
    worldVersion: level?.Version?.value?.Name?.value || "Unknown",
    seed: seedText(level?.WorldGenSettings?.value?.seed?.value ?? level?.RandomSeed?.value) || await seedOfItsOwnFile(serverDir, dirs.world),
    exists: overworld.exists,
    dimensions: { overworld, nether, end },
  };
}
