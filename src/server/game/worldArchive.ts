// Puts a world that somebody has uploaded as an archive in the place of a server's own.
import { randomUUID } from "crypto";
import fs from "fs-extra";
import path from "path";
import { createZipArchive, writeZip } from "../files/archive.js";
import { saveWorld } from "../files/backups.js";
import { extractArchive } from "../files/extract.js";
import { TEMP, backupsOf } from "../files/folders.js";
import { Refused } from "../panel/refused.js";
import { clearSessionLocks, resolveWorldDirs, setLevelName, worldDirsOf } from "./world.js";

const LEVEL_FILES = ["level.dat", "level.dat_old", "level.dat_mcr"];
/** How much a folder of this name says that it is part of a world. */
const FOLDERS: Record<string, number> = {
  region: 60, data: 25, datapacks: 25, advancements: 25, entities: 25, poi: 25, playerdata: 20, stats: 20,
  dimensions: 30, dim1: 30, "dim-1": 30,
};
const FILES: Record<string, number> = { "session.lock": 15, "uid.dat": 10, "icon.png": 10, "world_icon.jpeg": 10 };
const isRegion = (name: string) => /\.mc[ar]$/.test(name);

/** Finds the world in the folder that an archive was unpacked into: whatever looks most like one, however deep it is. */
async function findWorld(folder: string, depth = 0): Promise<{ folder: string; score: number } | null> {
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch(() => []);
  const [folders, files] = [true, false].map((wanted) => entries.filter((entry) => entry.isDirectory() === wanted).map(({ name }) => name));
  const [folderNames, fileNames] = [folders, files].map((names) => names.map((name) => name.toLowerCase()));
  const hasLevel = LEVEL_FILES.some((name) => fileNames.includes(name));

  let score = hasLevel ? 50 : 0;
  for (const name of folderNames) score += FOLDERS[name] ?? 0;
  for (const name of fileNames) score += FILES[name] ?? 0;
  if (fileNames.some(isRegion)) score += 60;
  if (folderNames.includes("db") && (hasLevel || fileNames.includes("levelname.txt"))) score += 70; // Bedrock
  const region = folders.find((name) => name.toLowerCase() === "region");
  if (region && (await fs.readdir(path.join(folder, region)).catch(() => [])).some((name) => isRegion(name.toLowerCase()))) score += 40;

  let best = score >= 20 ? { folder, score } : null;
  if (hasLevel || depth === 8) return best; // what is inside a world is a part of it, such as its dimensions since version 26
  for (const name of folders) {
    const found = await findWorld(path.join(folder, name), depth + 1);
    if (found && found.score > (best?.score ?? 0)) best = found;
  }
  return best;
}

/**
 * Puts a new world in the place of the old one. Paper keeps the Nether and The End in folders beside it, which come along
 * with the upload or, if it has none, must not be left over from the old world. The old one only goes once the new one
 * is there: that can fail, on a full disk for example.
 */
async function replaceWorld(from: string, to: string): Promise<void> {
  const aside = `_before_import_${Date.now()}`;
  const done: string[] = [];
  try {
    for (const beside of ["", "_nether", "_the_end"]) {
      const place = to + beside;
      if (await fs.pathExists(place)) await fs.rename(place, place + aside);
      done.push(place);
      if (await fs.pathExists(from + beside)) await fs.move(from + beside, place);
    }
  } catch (error: any) {
    for (const place of done) {
      await fs.remove(place);
      if (await fs.pathExists(place + aside)) await fs.rename(place + aside, place);
    }
    throw new Error(`The old world is still in its place, because the new one could not be put there: ${error.message}`);
  }
  for (const place of done) await fs.remove(place + aside);
}

/**
 * Takes the world out of an archive in the server's folder and has the stopped server use it, under this name. A backup
 * of everything comes first, and the archive goes when all is done.
 */
export async function importWorld(serverId: string, serverDir: string, archive: string, name: string): Promise<void> {
  const place = resolveWorldDirs(serverDir, name)?.world;
  if (!place) throw new Refused(400, "A world cannot have this name.");
  const unpacked = path.join(TEMP, `world-${randomUUID()}`);
  try {
    await extractArchive(archive, unpacked, serverDir);
    const found = await findWorld(unpacked);
    if (!found) throw new Refused(400, "There is no Minecraft world in this archive. It should hold a folder with level.dat and region in it.");

    const backup = path.join(backupsOf(serverId), `pre_world_import_${new Date().toISOString().replace(/[:.]/g, "-")}.zip`);
    await fs.ensureDir(path.dirname(backup));
    // Without the archive: it holds the new world, and it is deleted afterwards.
    await createZipArchive(serverDir, backup, { level: 9, without: path.relative(serverDir, archive).split(path.sep).join("/") }).catch(async (error) => {
      await fs.remove(backup).catch(() => {});
      throw new Error(`The world was not replaced, because the server's files could not be backed up first: ${error.message}`);
    });
    await replaceWorld(found.folder, place);
  } finally {
    void fs.remove(unpacked).catch(() => {}); // nobody has to wait for this
  }
  await fs.remove(archive);
  await setLevelName(serverDir, name);
  await clearSessionLocks(serverDir);
}

/** Packs the world of a server into a zip, and gives the name of its folder. */
export async function packWorld(server: any, serverDir: string, zip: string): Promise<string> {
  const { world, nether, end } = await worldDirsOf(serverDir);
  if (!fs.existsSync(world)) throw new Refused(404, "This server has no world yet. Start it once first.");
  await saveWorld(server).catch(() => {}); // then the world is as old as when the game last saved it
  // Paper before 26 keeps the Nether and The End beside the world. Without them, whoever imports this download loses both.
  const folders = [world, nether, end].filter((dir) => fs.existsSync(dir)).map((dir) => ({ target: dir, name: path.basename(dir) }));
  await writeZip(fs.createWriteStream(zip), serverDir, folders, { level: 6, intoFolder: path.dirname(zip) });
  return path.basename(world);
}
