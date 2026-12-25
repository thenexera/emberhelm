// The files page: looking at a server's files, and changing them.
import crypto from "crypto";
import { type Response, Router } from "express";
import fs from "fs-extra";
import path from "path";
import { writeZip } from "../../files/archive.js";
import { extractArchive } from "../../files/extract.js";
import { TEMP } from "../../files/folders.js";
import { resolveWithin, sanitizeHeaderFilename } from "../../files/pathSafe.js";
import {
  O_CREAT, O_EXCL, makeFolderWithin, onEntries, openWithin, putWithin, readTextWithin, realPathWithin, removeWithin, staysWithin, writeWithin,
} from "../../files/serverFolder.js";
import { Refused } from "../../panel/refused.js";
import { saveServer } from "../../store/servers.js";
import { onServer } from "../ask.js";

export const files = Router();

const TAKEN = "There is already something with this name.";

/** The place in a server's folder that a request names. With `itself`, it may be a link, which is renamed or deleted then and not followed. */
export function placeIn(folder: string, name: unknown, itself = false): string {
  const place = resolveWithin(folder, String(name ?? ""), itself);
  if (!place) throw new Refused(403, "Invalid path");
  return place;
}

/** A name for something in a folder, and not a way to somewhere else. */
export const plainName = (name: unknown): string => path.basename(String(name)).replace(/[\\/]/g, "_");

/** What a folder holds. */
async function listOf(folder: string, place: string) {
  const listed = await Promise.all((await fs.readdir(place)).map(async (name) => {
    const file = path.join(place, name);
    // A link that leads out of the folder, or nowhere, is shown as it is itself.
    const followed = staysWithin(folder, file) ? await fs.stat(file).catch(() => null) : null;
    const stat = followed ?? await fs.lstat(file).catch(() => null);
    return stat && { name, isDirectory: stat.isDirectory(), size: stat.isDirectory() ? 0 : stat.size };
  }));
  return listed.filter(Boolean); // without what was deleted meanwhile
}

files.get("/:id/files", onServer("files", async ({ req, folder }) => {
  const place = placeIn(folder, req.query.path);
  const stat = await fs.stat(place).catch(() => null);
  if (!stat) return [];
  if (stat.isDirectory()) return listOf(folder, place);
  const content = await readTextWithin(folder, place);
  if (content === null) throw new Refused(400, "This is not a file that can be opened.");
  return { isFile: true, content };
}));

/** What somebody chose to pack, each under its own name. What is not there or leads out of the server's folder is left out. */
function chosen(folder: string, from: string, names: unknown[]): { target: string; name: string }[] {
  return names.flatMap((name) => {
    const target = resolveWithin(folder, path.join(path.relative(folder, from), String(name)));
    if (target === folder) return chosen(folder, folder, fs.readdirSync(folder));
    return target && fs.existsSync(target) ? [{ target: realPathWithin(folder, target), name: path.basename(target) }] : [];
  });
}

/** Sends a file by its number: what has its name may be something else a moment later. */
const sendFile = (res: Response, folder: string, file: string): Promise<void> => new Promise((resolve) => {
  const fd = openWithin(folder, file);
  res.attachment(sanitizeHeaderFilename(path.basename(file)));
  res.sendFile(process.platform === "linux" ? `/proc/self/fd/${fd}` : file, { dotfiles: "allow" }, () => {
    fs.closeSync(fd);
    resolve();
  });
});

/** One file as it is, and a folder or several files as a zip. */
files.get("/:id/files/download", onServer("files", async ({ req: { query }, res, folder }) => {
  const names = Array.isArray(query.paths) ? query.paths : query.paths ? String(query.paths).split(",") : [query.path].filter(Boolean);
  if (!names.length) throw new Refused(400, "Choose what to download first.");
  if (names.length === 1) {
    const place = placeIn(folder, names[0]);
    const stat = await fs.stat(place).catch(() => null);
    if (!stat) throw new Refused(404, "This file is no longer there.");
    if (!stat.isDirectory()) return sendFile(res, folder, place);
  }
  res.attachment(sanitizeHeaderFilename(names.length === 1 ? `${path.basename(String(names[0])) || "folder"}.zip` : `download-${Date.now()}.zip`));
  await writeZip(res, folder, chosen(folder, folder, names));
}));

