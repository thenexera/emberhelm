import path from "path";
import fs from "fs-extra";
import { islandKind, pickIsland } from "../../shared/islands.js";
import { onEntries, readTextWithin, removeWithin, writeWithin } from "../files/serverFolder.js";
import { makeBackup } from "../files/backups.js";
import { folderOf } from "../files/folders.js";
import { isApp } from "../../shared/software.js";
import { allServers, saveServer } from "../store/servers.js";
import { staysInContainer } from "./docker/containers.js";
import { savesInFolder } from "./docker/images.js";
import { downloadJar, usesServerJar } from "./jarDownloader.js";
import { leaveNote } from "./notes.js";
import { createServerRuntime } from "./runtime.js";
import { keepProxy, proxyOf } from "./velocity.js";
import { findWorldDirs, savedWorldVersion } from "./world.js";

/** What belongs to one version only: what the software has unpacked for itself, and the settings that another one writes anew. */
const OF_ONE_VERSION = [
  "cache", ".paper-remapped", "libraries", "patches",
  "paper-global.yml", "paper-world-defaults.yml", "paper.yml", "config/paper-global.yml", "config/paper-world-defaults.yml", "spigot.yml", "bukkit.yml",
];

const inFileName = (version: unknown) => String(version || "old").replace(/[^A-Za-z0-9._-]/g, "_");
const isMinecraft = ({ type, dockerImage }: any) => !isApp(type) && savesInFolder(dockerImage);

/** What a change of version or runtime decides about a server. */
export const runtimeSettings = ({ version, type, island, javaVersion, dockerImage, startupCommand, runtimeType, containerId }: any) =>
  ({ version, type, island, javaVersion, dockerImage, startupCommand, runtimeType, containerId });

/** What the backup before a change keeps of a server besides its files, to put it back. Nothing else of it, least of all the key of its tunnel. */
export const KEPT_SETTINGS = ["version", "type", "island", "javaVersion", "dockerImage", "startupCommand"];
const settingsToKeep = (server: any) => Object.fromEntries(KEPT_SETTINGS.map((key) => [key, server[key] ?? null]));

/** Makes the backup before a change of version and gives its name. Without it, nothing may be changed. */
export async function backupBefore(server: any): Promise<string> {
  const filename = `pre-version-${inFileName(server.version)}-${Date.now()}.zip`;
  await makeBackup(server, filename, settingsToKeep(server)).catch((error) => {
    throw new Error(`Nothing was changed, because the backup before it could not be made. ${error.message}`);
  });
  return filename;
}

/** The versions before 26 cannot open a world that one since then has saved. */
export const cannotOpen = (version: unknown, savedBy: string) => Number.parseInt(savedBy) >= 26 && /^1\./.test(String(version));

/** Puts a world aside that the new version cannot open. The server starts with a new one. */
async function putWorldAside(server: any, version: string): Promise<{ words: string; putBack: () => Promise<void> } | null> {
  const serverDir = folderOf(server.id);
  const dirs = await findWorldDirs(serverDir);
  const saved = await savedWorldVersion(serverDir);
  if (!dirs || saved === null) return null;
  const by = saved ?? String(server.version);
  if (!cannotOpen(version, by)) return null;

  const move = (from: string, to: string) => onEntries(serverDir, [from, to], (a, b) => fs.rename(a, b));
  const moved: string[][] = [];
  const putBack = async () => { for (const [from, to] of moved.splice(0)) await move(to, from); };
  const end = `archive_${inFileName(by)}_${Date.now()}`;
  try {
    for (const [name, folder] of [["world", dirs.world], ["world_nether", dirs.nether], ["world_the_end", dirs.end]]) {
      if (!fs.existsSync(folder)) continue;
      const to = path.join(serverDir, `${name}_${end}`);
      await move(folder, to);
      moved.push([folder, to]);
    }
  } catch (error) {
    await putBack();
    throw error;
  }
  return { words: `Its world was saved by ${by}, and ${version} cannot open it. It is now in the folder world_${end}, and the server starts with a new one.`, putBack };
}

/**
 * Gives a stopped server another version, once its backup is made. The new container comes first, because that is what
 * can fail, then the world, then the record: when one of them fails, the server is what it was. What had to be done to
 * its world or its proxy, the server's page says.
 */
export async function takeVersion(server: any, next: any): Promise<void> {
  const { id } = server;
  if (islandKind(next.type) !== islandKind(server.type)) {
    next.island = pickIsland(next, (await allServers()).filter((other) => other.id !== id).map((other) => other.island));
  }
  if (!staysInContainer(server, next)) next.containerId = await createServerRuntime(next);
  const aside = isMinecraft(next) ? await putWorldAside(server, next.version) : null;
  try {
    await saveServer(id, runtimeSettings(next));
  } catch (error) {
    await aside?.putBack();
    throw error;
  }
  // At once: the rest takes a while, and the panel may be stopped meanwhile.
  if (aside) await leaveNote(next, "This server has a new world.", aside.words);
  if (!isMinecraft(next)) return;

  const serverDir = folderOf(id);
  const world = (await findWorldDirs(serverDir))?.world;
  const leftovers = OF_ONE_VERSION.map((name) => path.join(serverDir, name));
  // One of the version it had must not start under the name of the new one. When the same is installed again, it stays until the new file is there.
  const isSameSoftware = String(next.version) === String(server.version) && String(next.type).toUpperCase() === String(server.type).toUpperCase();
  if (usesServerJar(next) && !isSameSoftware) leftovers.push(path.join(serverDir, "server.jar"));
  if (world) leftovers.push(path.join(world, "data", "random_sequences.dat"));
  const proxy = await proxyOf(serverDir, server.version);
  const spigotFile = path.join(serverDir, "spigot.yml");
  const isBehindBungee = /^[ \t]+bungeecord:[ \t]*true\b/m.test(await readTextWithin(serverDir, spigotFile).catch(() => null) ?? "");
  for (const file of leftovers) {
    await removeWithin(serverDir, file).catch((error) => console.warn(`${file} could not be deleted:`, error.message));
  }
  const aboutProxy = proxy && await keepProxy(serverDir, next, proxy);
  if (aboutProxy) await leaveNote(next, "This server is no longer behind its proxy.", aboutProxy);
  // Without this, every player who comes from a BungeeCord or Waterfall proxy would be a new one to the server.
  if (isBehindBungee && ["PAPER", "PURPUR", "FOLIA", "SPIGOT"].includes(String(next.type || "PAPER").toUpperCase())) {
    await writeWithin(serverDir, spigotFile, "settings:\n  bungeecord: true\n").catch((error) => console.warn(`The connection of ${id} to BungeeCord could not be kept:`, error.message));
  }
  if (!usesServerJar(next)) return;
  await downloadJar(next.type, next.version, path.join(serverDir, "server.jar"))
    .catch((error) => console.warn(`The program of ${id} comes with its next start:`, error.message));
}
