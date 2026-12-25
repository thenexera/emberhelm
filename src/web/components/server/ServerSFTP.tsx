import { useState, useEffect } from "react";
import axios from "axios";
import { Eye, EyeOff, KeyRound, Plus, TriangleAlert } from "lucide-react";
import { CopyButton, EmptyState, Loading, Modal, NotLoaded, Spinner } from "../ui";
import { Niche } from "./Niche";

const HIDDEN_PASSWORD = "••••••••••••••••";

const STEPS = [
  "Open the program and start a new SFTP connection.",
  "Copy the host, port, username and password into it from here.",
  "Connect. The first time, the program asks whether to trust this machine's key. Accept it.",
  "The server's files are on one side and your own on the other. Drag a file across to copy it.",
];

/** One thing to copy, in a well of its own. */
function Detail({ label, value, className = "" }: { label: string; value: string; className?: string }) {
  return (
    <div className={className}>
      <dt className="field-label">{label}</dt>
      <dd className="well flex items-center gap-2 py-1 pl-3 pr-1">
        <span className="mono min-w-0 flex-1 truncate text-ink" title={value}>{value}</span>
        <CopyButton value={value} className="btn btn-ghost btn-sm shrink-0 max-sm:h-10" />
      </dd>
    </div>
  );
}

export default function ServerSFTP({ serverId }: { serverId: string }) {
  const [sftpInfo, setSftpInfo] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [isResetting, setIsResetting] = useState(false);

  useEffect(() => {
    fetchSftpInfo();
  }, [serverId]);

  const fetchSftpInfo = async () => {
    try {
      setLoading(true);
      const res = await axios.get(`/api/servers/${serverId}/sftp`);
      setSftpInfo(res.data);
      setError(null);
      setFailure(null);
    } catch (e: any) {
      // "Not found" is an answer: this server has no account yet.
      setSftpInfo(null);
      setFailure(e.response?.status === 404 ? null : e);
    } finally {
      setLoading(false);
    }
  };

  const createSftpAccount = async () => {
    try {
      setLoading(true);
      const res = await axios.post(`/api/servers/${serverId}/sftp`);
      setSftpInfo(res.data);
    } catch (e: any) {
      setError(e.response?.data?.error || "The SFTP account could not be created. Try again.");
    } finally {
      setLoading(false);
    }
  };

  const [showConfirmReset, setShowConfirmReset] = useState(false);

  const executeResetPassword = async () => {
    try {
      setIsResetting(true);
      setShowConfirmReset(false);
      const res = await axios.post(`/api/servers/${serverId}/sftp`);
      setSftpInfo(res.data);
    } catch (e: any) {
      setError(e.response?.data?.error || "The new password could not be created. Try again.");
    } finally {
      setIsResetting(false);
    }
  };

  if (loading) {
    return <Loading className="flex-1" label="Loading SFTP details" />;
  }

  // The panel says a password only once, when it makes one.
  const passwordIsHidden = !sftpInfo?.password;

  return (
    <div className="page">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="section-title">SFTP</h2>
          <p className="mt-1 text-[13px] text-ink-muted">Reach this server's files from a file transfer program on your own computer.</p>
        </div>
      </div>

      {error && (
        <div className="callout callout-bad mb-5" role="alert">
          <TriangleAlert />
          <span>{error}</span>
        </div>
      )}

      {failure ? (
        <div className="panel">
          <NotLoaded title="The SFTP details could not be loaded" error={failure} onRetry={fetchSftpInfo} />
        </div>
      ) : !sftpInfo ? (
        <div className="panel">
          <EmptyState
            art="key"
            title="No SFTP account yet"
            text="Create one to get a username and password for this server's files."
            action={
              <button type="button" className="btn btn-primary" onClick={createSftpAccount}>
                <Plus /> Create SFTP account
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-2">
          <section className="panel min-w-0">
            <div className="panel-header">
              <h3 className="section-title">Connection details</h3>
            </div>
            <div className="panel-body">
              <dl className="grid grid-cols-[minmax(0,1fr)] gap-4 sm:grid-cols-[minmax(0,1fr)_170px]">
                <Detail label="Host" value={sftpInfo.host} />
                <Detail label="Port" value={sftpInfo.port.toString()} />
                <Detail label="Username" value={sftpInfo.username} className="sm:col-span-2" />
                <div className="sm:col-span-2">
                  <dt className="field-label">Password</dt>
                  <dd className="well flex items-center gap-2 py-1 pl-3 pr-1">
                    {passwordIsHidden ? (
                      <span className="flex h-[30px] min-w-0 flex-1 items-center text-[13px] text-ink-muted max-sm:h-10">Not shown</span>
                    ) : (
                      <>
                        <span className="mono min-w-0 flex-1 truncate text-ink">{showPassword ? sftpInfo.password : HIDDEN_PASSWORD}</span>
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-sm shrink-0 max-sm:h-10 max-sm:w-10"
                          onClick={() => setShowPassword(!showPassword)}
                          aria-label={showPassword ? "Hide password" : "Show password"}
                          title={showPassword ? "Hide password" : "Show password"}
                        >
                          {showPassword ? <EyeOff /> : <Eye />}
                        </button>
                        <CopyButton value={sftpInfo.password} className="btn btn-ghost btn-sm shrink-0 max-sm:h-10" />
                      </>
                    )}
                  </dd>
                  <dd className="field-hint">
                    {passwordIsHidden
                      ? "The panel keeps no readable copy of it. If you do not know it, create a new one."
                      : "Copy it now. It cannot be shown again once you leave this page."}
                  </dd>
                </div>
              </dl>
              <div className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3">
                <button type="button" className="btn btn-secondary max-sm:h-10 max-sm:w-full" onClick={() => setShowConfirmReset(true)} disabled={isResetting}>
                  {isResetting ? <Spinner /> : <KeyRound />} New password
                </button>
                <p className="min-w-0 flex-1 basis-[220px] text-[12.5px] text-ink-muted">Do this too if somebody else may know the old one.</p>
              </div>
            </div>
          </section>

          <section className="panel min-w-0">
            <Niche art="key" look={8} className="h-[150px] w-full border-b border-line" />
            <div className="panel-body">
              <h3 className="section-title">How to connect</h3>
              <p className="mt-1.5 text-[13.5px] text-ink-muted">
                You need an SFTP program on your computer, such as{" "}
                <a href="https://filezilla-project.org/" target="_blank" rel="noreferrer" className="link">FileZilla</a>,{" "}
                <a href="https://winscp.net/" target="_blank" rel="noreferrer" className="link">WinSCP</a> or{" "}
                <a href="https://cyberduck.io/" target="_blank" rel="noreferrer" className="link">Cyberduck</a>.
              </p>
              <ol className="mt-4 space-y-3">
                {STEPS.map((step, i) => (
                  <li key={step} className="flex items-start gap-3 text-[13.5px] text-ink">
                    <span className="step-mark num" aria-hidden="true">{i + 1}</span>
                    <span className="min-w-0 pt-[2px]">{step}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-[12.5px] text-ink-muted">
                This account only reaches this server's own folder. It cannot see other servers or the rest of the machine.
              </p>
            </div>
          </section>
        </div>
      )}

      <Modal
        open={showConfirmReset}
        onClose={() => setShowConfirmReset(false)}
        title="Create a new SFTP password?"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setShowConfirmReset(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={executeResetPassword}>Create new password</button>
          </>
        }
      >
        <p className="text-[13.5px] leading-relaxed text-ink-muted">
          The password in use now stops working at once, and a new one is shown here. Any program that signs in with the old password will need the new one.
        </p>
      </Modal>
    </div>
  );
}
