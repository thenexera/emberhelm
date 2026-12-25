// How much room the files of a server take up.
import fs from "fs-extra";
import path from "path";
import { folderOf } from "./folders.js";
import { staysWithin } from "./serverFolder.js";

export const sizeOfFile = async (file: string) => (await fs.lstat(file).catch(() => null))?.size ?? 0;

/** The size of all files in a folder, in bytes. Links are neither followed nor counted. */
export async function sizeOf(folder: string): Promise<number> {
  let total = 0;
  const toDo = [folder];
  for (let next = toDo.pop(); next; next = toDo.pop()) {
    for (const entry of await fs.readdir(next, { withFileTypes: true }).catch(() => [])) {
      const place = path.join(next, entry.name);
      if (entry.isDirectory()) toDo.push(place);
      else if (entry.isFile()) total += await sizeOfFile(place);
    }
  }
  return total;
}

/** The size of a folder of a server, or 0 for a link that leads out of it. */
export const sizeWithin = async (serverDir: string, folder: string): Promise<number> => (staysWithin(serverDir, folder) ? sizeOf(folder) : 0);

const GOOD_FOR_MS = 15_000;
const measured = new Map<string, { at: number; size: Promise<number> }>();

/** What all files of a server take up. To look through a large world takes a while, so a result is good for some seconds. */
export function sizeOfServer(id: string): Promise<number> {
  const last = measured.get(id);
  if (last && performance.now() - last.at < GOOD_FOR_MS) return last.size;
  const size = sizeOf(folderOf(id));
  measured.set(id, { at: performance.now(), size });
  return size;
}
