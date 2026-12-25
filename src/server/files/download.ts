import path from "path";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import fs from "fs-extra";
import { whileThereIsRoom } from "../store/diskRoom.js";

/** Stores what comes from another machine. When the connection breaks off or goes silent, that is an error and nothing stays behind. */
export async function saveDownload(source: Readable, file: string, { flags = "w", patience = 60_000 } = {}): Promise<void> {
  const silence = setTimeout(() => source.destroy(new Error("The download broke off.")), patience);
  const listen = async function* (chunks: AsyncIterable<Buffer>) {
    for await (const chunk of chunks) {
      silence.refresh();
      yield chunk;
    }
  };
  const target = fs.createWriteStream(file, { flags });
  let isMine = false; // with "wx", what has this name already is somebody else's
  target.once("open", () => { isMine = true; });
  try {
    await pipeline(source, listen, whileThereIsRoom(path.dirname(file)), target);
  } catch (error) {
    if (isMine) await fs.remove(file).catch(() => {});
    throw error;
  } finally {
    clearTimeout(silence);
  }
}
