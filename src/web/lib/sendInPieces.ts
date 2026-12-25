import axios, { type CancelToken } from "axios";
import { CHUNK_SIZE, bytesSent, chunksIn } from "../../shared/uploads";

/** Sends a file into a folder of a server, piece by piece, and has it put in place after the last one. */
export async function sendInPieces({ id, serverId, file, path, from = 0, cancelToken, onSent, onPiece }: {
  id: string;
  serverId: string;
  file: File;
  path: string;
  /** How many of its pieces have arrived already. */
  from?: number;
  cancelToken?: CancelToken;
  onSent?: (bytes: number) => void;
  onPiece?: (pieces: number) => void;
}): Promise<void> {
  const totalChunks = chunksIn(file.size);
  for (let i = from; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const formData = new FormData();
    formData.append("chunk", file.slice(start, Math.min(start + CHUNK_SIZE, file.size)));
    formData.append("uploadId", id);
    formData.append("chunkIndex", String(i));
    formData.append("offset", String(start));
    formData.append("fileName", file.name);
    formData.append("path", path);
    await axios.post(`/api/servers/${serverId}/files/upload-chunk`, formData, {
      headers: { "Content-Type": "multipart/form-data" },
      cancelToken,
      onUploadProgress: ({ loaded, total }) => { if (total) onSent?.(bytesSent(i, loaded, file.size)); },
    });
    onPiece?.(i + 1);
  }
  await axios.post(`/api/servers/${serverId}/files/upload-complete`, { uploadId: id, fileName: file.name, path, totalChunks, size: file.size }, { cancelToken });
}
