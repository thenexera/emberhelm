import React from "react";
import { Link } from "react-router-dom";
import { ServerScene } from "../../art/Pictures";
import { StatusTag, isRunning } from "../ui";
import { shownStatus, softwareLabel } from "../../../shared/serverStatus";
import { lampsLit, serverReadings, trendTop, type ServerLoad } from "../../lib/telemetry";
import type { ServerRecord } from "../../hooks/usePanelData";

/** A server's CPU load of late, in columns of lamps like the ones beside its console. The newest stands on the right. */
function LoadLamps({ history, limit }: { history: number[]; limit: number }) {
  const top = trendTop(history, limit);
  return (
    <span className="trend min-w-0 flex-1" aria-hidden="true">
      <span style={{ height: "calc(12 * var(--t))" }}>
        {history.map((value, i) => <i key={i} style={{ height: `calc(${lampsLit(value, top, 4) * 3} * var(--t))` }} />)}
      </span>
    </span>
  );
}

/** One server as a card: its island, its state, and what it is doing right now. */
export function ServerCard({ server, load }: { server: ServerRecord; load?: ServerLoad; key?: React.Key }) {
  const running = isRunning(server.status, server.suspended);
  const readings = serverReadings(server, load, Date.now());
  const software = softwareLabel(server.type, server.version);
  return (
    <Link
      to={`/servers/${server.id}`}
      className={`group panel flex flex-col ${running ? "is-alive" : ""}`}
    >
      <div className="relative">
        <ServerScene server={server} lit={running} className="h-[184px] w-full border-b border-line" />
        <StatusTag status={shownStatus(server)} suspended={server.suspended} className="absolute right-2.5 top-2.5" />
      </div>
      <div className={`flex flex-1 flex-col p-3.5 ${running ? "lamplit" : ""}`}>
        <p className="truncate text-[14.5px] font-semibold text-ink group-hover:text-accent" title={server.name}>{server.name}</p>
        <p className="mt-0.5 truncate text-[12.5px] text-ink-muted">{software || "Server"}</p>

        {/* What it is doing while it runs, and what it is set up with while it does not. */}
        <div className="mt-3.5 flex items-end justify-between gap-3 border-t border-line pt-3 text-[12.5px]">
          {server.suspended ? (
            <p className="text-ink-faint">Suspended by an administrator</p>
          ) : (
            <>
              <div className="min-w-0">
                <p className="text-ink-faint">{running ? "CPU" : "Memory"}</p>
                <p className="num font-medium text-ink">{!running ? (server.ram ? `${server.ram} GB` : "Not set") : readings.load === null ? "Measuring" : `${readings.load}%`}</p>
              </div>
              {running && <LoadLamps history={load?.history ?? []} limit={load?.limitCpu ?? 100} />}
              <div className="shrink-0 text-right">
                <p className="text-ink-faint">{running ? "Up" : "Port"}</p>
                <p className="num font-medium text-ink">{running ? readings.uptime : server.port ?? "Not set"}</p>
              </div>
            </>
          )}
        </div>
      </div>
    </Link>
  );
}
