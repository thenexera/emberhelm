import path from "path";

/** Everything that the panel keeps: its records, the files of the servers and their backups. */
export const DATA = path.join(process.cwd(), ".data");

/** For what is still being made. A panel that starts clears it. */
export const TEMP = path.join(DATA, "temp");

export const folderOf = (serverId: string) => path.join(DATA, "servers", serverId);
export const backupsOf = (serverId: string) => path.join(DATA, "backups", serverId);

/** In the folder of a server that runs without a container: what its program has printed. */
export const CONSOLE_LOG = "panel.log";
