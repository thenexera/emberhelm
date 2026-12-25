import React, { createContext, useContext, useState, ReactNode, useRef } from "react";
import axios from "axios";
import { ChevronDown, X } from "lucide-react";
import { FileIcon } from "../art/Pictures";
import { Meter } from "../components/ui";
import { bytesSent, chunksIn, newUploadId, partName, sameFile } from "../../shared/uploads";
import { sendInPieces } from "../lib/sendInPieces";

interface UploadTask {
  id: string;
  totalBytes?: number;
  loadedBytes?: number;
  serverId: string;
  fileName: string;
  path: string;
  progress: number;
  status: "uploading" | "assembling" | "completed" | "error" | "paused";
  error?: string;
  file?: File;
  totalChunks?: number;
  uploadedChunks?: number;
}

interface UploadContextType {
  uploads: UploadTask[];
  /** Sends a file to a folder. `id` is given when it takes the place of an upload that has left something there. */
  startUpload: (file: File, serverId: string, path: string, id?: string) => void;
  removeUpload: (id: string) => void;
}

const UploadContext = createContext<UploadContextType | undefined>(undefined);

export const useUpload = () => {
  const context = useContext(UploadContext);
  if (!context) throw new Error("useUpload must be used within an UploadProvider");
  return context;
};

export const UploadProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [uploads, setUploads] = useState<UploadTask[]>([]);
  const cancelTokens = useRef<Record<string, import("axios").CancelTokenSource>>({});

  const updateTask = (id: string, updates: Partial<UploadTask>) => {
    setUploads((prev) =>
      prev.map((u) => (u.id === id ? { ...u, ...updates } : u))
    );
  };

  const processUpload = async (task: UploadTask) => {
    const { id, serverId, file, path } = task;
    if (!file) return;

    const cancelTokenSource = axios.CancelToken.source();
    cancelTokens.current[id] = cancelTokenSource;

    try {
      const totalChunks = task.totalChunks || chunksIn(file.size);
      const from = task.uploadedChunks || 0;

      updateTask(id, { status: "uploading", totalChunks, error: undefined, totalBytes: file.size, loadedBytes: bytesSent(from, 0, file.size) });

      await sendInPieces({
        id, serverId, file, path, from,
        cancelToken: cancelTokenSource.token,
        onSent: (loadedBytes) => updateTask(id, { loadedBytes, progress: Math.min(Math.round((loadedBytes * 100) / (file.size || 1)), 99) }),
        onPiece: (uploadedChunks) => updateTask(id, {
          uploadedChunks,
          loadedBytes: bytesSent(uploadedChunks, 0, file.size),
          ...(uploadedChunks === totalChunks && { status: "assembling" as const }),
        }),
      });

      updateTask(id, { status: "completed", progress: 100, loadedBytes: file.size });

      delete cancelTokens.current[id];
    } catch (err: any) {
      delete cancelTokens.current[id];
      if (axios.isCancel(err)) {
        updateTask(id, { status: "paused" });
      } else if (err.response?.data?.startAgain) {
        // Nothing of it is on the server any more, so there is nothing to carry on from.
        if (task.uploadedChunks) return processUpload({ ...task, uploadedChunks: 0 });
        updateTask(id, { status: "error", uploadedChunks: 0, error: err.response.data.error });
      } else {
        updateTask(id, { status: "error", error: err.response?.data?.error });
      }
    }
  };

  const startUpload = (file: File, serverId: string, path: string, id?: string) => {
    const existing = uploads.find(u => u.serverId === serverId && u.path === path && u.fileName === file.name);
    if (existing?.status === 'uploading' || existing?.status === 'assembling') return;
    // One that broke off carries on where it stopped. A file that has arrived or changed is sent from its beginning.
    if (existing && existing.status !== 'completed' && existing.file && sameFile(existing.file, file)) {
      processUpload({ ...existing, file });
      return;
    }

    const uploadId = id ?? (existing && existing.status !== 'completed' ? existing.id : newUploadId());
    const totalChunks = chunksIn(file.size);

    const newTask: UploadTask = {
      id: uploadId,
      serverId,
      fileName: file.name,
      path,
      progress: 0,
      status: "uploading",
      file,
      uploadedChunks: 0,
      totalChunks,
      totalBytes: file.size,
      loadedBytes: 0
    };

    setUploads((prev) => [...prev.filter((u) => u.id !== existing?.id), newTask]);
    processUpload(newTask);
  };

  const removeUpload = (id: string) => {
    if (cancelTokens.current[id]) {
      cancelTokens.current[id].cancel("User removed upload");
      delete cancelTokens.current[id];
      const { serverId, path, fileName } = uploads.find((u) => u.id === id)!;
      axios.delete(`/api/servers/${serverId}/files`, { data: { paths: [`${path.replace(/\/$/, "")}/${partName(fileName, id)}`] } }).catch(() => {});
    }

    setUploads((prev) => prev.filter((u) => u.id !== id));
  };

  return (
    <UploadContext.Provider value={{ uploads, startUpload, removeUpload }}>
      {children}
      <UploadOverlay uploads={uploads} removeUpload={removeUpload} />
    </UploadContext.Provider>
  );
};

