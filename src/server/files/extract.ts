import fs from "fs-extra";
import path from "path";
import AdmZip from "adm-zip";
import yauzl from "yauzl";
import { execFile } from "child_process";
import { on } from "events";
import type { Readable } from "stream";
import { text } from "stream/consumers";
import { pipeline } from "stream/promises";
import { promisify } from "util";
import { needRoom, whileThereIsRoom } from "../store/diskRoom.js";
import { inPlainWords } from "../panel/plainWords.js";
import { makeFolderWithin, mergeWithin, onEntries, ownerOf, realPathWithin, staysWithin } from "./serverFolder.js";

// No shell: archive names come from users and may contain characters a shell would act on. The language makes
// `unzip` keep letters like é in file names.
const execFileAsync = promisify(execFile);
const COMMAND = { env: { ...process.env, LC_ALL: "C.UTF-8" } };

/** Runs a program that has nobody to ask: on a full disk `unzip` wants to know whether to go on, and would wait for ever. */
const run = (command: string, args: string[]) => {
  const running = execFileAsync(command, args, COMMAND);
  running.child.stdin?.on("error", () => {}).end();
  return running;
};

/** What the machine has against unpacking, in words for people. Null when it is the archive that cannot be read. */
function trouble(error: any): string | null {
  const said = String(error?.message ?? error);
  if (/ENAMETOOLONG|File name too long/i.test(said)) return "A file in it has a name that is too long for this disk.";
  const words = inPlainWords(said);
  return words === said ? null : words;
}

/** How a zip that was made on Linux says what an entry is. */
const KIND = 0o170000, FOLDER = 0o040000, LINK = 0o120000;
const LONGEST_LINK = 4096; // what Linux allows; anything longer only wants to fill the memory

/**
 * Unpacks a zip without following a link that is in it: links are made only once everything else is written, so no
 * file can be written through one of them. Names that lead out of the folder, yauzl refuses by itself.
 */
async function unzip(archivePath: string, folder: string): Promise<void> {
  const zip = await promisify<string, yauzl.Options, yauzl.ZipFile>(yauzl.open)(archivePath, { lazyEntries: true });
  const read = promisify<yauzl.Entry, Readable>(zip.openReadStream.bind(zip));
  const links = new Map<string, string>();
  try {
    const entries = on(zip, "entry", { close: ["end"] });
    zip.readEntry();
    for await (const [entry] of entries as AsyncIterable<[yauzl.Entry]>) {
      const mode = entry.externalFileAttributes >>> 16, kind = mode & KIND;
      const place = path.join(folder, entry.fileName);
      if (entry.fileName.endsWith("/") || kind === FOLDER) await fs.ensureDir(place);
      else {
        await fs.ensureDir(path.dirname(place));
        if (kind === LINK) {
          if (entry.uncompressedSize > LONGEST_LINK) throw new Error(`${entry.fileName} is not a link that can be made.`);
          links.set(place, await text(await read(entry)));
        } else await pipeline(await read(entry), whileThereIsRoom(folder), fs.createWriteStream(place, { mode: mode & 0o777 || 0o644 }));
      }
      zip.readEntry();
    }
  } finally {
    zip.close();
  }
  for (const [place, to] of links) await fs.symlink(to, place);
}

/** Unpacks an archive with the first of several tools that can read it. Each of them starts with an empty folder. */
async function unpack(archivePath: string, folder: string): Promise<string> {
  const lowerPath = archivePath.toLowerCase();
  if (lowerPath.endsWith(".tar.gz") || lowerPath.endsWith(".tgz") || lowerPath.endsWith(".tar")) {
    try {
      const flag = lowerPath.endsWith(".tar") ? "-xf" : "-xzf";
      await run("tar", [flag, archivePath, "-C", folder]);
      return "tar";
    } catch (tarErr: any) {
      console.error("tar could not unpack an archive:", tarErr?.message);
      await needRoom(folder);
      throw new Error(`Failed to extract tar archive: ${trouble(tarErr) ?? (tarErr?.message || tarErr)}`);
    }
  }

  const tools: [string, () => Promise<unknown>][] = [
    ["system-unzip", () => run("unzip", ["-o", "-q", archivePath, "-d", folder])],
    ["yauzl", () => unzip(archivePath, folder)],
    // These two read more kinds of zip, but make an ordinary file of a link.
    ["python-zipfile", () => run("python3", ["-m", "zipfile", "-e", archivePath, folder])],
    ["adm-zip", async () => new AdmZip(archivePath).extractAllTo(folder, true)],
  ];
  let lastError: Error | null = null;
  for (const [name, use] of tools) {
    try {
      await fs.emptyDir(folder);
      await use();
      return name;
    } catch (error: any) {
      console.warn(`${name} could not unpack the archive:`, error?.message);
      lastError = error;
      await needRoom(folder); // where there is none, no other tool gets further
    }
  }
  throw new Error(`Failed to extract archive '${path.basename(archivePath)}': ${trouble(lastError) ?? (lastError?.message || "Unsupported archive or corrupted file.")}`);
}

