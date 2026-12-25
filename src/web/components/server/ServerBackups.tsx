import React, { useEffect, useState } from "react";
import { LoadingOverlay } from "../layout/LoadingOverlay";
import ServerSchedules from "./ServerSchedules";
import axios from "axios";
import { signedAddress } from "../../lib/session";
import { AlertTriangle, Download, Plus, RotateCcw, Trash2 } from "lucide-react";
import { FileIcon } from "../../art/Pictures";
import { useAuth } from "../../context/AuthContext";
import { useServers } from "../../hooks/usePanelData";
import { backupReason, backupTime } from "../../../shared/backups";
import { hasServerAccess } from "../../../shared/serverRights";
import { dayAndTime, fromNow } from "../../lib/when";
import { EmptyState, Loading, Modal, NotLoaded, Spinner, confirmDialog, isRunning, toast } from "../ui";
import { Niche } from "./Niche";

interface Backup {
  filename: string;
  size: number;
  createdAt: string;
}

const formatSize = (bytes: number) => {
  if (bytes === 0) return "0 B";
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(i > 1 ? 1 : 0)) + " " + sizes[i];
};

/** Why it was made and how big it is. A file somebody put there by hand goes by its name. */
function Facts({ backup, children }: { backup: Backup; children?: React.ReactNode }) {
  return (
    <p className="num mt-0.5 flex flex-wrap gap-x-4 text-[12.5px] text-ink-muted">
      <span className="min-w-0 break-words">{backupReason(backup.filename) || backup.filename}</span>
      <span>{formatSize(backup.size)}</span>
      {children}
    </p>
  );
}

