import React, { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import axios from "axios";
import { ChevronRight, Play, Plus, RotateCw, Search, Square } from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useServers, type ServerRecord } from "../hooks/usePanelData";
import { useServerLoads } from "../hooks/useServerLoads";
import { ServerScene } from "../art/Pictures";
import { ServersNotLoaded } from "../components/server/ServersNotLoaded";
import { CopyButton, EmptyState, Meter, PageHeader, Spinner, StatusTag, confirmDialog, isRunning, toast } from "../components/ui";
import { powerQuestion } from "../lib/powerQuestion";
import { hasServerAccess } from "../../shared/serverRights";
import { addressLimit, serverAddress, serversLine, shownStatus, softwareLabel } from "../../shared/serverStatus";
import type { ServerLoad } from "../lib/telemetry";

type Filter = "all" | "running" | "stopped";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "running", label: "Running" },
  { key: "stopped", label: "Stopped" },
];
const DONE: Record<string, string> = { start: "started", stop: "stopped", restart: "restarted" };

function ServerRow({ server, load, onChanged }: { server: ServerRecord; load?: ServerLoad; onChanged: () => void; key?: React.Key }) {
  const { user } = useAuth();
  const [busy, setBusy] = useState<string | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const running = isRunning(server.status, server.suspended);
  const address = serverAddress(server, window.location.hostname);
  const limit = addressLimit(address);
  const software = softwareLabel(server.type, server.version);
  const memoryLimit = Number(server.ram) || 0;
  const memoryUsed = running && load?.ram !== undefined ? load.ram / 1024 : null;

  const power = async (action: "start" | "stop" | "restart") => {
    setBusy(action);
    try {
      await axios.post(`/api/servers/${server.id}/${action}`);
      toast.success(`${server.name} ${DONE[action]}.`);
    } catch (err) {
      toast.error(err);
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  /** A press in a list of servers is easily one row off, and these two send everybody away. */
  const askFirst = async (action: "stop" | "restart") => {
    if (asking) return;
    setAsking(action);
    // The question does not wait long for the number of players: it can do without.
    const online = await axios.get(`/api/servers/${server.id}/online`, { timeout: 1000 })
      .then(({ data }): number | undefined => data?.online ?? undefined)
      .catch(() => undefined);
    setAsking(null);
    if (await confirmDialog({ ...powerQuestion(server, action, online), danger: true })) void power(action);
  };

  return (
    <div className={`row row-hover flex-wrap gap-y-3 !py-3 @2xl:flex-nowrap ${running ? "lamplit-row" : ""}`}>
      <Link to={`/servers/${server.id}`} className="flex min-w-0 flex-[2_1_100%] items-center gap-3.5 @2xl:flex-[3_1_300px]">
        <ServerScene server={server} lit={running} className="scene-tile h-[72px] w-24 @2xl:h-[84px] @2xl:w-28" />
        <span className="min-w-0">
          <span className="block truncate text-[14px] font-semibold text-ink" title={server.name}>{server.name}</span>
          {/* Without a description the software stands in, but not beside the column that already says it. */}
          <span className={`block truncate text-[12.5px] text-ink-muted ${server.description ? "" : "@[940px]:hidden"}`} title={server.description}>
            {server.description || software || "Server"}
          </span>
        </span>
        <ChevronRight className="ml-auto size-4 shrink-0 text-ink-muted @2xl:hidden" aria-hidden="true" />
      </Link>

      <div className="shrink-0 @2xl:w-[104px]">
        <StatusTag status={shownStatus(server)} suspended={server.suspended} />
      </div>

      <div className="hidden min-w-0 flex-[2_1_190px] @[940px]:block">
        <p className="truncate text-[12.5px] text-ink-muted">{software || "Unknown software"}</p>
        {address && (
          <div role="group" aria-label={`Address of ${server.name}`} className="flex items-center gap-1">
            <span className="mono truncate text-[12px] text-ink" title={address}>{address}</span>
            <CopyButton value={address} label="Copy" about={server.name} className="btn btn-ghost btn-sm relative shrink-0 !h-6 !px-1.5 !text-[11.5px] after:absolute after:-inset-y-2 after:inset-x-0 after:content-['']" />
          </div>
        )}
        {limit && <p className="text-[12px] text-ink-faint">{limit}</p>}
      </div>

      <div className="hidden min-w-0 flex-[1_1_130px] @[784px]:block">
        <p className="num text-[12.5px] text-ink-muted">
          {memoryUsed !== null ? `${memoryUsed.toFixed(1)} of ${memoryLimit} GB` : `${memoryLimit} GB memory`}
        </p>
        <Meter value={memoryUsed !== null && memoryLimit ? (memoryUsed / memoryLimit) * 100 : 0} className="mt-1.5" label="Memory in use" />
      </div>

      <div className="ml-auto flex shrink-0 items-center gap-1">
        {/* As wide as Restart and Stop together, so the columns line up whatever a row can do. */}
        <span className="flex min-w-[157px] items-center justify-end gap-1">
          {!server.suspended && (running ? (
            <>
              {hasServerAccess(server, user, "restart") && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={busy !== null} onClick={() => askFirst("restart")} aria-label={`Restart ${server.name}`}>
                  {busy === "restart" || asking === "restart" ? <Spinner /> : <RotateCw />} Restart
                </button>
              )}
              {hasServerAccess(server, user, "stop") && (
                <button type="button" className="btn btn-ghost btn-sm hover:!text-bad" disabled={busy !== null} onClick={() => askFirst("stop")} aria-label={`Stop ${server.name}`}>
                  {busy === "stop" || asking === "stop" ? <Spinner /> : <Square />} Stop
                </button>
              )}
            </>
          ) : hasServerAccess(server, user, "start") && (
            <button type="button" className="btn btn-secondary btn-sm" disabled={busy !== null} onClick={() => power("start")} aria-label={`Start ${server.name}`}>
              {busy === "start" ? <Spinner /> : <Play />} Start
            </button>
          ))}
        </span>
        <Link to={`/servers/${server.id}`} className="btn btn-ghost btn-icon btn-sm hidden @2xl:inline-flex" title="Open" aria-label={`Open ${server.name}`}>
          <ChevronRight />
        </Link>
      </div>
    </div>
  );
}

export default function ServerList() {
  const { user } = useAuth();
  const { servers, state, refresh } = useServers();
  const loads = useServerLoads(servers);
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const isAdmin = user?.role === "admin" || user?.role === "owner";

  const shown = useMemo(() => {
    const words = query.trim().toLowerCase();
    return servers
      .filter((s) => filter === "all" || (filter === "running") === isRunning(s.status, s.suspended))
      .filter((s) => !words || `${s.name} ${s.description ?? ""} ${s.type ?? ""} ${s.version ?? ""}`.toLowerCase().includes(words))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [servers, filter, query]);

  const newServer = isAdmin && (
    <Link to="/servers/create" className="btn btn-primary">
      <Plus /> New server
    </Link>
  );

  return (
    <div className="page">
      <PageHeader
        title="Servers"
        description={serversLine(servers, state) || undefined}
        actions={servers.length > 0 ? newServer : undefined}
      />

      {state === "error" && servers.length > 0 && (
        <div className="callout callout-bad mb-5" role="alert">The list could not be refreshed. Showing what was loaded last; the panel will keep trying.</div>
      )}

      {state === "loading" ? (
        <div className="panel @container">
          {[0, 1, 2].map((i) => (
            <div key={i} className="row !py-3">
              <div className="skeleton h-[72px] w-24 @2xl:h-[84px] @2xl:w-28" />
              <div className="flex-1 space-y-2"><div className="skeleton h-4 w-48" /><div className="skeleton h-3 w-28" /></div>
            </div>
          ))}
        </div>
      ) : servers.length === 0 && state === "error" ? (
        <ServersNotLoaded onRetry={refresh} />
      ) : servers.length === 0 ? (
        <div className="panel">
          <EmptyState
            art="plot"
            title="No servers yet"
            text={isAdmin ? "Create your first server to see it here." : "You have not been given a server yet. Ask an administrator to create one for you."}
            action={newServer || undefined}
          />
        </div>
      ) : (
        <>
          <div className="mb-4 flex flex-wrap items-center gap-3">
            <div className="field-icon w-full sm:w-72">
              <Search />
              <input type="search" placeholder="Find a server" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Find a server" />
            </div>
            <div className="segmented" role="group" aria-label="Show">
              {FILTERS.map((option) => (
                <button key={option.key} type="button" aria-pressed={filter === option.key} onClick={() => setFilter(option.key)}>
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="panel @container">
            {shown.length === 0 ? (
              <EmptyState art="signpost" title="No server matches" text="Try a different name, or show all servers." action={
                <button type="button" className="btn btn-secondary" onClick={() => { setQuery(""); setFilter("all"); }}>Show all servers</button>
              } />
            ) : (
              shown.map((server) => <ServerRow key={server.id} server={server} load={loads[server.id]} onChanged={refresh} />)
            )}
          </div>
        </>
      )}
    </div>
  );
}
