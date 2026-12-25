// How a file travels to a server: in pieces, so that one that breaks off can carry on where it stopped.
export const CHUNK_SIZE = 10 * 1024 * 1024;

/** How many pieces a file is sent in. An empty file is one empty piece. */
export const chunksIn = (size: number) => Math.max(1, Math.ceil(size / CHUNK_SIZE));

/** How much of a file has gone out: whole pieces, and as much as has left of the next. The last piece is shorter than the rest. */
export const bytesSent = (pieces: number, ofNext: number, size: number) => Math.min(size, pieces * CHUNK_SIZE + ofNext);

/** Whether a file chosen again is still the one an upload began with. Built anew, it does not go with pieces of the old one. */
export const sameFile = (a: File, b: File) => a.size === b.size && a.lastModified === b.lastModified;

/** The name a file has on the server until its last piece is there. Two people can send a file of the same name at once, so it says which upload it is of. */
export const partName = (file: string, uploadId: string) => `${file}.${uploadId.replace(/[^\w-]/g, "").slice(0, 8)}.part`;

/** Which file it becomes, and by which upload. A panel from before did not write that down. */
export const partOf = (part: string): { file: string; id?: string } | null => {
  const [, file, id] = /^(.+?)(?:\.([0-9a-f]{8}))?\.part$/.exec(part) ?? [];
  return file ? { file, id } : null;
};

/** An id that no other upload has. crypto.randomUUID is missing on a panel that is opened over plain http. */
export const newUploadId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) => byte.toString(16).padStart(2, "0")).join("");
