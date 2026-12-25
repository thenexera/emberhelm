// A file on its way to a server: it comes in pieces and gets its name when all of them are there.
import { Router } from "express";
import fs from "fs-extra";
import path from "path";
import { partName, partOf } from "../../../shared/uploads.js";
import { O_APPEND, O_CREAT, O_EXCL, O_WRONLY, makeFolderWithin, onEntries, openWithin, removeWithin } from "../../files/serverFolder.js";
import { Refused } from "../../panel/refused.js";
import { needRoom } from "../../store/diskRoom.js";
import { allowed, onServer } from "../ask.js";
import { receive } from "../middleware/receive.js";
import { placeIn, plainName } from "./files.js";

export const uploads = Router();

const partsAreGone = () => new Refused(409, "What had arrived of this file is gone. Upload it again.", { startAgain: true });

/** Where an upload goes: the folder, the file it becomes, and what there is of it until then. */
function placesOf(folder: string, { path: to, fileName, uploadId }: any) {
  if (!uploadId || !fileName) throw new Refused(400, "This upload does not say which file it is of.");
  const into = placeIn(folder, to);
  const file = plainName(fileName);
  return { into, file: path.join(into, file), part: placeIn(folder, path.join(path.relative(folder, into), partName(file, String(uploadId)))) };
}

/**
 * What earlier uploads left in a folder. Of the same file: after ten minutes, because until then somebody else may be sending
 * one of that name. Of others: after a day, until when they can be finished from the list of files.
 */
async function removeAbandonedParts(folder: string, into: string, file: string): Promise<void> {
  for (const name of await fs.readdir(into)) {
    const { file: becomes, id } = partOf(name) ?? {};
    if (!id) continue;
    const patience = becomes === file ? 600_000 : 86_400_000;
    const part = path.join(into, name);
    const stat = await fs.lstat(part).catch(() => null);
    // One that somebody else takes away at the same moment is no reason to refuse the new file.
    if (stat && Date.now() - stat.mtimeMs > patience) await removeWithin(folder, part).catch(() => {});
  }
}

uploads.post("/:id/files/upload-chunk", allowed("files"), receive("chunk"), onServer("files", async ({ req, folder }) => {
  const { into, file, part } = placesOf(folder, req.body);
  if (!req.file) throw new Refused(400, "There is nothing of the file in this upload.");
  await makeFolderWithin(folder, into);

  const isFirst = String(req.body.chunkIndex) === "0";
  if (isFirst) {
    await removeWithin(folder, part);
    await removeAbandonedParts(folder, into, path.basename(file));
  } else if (!(await fs.pathExists(part))) throw partsAreGone();

  try {
    await needRoom(folder);
    const fd = openWithin(folder, part, O_WRONLY | O_APPEND | (isFirst ? O_CREAT | O_EXCL : 0));
    try {
      // When an answer gets lost, the page sends that piece again. It goes to its own place then, not behind itself.
      const { size } = fs.fstatSync(fd);
      const start = req.body.offset === undefined ? size : Number(req.body.offset);
      if (!(start >= 0 && start <= size)) throw partsAreGone();
      fs.ftruncateSync(fd, start);
      await fs.writeFile(fd, await fs.readFile(req.file.path));
    } finally {
      fs.closeSync(fd);
    }
  } catch (error: any) {
    // On a full disk the file cannot be finished, so what is there of it only takes away room.
    if (error.code === "ENOSPC") await removeWithin(folder, part).catch(() => {});
    throw error;
  }
}));

uploads.post("/:id/files/upload-complete", onServer("files", async ({ req: { body }, folder }) => {
  const { file, part } = placesOf(folder, body);
  const arrived = await fs.stat(part).catch(() => null);
  if (!arrived || (body.size !== undefined && arrived.size !== Number(body.size))) throw partsAreGone();
  await onEntries(folder, [part, file], async (from, to) => {
    if ((await fs.lstat(to).catch(() => null))?.isDirectory()) throw new Refused(409, "There is a folder with this name.");
    await fs.rename(from, to);
  });
}));