const formatSize = (bytes: number) => {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
};

const UploadOverlay: React.FC<{
  uploads: UploadTask[];
  removeUpload: (id: string) => void;
}> = ({ uploads, removeUpload }) => {
  const [folded, setFolded] = useState(false);
  if (uploads.length === 0) return null;

  const working = uploads.filter((u) => u.status === "uploading" || u.status === "assembling");
  const sum = (key: "loadedBytes" | "totalBytes") => working.reduce((total, u) => total + (u[key] || 0), 0);

  // Below an open dialog, which would otherwise be pressed through it.
  return (
    <section
      aria-label="Uploads"
      className="panel panel-float fixed bottom-20 right-4 z-[70] flex max-h-[60dvh] w-[360px] max-w-[calc(100vw-32px)] flex-col"
    >
      <div className="panel-header shrink-0">
        <p className="section-title">
          {working.length > 0 ? `Uploading ${working.length} ${working.length === 1 ? "file" : "files"}` : "Uploads"}
        </p>
        <div className="-mr-2 flex items-center">
          <button
            type="button"
            onClick={() => setFolded(!folded)}
            className="btn btn-ghost btn-icon btn-sm"
            aria-expanded={!folded}
            aria-label={folded ? "Show the uploads" : "Fold the uploads away"}
            title={folded ? "Show the uploads" : "Fold away"}
          >
            <ChevronDown className={folded ? "rotate-180" : ""} />
          </button>
          {working.length === 0 && (
            <button type="button" onClick={() => uploads.forEach((u) => removeUpload(u.id))} className="btn btn-ghost btn-icon btn-sm" aria-label="Close" title="Close">
              <X />
            </button>
          )}
        </div>
      </div>
      {folded ? working.length > 0 && (
        <div className="p-3.5">
          <Meter value={(sum("loadedBytes") / (sum("totalBytes") || 1)) * 100} tone="accent" label="Upload progress" />
        </div>
      ) : (
        <ul className="min-h-0 overflow-y-auto">
          {uploads.map((upload) => {
            const isWorking = working.includes(upload);
            return (
              <li key={upload.id} className="row !items-start !py-3 !pr-2">
                <FileIcon name={upload.fileName} isFolder={false} size={36} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[12.5px] text-ink" title={upload.fileName}>{upload.fileName}</p>
                  <p className={`num mt-0.5 text-[12px] ${upload.status === "completed" ? "text-ok" : upload.status === "error" ? "text-bad" : "text-ink-muted"}`}>
                    {upload.status === "uploading" && `${formatSize(upload.loadedBytes || 0)} of ${formatSize(upload.totalBytes || 0)}`}
                    {upload.status === "assembling" && "Finishing on the server"}
                    {upload.status === "completed" && "Uploaded"}
                    {upload.status === "error" && (upload.error || "Upload failed. Choose the same file again to carry on from where it stopped.")}
                    {upload.status === "paused" && "Paused"}
                  </p>
                  {isWorking && <Meter value={upload.progress} tone="accent" className="mt-2" label={`Upload progress for ${upload.fileName}`} />}
                </div>
                <button
                  type="button"
                  onClick={() => removeUpload(upload.id)}
                  className="btn btn-ghost btn-icon btn-sm shrink-0"
                  aria-label={isWorking ? `Cancel the upload of ${upload.fileName}` : `Dismiss ${upload.fileName}`}
                  title={isWorking ? "Cancel upload" : "Dismiss"}
                >
                  <X />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
