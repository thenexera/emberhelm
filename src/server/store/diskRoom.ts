import fs from "node:fs/promises";

/** What is left free on a disk: when it is full to the brim, the servers that run cannot save their worlds. */
const KEEP_FREE = 512 * 1024 * 1024;

/** Fails when hardly anything is left on the disk that holds this folder. */
export async function needRoom(folder: string): Promise<void> {
  const disk = await fs.statfs(folder).catch(() => null);
  if (disk && disk.bavail * disk.bsize < Math.min(KEEP_FREE, (disk.blocks * disk.bsize) / 20)) {
    throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" });
  }
}

/** Passes on what is written into a folder, for as long as there is room for it. */
export const whileThereIsRoom = (folder: string) =>
  async function* (source: AsyncIterable<Buffer>) {
    let unchecked = Infinity;
    for await (const chunk of source) {
      if (unchecked > 8 * 1024 * 1024) {
        await needRoom(folder);
        unchecked = 0;
      }
      unchecked += chunk.length;
      yield chunk;
    }
  };
