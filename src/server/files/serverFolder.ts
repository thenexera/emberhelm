import { randomUUID } from "crypto";
import fs from "fs-extra";
import path from "path";

/*
 * A server's folder belongs to the program that runs in it and to everybody who may change its files. They can put a
 * link there at any moment, to any place on the machine, and the panel would follow it as the machine's administrator.
 * So whatever the panel does in such a folder goes through these functions, or through resolveWithin().
 */

const LINUX = process.platform === "linux";
export const { O_RDONLY, O_WRONLY, O_CREAT, O_EXCL, O_TRUNC, O_APPEND, O_DIRECTORY = 0, O_NOFOLLOW = 0, O_NONBLOCK = 0 } = fs.constants;

const isInside = (base: string, place: string) => place === base || place.startsWith(base + path.sep);
const leadsOut = () => Object.assign(new Error("This leads out of the server's folder."), { code: "EACCES" });

/** Where a path leads once every link on the way is followed, also when there is nothing at the end of it. */
function realPlace(target: string): string {
  const { root } = path.parse(target);
  const left = target.slice(root.length).split(path.sep);
  let place = root;
  let links = 0;
  while (left.length > 0) {
    const name = left.shift()!;
    if (name === "" || name === ".") continue;
    if (name === "..") {
      place = path.dirname(place);
      continue;
    }
    const next = path.join(place, name);
    let to: string;
    try {
      to = fs.readlinkSync(next);
    } catch (error: any) {
      // It is no link (EINVAL, UNKNOWN on Windows), or it is not there.
      if (!["EINVAL", "UNKNOWN", "ENOENT", "ENOTDIR"].includes(error.code)) throw error;
      place = next;
      continue;
    }
    if (++links > 40) throw leadsOut();
    const { root: start } = path.parse(to);
    if (start) place = start;
    left.unshift(...to.slice(start.length).split(path.sep));
  }
  return place;
}

/** Whether a path is inside baseDir once every link on the way is followed. */
export function staysWithin(baseDir: string, target: string): boolean {
  try {
    return isInside(realPlace(path.resolve(baseDir)), realPlace(path.resolve(target)));
  } catch {
    return false; // a circle of links, or a name that cannot exist
  }
}

/** The place that a path leads to. Throws when that is outside baseDir. */
export function realPathWithin(baseDir: string, target: string): string {
  if (!staysWithin(baseDir, target)) throw leadsOut();
  return realPlace(path.resolve(target));
}

/**
 * Keeps a folder open. What is done through the path that this gives happens in this very folder, whatever is put
 * in its place meanwhile: looking first and acting afterwards would leave time to swap the folder for a link.
 */
export function keepOpen(folder: string, flags = 0): { path: string; release: () => void } {
  if (!LINUX) return { path: folder, release: () => {} };
  const fd = fs.openSync(folder, O_RDONLY | O_DIRECTORY | flags);
  return { path: `/proc/self/fd/${fd}`, release: () => fs.closeSync(fd) };
}

/** The same, for a folder of a server. */
export function keepOpenWithin(baseDir: string, folder: string): { path: string; release: () => void } {
  const kept = keepOpen(folder);
  try {
    // For an open folder, this link says where it really is.
    const place = LINUX ? fs.readlinkSync(kept.path) : realPlace(path.resolve(folder));
    if (!isInside(realPlace(path.resolve(baseDir)), place)) throw leadsOut();
    return kept;
  } catch (error) {
    kept.release();
    throw error;
  }
}

/** Does something with entries of a server's folder themselves: a link is meant here, not what it leads to. */
export async function onEntries<T>(baseDir: string, targets: string[], work: (...places: string[]) => Promise<T>): Promise<T> {
  const kept: ReturnType<typeof keepOpen>[] = [];
  try {
    for (const target of targets) kept.push(keepOpenWithin(baseDir, path.dirname(target)));
    return await work(...targets.map((target, i) => path.join(kept[i].path, path.basename(target))));
  } finally {
    for (const folder of kept) folder.release();
  }
}

/** Who owns a folder. What the panel makes in it as an administrator is given to them, or the server could not change it. */
export function ownerOf(folder: string): { uid: number; gid: number } | null {
  return process.getuid?.() === 0 ? fs.statSync(folder) : null;
}

/**
 * Opens a file of a server, for reading unless `flags` say otherwise, and gives its number. The open file is what is
 * checked, so it does not matter what is put in its place afterwards. Only ordinary files are opened.
 */
export function openWithin(baseDir: string, target: string, flags: number = O_RDONLY, mode = 0o644): number {
  const place = realPlace(path.resolve(target));
  const folder = keepOpenWithin(baseDir, path.dirname(place));
  try {
    // O_NONBLOCK: opening a pipe would wait until somebody writes into it. Nothing is emptied before it is known to be a file.
    const fd = fs.openSync(path.join(folder.path, path.basename(place)), (flags & ~O_TRUNC) | O_NOFOLLOW | O_NONBLOCK, mode);
    try {
      if (!fs.fstatSync(fd).isFile()) throw Object.assign(new Error("This is not a file."), { code: "EISDIR" });
      if (flags & O_TRUNC) fs.ftruncateSync(fd);
      const owner = flags & O_CREAT ? ownerOf(folder.path) : null;
      if (owner) fs.fchownSync(fd, owner.uid, owner.gid);
      return fd;
    } catch (error) {
      fs.closeSync(fd);
      throw error;
    }
  } finally {
    folder.release();
  }
}

