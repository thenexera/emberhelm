import React, { useCallback, useEffect, useLayoutEffect, useRef, useState, Suspense } from "react";
import { useParams, Link, Navigate, NavLink, Routes, Route, useLocation, useNavigate } from "react-router-dom";
import axios from "axios";
import {
  Archive, Boxes, Compass, Folder, Globe, Image as ImageIcon, Network, Play, Power, Puzzle, RotateCw,
  Settings, SlidersHorizontal, Sparkles, Square, Terminal, TriangleAlert, UserCheck, Users, Box,
} from "lucide-react";
import { useAuth } from "../context/AuthContext";
import { useSettings } from "../context/SettingsContext";
import { useServers } from "../hooks/usePanelData";
import { ServerScene, SoftwareIcon } from "../art/Pictures";
import { CopyButton, EmptyState, Loading, Modal, NotLoaded, Spinner, StatusTag, TabStrip, confirmDialog, isRunning, toast } from "../components/ui";
import { page } from "../lib/page";
import { powerQuestion } from "../lib/powerQuestion";
import { hasServerAccess, mayOpenSection } from "../../shared/serverRights";
import { addressLimit, serverAddress, shownStatus, softwareLabel } from "../../shared/serverStatus";
import type { AddonKind } from "../../shared/modrinth";
import { SERVER_SECTIONS, sectionsOf } from "../lib/serverSections";
import { onDay } from "../lib/when";

const ServerConsole = page(() => import("../components/server/ServerConsole"));
const FileManager = page(() => import("../components/server/FileManager"));
const ServerSettings = page(() => import("../components/server/ServerSettings"));
const ServerProperties = page(() => import("../components/server/ServerProperties"));
const ServerBackups = page(() => import("../components/server/ServerBackups"));
const Addons = page(() => import("../components/server/Addons"));
const SubUsersManager = page(() => import("../components/server/SubUsersManager"));
const ServerSFTP = page(() => import("../components/server/ServerSFTP"));
const PlayerManager = page(() => import("../components/server/PlayerManager"));
const WorldManager = page(() => import("../components/server/WorldManager"));
const PlayitTunnel = page(() => import("./PlayitTunnel"));

const SECTIONS: Record<string, { get: () => Promise<unknown> }> = {
  "": ServerConsole, properties: ServerProperties, files: FileManager, sftp: ServerSFTP, subusers: SubUsersManager,
  players: PlayerManager, world: WorldManager, settings: ServerSettings, backup: ServerBackups,
  plugins: Addons, mods: Addons, modpacks: Addons, shaders: Addons, resourcepacks: Addons, playit: PlayitTunnel,
};
// The section that is being opened is fetched while the server's details are on their way, not after that.
SECTIONS[window.location.pathname.split("/")[3] ?? ""]?.get().catch(() => {});

/** The kinds of add-on, by the section each one has. */
const ADDONS: [path: string, kind: AddonKind][] = [["plugins", "plugin"], ["mods", "mod"], ["modpacks", "modpack"], ["shaders", "shader"], ["resourcepacks", "resourcepack"]];

const ICONS: Record<string, React.ReactNode> = {
  "": <Terminal />, files: <Folder />, players: <UserCheck />, world: <Compass />, properties: <SlidersHorizontal />, plugins: <Puzzle />, mods: <Box />, modpacks: <Boxes />,
  shaders: <Sparkles />, resourcepacks: <ImageIcon />, backup: <Archive />, sftp: <Network />, subusers: <Users />, playit: <Globe />, settings: <Settings />,
};

type PowerAction = "start" | "stop" | "restart" | "kill";
const DONE: Record<PowerAction, string> = { start: "started", stop: "stopped", restart: "restarted", kill: "force stopped" };

/**
 * One server's page. It starts over for each server, so nothing from the last one can land here:
 * not a late reply, which would put one server's name above another's buttons, and not a half-filled form.
 */
export default function ServerView() {
  const { id = "" } = useParams();
  return <ServerPage key={id} id={id} />;
}

