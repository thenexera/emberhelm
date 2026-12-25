import { useEffect, useMemo, useState } from "react";
import axios from "axios";
import { AlertCircle, CheckCircle2, Info, Search, TriangleAlert } from "lucide-react";
import {
  AddonKind,
  SideCompatibilityTag,
  UnifiedAddonVersion,
  findFitting,
  formatFileSize,
  lineOf,
} from "../../../shared/modrinth";
import { softwareLabel } from "../../../shared/serverStatus";
import { LoadingOverlay } from "../layout/LoadingOverlay";
import { EmptyState, Loading, Modal, NotLoaded, Spinner } from "../ui";

interface AddonVersionsProps {
  isOpen: boolean;
  onClose: () => void;
  serverId: string;
  projectId: string;
  projectTitle: string;
  projectIcon: string | null;
  sideTag?: SideCompatibilityTag;
  clientOnly?: boolean;
  serverType: string;
  serverVersion: string;
  serverRunning: boolean;
  itemType: AddonKind;
  installedFiles: string[];
  onInstallSuccess: (filename: string, version: string, answer: any) => void;
}

/** How the catalogue's "where does this run" mark is worded and coloured in the panel. */
export function sideTagLook(sideTag?: SideCompatibilityTag): { label: string; className: string } {
  if (sideTag === "client_only") return { label: "Client only", className: "tag tag-warn" };
  if (sideTag === "client_and_server") return { label: "Client and server", className: "tag" };
  if (sideTag === "server_only") return { label: "Server side", className: "tag" };
  return { label: "Works on servers", className: "tag" };
}

const CHANNELS: { key: "all" | "release" | "beta"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "release", label: "Release" },
  { key: "beta", label: "Beta" },
];
/** Only what is not finished yet is worth a mark. */
const UNFINISHED: Record<string, string> = { beta: "Beta", alpha: "Alpha" };

/** Drawn at a time. Some projects have more than a thousand versions, and with all of them on the page every key pressed takes a second. */
const ROWS = 50;

