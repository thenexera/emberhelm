import { once } from "events";
import path from "path";
import { Writable } from "stream";
import { pipeline } from "stream/promises";
import fs from "fs-extra";
import { ZipArchive } from "archiver";
import { whileThereIsRoom } from "../store/diskRoom.js";
import { O_NOFOLLOW, O_NONBLOCK, O_RDONLY, keepOpen, onEntries } from "./serverFolder.js";

interface ArchiveExtraEntry {
  name: string;
  content: string;
}

/** Adds a file or a folder with all that is in it, but nothing called `without`. A link is packed as a link, never what it leads to. */
async function addEntry(archive: ZipArchive, place: string, name: string, signal: AbortSignal, without?: string): Promise<void> {
  signal.throwIfAborted();
  if (name === without) return;
  // A running server deletes and renames files all the time: what is gone by now is left out.
  const gone = (error: any) => { if (["ENOENT", "ELOOP", "ENOTDIR"].includes(error.code)) return null; throw error; };

  const stats = await fs.lstat(place).catch(gone);
  if (stats?.isSymbolicLink()) {
    const to = await fs.readlink(place).catch(() => null);
    if (to) archive.symlink(name, to);
  } else if (stats?.isDirectory()) {
    let folder: ReturnType<typeof keepOpen> | null = null;
    try { folder = keepOpen(place, O_NOFOLLOW); } catch (error) { gone(error); }
    if (!folder) return;
    try {
      archive.append("", { name: `${name}/`, stats });
      for (const child of await fs.readdir(folder.path)) await addEntry(archive, path.join(folder.path, child), `${name}/${child}`, signal, without);
    } finally {
      folder.release();
    }
  } else if (stats?.isFile()) {
    let fd: number | null = null;
    try { fd = fs.openSync(place, O_RDONLY | O_NOFOLLOW | O_NONBLOCK); } catch (error) { gone(error); }
    if (fd === null) return;
    const file = fs.createReadStream("", { fd });
    try {
      archive.append(file, { name, stats: fs.fstatSync(fd) });
      await once(file, "close", { signal }); // one file open at a time
    } finally {
      file.destroy();
    }
  }
}

/** Writes a zip of files and folders of a server, each under its own name, into `output`. */
export async function writeZip(
  output: Writable,
  baseDir: string,
  entries: { target: string; name: string }[],
  options: { level?: number; extraEntries?: ArchiveExtraEntry[]; intoFolder?: string; without?: string } = {}
): Promise<void> {
  const archive = new ZipArchive({ zlib: { level: options.level ?? 9 } });
  const stop = new AbortController();
  const written = options.intoFolder ? pipeline(archive, whileThereIsRoom(options.intoFolder), output) : pipeline(archive, output);
  written.catch(() => stop.abort());
  try {
    for (const { target, name } of entries) {
      await onEntries(baseDir, [target], (place) => addEntry(archive, place, name, stop.signal, options.without));
    }
    for (const extra of options.extraEntries || []) archive.append(extra.content, { name: extra.name });
    archive.finalize().catch(() => {}); // what goes wrong here is reported by `written`
  } catch (error: any) {
    if (!stop.signal.aborted) archive.destroy(error);
  }
  await written;
}

/**
 * Writes a zip of everything in a server's folder, or of one folder in it. The file gets its name only when it is
 * complete, so that a zip that is still being written, or was broken off, is never taken for a whole one.
 */
export async function createZipArchive(
  sourceDir: string,
  outZipPath: string,
  options: { level?: number; extraEntries?: ArchiveExtraEntry[]; baseDir?: string; without?: string } = {}
): Promise<void> {
  const unfinished = `${outZipPath}.part`;
  try {
    const names = await fs.readdir(sourceDir);
    await writeZip(fs.createWriteStream(unfinished), options.baseDir ?? sourceDir, names.map((name) => ({ target: path.join(sourceDir, name), name })), {
      ...options, intoFolder: path.dirname(outZipPath),
    });
    await fs.rename(unfinished, outZipPath);
  } catch (error) {
    await fs.remove(unfinished).catch(() => {});
    throw error;
  }
}
