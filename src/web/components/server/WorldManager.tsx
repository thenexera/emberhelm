import { useEffect, useRef, useState } from "react";
import axios from "axios";
import { AlertCircle, CheckCircle2, Download, Info, RefreshCw, RotateCcw, Square, TriangleAlert, Upload } from "lucide-react";
import Addons from "./Addons";
import { formatFileSize } from "../../../shared/modrinth";
import { archiveProblem } from "../../lib/fileNames";
import { sendInPieces } from "../../lib/sendInPieces";
import { newUploadId, partName, sameFile } from "../../../shared/uploads";
import { worldAge } from "../../../shared/worldVersion";
import { useAuth } from "../../context/AuthContext";
import { hasServerAccess } from "../../../shared/serverRights";
import { FileIcon, Spot, Thing } from "../../art/Pictures";
import { CopyButton, Field, Loading, Meter, NotLoaded, Spinner, confirmDialog, toast } from "../ui";

const DIMENSIONS = [
  { key: "overworld", name: "Overworld", inSentence: "the Overworld" },
  { key: "nether", name: "Nether", inSentence: "the Nether" },
  { key: "end", name: "The End", inSentence: "The End" },
] as const;

/** What to say about the version a world was last saved by, next to the server's. */
const COMPATIBILITY = {
  none: { className: "callout-info", Icon: Info, text: "There is no world folder yet. A new world is generated when the server starts." },
  same: { className: "callout-ok", Icon: CheckCircle2, text: "This world matches the server's version." },
  older: { className: "callout-warn", Icon: TriangleAlert, text: "This world is from an older version. Minecraft converts it when the server starts." },
  newer: { className: "callout-bad", Icon: AlertCircle, text: "This world is from a newer version than the server. Update the server before you start it, or the world can be damaged." },
  unknown: { className: "callout-info", Icon: Info, text: "The world's version could not be compared with the server's." },
};

const startOfSentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export default function WorldManager({
  serverId,
  server,
  onNavigateToFileManager,
}: {
  serverId: string;
  server: any;
  onNavigateToFileManager?: () => void;
}) {
  const { user } = useAuth();
  const mayStop = hasServerAccess(server, user, "stop");
  const showToast = (
    message: string,
    type: "success" | "error" = "success"
  ) => {
    if (type === "error") toast.error(message);
    else toast.success(message);
  };

  const [worldInfo, setWorldInfo] = useState<any>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [failure, setFailure] = useState<unknown>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [processStep, setProcessStep] = useState<string>("");
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [archiveError, setArchiveError] = useState("");
  const [dropping, setDropping] = useState(false);
  const importRef = useRef<HTMLElement>(null);
  const archiveInput = useRef<HTMLInputElement>(null);
  const unfinished = useRef<{ archive: File; id: string; pieces: number } | null>(null); // the archive on its way, and how many of its pieces are there
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [targetFolderName, setTargetFolderName] = useState<string>("world");
  const [lastImportedFolder, setLastImportedFolder] = useState<string | null>(null);
  const [resettingDim, setResettingDim] = useState<string | null>(null);
  const [exportingWorld, setExportingWorld] = useState(false);

  const handleResetDimension = async (dimension: "overworld" | "nether" | "end", label: string) => {
    const folder = worldInfo?.levelName || "world";
    const sure = await confirmDialog({
      title: `Reset ${label}?`,
      body:
        dimension === "overworld"
          ? `The whole world folder /${folder} is deleted with everything in it: builds, player data and datapacks. On a server that keeps the Nether and The End inside that folder, they are deleted too.\n\nA new world is generated the next time the server starts. This cannot be undone.`
          : `Everything built in ${label} is deleted. A new one is generated the next time the server starts. This cannot be undone.`,
      confirmLabel: `Reset ${label}`,
      danger: true,
    });
    if (!sure) return;
    try {
      setResettingDim(dimension);
      await axios.post(`/api/servers/${serverId}/world/reset`, { dimension });
      showToast(`${startOfSentence(label)} was reset. It is generated again the next time the server starts.`, "success");
      await fetchWorldInfo();
    } catch (err: any) {
      showToast(err.response?.data?.error || `${startOfSentence(label)} could not be reset. Stop the server and try again.`, "error");
    } finally {
      setResettingDim(null);
    }
  };

  const handleExportWorld = async () => {
    try {
      setExportingWorld(true);
      const res = await axios.get(`/api/servers/${serverId}/world/export`, { responseType: "blob" });
      const url = window.URL.createObjectURL(new Blob([res.data]));
      const a = document.createElement("a");
      a.href = url;
      a.download = `${worldInfo?.levelName || "world"}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      window.URL.revokeObjectURL(url);
    } catch (err: any) {
      showToast("The world could not be downloaded. Refresh this page and try again.", "error");
    } finally {
      setExportingWorld(false);
    }
  };

  const fetchWorldInfo = async () => {
    try {
      const res = await axios.get(`/api/servers/${serverId}/world/info`);
      setWorldInfo(res.data);
      if (res.data?.levelName && !targetFolderName) {
        setTargetFolderName(res.data.levelName);
      }
      setFailure(null);
    } catch (err) {
      setFailure(err);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    fetchWorldInfo();
  }, [serverId]);

  const isServerRunning =
    server?.status === "online" ||
    server?.status === "running" ||
    server?.status === "starting";

  const handleAutoImport = async () => {
    if (!uploadFile) return;

    // Importing over the world the server loads now deletes that world, so ask first.
    const replacedFolder = targetFolderName.trim() || "world";
    if (worldInfo?.exists && replacedFolder === (worldInfo?.levelName || "world")) {
      const sure = await confirmDialog({
        title: "Replace the current world?",
        body: `The world in /${replacedFolder} is deleted and the uploaded one takes its place. Before that, the panel saves a copy of the whole server in .data/backups/.${isServerRunning ? "\n\nThe server is running and will be stopped." : ""}`,
        confirmLabel: "Replace world",
        danger: true,
      });
      if (!sure) return;
    }

    setIsProcessing(true);
    setUploadProgress(0);
    // One that broke off goes on where it stopped.
    if (!unfinished.current || !sameFile(unfinished.current.archive, uploadFile)) {
      // A name of its own: the server's folder may hold another archive of that name, such as the last copy of this world.
      const name = `world-import-${Date.now()}${/(\.tar)?\.\w+$/i.exec(uploadFile.name)?.[0] ?? ".zip"}`;
      unfinished.current = { archive: new File([uploadFile], name, { lastModified: uploadFile.lastModified }), id: newUploadId(), pieces: 0 };
    }
    const sending = unfinished.current;
    const { archive, id: uploadId } = sending;

    try {
      // Step 1: If server is running, stop it first
      if (isServerRunning) {
        setProcessStep("Stopping the server so its world files can be replaced.");
        try {
          await axios.post(`/api/servers/${serverId}/stop`);
          // Wait briefly for process to gracefully release locks
          await new Promise((r) => setTimeout(r, 1500));
        } catch (stopErr) {
          console.warn("Stop server warning:", stopErr);
        }
      }

      // Step 2: Upload archive file directly to root
      setProcessStep("Uploading the archive.");
      await sendInPieces({
        id: uploadId, serverId, file: archive, path: "/", from: sending.pieces,
        onPiece: (pieces) => { sending.pieces = pieces; },
        onSent: (bytes) => setUploadProgress(Math.round((bytes * 100) / (archive.size || 1))),
      });

      unfinished.current = null;
      setUploadProgress(null);

      // Step 3: Extract archive and locate world structure
      setProcessStep("Looking for the world inside the archive and putting it in place.");
      const chosenName = targetFolderName.trim() || "world";

      await axios.post(`/api/servers/${serverId}/world/import`, { zipPath: archive.name, targetFolderName: chosenName });

      setLastImportedFolder(chosenName);
      showToast(`World imported into /${chosenName}.`, "success");

      setUploadFile(null);
      await fetchWorldInfo();
    } catch (err: any) {
      // Only when the panel itself said no. When just its answer did not come, it may still be at work with the archive.
      if (err.response?.data?.error) {
        unfinished.current = null;
        axios.delete(`/api/servers/${serverId}/files`, { data: { paths: [`/${archive.name}`, `/${partName(archive.name, uploadId)}`] } }).catch(() => {});
      }
      showToast(
        err.response?.data?.error || err.message || "The world could not be imported. Check that the archive holds a Minecraft world and try again.",
        "error"
      );
    } finally {
      setIsProcessing(false);
      setProcessStep("");
      setUploadProgress(null);
    }
  };

  /** Takes the archive that was dropped or chosen, or says why it cannot be one. */
  const takeArchive = (file?: File, isFolder = false) => {
    if (!file) return;
    const problem = archiveProblem(file.name, isFolder);
    setArchiveError(problem);
    setUploadFile(problem ? null : file);
    setUploadProgress(null);
  };

  const goToImport = () => {
    importRef.current?.scrollIntoView({ block: "start" });
    archiveInput.current?.focus({ preventScroll: true });
  };

  const handleStopServer = async () => {
    try {
      await axios.post(`/api/servers/${serverId}/stop`);
      showToast("Stopping the server.", "success");
    } catch (err: any) {
      showToast(err.response?.data?.error || err.message, "error");
    }
  };

  if (isLoading) {
    return <Loading className="flex-1" label="Loading the world" />;
  }

  const serverVersion = server?.version || "Unknown";
  const worldVersion = worldInfo?.worldVersion || "Unknown";
  const worldExists = worldInfo?.exists;

  const compatibility = COMPATIBILITY[worldExists ? worldAge(worldVersion, serverVersion) : "none"];
  const folderName = targetFolderName || "world";

  return (
    <div className="page">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="section-title">World</h2>
          <p className="mt-1 max-w-[68ch] text-[13px] text-ink-muted">
            The world this server loads. Download it, reset a dimension, or replace it with a world you upload.
          </p>
        </div>
        <button type="button" onClick={goToImport} className="btn btn-secondary">
          <Upload /> Import a world
        </button>
      </div>

      {isServerRunning && (
        <div className="callout callout-warn mb-4 flex-wrap">
          <TriangleAlert />
          <span className="min-w-0 flex-1 basis-[220px]">
            <strong>The server is running.</strong> {mayStop
              ? "It is stopped for you when you import a world. To reset a dimension, stop it first."
              : "Before you can import a world or reset a dimension, somebody who may stop it has to do so."}
          </span>
          {mayStop && (
            <button type="button" onClick={handleStopServer} className="btn btn-secondary btn-sm shrink-0">
              <Square /> Stop server
            </button>
          )}
        </div>
      )}

      <div className="space-y-5">
        {failure ? (
          <section className="panel">
            <NotLoaded title="The current world could not be read" error={failure} onRetry={fetchWorldInfo} />
          </section>
        ) : (
          <section className="panel">
            <div className="panel-header">
              <h3 className="section-title">Current world</h3>
              <div className="-mr-1.5 flex items-center gap-1 sm:gap-2">
                <button type="button" onClick={handleExportWorld} disabled={exportingWorld || !worldExists} className="btn btn-secondary max-sm:px-2.5">
                  {exportingWorld ? <Spinner /> : <Download />} Download
                </button>
                <button type="button" onClick={fetchWorldInfo} className="btn btn-ghost btn-icon" aria-label="Refresh" title="Refresh">
                  <RefreshCw />
                </button>
              </div>
            </div>
            {exportingWorld && (
              <p className="border-b border-line px-4 py-3 text-[12.5px] text-ink-muted" role="status">Zipping the world. A large one takes a while.</p>
            )}

            <div className="grid lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
              <div className="p-4">
                <ul className="grid gap-4 sm:grid-cols-3">
                  {DIMENSIONS.map((dim) => {
                    const info = worldInfo?.dimensions?.[dim.key];
                    return (
                      <li key={dim.key} className="flex items-center gap-3.5 sm:block">
                        <div className={`thumb realm realm-${dim.key} ${info?.exists ? "" : "is-missing"} h-[76px] w-[92px] sm:h-[164px] sm:w-full`}>
                          <Thing name={dim.key} size={56} className="sm:!h-28 sm:!w-28" />
                        </div>
                        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 sm:mt-3">
                          <div className="min-w-0 flex-1 basis-[92px]">
                            <p className="truncate text-[14px] font-semibold text-ink">{dim.name}</p>
                            <p className="num mt-0.5 text-[12.5px] text-ink-muted">
                              {info?.exists ? formatFileSize(info.sizeBytes || 0) : dim.key === "overworld" ? "Not created yet" : "No folder of its own"}
                            </p>
                          </div>
                          <button
                            type="button"
                            disabled={resettingDim !== null || isServerRunning}
                            onClick={() => handleResetDimension(dim.key, dim.inSentence)}
                            className="btn btn-secondary btn-sm shrink-0"
                            title={isServerRunning ? "Stop the server first" : undefined}
                            aria-label={`Reset ${dim.inSentence}`}
                          >
                            {resettingDim === dim.key ? <Spinner /> : <RotateCcw />} Reset
                          </button>
                        </div>
                      </li>
                    );
                  })}
                </ul>
                <p className="mt-4 max-w-[76ch] text-[12.5px] text-ink-muted">
                  Resetting deletes a dimension, and it is generated anew the next time the server starts. Newer versions keep the Nether, The End and what each player carries inside the Overworld's folder. There, they are counted in its size, and resetting the Overworld resets them too.
                </p>
              </div>

              <div className="flex flex-col border-line max-lg:border-t lg:border-l">
                <dl>
                  <div className="row min-h-[48px] justify-between">
                    <dt className="shrink-0 text-[13px] text-ink-muted">Folder</dt>
                    <dd className="mono min-w-0 truncate text-ink">/{worldInfo?.levelName || "world"}</dd>
                  </div>
                  <div className="row min-h-[48px] justify-between">
                    <dt className="shrink-0 text-[13px] text-ink-muted">World version</dt>
                    <dd className="num min-w-0 truncate text-[13px] text-ink">{worldVersion}</dd>
                  </div>
                  <div className="row min-h-[48px] justify-between">
                    <dt className="shrink-0 text-[13px] text-ink-muted">Server version</dt>
                    <dd className="num min-w-0 truncate text-[13px] text-ink">{serverVersion}</dd>
                  </div>
                  {worldInfo?.seed && (
                    <div className="row min-h-[48px] justify-between">
                      <dt className="shrink-0 text-[13px] text-ink-muted">Seed</dt>
                      <dd className="flex min-w-0 items-center gap-1">
                        <span className="mono min-w-0 select-all break-all text-right text-ink">{worldInfo.seed}</span>
                        <CopyButton value={worldInfo.seed} label="Copy" className="btn btn-ghost btn-sm -mr-2.5" />
                      </dd>
                    </div>
                  )}
                </dl>
                <div className="border-t border-line p-4">
                  <div className={`callout ${compatibility.className}`}>
                    <compatibility.Icon />
                    <span className="min-w-0 break-words">{compatibility.text}</span>
                  </div>
                </div>
              </div>
            </div>
          </section>
        )}

        {/* The whole slab takes a dropped file, so that a near miss does not open it in the browser. */}
        <section
          ref={importRef}
          className="panel scroll-mt-5"
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes("Files")) return;
            e.preventDefault();
            setDropping(!isProcessing);
          }}
          onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropping(false); }}
          onDrop={(e) => {
            e.preventDefault();
            setDropping(false);
            if (!isProcessing) takeArchive(e.dataTransfer.files[0], e.dataTransfer.items[0]?.webkitGetAsEntry()?.isDirectory);
          }}
        >
          <div className="panel-header">
            <h3 className="section-title">Import a world</h3>
          </div>
          <div className="grid lg:grid-cols-2">
            <div className="space-y-4 p-4">
              {lastImportedFolder && (
                <div className="callout callout-ok flex-wrap" role="status">
                  <CheckCircle2 />
                  <span className="min-w-0 flex-1 basis-[180px] break-words">
                    World placed in <code className="mono text-ink">/{lastImportedFolder}</code>.
                  </span>
                  {onNavigateToFileManager && (
                    <button type="button" onClick={onNavigateToFileManager} className="btn btn-secondary btn-sm shrink-0">
                      Open in Files
                    </button>
                  )}
                </div>
              )}

              <div>
                <label className={`thumb drop-well ${dropping ? "is-over" : ""} has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-accent`}>
                  <input
                    ref={archiveInput}
                    type="file"
                    accept=".zip,.tar,.gz,.tgz"
                    onChange={(e) => {
                      takeArchive(e.target.files?.[0]);
                      e.target.value = ""; // so that the same file can be chosen again
                    }}
                    disabled={isProcessing}
                    aria-describedby="world-archive-note"
                    className="sr-only"
                  />
                  {uploadFile ? <FileIcon name={uploadFile.name} isFolder={false} size={96} className="max-sm:!h-20 max-sm:!w-20" /> : <Spot name="crate" className="!m-0 w-[164px] shrink-0 max-sm:w-[116px]" />}
                  <span className="min-w-0">
                    <span className="block break-words text-[15px] font-semibold leading-snug text-ink">
                      {dropping ? "Let go to use this file" : uploadFile ? uploadFile.name : <>Drop a world here, or <span className="link">choose a file</span></>}
                    </span>
                    {uploadFile && !dropping && (
                      <span className="mt-1 block text-[12.5px] text-ink-muted">
                        <span className="num">{formatFileSize(uploadFile.size)}</span>
                        <span className="link mt-2 block">Choose another file</span>
                      </span>
                    )}
                  </span>
                </label>
                {archiveError
                  ? <p id="world-archive-note" role="alert" className="field-error">{archiveError}</p>
                  : <p id="world-archive-note" className="field-hint">A .zip of the world's folder. Zip the folder first.</p>}
              </div>

              <Field label="Folder name" hint="The world's files go into this folder, at the top of the server's files." htmlFor="world-folder">
                <div className="flex max-w-[560px] items-center gap-2">
                  <span className="mono shrink-0 text-ink-faint" aria-hidden="true">/</span>
                  <input
                    id="world-folder"
                    type="text"
                    value={targetFolderName}
                    onChange={(e) => setTargetFolderName(e.target.value)}
                    disabled={isProcessing}
                    placeholder="world"
                    className="mono min-w-0 flex-1"
                  />
                  {targetFolderName !== "world" && (
                    <button type="button" onClick={() => setTargetFolderName("world")} disabled={isProcessing} className="btn btn-secondary shrink-0">
                      Back to world
                    </button>
                  )}
                </div>
              </Field>

              {uploadProgress !== null && (
                <div>
                  <div className="mb-1.5 flex justify-between text-[12.5px] text-ink-muted">
                    <span>Uploading the archive</span>
                    <span className="num text-ink">{uploadProgress}%</span>
                  </div>
                  <Meter value={uploadProgress} tone="accent" label="Upload progress" />
                </div>
              )}

              {isProcessing && processStep && (
                <div className="callout callout-info" role="status">
                  <Spinner className="mt-0.5 shrink-0 text-busy" />
                  <span className="min-w-0 break-words">{processStep}</span>
                </div>
              )}
            </div>
            <div className="border-line p-4 max-lg:border-t lg:border-l">
              <p className="text-[13px] font-medium text-ink">What the panel does with it</p>
              <ol className="mt-3 space-y-3">
                {[
                  <>It looks through the archive for the world, the folder that holds <code className="mono text-ink">level.dat</code> and <code className="mono text-ink">region</code>, however deep it sits.</>,
                  <>It places the world in <code className="mono text-ink">/{folderName}</code> and sets <code className="mono text-ink">level-name</code> in <code className="mono text-ink">server.properties</code>, so the server loads it.</>,
                  "It deletes the uploaded archive.",
                ].map((step, i) => (
                  <li key={i} className="flex items-start gap-3 text-[13px] text-ink-muted">
                    <span className="step-mark num text-ink" aria-hidden="true">{i + 1}</span>
                    <span className="min-w-0 pt-[2px]">{step}</span>
                  </li>
                ))}
              </ol>
              <div className="callout callout-warn mt-4">
                <TriangleAlert />
                <span className="min-w-0 break-words">
                  <strong>A folder called /{folderName} is replaced.</strong> Before that, the panel saves a copy of the whole server in <code className="mono text-ink">.data/backups/</code>.
                </span>
              </div>
            </div>
          </div>
          <div className="panel-footer justify-start">
            <button
              type="button"
              onClick={handleAutoImport}
              disabled={!uploadFile || isProcessing || (isServerRunning && !mayStop)}
              className="btn btn-primary"
            >
              {isProcessing ? <Spinner /> : <Upload />} Import world
            </button>
          </div>
        </section>
      </div>

      <div className="mt-10 border-t border-line pt-8">
        <Addons serverId={serverId} server={server} kind="datapack" embedded />
      </div>
    </div>
  );
}
