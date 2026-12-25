// A modpack brings mods, their settings, and the version of the game that they are for.
import AdmZip from "adm-zip";
import { randomUUID } from "crypto";
import fs from "fs-extra";
import path from "path";
import { getJavaVersionForMinecraft } from "../../../shared/minecraftJava.js";
import { parseProperties, serializeProperties } from "../../../shared/serverProperties.js";
import { softwareLabel } from "../../../shared/serverStatus.js";
import { onlyInContainer } from "../../../shared/softwareChoice.js";
import { restoreFrom } from "../../files/backups.js";
import { TEMP, backupsOf } from "../../files/folders.js";
import { makeFolderWithin, readTextWithin, writeWithin } from "../../files/serverFolder.js";
import { Refused } from "../../panel/refused.js";
import type { SavedServer } from "../../store/servers.js";
import { leaveNote } from "../notes.js";
import { backupBefore, takeVersion } from "../versionChange.js";
import { mainFile, versionsOf } from "./catalogue.js";
import { fetchInto } from "./download.js";

/** The software that a pack names, as its own words for it have it. */
const LOADERS = { "fabric-loader": "FABRIC", neoforge: "NEOFORGE", "quilt-loader": "QUILT", forge: "FORGE" };

/** Where something of a pack belongs in the server's folder. Null when it would lead out of it. */
function placeFor(folder: string, name: string): string | null {
  const place = path.resolve(folder, name.replace(/\\/g, "/").replace(/^\/+/, ""));
  return place.startsWith(path.resolve(folder) + path.sep) ? place : null;
}

/** Puts the files into the server that lie in a folder of the pack. */
async function unpackPart(zip: AdmZip, part: string, folder: string): Promise<void> {
  for (const entry of zip.getEntries()) {
    const name = entry.entryName.replace(/\\/g, "/");
    const place = entry.isDirectory || !name.startsWith(part) ? null : placeFor(folder, name.slice(part.length));
    if (!place) continue;
    await makeFolderWithin(folder, path.dirname(place));
    await writeWithin(folder, place, entry.getData());
  }
}

async function unpack(folder: string, projectId: string, versionId: string | undefined, temp: string) {
  const versions = await versionsOf(projectId);
  const version = versionId ? versions.find(({ id }) => id === versionId) : versions[0];
  const file = version && mainFile(version);
  if (!file) throw new Refused(400, "This version of the pack is no longer in the catalogue. Choose another one.");
  const zip = new AdmZip(path.join(temp, await fetchInto(temp, temp, file.url, file.filename, ".mrpack")));
  const index = zip.getEntry("modrinth.index.json");
  if (!index) throw new Error("This file is no modpack.");
  const { files = [], dependencies = {} } = JSON.parse(index.getData().toString("utf8"));

  const skippedFiles: string[] = [];
  let downloadedCount = 0;
  for (const { path: name, env, downloads } of files) {
    if (env?.server === "unsupported") {
      skippedFiles.push(`${path.basename(String(name))} (client-only)`);
      continue;
    }
    const place = placeFor(folder, String(name));
    if (!place) continue;
    try {
      await fetchInto(folder, path.dirname(place), downloads?.[0], path.basename(place), /\.zip$/i.test(place) ? ".zip" : ".jar");
      downloadedCount++;
    } catch (error: any) {
      console.warn(`${name} of a modpack was not installed:`, error.message);
      skippedFiles.push(path.basename(place));
    }
  }
  await unpackPart(zip, "overrides/", folder);
  await unpackPart(zip, "server-overrides/", folder);
  const [, type] = Object.entries(LOADERS).find(([loader]) => dependencies[loader]) ?? [];
  return { version: version.versionNumber, downloadedCount, skippedFiles, type, gameVersion: dependencies.minecraft as string | undefined };
}

/** A pack's settings only fill in what the server's own say nothing about. */
function addSettings(own: string, packs: string): string {
  const mine = parseProperties(own);
  return serializeProperties(own, Object.fromEntries(Object.entries(parseProperties(packs)).filter(([key]) => !(key in mine))));
}

/** Installs a pack into a stopped server. When something goes wrong, the server has the files from before again. */
export async function installModpack(server: SavedServer, folder: string, projectId: string, versionId?: string) {
  const backup = await backupBefore(server);
  const temp = path.join(TEMP, `modpack-${randomUUID()}`);
  await fs.ensureDir(temp);
  try {
    const settings = path.join(folder, "server.properties");
    const own = await readTextWithin(folder, settings);
    const installed = await unpack(folder, projectId, versionId, temp);
    if (own !== null) await writeWithin(folder, settings, addSettings(own, await readTextWithin(folder, settings) ?? ""));

    const next: SavedServer = { ...server, type: installed.type ?? server.type, version: installed.gameVersion ?? server.version };
    if (server.runtimeType === "local" && onlyInContainer(next.type)) throw new Refused(400, `${onlyInContainer(next.type)} This server runs without one.`);
    if (next.type !== server.type || next.version !== server.version) {
      next.javaVersion = getJavaVersionForMinecraft(next.version, next.type);
      await takeVersion(server, next);
      await leaveNote(next, `This server is ${softwareLabel(next.type, next.version)} now.`,
        `The modpack needs that. Before, it was ${softwareLabel(server.type, server.version)}. A backup of every file from before is on the Backups page.`);
    }
    return installed;
  } catch (error: any) {
    await restoreFrom(server.id, path.join(backupsOf(server.id), backup)).catch((again) => {
      throw new Error(`${error.message} The files from before could not be put back: ${again.message} They are in the backup ${backup}.`);
    });
    throw error;
  } finally {
    await fs.remove(temp).catch(() => {});
  }
}