/** Puts the keyboard, and with it the view, on the field that a link names, as in "settings#ip-alias". */
function FieldOfLink() {
  const { hash, key } = useLocation();
  useEffect(() => { document.getElementById(hash.slice(1))?.focus(); }, [hash, key]);
  return null;
}

function ServerPage({ id }: { id: string }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { enablePlayit, settingsKnown } = useSettings();
  const { refresh: refreshList } = useServers();
  const [server, setServer] = useState<any>(null);
  const [missing, setMissing] = useState(false);
  const [failure, setFailure] = useState<unknown>(null); // why the server could not be loaded, for another reason than that
  const [totalSystemRam, setTotalSystemRam] = useState<number>(0);
  const [showRamWarning, setShowRamWarning] = useState(false);
  const [busy, setBusy] = useState<PowerAction | null>(null);

  // Once the page is up the other sections follow, so moving between them needs no waiting screen.
  useEffect(() => {
    const later = setTimeout(() => Object.values(SECTIONS).forEach((section) => section.get().catch(() => {})), 2000);
    return () => clearTimeout(later);
  }, []);

  const fetchServer = useCallback(async () => {
    try {
      const res = await axios.get(`/api/servers/${id}`);
      setServer(res.data);
      setMissing(false);
      setFailure(null);
    } catch (err: any) {
      if (err?.response?.status === 404 || err?.response?.status === 403) setMissing(true);
      else setFailure(err);
    }
  }, [id]);

  useEffect(() => {
    fetchServer();
    axios.get("/api/system/stats").then((res) => {
      setTotalSystemRam(res.data.totalMemory / (1024 * 1024 * 1024));
    }).catch(() => {});
    const interval = setInterval(fetchServer, 5000);
    return () => clearInterval(interval);
  }, [fetchServer]);

  // Every section starts at its top, however far the last one was scrolled. On a phone the page scrolls as a whole:
  // there a head that is out of sight stays so, or the tabs would move away from the finger.
  const pageRef = useRef<HTMLDivElement>(null);
  const headRef = useRef<HTMLDivElement>(null);
  const sectionRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!pageRef.current || !headRef.current || !sectionRef.current) return;
    sectionRef.current.scrollTop = 0;
    pageRef.current.scrollTop = Math.min(pageRef.current.scrollTop, headRef.current.offsetHeight);
  }, [location.pathname]);

  // A force stop can overtake a stop. The page follows the later one then, and the end of the other is no news.
  const latest = useRef<PowerAction>(null);
  const executeAction = async (action: PowerAction) => {
    latest.current = action;
    setBusy(action);
    try {
      await axios.post(`/api/servers/${id}/${action}`);
      if (latest.current === action) toast.success(`${server?.name ?? "Server"} ${DONE[action]}.`);
    } catch (err) {
      if (latest.current === action) toast.error(err);
    } finally {
      await fetchServer();
      void refreshList();
      if (latest.current === action) setBusy(null);
    }
  };

  const handleAction = async (action: PowerAction) => {
    if (action === "start" && totalSystemRam > 0 && server?.ram > totalSystemRam) {
      setShowRamWarning(true);
      return;
    }
    if (action === "kill") {
      const sure = await confirmDialog({
        title: `Force stop ${server?.name}?`,
        body: "The server is cut off at once, without saving. Anything since the last save is lost. Use Stop unless the server has stopped responding.",
        confirmLabel: "Force stop",
        danger: true,
      });
      if (!sure) return;
    }
    if (action === "stop" || action === "restart") {
      setBusy(action);
      const online = await axios.get(`/api/servers/${id}/online`, { timeout: 2000 })
        .then(({ data }): number | undefined => data?.online ?? undefined)
        .catch(() => undefined);
      setBusy(null);
      // Only when it sends somebody away. A server that does not say who is there is stopped at once.
      if (online && !(await confirmDialog({ ...powerQuestion(server, action, online), danger: true }))) return;
    }
    void executeAction(action);
  };

  if (missing) {
    return (
      <div className="page">
        <div className="panel">
          <EmptyState
            art="broken-bridge"
            title="This server cannot be opened"
            text="It may have been deleted, or you may no longer have access to it."
            action={<Link to="/servers" className="btn btn-secondary">Back to servers</Link>}
          />
        </div>
      </div>
    );
  }

  if (!server && failure) {
    return (
      <div className="page">
        <div className="panel">
          <NotLoaded title="This server could not be loaded" error={failure} onRetry={fetchServer} />
        </div>
      </div>
    );
  }

  if (!server) return <Loading className="h-full" label="Loading server" />;

  if (server.suspended) {
    return (
      <div className="page">
        <div className="panel">
          <EmptyState
            art="gate"
            title={`${server.name} is suspended`}
            text={server.suspendedUntil
              ? `An administrator has suspended this server until ${onDay(server.suspendedUntil)}. It cannot be started or managed before then.`
              : "An administrator has suspended this server. It cannot be started or managed until they lift the suspension."}
            action={<Link to="/servers" className="btn btn-secondary">Back to servers</Link>}
          />
        </div>
      </div>
    );
  }

  // Somebody who was given only some rights sees only what they can use: the panel would refuse the rest.
  const may = (right: string) => hasServerAccess(server, user, right);

  const has = sectionsOf(server.type, Boolean(enablePlayit));
  const open = has.filter(({ path }) => mayOpenSection(server, user, path));
  const hereNow = SERVER_SECTIONS.find(({ path }) => path === (location.pathname.split("/")[3] ?? ""));
  const linkTo = (tab: { path: string }) => (tab.path ? `/servers/${id}/${tab.path}` : `/servers/${id}`);

  const running = isRunning(server.status);
  const powerButtons: PowerAction[] = (running ? ["restart", "stop", "kill"] as const : ["start"] as const).filter(may);
  const address = serverAddress(server, window.location.hostname);
  const limit = addressLimit(address);
  const software = softwareLabel(server.type, server.version);

  return (
    <div ref={pageRef} className="server-page">
      <div className="frame-strip">
        <div ref={headRef} className="strip-head">
          <ServerScene server={server} lit={running} className="scene-tile" />
          <div className="strip-words">
            <div>
              <h1 className="min-w-0 truncate text-[20px] font-semibold leading-tight tracking-[-0.02em]" title={server.name}>{server.name}</h1>
              <StatusTag status={shownStatus(server)} />
            </div>
            <div className="text-[12px] text-ink-muted sm:text-[12.5px]">
              {software && (
                <span className="inline-flex min-w-0 items-center gap-1.5">
                  <SoftwareIcon type={server.type} size={22} className="-my-1" />
                  <span className="truncate">{software}</span>
                </span>
              )}
              {address && (
                <span className="col-span-2 inline-flex items-center gap-1">
                  <span className="mono min-w-0 break-all text-ink">{address}</span>
                  <CopyButton value={address} label="Copy" about={server.name} className="btn btn-ghost btn-sm relative !h-6 !px-1.5 !text-[11.5px] after:absolute after:-inset-2 after:content-['']" />
                </span>
              )}
              {limit && (
                <span className="col-span-full">
                  {limit}.{may("settings") && (
                    <>
                      {" "}<Link to={`/servers/${id}/settings#ip-alias`} className="link inline-block">Set another address</Link>
                      {enablePlayit && <span className="max-sm:hidden"> or <Link to={`/servers/${id}/playit`} className="link inline-block">open a tunnel</Link></span>}
                    </>
                  )}
                </span>
              )}
            </div>
          </div>

          {powerButtons.length > 0 && (
            <div className="flex shrink-0 items-center gap-2 max-sm:[&>.btn:not(.btn-icon)]:flex-1">
              {powerButtons.includes("restart") && (
                <button type="button" className="btn btn-secondary" disabled={busy !== null} onClick={() => handleAction("restart")}>
                  {busy === "restart" ? <Spinner /> : <RotateCw />} Restart
                </button>
              )}
              {powerButtons.includes("stop") && (
                <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={() => handleAction("stop")}>
                  {busy === "stop" ? <Spinner /> : <Square />} Stop
                </button>
              )}
              {powerButtons.includes("kill") && (
                <button type="button" className="btn btn-ghost btn-icon hover:!text-bad xl:w-auto xl:px-3" disabled={busy !== null && busy !== "stop"} onClick={() => handleAction("kill")} title="Force stop">
                  {busy === "kill" ? <Spinner /> : <Power />} <span className="max-xl:sr-only">Force stop</span>
                </button>
              )}
              {powerButtons.includes("start") && (
                <button type="button" className="btn btn-ok" disabled={busy !== null} onClick={() => handleAction("start")}>
                  {busy === "start" ? <Spinner /> : <Play />} Start
                </button>
              )}
            </div>
          )}
        </div>

        {open.length > 0 && (
          <div className="strip-rail">
            <TabStrip label={`${server.name} sections`} current={location.pathname} className="tab-rail [&_.tabs]:border-b-0">
              {open.map((tab) => (
                <NavLink key={tab.path} to={linkTo(tab)} end className={({ isActive }) => `tab ${isActive ? "is-active" : ""}`}>
                  {ICONS[tab.path]}
                  {tab.path === "backup" && !may("backup") ? "Schedules" : tab.title}
                </NavLink>
              ))}
            </TabStrip>
          </div>
        )}
      </div>

      {/* Each section fills this area. A section that needs the full height (the console, the files) can stretch; the rest scroll. */}
      <div ref={sectionRef} className="server-section">
        {open.length === 0 ? (
          <div className="page">
            <div className="panel">
              <EmptyState
                art="signpost"
                title="You can see this server, but not change it"
                text="Its owner can let you do more."
              />
            </div>
          </div>
        ) : hereNow && has.includes(hereNow) && !open.includes(hereNow) ? <Navigate to={linkTo(open[0])} replace /> : (
        <Suspense fallback={<Loading className="flex-1" />}>
          <Routes>
            <Route path="/" element={<ServerConsole serverId={id} server={server} />} />
            <Route path="/properties" element={<ServerProperties serverId={id} />} />
            <Route path="/files" element={<FileManager serverId={id} />} />
            <Route path="/sftp" element={<ServerSFTP serverId={id} />} />
            <Route path="/subusers" element={<SubUsersManager serverId={id} />} />
            <Route path="/players" element={<PlayerManager serverId={id} server={server} />} />
            <Route path="/world" element={<WorldManager serverId={id} server={server} onNavigateToFileManager={() => navigate(`/servers/${id}/files`)} />} />
            <Route path="/settings" element={<><ServerSettings serverId={id} server={server} onChanged={fetchServer} /><FieldOfLink /></>} />
            <Route path="/backup" element={<ServerBackups serverId={id} server={server} />} />
            {ADDONS.map(([path, kind]) => <Route key={path} path={path} element={<Addons key={kind} serverId={id} server={server} kind={kind} />} />)}
            {enablePlayit && <Route path="/playit" element={<PlayitTunnel serverId={id} />} />}
            <Route path="*" element={!settingsKnown ? <Loading className="flex-1" /> : (
              <div className="page">
                <div className="panel">
                  <EmptyState
                    art="signpost"
                    title="There is nothing at this address"
                    text="This server has no such section, or it is turned off for the whole panel."
                    action={<Link to={`/servers/${id}`} className="btn btn-secondary">Open the console</Link>}
                  />
                </div>
              </div>
            )} />
          </Routes>
        </Suspense>
        )}
      </div>

      <Modal
        open={showRamWarning}
        onClose={() => setShowRamWarning(false)}
        title="More memory than this machine has"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={() => setShowRamWarning(false)}>Cancel</button>
            <button type="button" className="btn btn-danger" onClick={() => { setShowRamWarning(false); void executeAction("start"); }}>Start anyway</button>
          </>
        }
      >
        <div className="callout callout-warn">
          <TriangleAlert />
          <span>
            This server may use up to <strong>{server.ram} GB</strong> of memory, but the machine has <strong>{totalSystemRam.toFixed(1)} GB</strong>.
          </span>
        </div>
        <p className="mt-4 text-[13.5px] leading-relaxed text-ink-muted">
          Memory is taken as the server needs it. If it grows past what the machine really has, the operating system will end the server without warning.
        </p>
      </Modal>
    </div>
  );
}