/** Where a zip is being made now. It can take minutes, and until then nothing has that name yet. */
const zipsBeingMade = new Set<string>();

files.post("/:id/files/zip", onServer("files", async ({ req: { body }, folder }) => {
  if (!Array.isArray(body.fileNames) || !body.fileNames.length) throw new Refused(400, "Choose what to pack first.");
  const from = placeIn(folder, body.dirPath);
  const filename = plainName(body.outputName || "archive.zip");
  const zip = path.join(from, filename);
  const checkFree = async () => {
    if (await onEntries(folder, [zip], (place) => fs.lstat(place).then(() => true, () => false))) throw new Refused(409, TAKEN);
  };

  if (zipsBeingMade.has(zip)) throw new Refused(409, TAKEN);
  zipsBeingMade.add(zip);
  const unfinished = path.join(TEMP, `zip-${crypto.randomUUID()}`);
  try {
    await checkFree();
    await writeZip(fs.createWriteStream(unfinished), folder, chosen(folder, from, body.fileNames), { intoFolder: TEMP });
    await checkFree();
    await putWithin(folder, unfinished, zip);
    return { success: true, filename };
  } finally {
    zipsBeingMade.delete(zip);
    await fs.remove(unfinished).catch(() => {});
  }
}));

files.post("/:id/files/unzip", onServer("files", async ({ req: { body }, folder }) => {
  const archive = placeIn(folder, body.path);
  const stat = await fs.stat(archive).catch(() => null);
  if (!stat) throw new Refused(404, "This file is no longer there.");
  if (!stat.isFile()) throw new Refused(400, "This is a folder. Choose a zip, jar or tar file.");
  await extractArchive(archive, path.dirname(archive), folder);
}));

files.post("/:id/files/rename", onServer("files", async ({ req: { body }, folder }) => {
  await onEntries(folder, [placeIn(folder, body.oldPath, true), placeIn(folder, body.newPath, true)], async (from, to) => {
    const there = await fs.lstat(to).catch(() => null);
    // On some disks a change of capitals finds the file itself under its new name.
    if (there && there.ino !== (await fs.lstat(from)).ino) throw new Refused(409, TAKEN);
    await fs.rename(from, to);
  });
}));

files.post("/:id/files/create", onServer("files", async ({ req: { body }, folder }) => {
  const file = placeIn(folder, body.filePath);
  await makeFolderWithin(folder, path.dirname(file));
  await writeWithin(folder, file, "", O_CREAT | O_EXCL).catch((error) => {
    throw error.code === "EEXIST" ? new Refused(409, "A file with this name already exists.") : error;
  });
}));

files.post("/:id/files/mkdir", onServer("files", async ({ req: { body }, folder }) => {
  const place = placeIn(folder, body.filePath);
  if (fs.existsSync(place)) throw new Refused(409, TAKEN);
  await makeFolderWithin(folder, place);
}));

files.post("/:id/files/save", onServer("files", async ({ req: { body }, id, folder }) => {
  const file = placeIn(folder, body.filePath);
  if (typeof body.content !== "string") throw new Refused(400, "The text of the file is missing.");
  await makeFolderWithin(folder, path.dirname(file));
  await writeWithin(folder, file, body.content);
  // Whether players need a bought account is also asked where the settings file is not at hand.
  const [, online] = (file === path.join(folder, "server.properties") && /^online-mode\s*=\s*(true|false)/im.exec(body.content)) || [];
  if (online) await saveServer(id, { onlineMode: online.toLowerCase() === "true" });
}));

files.delete("/:id/files", onServer("files", async ({ req: { body }, folder }) => {
  const places = (body.paths ?? [body.path]).map((name: unknown) => placeIn(folder, name, true));
  if (places.includes(path.resolve(folder))) throw new Refused(403, "Invalid path");
  for (const place of places) await removeWithin(folder, place);
}));