/**
 * Takes out of a freshly unpacked folder what must not get into a server's folder: links that lead out of it, second
 * names of files that are somewhere else, pipes and devices. The rest is given to its new owner.
 */
async function clean(root: string, owner: { uid: number; gid: number } | null): Promise<void> {
  const names = new Map<number, string[]>(); // of files with more than one name
  const walk = async (folder: string) => {
    for (const entry of await fs.readdir(folder, { withFileTypes: true })) {
      const place = path.join(folder, entry.name);
      if (entry.isDirectory()) await walk(place);
      else if (entry.isFile()) {
        const { ino, nlink } = await fs.lstat(place);
        if (nlink > 1) names.set(ino, [...(names.get(ino) ?? []), place]);
      } else if (!entry.isSymbolicLink() || !staysWithin(root, place)) {
        await fs.remove(place);
        continue;
      }
      if (owner) await fs.lchown(place, owner.uid, owner.gid);
    }
  };
  await walk(root);
  for (const places of names.values()) {
    if ((await fs.lstat(places[0])).nlink > places.length) for (const place of places) await fs.remove(place);
  }
}

/** Does something in a folder that only the panel can change, and that is gone afterwards. */
async function inWorkFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const temp = path.join(process.cwd(), ".data", "temp");
  await fs.ensureDir(temp);
  const folder = await fs.mkdtemp(path.join(temp, "unpack-"));
  try {
    return await work(folder);
  } finally {
    await fs.remove(folder).catch(() => {});
  }
}

/**
 * Unpacks a zip, jar or tar from a server's folder into destDir: a folder of that server, or one of the panel. What
 * is there already is kept, or replaced when the archive has a file of the same name. Nothing is put there before
 * the whole archive is unpacked.
 */
export async function extractArchive(targetPath: string, destDir: string, serverDir: string): Promise<{ success: boolean; method: string }> {
  const name = path.basename(targetPath);
  if (!fs.existsSync(targetPath)) {
    throw new Error(`Archive file does not exist: ${name}`);
  }

  return inWorkFolder(async (folder) => {
    // A second name for the archive, where the program of the server cannot put something else in its place.
    const archive = path.join(folder, name);
    await onEntries(serverDir, [realPathWithin(serverDir, targetPath)], (place) => fs.link(place, archive).catch(() => fs.copy(place, archive)));
    const stat = await fs.lstat(archive);
    if (!stat.isFile()) {
      throw new Error(`'${name}' is a directory folder, not a zip archive file.`);
    }
    if (stat.size === 0) {
      throw new Error(`'${name}' is an empty file (0 bytes).`);
    }

    const content = path.join(folder, "content");
    await fs.ensureDir(content);
    const method = await unpack(archive, content);
    await clean(content, ownerOf(serverDir));

    const base = staysWithin(serverDir, destDir) ? serverDir : destDir;
    await makeFolderWithin(base, destDir);
    await mergeWithin(base, content, destDir);
    return { success: true, method };
  });
}

async function moveAll(from: string, to: string): Promise<void> {
  for (const name of await fs.readdir(from)) await fs.move(path.join(from, name), path.join(to, name));
}

/** Replaces everything in a server's folder by a backup of it. When that does not work out, the folder is as it was before. */
export async function unpackBackup(backupPath: string, serverDir: string): Promise<void> {
  await fs.ensureDir(serverDir);
  await inWorkFolder(async (folder) => {
    const [content, before] = [path.join(folder, "content"), path.join(folder, "before")];
    await fs.ensureDir(content);
    await fs.ensureDir(before);
    await unzip(backupPath, content).catch((err) => {
      const why = trouble(err);
      throw new Error(why
        ? `The backup was not restored. Nothing on the server was changed. ${why}`
        : `This backup is damaged and can not be restored. Nothing on the server was changed. (${err.message})`);
    });
    await clean(content, ownerOf(serverDir));

    let isEmpty = false;
    try {
      await moveAll(serverDir, before);
      isEmpty = true;
      await mergeWithin(serverDir, content, serverDir);
    } catch (err: any) {
      if (isEmpty) await fs.emptyDir(serverDir); // of the part of the backup that is there
      await moveAll(before, serverDir);
      throw new Error(`The backup was not restored. Nothing on the server was changed. ${trouble(err) ?? `(${err.message})`}`);
    }
  });
}
