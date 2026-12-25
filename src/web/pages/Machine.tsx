import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { useHostStats, useServers } from "../hooks/usePanelData";
import { formatDuration, setAside } from "../lib/telemetry";
import { ServerScene } from "../art/Pictures";
import { SectionHead } from "../components/ui/SectionHead";
import { Lamp, Meter, PageHeader, isRunning } from "../components/ui";

function formatBytes(bytes: number): string {
  const units = ["B", "KB", "MB", "GB", "TB"];
  const step = bytes > 0 ? Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024))) : 0;
  return `${parseFloat((bytes / 1024 ** step).toFixed(1))} ${units[step]}`;
}

/** One share of this machine: a name, a percentage, a bar, and what the percentage is of. */
function Reading({ label, percent, detail }: { label: string; percent: number; detail: ReactNode }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <dt className="text-[13px] text-ink-muted">{label}</dt>
        <dd className="num text-[14px] font-semibold text-ink">{percent}%</dd>
      </div>
      <Meter value={Math.min(100, percent)} className="mt-2" label={label} />
      {detail && <p className="num mt-1.5 text-[12px] text-ink-faint">{detail}</p>}
    </div>
  );
}

const Traffic = ({ label, bytes }: { label: string; bytes: number }) => (
  <span className="flex items-baseline justify-between gap-3">
    {label} <span className="num text-[13px] font-medium text-ink">{formatBytes(bytes)}</span>
  </span>
);

/** The machine the panel and its servers run on: how busy it is, and how much of it the servers may take. */
export default function Machine() {
  const { stats, state } = useHostStats();
  const { servers } = useServers();
  const { totalMemory = 0, freeMemory = 0, diskTotal = 0, diskUsed = 0, cores = 0, netIn = 0, netOut = 0 } = stats ?? {};
  const promised = setAside(servers, stats);

  return (
    <div className="page">
      <PageHeader title="Machine" description="What the panel and all its servers run on." />

      <div className="space-y-5">
        <section className="panel">
          <SectionHead
            art="rack"
            title="How it is doing"
            text={stats?.uptime ? <>It has been up for <span className="num">{formatDuration(stats.uptime)}</span>.</> : "Measured every few seconds."}
            status={
              stats ? <span className="tag tag-ok"><Lamp tone="ok" /> Online</span>
                : state === "loading" ? <span className="tag"><Lamp tone="busy" /> Checking</span>
                : <span className="tag tag-bad"><Lamp tone="bad" /> Not responding</span>
            }
          />
          {!stats ? (
            <p className="panel-body text-[13px] text-ink-muted">
              {state === "loading" ? "Waiting for the first reading." : "The machine's readings could not be loaded. The panel will keep trying."}
            </p>
          ) : (
            <dl className={`grid gap-x-8 gap-y-5 p-4 sm:grid-cols-2 ${netIn + netOut > 0 ? "xl:grid-cols-4" : "xl:grid-cols-3"}`}>
              <Reading label="CPU" percent={stats.cpuUsage} detail={cores > 0 && `${cores} ${cores === 1 ? "core" : "cores"}`} />
              <Reading label="Memory" percent={stats.ramUsage} detail={`${formatBytes(totalMemory - freeMemory)} of ${formatBytes(totalMemory)} in use`} />
              <Reading label="Disk" percent={stats.diskUsage ?? 0} detail={`${formatBytes(diskUsed)} of ${formatBytes(diskTotal)} in use`} />
              {netIn + netOut > 0 && (
                <div>
                  <dt className="text-[13px] text-ink-muted">Network since the machine started</dt>
                  <dd className="mt-2 space-y-1.5 text-[12.5px] text-ink-muted">
                    <Traffic label="Received" bytes={netIn} />
                    <Traffic label="Sent" bytes={netOut} />
                  </dd>
                </div>
              )}
            </dl>
          )}
        </section>

        {servers.length > 0 && (
          <section className="panel">
            <div className="panel-header">
              <h2 className="section-title">What your servers may use</h2>
            </div>
            {promised && (
              <dl className="grid gap-x-8 gap-y-5 border-b border-line p-4 sm:grid-cols-2">
                <Reading label="Memory, all limits together" percent={promised.memory} detail={`${promised.memoryGb} GB of ${formatBytes(totalMemory)}`} />
                <Reading label="Disk, all limits together" percent={promised.disk} detail={`${promised.diskGb} GB of ${formatBytes(diskTotal)}`} />
              </dl>
            )}
            {promised && promised.memory > 100 && (
              <p className="border-b border-line px-4 py-3 text-[13px] text-warn">
                If all servers fill up at the same time, the machine runs out of memory. Lower a few limits, or do not run them all at once.
              </p>
            )}
            {servers.map((server) => {
              const running = isRunning(server.status, server.suspended);
              return (
                <Link key={server.id} to={`/servers/${server.id}`} className={`row row-hover ${running ? "lamplit-row" : ""}`}>
                  <ServerScene server={server} lit={running} className="scene-tile h-12 w-16" />
                  <span className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{server.name}</span>
                  <span className="num flex shrink-0 gap-x-5 text-[13px] text-ink-muted max-sm:flex-col max-sm:items-end">
                    <span>{server.ram} GB memory</span>
                    <span>{server.disk} GB disk</span>
                  </span>
                </Link>
              );
            })}
          </section>
        )}
      </div>
    </div>
  );
}
