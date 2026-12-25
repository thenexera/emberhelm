import { Router } from "express";
import fs from "fs-extra";
import path from "path";
import { backupsOf } from "../../files/folders.js";
import { makeBackup, restoreFrom } from "../../files/backups.js";
import { fileIn } from "../../files/serverFolder.js";
import { giveFolderToServer } from "../../game/docker/containers.js";
import { leaveNote } from "../../game/notes.js";
import { isServerRunning } from "../../game/runtime.js";
import { KEPT_SETTINGS, cannotOpen } from "../../game/versionChange.js";
import { savedWorldVersion } from "../../game/world.js";
import { Refused } from "../../panel/refused.js";
import { saveServer } from "../../store/servers.js";
import { type ServerAsk, alone, note, onServer, sendDownload } from "../ask.js";

export const backups = Router();

backups.get("/:id/backups", onServer("backup", async ({ id }) => {
  const names = (await fs.readdir(backupsOf(id)).catch(() => [])).filter((name) => name.endsWith(".zip"));
  const list = await Promise.all(names.map(async (filename) => {
    const stat = await fs.stat(path.join(backupsOf(id), filename)).catch(() => null); // deleted meanwhile
    return stat && { filename, size: stat.size, createdAt: stat.birthtime };
  }));
  return list.filter((backup) => backup !== null).sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
}));

backups.post("/:id/backups", onServer("backup", async (ask) => {
  const filename = `backup-${new Date().toISOString().replace(/[:.]/g, "-")}.zip`;
  await makeBackup(ask.server, filename);
  await note(ask, "backup_created", `The backup "${filename}" was made.`, { category: "backup" });
  return { success: true, filename };
}));

/** The backup that a request names. */
async function backupIn({ req, id }: ServerAsk): Promise<{ filename: string; file: string }> {
  const filename = await fileIn(backupsOf(id), req.params.filename);
  if (!filename) throw new Refused(404, "This backup is no longer there.");
  return { filename, file: path.join(backupsOf(id), filename) };
}

backups.get("/:id/backups/:filename", onServer("backup", async (ask) => {
  const { filename, file } = await backupIn(ask);
  await sendDownload(ask.res, file, filename);
}));

backups.delete("/:id/backups/:filename", onServer("backup", async (ask) => {
  const { filename, file } = await backupIn(ask);
  await fs.remove(file);
  await note(ask, "backup_deleted", `The backup "${filename}" was deleted.`, { category: "backup" });
}));

// Alone: nobody can start the server while its files are being put back.
backups.post("/:id/backups/:filename/restore", onServer("backup", alone(async (ask) => {
  const { server, id, folder } = ask;
  const { filename, file } = await backupIn(ask);
  if (await isServerRunning(server)) throw new Refused(400, "Stop the server before you restore a backup.");

  const kept = await restoreFrom(id, file);
  const settings = Object.fromEntries(KEPT_SETTINGS.filter((key) => kept?.[key] !== undefined).map((key) => [key, kept![key]]));
  Object.assign(server, settings);
  if (kept) await saveServer(id, settings);

  const savedBy = await savedWorldVersion(folder).catch(() => null);
  if (savedBy && cannotOpen(server.version, savedBy)) {
    await leaveNote(server, "This server cannot open its world.",
      `The world in the backup was saved by ${savedBy}, and ${server.version} cannot open it. Set the version to ${savedBy} in the settings before you start the server.`);
  }
  await giveFolderToServer(folder);
  await note(ask, "backup_restored", `The backup "${filename}" was restored.`, { category: "backup", severity: "warning" });
})));