export default function AddonVersions({
  isOpen,
  onClose,
  serverId,
  projectId,
  projectTitle,
  projectIcon,
  sideTag,
  clientOnly = false,
  serverType,
  serverVersion,
  serverRunning,
  itemType,
  installedFiles,
  onInstallSuccess,
}: AddonVersionsProps) {
  const [versions, setVersions] = useState<UnifiedAddonVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [filterCompatibleOnly, setFilterCompatibleOnly] = useState(false);
  const [channelFilter, setChannelFilter] = useState<"all" | "release" | "beta">("all");
  const [searchVersionQuery, setSearchVersionQuery] = useState("");
  const [rows, setRows] = useState(ROWS);
  const [installingFileUrl, setInstallingFileUrl] = useState<string | null>(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const [successFile, setSuccessFile] = useState<string | null>(null);

  /** What this server can use. A pack brings its own version of the game, so an older one is no substitute there. */
  const fittingOf = (list: UnifiedAddonVersion[]) => {
    const found = findFitting(list, serverType, serverVersion, itemType);
    return itemType === "modpack" && !found?.exact ? null : found;
  };
  const fitting = useMemo(() => fittingOf(versions), [versions, serverType, serverVersion, itemType]);
  const onlyForClients = sideTag ? sideTag === "client_only" : clientOnly;
  // Shaders and resource packs are files a player loads, so the panel keeps them rather than installs them.
  const keepsFile = itemType === "resourcepack" || itemType === "shader";

  useEffect(() => {
    if (!isOpen || !projectId) return;

    let isMounted = true;
    setLoading(true);
    setError(null);
    setInstallError(null);
    setSuccessFile(null);

    const fetchVersions = async () => {
      try {
        const res = await axios.get(`/api/servers/${serverId}/addons/versions`, {
          params: { projectId },
        });
        if (isMounted) {
          const data: UnifiedAddonVersion[] = Array.isArray(res.data) ? res.data : [];
          setVersions(data);
          // Open on what most people want: finished versions that fit this server, if there are any.
          const fitting = fittingOf(data);
          setFilterCompatibleOnly(fitting !== null);
          setChannelFilter((fitting?.versions ?? data).some((v) => v.versionType === "release") ? "release" : "all");
        }
      } catch (err: any) {
        if (isMounted) {
          setError(err.response?.data?.error || "The catalogue gave no answer. Check that the machine is on the internet, then try again.");
        }
      } finally {
        if (isMounted) setLoading(false);
      }
    };

    fetchVersions();
    return () => {
      isMounted = false;
    };
  }, [isOpen, projectId, serverId, serverType, serverVersion, itemType, attempt]);

  if (!isOpen) return null;

  const handleInstallFile = async (version: UnifiedAddonVersion, file: UnifiedAddonVersion["files"][0], applyServerPack = false) => {
    try {
      setInstallError(null);
      setInstallingFileUrl(`${applyServerPack ? "apply:" : ""}${file.url}`);
      setSuccessFile(null);

      if (itemType === "modpack") {
        const res = await axios.post(`/api/servers/${serverId}/modpacks/install`, {
          projectId,
          versionId: version.id,
        });
        setSuccessFile(`${file.filename} installed.`);
        onInstallSuccess(file.filename, version.versionNumber || version.name, res.data);
        return;
      }

      if (itemType === "resourcepack" && applyServerPack) {
        const res = await axios.post(`/api/servers/${serverId}/resourcepack/apply`, {
          projectId,
          title: projectTitle,
          versionId: version.id,
          fileUrl: file.url,
          fileName: file.filename,
        });
        setSuccessFile(`Players are now offered ${file.filename} when they join.`);
        onInstallSuccess(file.filename, version.versionNumber || version.name, { appliedServerPack: true, ...res.data });
        return;
      }

      const res = await axios.post(`/api/servers/${serverId}/addons/install`, {
        kind: itemType,
        projectId,
        title: projectTitle,
        iconUrl: projectIcon,
        versionId: version.id,
        fileUrl: file.url,
        fileName: file.filename,
        clientOnly: onlyForClients,
        sideTag,
      });

      const installedName = res.data.filename || file.filename;
      setSuccessFile(`${installedName} ${keepsFile ? "saved" : "installed"}.`);
      onInstallSuccess(installedName, version.versionNumber || version.name, res.data);
    } catch (err: any) {
      setInstallError(err.response?.data?.error || "The file could not be installed. Try again, or choose another version.");
    } finally {
      setInstallingFileUrl(null);
    }
  };

  const filteredVersions = versions.filter((v) => {
    if (channelFilter !== "all" && v.versionType !== channelFilter) return false;
    if (filterCompatibleOnly && !fitting?.versions.includes(v)) return false;
    if (searchVersionQuery.trim()) {
      const q = searchVersionQuery.toLowerCase().trim();
      const matchNum = v.versionNumber?.toLowerCase().includes(q);
      const matchName = v.name?.toLowerCase().includes(q);
      const matchGame = v.gameVersions?.some((gv) => gv.toLowerCase().includes(q));
      if (!matchNum && !matchName && !matchGame) return false;
    }
    return true;
  });

  const shownVersions = filteredVersions.slice(0, rows);

  const serverSoftware = softwareLabel(serverType, serverVersion);
  /** Set when the best there is was made for an older release than the server's own. */
  const olderRelease = fitting && !fitting.exact ? fitting.gameVersion : "";
  const wantedLabel = olderRelease ? `Minecraft ${olderRelease}` : serverSoftware;
  const installing = installingFileUrl !== null;
  const mustStop = itemType === "modpack" && serverRunning;
  // A modpack downloads every mod in it, one after another. Nothing else should be started meanwhile.
  const blocking = itemType === "modpack" && installing;

  const fileLine = (file: UnifiedAddonVersion["files"][0], showMain: boolean) => {
    const isInstalled = installedFiles.some((name) => name.toLowerCase() === file.filename.toLowerCase());
    return (
      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-faint">
        <span className="mono break-all">{file.filename}</span>
        {file.size > 0 && <span>{formatFileSize(file.size)}</span>}
        {showMain && file.primary && <span className="tag">Main file</span>}
        {isInstalled && <span className="tag tag-ok">{keepsFile ? "Saved" : "Installed"}</span>}
      </div>
    );
  };

  const fileActions = (ver: UnifiedAddonVersion, file: UnifiedAddonVersion["files"][0]) => {
    const isInstalled = installedFiles.some((name) => name.toLowerCase() === file.filename.toLowerCase());
    const isDownloading = installingFileUrl === file.url;
    const isApplying = installingFileUrl === `apply:${file.url}`;
    return (
      <div className="flex shrink-0 flex-wrap items-center gap-2 max-sm:w-full">
        <button type="button" className={`btn ${itemType === "resourcepack" ? "btn-ghost" : "btn-secondary"} btn-sm max-sm:h-10 max-sm:flex-1`} disabled={installing || mustStop} onClick={() => handleInstallFile(ver, file, false)}>
          {isDownloading && <Spinner />}
          {itemType === "modpack" ? "Install pack" : isInstalled ? "Reinstall" : keepsFile ? "Save file" : "Install"}
        </button>
        {itemType === "resourcepack" && (
          <button type="button" className="btn btn-secondary btn-sm max-sm:h-10 max-sm:flex-1" disabled={installing} onClick={() => handleInstallFile(ver, file, true)}>
            {isApplying && <Spinner />} Offer to players
          </button>
        )}
      </div>
    );
  };

  return (
    <Modal
      open={isOpen}
      onClose={onClose}
      size="lg"
      dismissable={!blocking}
      title={
        <span className="flex items-center gap-2.5">
          {projectIcon && <img src={projectIcon} alt="" className="thumb h-8 w-8 object-cover" />}
          <span className="min-w-0 break-words">Versions of {projectTitle}</span>
        </span>
      }
      footer={
        <>
          {!loading && !error && (
            <span className="mr-auto self-center text-[12.5px] text-ink-muted">
              Showing <span className="num text-ink">{shownVersions.length}</span> of <span className="num text-ink">{versions.length}</span> versions
            </span>
          )}
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={blocking}>Close</button>
        </>
      }
    >
      {itemType === "mod" && onlyForClients && (
        <div className="callout callout-warn mb-4">
          <TriangleAlert />
          <span><strong>This mod is marked client only.</strong> It runs in a player's own game and may crash a server.</span>
        </div>
      )}

      {itemType === "modpack" && (
        <div className={`callout ${mustStop ? "callout-warn" : "callout-info"} mb-4`}>
          {mustStop ? <TriangleAlert /> : <Info />}
          <span>
            {mustStop && <><strong>The server is running. Stop it before you install a pack.</strong>{" "}</>}
            Installing a pack sets the server to the pack's mod loader and Minecraft version, once a backup of every file is made. A world that this version cannot open is put aside, and the server starts with a new one. Mods that only run in a player's own game are left out.
          </span>
        </div>
      )}

      {successFile && (
        <div className="callout callout-ok mb-4" role="status">
          <CheckCircle2 />
          <span className="min-w-0 break-words">{successFile}</span>
        </div>
      )}

      {installError && (
        <div className="callout callout-bad mb-4" role="alert">
          <AlertCircle />
          <span className="min-w-0 flex-1 break-words">{installError}</span>
          <button type="button" className="btn btn-ghost btn-sm -my-1 shrink-0" onClick={() => setInstallError(null)}>Dismiss</button>
        </div>
      )}

      {!loading && !error && versions.length > 0 && itemType !== "modpack" && !fitting?.exact && (
        <div className="callout callout-warn mb-4">
          <TriangleAlert />
          <span>
            {olderRelease ? (
              <><strong>Nothing is published for {serverSoftware} yet.</strong> The nearest is for the older {olderRelease}, and it may not work on this server.</>
            ) : (
              <><strong>Nothing is published for {serverSoftware}{serverVersion && ` or an older ${lineOf(serverVersion)} release`}.</strong> Everything below was made for something else and may not work on this server.</>
            )}
          </span>
        </div>
      )}

      <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="field-icon w-full sm:w-56">
          <Search />
          <input
            type="search"
            placeholder="Find a version, such as 1.21"
            value={searchVersionQuery}
            onChange={(e) => setSearchVersionQuery(e.target.value)}
            aria-label="Find a version by its number or game version"
          />
        </div>
        <div className="segmented" role="group" aria-label="Release channel">
          {CHANNELS.map((channel) => (
            <button key={channel.key} type="button" aria-pressed={channelFilter === channel.key} onClick={() => setChannelFilter(channel.key)}>
              {channel.label}
            </button>
          ))}
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-[13px] text-ink-muted">
          <input type="checkbox" checked={filterCompatibleOnly} onChange={() => setFilterCompatibleOnly(!filterCompatibleOnly)} />
          Only versions for {wantedLabel}
        </label>
      </div>

      {loading ? (
        <Loading label="Loading versions" />
      ) : error ? (
        <div className="well">
          <NotLoaded title="The versions could not be loaded" text={error} onRetry={() => setAttempt(attempt + 1)} />
        </div>
      ) : filteredVersions.length === 0 ? (
        <div className="well">
          <EmptyState
            art="signpost"
            title="No version matches"
            text={filterCompatibleOnly ? `Nothing here is marked for ${wantedLabel}. You can still look through every version.` : "Try another search or channel."}
            action={filterCompatibleOnly ? (
              <button type="button" className="btn btn-secondary" onClick={() => setFilterCompatibleOnly(false)}>Show all versions</button>
            ) : undefined}
          />
        </div>
      ) : (
        <ul className="well">
          {shownVersions.map((ver) => {
            const [mainFile, ...otherFiles] = ver.files;
            const named = ver.name && ver.name !== ver.versionNumber;
            const fits = fitting?.versions.includes(ver);
            // The server's own version first: it is the one people look for.
            const wanted = fitting?.gameVersion;
            const games = [...ver.gameVersions].sort((a, b) => Number(b === wanted) - Number(a === wanted));
            return (
              <li key={ver.id} className="border-b border-line px-4 py-3 last:border-b-0">
                <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                  <div className="min-w-0 flex-1 basis-[240px]">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="min-w-0 break-words text-[13.5px] font-medium text-ink">{named ? ver.name : ver.versionNumber}</span>
                      {named && <span className="mono break-all text-[12.5px] text-ink-muted">{ver.versionNumber}</span>}
                      {fits && (olderRelease ? <span className="tag tag-warn">Made for {olderRelease}</span> : <span className="tag tag-ok">Fits this server</span>)}
                      {UNFINISHED[ver.versionType] && <span className="tag tag-warn">{UNFINISHED[ver.versionType]}</span>}
                    </div>
                    <p className="num mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[12.5px] text-ink-muted">
                      {games.length > 0 && <span>Minecraft {games.slice(0, 3).join(", ")}{games.length > 3 && ` and ${games.length - 3} more`}</span>}
                      {ver.loaders.length > 0 && <span>{ver.loaders.map((loader) => softwareLabel(loader)).join(", ")}</span>}
                      {ver.datePublished && <span>{new Date(ver.datePublished).toLocaleDateString(undefined, { dateStyle: "medium" })}</span>}
                    </p>
                    {mainFile && fileLine(mainFile, otherFiles.length > 0)}
                  </div>
                  {mainFile && fileActions(ver, mainFile)}
                </div>
                {otherFiles.map((file) => (
                  <div key={file.url} className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line pt-3">
                    <div className="min-w-0 flex-1 basis-[240px]">{fileLine(file, true)}</div>
                    {fileActions(ver, file)}
                  </div>
                ))}
              </li>
            );
          })}
          {filteredVersions.length > rows && (
            <li className="p-2">
              <button type="button" onClick={() => setRows(rows + ROWS)} className="btn btn-ghost w-full">Show more versions</button>
            </li>
          )}
        </ul>
      )}

      {blocking && <LoadingOverlay message="Installing the modpack. Keep this page open." />}
    </Modal>
  );
}
