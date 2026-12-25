import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { Plus } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useHostStats, useServers, type ServerRecord } from "../hooks/usePanelData";
import { useServerLoads } from "../hooks/useServerLoads";
import { hostReadings } from "../lib/telemetry";
import { ServerScene, Spot, Thing } from "../art/Pictures";
import { ServerCard } from "../components/server/ServerCard";
import { ServersNotLoaded } from "../components/server/ServersNotLoaded";
import { EmptyState, Meter, PageHeader, StatusTag, isRunning } from "../components/ui";
import { serversLine, shownStatus, softwareLabel } from "../../shared/serverStatus";

const ownedBy = (server: ServerRecord, user: any) =>
  !server.owner || server.owner === user?.id || server.owner === user?.username || server.owner === user?.email;

/** The names behind the owners' ids, for someone who sees other people's servers. */
function useOwnerNames(wanted: boolean): Record<string, string> {
  const [names, setNames] = useState<Record<string, string>>({});
  useEffect(() => {
    if (!wanted) return;
    axios.get("/api/system/users")
      .then(({ data }) => setNames(Object.fromEntries(data.flatMap((u: any) => [[u.id, u.username], [u.username, u.username]]))))
      .catch(() => {});
  }, [wanted]);
  return names;
}

/** What this machine itself measures: a tall slab beside the servers, or a low one above them where there is no room. */
function HostPanel({ running }: { running: number }) {
  const { stats, state } = useHostStats();
  // Docker counts every container on the machine. That is worth a line only when it is not just the running servers.
  const readings = hostReadings(stats).filter((reading) => reading.key !== "containers" || stats?.activeContainers !== running);
  return (
    <section className="panel">
      <div className="panel-header !justify-start">
        <Thing name="machine" size={36} />
        <h2 className="section-title">This machine</h2>
      </div>
      {readings.length === 0 ? (
        <p className="panel-body text-[13px] text-ink-muted">
          {state === "error" ? "The host's readings could not be loaded. The panel will keep trying." : "Waiting for the first reading."}
        </p>
      ) : (
        <dl className="grid grid-cols-3 divide-x divide-line xl:block xl:divide-x-0 xl:divide-y">
          {readings.map((reading) => (
            <div key={reading.key} className={`px-3 py-3 sm:px-4 ${reading.share === null ? "hidden xl:block" : ""}`}>
              <div className="flex justify-between gap-x-3 max-sm:flex-col sm:items-baseline">
                <dt className="text-[13px] text-ink-muted">{reading.label}</dt>
                <dd className="num text-[14px] font-semibold text-ink">{reading.value}</dd>
              </div>
              {reading.share !== null && <Meter value={reading.share} className="mt-2" label={reading.label} />}
              {reading.detail && <p className="num mt-1.5 text-[12px] text-ink-faint max-sm:hidden">{reading.detail}</p>}
              {reading.key === "containers" && <p className="mt-1.5 text-[12px] text-ink-faint">Counts everything Docker runs on this machine, not only the servers here.</p>}
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}

/** Where the next server could stand. Its place in the row is decided in index.css. */
function FreePlot() {
  return (
    <Link to="/servers/create" className="free-plot panel">
      <span className="scene vacant p-4">
        <Spot name="plot" className="m-0 w-56" />
        <span className="text-[14.5px] font-semibold text-ink">Room for another server</span>
        <span className="mt-0.5 text-[12.5px] text-ink-muted">Set one up on this free plot.</span>
      </span>
    </Link>
  );
}

function CardSkeleton() {
  return (
    <div className="panel overflow-hidden">
      <div className="skeleton h-[184px]" />
      <div className="space-y-2.5 p-3.5">
        <div className="skeleton h-4 w-2/3" />
        <div className="skeleton h-3 w-1/3" />
        <div className="skeleton mt-4 h-8 w-full" />
      </div>
    </div>
  );
}

export default function Dashboard() {
  const { user } = useAuth();
  const { servers, state, refresh } = useServers();
  const loads = useServerLoads(servers);
  const isAdmin = user?.role === "admin" || user?.role === "owner";
  const loading = state === "loading";

  const mine = servers.filter((s) => ownedBy(s, user));
  const others = servers.filter((s) => !ownedBy(s, user));
  const ownerNames = useOwnerNames(isAdmin && others.length > 0);
  const newServer = isAdmin && (
    <Link to="/servers/create" className="btn btn-primary">
      <Plus /> New server
    </Link>
  );

  return (
    <div className="page">
      <PageHeader title="Overview" description={serversLine(servers, state) || undefined} actions={servers.length > 0 ? newServer : undefined} />

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_300px]">
        <aside className="min-w-0 xl:sticky xl:top-8 xl:order-last xl:self-start">
          <HostPanel running={servers.filter((s) => isRunning(s.status, s.suspended)).length} />
        </aside>

        <div className="min-w-0 space-y-8">
          {loading ? (
            <div className="card-grid"><div><CardSkeleton /><CardSkeleton /><CardSkeleton /></div></div>
          ) : servers.length === 0 && state === "error" ? (
            <ServersNotLoaded onRetry={refresh} />
          ) : servers.length === 0 ? (
            <div className="panel h-full">
              <EmptyState
                art="plot"
                title="No servers yet"
                text={isAdmin ? "Create one and its island appears here, with its lantern lit while it runs." : "When an administrator gives you a server, it appears here."}
                action={newServer || undefined}
              />
            </div>
          ) : (
            <>
              {mine.length > 0 && (
                <section>
                  <h2 className="section-title mb-3">Your servers</h2>
                  <div className="card-grid">
                    <div>
                      {mine.map((server) => <ServerCard key={server.id} server={server} load={loads[server.id]} />)}
                      {isAdmin && <FreePlot />}
                    </div>
                  </div>
                </section>
              )}

              {others.length > 0 && (
                <section>
                  <h2 className="section-title mb-3">{mine.length > 0 ? "Other people's servers" : "Servers on this panel"}</h2>
                  <div className="panel">
                    {others.map((server) => (
                      <Link key={server.id} to={`/servers/${server.id}`} className={`row ${isRunning(server.status, server.suspended) ? "lamplit-row" : ""}`}>
                        <ServerScene server={server} lit={isRunning(server.status, server.suspended)} className="scene-tile h-12 w-16" />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-semibold text-ink">{server.name}</span>
                          <span className="block truncate text-[12.5px] text-ink-muted">{ownerNames[server.owner ?? ""] ?? softwareLabel(server.type, server.version)}</span>
                        </span>
                        <StatusTag status={shownStatus(server)} suspended={server.suspended} />
                      </Link>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}
