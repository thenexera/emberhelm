import fs from "fs-extra";
import path from "path";

/** Everything that the panel keeps: its records, the files of the servers and their backups. */
export const DATA = path.join(process.cwd(), ".data");

/** What the updater keeps, with copies of the records from before each update. */
export const UPDATES = path.join(process.cwd(), ".backup");

/**
 * Closes a folder to the other people who use this machine. One that is shared with a group on purpose stays as it is.
 * False when others can still look into it.
 */
export function closeToOthers(folder: string): boolean {
  if (process.platform === "win32" || !fs.existsSync(folder) || (fs.statSync(folder).mode & 0o007) === 0) return true;
  try {
    fs.chmodSync(folder, 0o700);
    return true;
  } catch {
    return false; // it belongs to somebody else, or its disk knows no rights
  }
}

/** Makes the panel's folder, if there is none. It holds passwords and keys, so it is closed. */
export function makeDataFolder(): boolean {
  fs.ensureDirSync(DATA, 0o700);
  return closeToOthers(DATA);
}

/** For what is still being made. A panel that starts clears it. */
export const TEMP = path.join(DATA, "temp");

export const folderOf = (serverId: string) => path.join(DATA, "servers", serverId);
export const backupsOf = (serverId: string) => path.join(DATA, "backups", serverId);

/** In the folder of a server that runs without a container: what its program has printed. */
export const CONSOLE_LOG = "panel.log";
