import AdmZip from "adm-zip";
import fs from "fs-extra";
import path from "path";
import { isProxy } from "../../../shared/software.js";
import { openWithin, readWithin } from "../../files/serverFolder.js";
import { newestRelease } from "./catalogue.js";

/** What the game wrote into its log when it last started. The line is near the top, and a log can grow to any size. */
async function versionInLog(folder: string): Promise<string | undefined> {
  let fd: number;
  try {
    fd = openWithin(folder, path.join(folder, "logs", "latest.log"));
  } catch {
    return undefined; // it has not run yet
  }
  try {
    const top = Buffer.alloc(256 * 1024);
    const { bytesRead } = await fs.read(fd, top, 0, top.length, 0);
    return /Starting minecraft server version (\S+)/i.exec(top.toString("utf8", 0, bytesRead))?.[1];
  } finally {
    fs.closeSync(fd);
  }
}

/** The version the panel has downloaded for a server that it runs without Docker. */
async function versionInJar(folder: string): Promise<string | undefined> {
  try {
    const jar = await readWithin(folder, path.join(folder, "server.jar"));
    return jar ? JSON.parse(new AdmZip(jar).readAsText("version.json")).id : undefined;
  } catch {
    return undefined; // not every program says so
  }
}

/** The game version a server runs. One that is set to "latest" is asked, and before its first start it is the newest release. Empty for a proxy. */
export async function gameVersionOf(server: any, folder: string): Promise<string> {
  if (isProxy(server.type)) return "";
  const set = String(server.version ?? "").trim();
  if (/^\d/.test(set)) return set;
  return (await versionInLog(folder)) ?? (server.runtimeType === "local" ? await versionInJar(folder) : undefined) ?? (await newestRelease());
}