export default function ServerBackups({ serverId, server }: { serverId: string; server: any }) {
  const { user } = useAuth();
  const mayBackUp = hasServerAccess(server, user, "backup");
  const { servers } = useServers();
  const running = isRunning(servers.find((s) => s.id === serverId)?.status);
  const [backups, setBackups] = useState<Backup[]>([]);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<unknown>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [toRestore, setToRestore] = useState<Backup | null>(null);

  const fetchBackups = async () => {
    try {
      setLoading(true);
      const res = await axios.get<Backup[]>(`/api/servers/${serverId}/backups`);
      setBackups(res.data.map((backup) => ({ ...backup, createdAt: backupTime(backup) })).sort((a, b) => b.createdAt.localeCompare(a.createdAt)));
      setFailure(null);
    } catch (e) {
      setFailure(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (mayBackUp) fetchBackups();
  }, [serverId, mayBackUp]);

  const handleCreateBackup = async () => {
    try {
      setIsCreating(true);
      await axios.post(`/api/servers/${serverId}/backups`);
      await fetchBackups();
      toast.success("Backup created.");
    } catch (e: any) {
      toast.error(e.response?.data?.error || "The backup could not be created. Try again.");
      console.error(e);
    } finally {
      setIsCreating(false);
    }
  };

  const handleDelete = async (backup: Backup) => {
    const sure = await confirmDialog({
      title: "Delete this backup?",
      body: `${dayAndTime(backup.createdAt)}, ${formatSize(backup.size)}\n\nIt is deleted for good. ${
        backups.length === 1
          ? "It is the only backup of this server, so there will be nothing left to go back to."
          : `${backups.length === 2 ? "One other backup stays" : `The other ${backups.length - 1} backups stay`}.`
      }`,
      confirmLabel: "Delete backup",
      danger: true,
    });
    if (!sure) return;
    try {
      await axios.delete(`/api/servers/${serverId}/backups/${encodeURIComponent(backup.filename)}`);
      await fetchBackups();
      toast.success("Backup deleted.");
    } catch (e: any) {
      toast.error(e.response?.data?.error || "The backup could not be deleted. Try again.");
    }
  };

  const handleRestore = async ({ filename }: Backup) => {
    setToRestore(null);
    try {
      setIsRestoring(true);
      await axios.post(`/api/servers/${serverId}/backups/${encodeURIComponent(filename)}/restore`);
      toast.success("Backup restored. You can start the server now.");
    } catch (e: any) {
      toast.error(e.response?.data?.error || "The backup could not be restored. Stop the server, then try again.");
    } finally {
      setIsRestoring(false);
    }
  };

  const handleDownload = (filename: string) => {
    const link = document.createElement("a");
    link.href = signedAddress(`/api/servers/${serverId}/backups/${encodeURIComponent(filename)}`);
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    toast.info(`Downloading ${filename}.`);
  };

  const createButton = (
    <button type="button" className="btn btn-primary" onClick={handleCreateBackup} disabled={isCreating}>
      {isCreating ? <Spinner /> : <Plus />} Create backup
    </button>
  );

  const actions = (backup: Backup, size: string) => (
    <>
      <button type="button" className={`btn btn-secondary ${size}`} onClick={() => setToRestore(backup)} disabled={isCreating}>
        <RotateCcw /> Restore
      </button>
      <button type="button" className={`btn btn-ghost ${size}`} onClick={() => handleDownload(backup.filename)}>
        <Download /> Download
      </button>
      <button type="button" className={`btn btn-ghost ${size} hover:!text-bad`} onClick={() => handleDelete(backup)} disabled={isCreating}>
        <Trash2 /> Delete
      </button>
    </>
  );

  const [newest, ...older] = backups;

  // Who may only restart the server, or set it up, has the schedules to themselves.
  if (!mayBackUp) {
    return (
      <div className="page">
        <ServerSchedules serverId={serverId} server={server} />
      </div>
    );
  }

  return (
    <div className="page">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="section-title">Backups</h2>
          <p className="mt-1 max-w-[68ch] text-[13px] text-ink-muted">
            Copies of all of this server's files. If something goes wrong, you can put the server back to how it was in one of them.
          </p>
        </div>
        {newest && createButton}
      </div>

      {isCreating && (
        <div className="panel mb-5 flex items-center gap-4 px-5 py-4" role="status">
          <Spinner className="shrink-0 text-accent" />
          <div className="min-w-0">
            <p className="text-[13.5px] font-medium text-ink">Making a backup of the server now</p>
            <p className="mt-0.5 text-[12.5px] text-ink-muted">This can take a while on a large server. It goes on if you leave this page.</p>
          </div>
        </div>
      )}

      {loading && !newest ? (
        <div className="panel"><Loading label="Loading backups" /></div>
      ) : failure ? (
        <div className="panel"><NotLoaded title="The backups could not be loaded" error={failure} onRetry={fetchBackups} /></div>
      ) : !newest ? (
        <div className="panel">
          <EmptyState
            art="strongbox"
            title="No backups yet"
            text="Create one before you change something risky, such as updating the server or adding mods."
            action={createButton}
          />
        </div>
      ) : (
        <div className={loading ? "pointer-events-none opacity-60" : undefined} aria-busy={loading}>
          <section className="panel flex flex-col lg:flex-row" title={newest.filename}>
            <Niche art="strongbox" look={78} className="h-[140px] shrink-0 border-b border-line lg:h-auto lg:min-h-[180px] lg:w-[270px] lg:border-b-0 lg:border-r" />
            <div className="flex min-w-0 flex-1 flex-col justify-center gap-4 p-4 sm:p-5 lg:pl-7 xl:flex-row xl:items-center xl:justify-between">
              <div className="min-w-0">
                <h3 className="text-[18px] font-semibold leading-snug text-ink">Last backup {fromNow(newest.createdAt)}</h3>
                <p className="num mt-1.5 text-[13.5px] text-ink">{dayAndTime(newest.createdAt)}</p>
                <Facts backup={newest} />
              </div>
              <div className="flex shrink-0 gap-2 max-sm:*:flex-1">{actions(newest, "max-sm:h-10 max-sm:px-1")}</div>
            </div>
          </section>

          {older.length > 0 && (
            <section className="panel mt-5">
              <div className="panel-header">
                <div className="min-w-0 py-1">
                  <h3 className="section-title">{older.length === 1 ? "One older backup" : `${older.length} older backups`}</h3>
                  <p className="mt-0.5 text-[12.5px] text-ink-muted">To undo a problem, take the newest one from before it began.</p>
                </div>
                <span className="num shrink-0 text-[12.5px] text-ink-muted max-sm:hidden">
                  {formatSize(backups.reduce((sum, backup) => sum + backup.size, 0))} in all
                </span>
              </div>
              <ul>
                {older.map((backup) => (
                  <li key={backup.filename} className="row row-hover flex-wrap gap-y-2 !py-2.5" title={backup.filename}>
                    <FileIcon name={backup.filename} isFolder={false} size={32} />
                    <div className="min-w-0 flex-1 basis-[230px]">
                      <p className="num text-[13.5px] font-medium text-ink">{dayAndTime(backup.createdAt)}</p>
                      <Facts backup={backup}><span>{fromNow(backup.createdAt)}</span></Facts>
                    </div>
                    <div className="flex gap-1.5 max-sm:w-full max-sm:*:flex-1">{actions(backup, "btn-sm max-sm:h-10")}</div>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <div className="mt-5">
        <ServerSchedules serverId={serverId} server={server} onBackupCompleted={fetchBackups} />
      </div>

      <Modal
        open={Boolean(toRestore)}
        onClose={() => setToRestore(null)}
        title="Restore this backup?"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setToRestore(null)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={() => handleRestore(toRestore!)} disabled={running}>Restore backup</button>
          </>
        }
      >
        {toRestore && (
          <>
            <div className="well flex items-center gap-4 p-2.5">
              <Niche art="strongbox" look={78} className="h-[66px] w-[92px] shrink-0" />
              <div className="min-w-0">
                <p className="num text-[14px] font-medium text-ink">{dayAndTime(toRestore.createdAt)}</p>
                <Facts backup={toRestore}><span>{fromNow(toRestore.createdAt)}</span></Facts>
              </div>
            </div>
            <p className="mt-4 text-[13.5px] leading-relaxed text-ink">The server goes back to exactly how it was then.</p>
            <p className="mt-1.5 text-[13.5px] leading-relaxed text-ink-muted">
              Every file it has now is deleted first. Whatever was built, changed or added since that backup is lost. If you may want it back, create a new backup before you do this.
            </p>
            {running && (
              <div className="callout callout-warn mt-4">
                <AlertTriangle />
                <span>The server is running. Stop it first, then restore the backup.</span>
              </div>
            )}
          </>
        )}
      </Modal>

      {isRestoring && <LoadingOverlay message="Restoring the backup" />}
    </div>
  );
}