/** Does something with an open file or folder of a server, for what would follow a link when it is given a name. */
export async function onOpened<T>(baseDir: string, target: string, work: (fd: number) => Promise<T>): Promise<T> {
  return onEntries(baseDir, [realPathWithin(baseDir, target)], async (place) => {
    const fd = fs.openSync(place, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
    try {
      return await work(fd);
    } finally {
      fs.closeSync(fd);
    }
  });
}

/** What a file of a server holds, or null when there is no such file. */
export async function readWithin(baseDir: string, target: string): Promise<Buffer | null> {
  let fd: number;
  try {
    fd = openWithin(baseDir, target);
  } catch {
    return null;
  }
  try {
    return await fs.readFile(fd);
  } finally {
    fs.closeSync(fd);
  }
}

export async function readTextWithin(baseDir: string, target: string): Promise<string | null> {
  return (await readWithin(baseDir, target))?.toString("utf8") ?? null;
}

/** Writes a file of a server: over what is there, unless `flags` say otherwise. */
export async function writeWithin(baseDir: string, target: string, content: string | Buffer, flags: number = O_CREAT | O_TRUNC): Promise<void> {
  const data = Buffer.from(content as string);
  if (flags & O_TRUNC) return replaceWithin(baseDir, target, data);
  const fd = openWithin(baseDir, target, O_WRONLY | flags);
  try {
    await fs.writeFile(fd, data);
  } finally {
    fs.closeSync(fd);
  }
}

/** Something new in a folder gets its name only when it is complete. Until then what had this name stays as it was. */
async function putInPlace(place: string, make: (unfinished: string) => Promise<void>): Promise<void> {
  const unfinished = path.join(path.dirname(place), `.unfinished-${randomUUID()}`);
  try {
    await make(unfinished);
    const isFolder = (entry: string) => fs.lstat(entry).then((stat) => stat.isDirectory(), () => false);
    if ((await isFolder(place)) || (await isFolder(unfinished))) await removeEntry(place); // these are not replaced by a rename
    await fs.rename(unfinished, place);
  } catch (error) {
    await fs.remove(unfinished).catch(() => {});
    throw error;
  }
}

/** Writes a whole file of a server. On a full disk, writing over the old one would leave half of the new one and nothing of the old. */
async function replaceWithin(baseDir: string, target: string, data: Buffer): Promise<void> {
  await onEntries(baseDir, [realPathWithin(baseDir, target)], async (place) => {
    const before = await fs.lstat(place).catch(() => null);
    if (before && !before.isFile()) throw Object.assign(new Error("This is not a file."), { code: "EISDIR" });
    const owner = ownerOf(path.dirname(place));
    await putInPlace(place, async (unfinished) => {
      const fd = fs.openSync(unfinished, O_WRONLY | O_CREAT | O_EXCL | O_NOFOLLOW);
      try {
        await fs.writeFile(fd, data);
        if (owner) fs.fchownSync(fd, owner.uid, owner.gid);
        fs.fchmodSync(fd, before ? before.mode & 0o777 : 0o644);
      } finally {
        fs.closeSync(fd);
      }
    });
  });
}

/** Makes a folder of a server, and those around it that are missing. */
export async function makeFolderWithin(baseDir: string, target: string): Promise<void> {
  await fs.ensureDir(baseDir);
  const missing: string[] = [];
  for (let folder = realPathWithin(baseDir, target); !fs.existsSync(folder); folder = path.dirname(folder)) missing.unshift(folder);
  for (const folder of missing) {
    await onEntries(baseDir, [folder], async (place) => {
      await fs.mkdir(place).catch((error) => { if (error.code !== "EEXIST") throw error; });
      const owner = ownerOf(path.dirname(place));
      if (owner) await fs.lchown(place, owner.uid, owner.gid);
    });
  }
}

/** Puts a file or folder of the panel into a server's folder, in place of what has this name there. */
export async function putWithin(baseDir: string, source: string, target: string): Promise<void> {
  await onEntries(baseDir, [target], async (place) => {
    const owner = ownerOf(path.dirname(place));
    await putInPlace(place, async (unfinished) => {
      await fs.move(source, unfinished);
      if (owner) await fs.lchown(unfinished, owner.uid, owner.gid);
    });
  });
}

/** Puts everything in a folder of the panel into a folder of a server. Folders that are there already are kept and added to. */
export async function mergeWithin(baseDir: string, source: string, target: string): Promise<void> {
  for (const entry of await fs.readdir(source, { withFileTypes: true })) {
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    const there = staysWithin(baseDir, to) ? await fs.stat(to).catch(() => null) : null;
    if (entry.isDirectory() && there?.isDirectory()) await mergeWithin(baseDir, from, to);
    else await putWithin(baseDir, from, to);
  }
}

async function removeEntry(place: string): Promise<void> {
  if (!LINUX) return fs.remove(place);
  const stats = await fs.lstat(place).catch(() => null);
  if (!stats) return;
  if (!stats.isDirectory()) return fs.unlink(place);
  const folder = keepOpen(place, O_NOFOLLOW);
  try {
    for (const name of await fs.readdir(folder.path)) await removeEntry(path.join(folder.path, name));
  } finally {
    folder.release();
  }
  await fs.rmdir(place);
}

/** The name of a file that lies in this folder itself. "." and "..", a folder in it or a link is none. */
export async function fileIn(folder: string, name: unknown): Promise<string | null> {
  const file = path.basename(String(name));
  return (await fs.lstat(path.join(folder, file)).catch(() => null))?.isFile() ? file : null;
}

/** Deletes a file or folder of a server with all that is in it. A link is deleted, never what it leads to. */
export async function removeWithin(baseDir: string, target: string): Promise<void> {
  try {
    await onEntries(baseDir, [target], removeEntry);
  } catch (error: any) {
    if (error.code !== "ENOENT") throw error; // it is gone, which is what was wanted
  }
}
