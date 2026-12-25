import path from "path";
import fs from "fs-extra";
import { panelEvents } from "../panel/events.js";
import { createZipArchive } from "./archive.js";
import { unpackBackup } from "./extract.js";
import { inPlainWords } from "../panel/plainWords.js";
import { readTextWithin, removeWithin } from "./serverFolder.js";
import { recordAuditEvent } from "../panel/audit.js";
import { findServer } from "../store/servers.js";
import { isGame } from "../../shared/software.js";
import { DATA, TEMP, backupsOf, folderOf } from "./folders.js";
import { attachServerRuntimeSocket, getServerRuntimeStatus, sendServerRuntimeCommand } from "../game/runtime.js";

/** The file in a backup that holds the settings of the server from before a change. */
const SETTINGS_FILE = "server_config_snapshot.json";

/** Servers whose files are being packed (with how many times at once), and those that are being restored. */
const packing = new Map<string, number>();
const restoring = new Set<string>();

/**
 * Has a running Minecraft server write its world to the disk, which it otherwise does only every few minutes. When it
 * does not answer in time, the backup holds what was written last.
 */
export async function saveWorld(server: any, waitMs = 30_000): Promise<void> {
  if (!isGame(server.type)) return;
  if (!(await getServerRuntimeStatus(server))?.State?.Running) return;
  await attachServerRuntimeSocket(server);
  await new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      panelEvents.off("log", heard);
      resolve();
    };
    const heard = (serverId: string, text: string) => {
      if (serverId === server.id && /Saved the (game|world)/i.test(text)) done();
    };
    const timer = setTimeout(done, waitMs);
    panelEvents.on("log", heard);
    sendServerRuntimeCommand(server, "save-all flush").catch(done);
  });
}

/** Makes a backup of a server, running or not, and says how large it is. Before a change, it also keeps the settings that restoring it brings back. */
export async function makeBackup(server: any, filename: string, settings?: object): Promise<{ sizeBytes: number }> {
  const { id } = server;
  if (restoring.has(id)) throw new Error("A backup is being restored on this server. Make a new one when that is done.");
  packing.set(id, (packing.get(id) ?? 0) + 1);
  try {
    await saveWorld(server).catch(() => {});
    const file = path.join(backupsOf(id), filename);
    await fs.ensureDir(path.dirname(file));
    await fs.ensureDir(folderOf(id));
    // A file of this name in the server's folder is from somebody who may change files, and not settings.
    await createZipArchive(folderOf(id), file, settings
      ? { level: 9, without: SETTINGS_FILE, extraEntries: [{ name: SETTINGS_FILE, content: JSON.stringify(settings, null, 2) }] } : { level: 9 });
    return { sizeBytes: (await fs.stat(file)).size };
  } catch (error: any) {
    throw new Error(inPlainWords(error.message));
  } finally {
    const left = packing.get(id)! - 1;
    if (left > 0) packing.set(id, left);
    else packing.delete(id);
  }
}

/** Puts a server's files back to what a backup holds. The server must not run meanwhile. Gives the settings that a backup from before a change has kept. */
export async function restoreFrom(serverId: string, backupPath: string): Promise<Record<string, unknown> | null> {
  if (packing.has(serverId)) throw new Error("A backup of this server is being made. Restore this one when that is done.");
  if (restoring.has(serverId)) throw new Error("A backup is being restored on this server already.");
  restoring.add(serverId);
  try {
    const folder = folderOf(serverId), file = path.join(folder, SETTINGS_FILE);
    await unpackBackup(backupPath, folder);
    if (!/^pre-version-/.test(path.basename(backupPath))) return null; // in any other, this is just one of the server's files
    const kept = await readTextWithin(folder, file);
    if (kept === null) return null;
    await removeWithin(folder, file);
    try {
      const settings = JSON.parse(kept);
      return settings && typeof settings === "object" ? settings : null;
    } catch {
      return null;
    }
  } finally {
    restoring.delete(serverId);
  }
}

/** Deletes what a panel that was stopped in the middle of its work has left behind: everything from before `startedAt`. */
export async function clearUnfinishedWork(startedAt: number): Promise<void> {
  const clear = async (file: string): Promise<boolean> => {
    const isOld = await fs.stat(file).then((stat) => stat.mtimeMs < startedAt, () => false);
    if (isOld) await fs.remove(file);
    return isOld;
  };
  for (const name of await fs.readdir(TEMP).catch(() => [])) await clear(path.join(TEMP, name)).catch(() => {});
  for (const serverId of await fs.readdir(path.join(DATA, "backups")).catch(() => [])) {
    for (const name of await fs.readdir(backupsOf(serverId)).catch(() => [])) {
      if (!name.endsWith(".zip.part") || !(await clear(path.join(backupsOf(serverId), name)).catch(() => false))) continue;
      await recordAuditEvent({
        action: "backup_cut_off", category: "backup", targetId: serverId, targetName: (await findServer(serverId))?.name, severity: "warning",
        details: `The backup "${name.slice(0, -".part".length)}" was not finished, because the panel stopped while making it. It was deleted, so this backup does not exist.`,
      });
    }
  }
}
