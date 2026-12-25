import fs from "fs-extra";
import path from "path";
import { sizeOf, sizeOfFile, sizeWithin } from "../files/diskUse.js";
import { backupsOf, folderOf } from "../files/folders.js";
import { removeWithin, staysWithin } from "../files/serverFolder.js";
import { findWorldDirs } from "./world.js";

/** What takes up how much room on a server, for its console page. */
export async function storageOf(id: string) {
  const folder = folderOf(id);
  const of = (name: string) => sizeWithin(folder, path.join(folder, name));
  const [total, worlds, plugins, mods, logs, backups] = await Promise.all([
    sizeOf(folder),
    findWorldDirs(folder).then((dirs) => Promise.all(Object.values(dirs ?? {}).map((dir) => sizeWithin(folder, dir)))),
    of("plugins"), of("mods"), of("logs"),
    sizeOf(backupsOf(id)),
  ]);
  const worldsBytes = worlds.reduce((sum, size) => sum + size, 0);
  const addonsBytes = plugins + mods;
  return {
    worldsBytes, addonsBytes, logsBytes: logs, backupsBytes: backups,
    otherBytes: Math.max(0, total - worldsBytes - addonsBytes - logs),
    totalServerBytes: total,
    totalWithBackupsBytes: total + backups,
  };
}

/** Deletes the logs of earlier starts. The one that is being written stays. */
export async function deleteOldLogs(serverDir: string): Promise<{ removed: number; freedBytes: number }> {
  const logs = path.join(serverDir, "logs");
  const done = { removed: 0, freedBytes: 0 };
  if (!staysWithin(serverDir, logs)) return done;
  for (const entry of await fs.readdir(logs, { withFileTypes: true }).catch(() => [])) {
    if (!entry.isFile() || !/\.(gz|log\.\d+)$/i.test(entry.name)) continue;
    const file = path.join(logs, entry.name);
    const size = await sizeOfFile(file);
    await removeWithin(serverDir, file);
    done.removed++;
    done.freedBytes += size;
  }
  return done;
}
