import { useCallback, useEffect, useRef, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowUpCircle,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  RefreshCw,
  Search,
  Trash2,
  TriangleAlert,
} from "lucide-react";
import AddonVersions, { sideTagLook } from "./AddonVersions";
import {
  AddonKind,
  AddonUpdateInfo,
  InstalledItem,
  UnifiedAddonHit,
  formatFileSize,
  lineOf,
} from "../../../shared/modrinth";
import { copyText } from "../../lib/copyText";
import { softwareLabel } from "../../../shared/serverStatus";
import { isGame, takesMods, takesPlugins } from "../../../shared/software";
import { FileIcon } from "../../art/Pictures";
import type { SpotName } from "../../lib/pictures";
import { EmptyState, Loading, NotLoaded, Spinner, Toggle, confirmDialog, isRunning } from "../ui";
import { Niche } from "./Niche";

interface AddonsProps {
  serverId: string;
  server: any;
  kind: AddonKind;
  embedded?: boolean;
}

const DEFAULT_QUERIES: Record<AddonKind, string> = {
  mod: "lithium",
  plugin: "viaversion",
  datapack: "terralith",
  modpack: "cobblemon",
  shader: "complementary",
  resourcepack: "faithful",
};

const POPULAR_TAGS: Record<AddonKind, string[]> = {
  mod: ["lithium", "ferritecore", "fabric-api", "jei", "create", "waystones", "voice chat", "spark"],
  plugin: ["viaversion", "luckperms", "essentialsx", "worldedit", "vault", "geyser", "chunky", "spark"],
  datapack: ["terralith", "incendium", "nullscape", "tectonic", "dungeons and taverns", "vanilla refresh"],
  modpack: ["cobblemon", "prominence", "all of fabric", "pixelmon", "zombie", "better mc"],
  shader: ["complementary", "bsl", "make-up ultra fast", "iterationT", "rethinking voxels", "photon"],
  resourcepack: ["faithful", "fresh animations", "vanilla tweaks", "xali", "bare bones", "stay true"],
};

const TITLES: Record<AddonKind, { title: string; subtitle: string; one: string; many: string; art: SpotName; look: number }> = {
  mod: {
    title: "Mods",
    subtitle: "Add mods to this server. Anything a mod needs to work is installed along with it.",
    one: "mod",
    many: "mods",
    art: "workbench",
    look: 30,
  },
  plugin: {
    title: "Plugins",
    subtitle: "Add plugins to this server. Anything a plugin needs to work is installed along with it.",
    one: "plugin",
    many: "plugins",
    art: "contraption",
    look: 64,
  },
  modpack: {
    title: "Modpacks",
    subtitle: "Install a whole pack of mods at once. Mods that only run in a player's own game are left out.",
    one: "modpack",
    many: "modpacks",
    art: "crate",
    look: 86,
  },
  datapack: {
    title: "Datapacks",
    subtitle: "World generation packs and other datapacks, installed into the current world's datapacks folder.",
    one: "datapack",
    many: "datapacks",
    art: "plot",
    look: 50,
  },
  shader: {
    title: "Shaders",
    subtitle: "Shaders run in each player's own game, not on the server. Save a file here to hand it out, or copy a link to send to your players.",
    one: "shader pack",
    many: "shader packs",
    art: "prism",
    look: 16,
  },
  resourcepack: {
    title: "Resource packs",
    subtitle: "A pack changes how the game looks for a player. Choose one that players are offered when they join, or keep files with the server.",
    one: "resource pack",
    many: "resource packs",
    art: "easel",
    look: 44,
  },
};

const DATAPACK_CATEGORIES = [
  { id: "all", label: "All" },
  { id: "worldgen", label: "World generation" },
  { id: "adventure", label: "Adventure" },
  { id: "optimization", label: "Optimization" },
  { id: "utility", label: "Utility" },
];

const STATUS_CALLOUT = { success: "callout-ok", warn: "callout-warn", error: "callout-bad" };

/** The panel switches a file off by adding to its name. The page says so in words. */
const plainName = (filename: string) => filename.replace(/\.disabled$/, "");

/** Its own picture, or the object that stands for the kind of file it is. */
function AddonIcon({ src, file, off = false }: { src?: string | null; file: string; off?: boolean }) {
  const look = off ? "opacity-50 grayscale" : "";
  return src ? (
    <img src={src} alt="" loading="lazy" className={`thumb h-[52px] w-[52px] shrink-0 object-cover ${look}`} />
  ) : (
    <span className={`thumb flex h-[52px] w-[52px] shrink-0 items-center justify-center ${look}`}>
      <FileIcon name={file} isFolder={false} size={40} />
    </span>
  );
}

export default function Addons({ serverId, server, kind, embedded = false }: AddonsProps) {
  const [activeTab, setActiveTab] = useState<"search" | "installed">("search");
  const [serverOnly, setServerOnly] = useState<boolean>(kind === "mod" || kind === "modpack");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<UnifiedAddonHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  /** What the list shows. Before anybody has searched it is a well-known one. */
  const [searched, setSearched] = useState(DEFAULT_QUERIES[kind]);
  const newestSearch = useRef(0);
  /** The version of the game that add-ons are looked for. The panel finds it out: a server set to "latest" does not say. Empty for a proxy. */
  const [gameVersion, setGameVersion] = useState("");

  const [installedItems, setInstalledItems] = useState<InstalledItem[]>([]);
  const [installedFailure, setInstalledFailure] = useState<unknown>(null);
  const [loadingInstalled, setLoadingInstalled] = useState(false);
  const [isInstallingId, setIsInstallingId] = useState<string | null>(null);
  const [togglingFile, setTogglingFile] = useState<string | null>(null);
  const [deletingFile, setDeletingFile] = useState<string | null>(null);
  const [foundUpdates, setUpdates] = useState<AddonUpdateInfo[]>([]);
  // What was removed since then needs no update any more.
  const updates = foundUpdates.filter((u) => installedItems.some((i) => plainName(i.filename) === plainName(u.currentFilename)));
  const [checkingUpdates, setCheckingUpdates] = useState(false);
  const [updatingAll, setUpdatingAll] = useState(false);

  const [activeResourcePack, setActiveResourcePack] = useState<{ url: string; sha1: string; required: boolean } | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ text: string; type: "success" | "error" | "warn" } | null>(null);
  const [modalProject, setModalProject] = useState<UnifiedAddonHit | null>(null);
  // Kept the same between renders so the open dialog is not disturbed each time the server's state is refreshed.
  const closeVersions = useCallback(() => setModalProject(null), []);

  const serverType = (server?.type || "PAPER").toUpperCase();

  const isCompatible =
    kind === "mod" || kind === "modpack" ? takesMods(serverType) : kind === "plugin" ? takesPlugins(serverType) : isGame(serverType);

  const hasInstalledFolder = kind !== "modpack";
  // Software reads its files when it starts, so a running server knows nothing yet of what changes here.
  const running = isRunning(server?.status);
  const restartNote = running ? " Restart the server to apply it." : "";

  const fetchInstalled = async () => {
    if (!isCompatible || !hasInstalledFolder) return;
    try {
      setLoadingInstalled(true);
      const res = await axios.get(`/api/servers/${serverId}/addons/installed`, { params: { kind } });
      setInstalledItems(Array.isArray(res.data?.items) ? res.data.items : []);
      setInstalledFailure(null);
    } catch (e) {
      setInstalledItems([]);
      setInstalledFailure(e);
    } finally {
      setLoadingInstalled(false);
    }
  };

  const fetchActiveResourcePack = async () => {
    if (kind !== "resourcepack") return;
    try {
      const res = await axios.get(`/api/servers/${serverId}/resourcepack/active`);
      setActiveResourcePack(res.data);
    } catch {}
  };

  const searchCatalog = async (searchText?: string) => {
    if (!isCompatible) return;
    const q = (searchText !== undefined ? searchText : query).trim() || DEFAULT_QUERIES[kind];
    // An answer to an older search may come in after a newer one. Only the newest counts.
    const search = ++newestSearch.current;
    try {
      setLoading(true);
      setSearched(q);
      const res = await axios.get(`/api/servers/${serverId}/addons/search`, {
        params: {
          kind,
          q,
          serverOnly: String(serverOnly),
          category: categoryFilter,
        },
      });
      if (search !== newestSearch.current) return;
      setResults(Array.isArray(res.data?.results) ? res.data.results : []);
      setGameVersion(res.data?.gameVersion ?? "");
      setSearchError(null);
    } catch (err: any) {
      if (search !== newestSearch.current) return;
      setResults([]);
      setSearchError(err.response?.data?.error || "The catalogue gave no answer. Check that the machine is on the internet, then try again.");
    } finally {
      if (search === newestSearch.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchInstalled();
    fetchActiveResourcePack();
  }, [serverId, kind, isCompatible]);

  useEffect(() => {
    if (activeTab === "search") {
      searchCatalog(query || DEFAULT_QUERIES[kind]);
    }
  }, [serverId, serverType, kind, activeTab, serverOnly, categoryFilter]);

  const meta = TITLES[kind];
  // Shaders and resource packs are files a player loads, so the panel keeps them rather than installs them.
  const keepsFile = kind === "shader" || kind === "resourcepack";
  const alsoInstalled = ({ installedDependencies = [], missingDependencies = [] }: { installedDependencies?: string[]; missingDependencies?: string[] } = {}) =>
    (installedDependencies.length > 0 ? ` Also installed, because it needs them: ${installedDependencies.join(", ")}.` : "") +
    (missingDependencies.length > 0 ? ` It also needs ${missingDependencies.join(" and ")}, which could not be installed. Look for it in the catalogue.` : "");

  /** Sends a request that installs something. When there is only a file for an older release of the game, it asks before that is taken. */
  const sendInstall = async (path: string, body: object, title: string) => {
    try {
      return await axios.post(`/api/servers/${serverId}/${path}`, body);
    } catch (err: any) {
      const older = err.response?.data?.older;
      if (!older) throw err;
      const sure = await confirmDialog({
        title: `${title} has nothing for ${gameVersion} yet`,
        body: `The newest file for an older release is ${older.versionNumber}, made for ${older.gameVersion}. It may not work on this server.`,
        confirmLabel: `${keepsFile ? "Use" : "Install"} the one for ${older.gameVersion}`,
      });
      return sure ? axios.post(`/api/servers/${serverId}/${path}`, { ...body, versionId: older.versionId }) : null;
    }
  };

  const handleQuickAction = async (item: UnifiedAddonHit, mode: "install" | "apply_rp" = "install") => {
    setStatusMsg(null);
    if (kind === "modpack") {
      setModalProject(item);
      return;
    }
    if (kind === "mod" && item.clientOnly) {
      const sure = await confirmDialog({
        title: `Install ${item.title} anyway?`,
        body: "This mod is marked client only. It runs in a player's own game and may crash a server.",
        confirmLabel: "Install anyway",
        danger: true,
      });
      if (!sure) return;
    }
    try {
      setIsInstallingId(`${mode}:${item.id}`);
      if (kind === "resourcepack" && mode === "apply_rp") {
        if (!(await sendInstall("resourcepack/apply", { projectId: item.id, title: item.title }, item.title))) return;
        setStatusMsg({ text: `${item.title} is now the server pack.${restartNote}`, type: "success" });
        await fetchActiveResourcePack();
        return;
      }

      const res = await sendInstall("addons/install", {
        kind,
        projectId: item.id,
        title: item.title,
        iconUrl: item.iconUrl,
        clientOnly: item.clientOnly,
        sideTag: item.sideTag,
      }, item.title);
      if (!res) return;
      const clientOnly = item.clientOnly && kind === "mod";
      setStatusMsg({
        text: keepsFile
          ? `${item.title} saved.`
          : `${item.title} installed.${alsoInstalled(res.data)}${restartNote}${clientOnly ? " It is marked client only and may crash the server." : ""}`,
        type: clientOnly || res.data?.missingDependencies?.length > 0 ? "warn" : "success",
      });
      await fetchInstalled();
    } catch (err: any) {
      setStatusMsg({
        text: err.response?.data?.error || `${item.title} could not be ${keepsFile ? "saved" : "installed"}. Try again, or choose a version yourself.`,
        type: "error",
      });
    } finally {
      setIsInstallingId(null);
    }
  };

  const handleToggleItem = async (filename: string) => {
    try {
      setTogglingFile(filename);
      const res = await axios.post(`/api/servers/${serverId}/addons/toggle`, { kind, filename });
      setStatusMsg({
        text: `${plainName(res.data.filename)} is switched ${res.data.enabled ? "on" : "off"}.${restartNote}`,
        type: "success",
      });
      await fetchInstalled();
    } catch (err: any) {
      setStatusMsg({ text: err.response?.data?.error || `${plainName(filename)} could not be changed. Refresh the list and try again.`, type: "error" });
    } finally {
      setTogglingFile(null);
    }
  };

  const handleDeleteItem = async (filename: string) => {
    const sure = await confirmDialog({
      title: `Remove this ${meta.one}?`,
      body: `${plainName(filename)} is deleted from this server.`,
      confirmLabel: `Remove ${meta.one}`,
      danger: true,
    });
    if (!sure) return;
    try {
      setDeletingFile(filename);
      await axios.delete(`/api/servers/${serverId}/addons/${encodeURIComponent(filename)}`, {
        params: { kind },
      });
      setStatusMsg({ text: `${plainName(filename)} removed.`, type: "success" });
      await fetchInstalled();
    } catch (err: any) {
      setStatusMsg({ text: err.response?.data?.error || `${plainName(filename)} could not be removed. Refresh the list and try again.`, type: "error" });
    } finally {
      setDeletingFile(null);
    }
  };

  const handleCheckUpdates = async () => {
    try {
      setCheckingUpdates(true);
      const res = await axios.get(`/api/servers/${serverId}/addons/updates`, { params: { kind } });
      const found = Array.isArray(res.data?.updates) ? res.data.updates : [];
      setUpdates(found);
      if (found.length === 0) {
        setStatusMsg({ text: "Everything installed from the catalogue is up to date.", type: "success" });
      }
    } catch (err: any) {
      setStatusMsg({ text: err.response?.data?.error || "Could not check for updates. Try again in a moment.", type: "error" });
    } finally {
      setCheckingUpdates(false);
    }
  };

  const handleUpdateAll = async () => {
    if (updates.length === 0) return;
    try {
      setUpdatingAll(true);
      const res = await axios.post(`/api/servers/${serverId}/addons/update`, { kind, updates });
      const okCount = res.data?.updated?.length || 0;
      const failCount = res.data?.failed?.length || 0;
      setStatusMsg({
        text: `Updated ${okCount} ${okCount === 1 ? "file" : "files"}${failCount > 0 ? `, ${failCount} failed` : ""}.${restartNote}`,
        type: failCount > 0 ? "warn" : "success",
      });
      setUpdates([]);
      await fetchInstalled();
    } catch (err: any) {
      setStatusMsg({ text: err.response?.data?.error || "The updates could not be installed. Try again in a moment.", type: "error" });
    } finally {
      setUpdatingAll(false);
    }
  };

  const Heading = embedded ? "h3" : "h2";

  const heading = (
    <div className="mb-5 flex items-center gap-4">
      {!embedded && <Niche art={meta.art} look={meta.look} className="scene-tile h-[72px] w-[100px] shrink-0 max-sm:hidden" />}
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <Heading className="section-title">{meta.title}</Heading>
          <span className="tag">From Modrinth</span>
        </div>
        <p className="mt-1 max-w-[72ch] text-[13px] text-ink-muted">
          {meta.subtitle}
          {running && isCompatible && (kind === "plugin" || kind === "mod") && " The server is running: restart it when you are done, to load what you added."}
        </p>
      </div>
    </div>
  );

  if (!isCompatible) {
    const software = softwareLabel(serverType) || "this server";
    return (
      <div className={embedded ? undefined : "page"}>
        {heading}
        <div className="panel">
          <EmptyState
            art="gate"
            title={`${meta.title} do not run on ${software}`}
            text={
              kind === "mod" || kind === "modpack"
                ? "They need Fabric, Forge, NeoForge or Quilt. You can change the server's software in its settings."
                : kind === "plugin"
                ? "They need Paper, Spigot, Bukkit, Purpur, Folia, Velocity, BungeeCord or Waterfall. You can change the server's software in its settings."
                : "A proxy only passes players on to other servers. Add them to the servers behind it."
            }
            action={kind === "mod" || kind === "modpack" || kind === "plugin" ? (
              <Link to={`/servers/${serverId}/settings`} className="btn btn-secondary">Open settings</Link>
            ) : undefined}
          />
        </div>
      </div>
    );
  }

  const installedFileNames = installedItems.map((i) => plainName(i.filename));
  const installedProjects = new Set(installedItems.map((i) => i.projectId).filter(Boolean));
  const StatusIcon = statusMsg?.type === "success" ? CheckCircle2 : statusMsg?.type === "warn" ? TriangleAlert : AlertCircle;
  // Where something runs differs from mod to mod. Plugins and datapacks all run on the server, and
  // shaders and resource packs all run in the game, so there the mark is only shown when it is a warning.
  const showsSide = (clientOnly?: boolean) => kind === "mod" || kind === "modpack" || (Boolean(clientOnly) && !keepsFile);
  const actionSize = "btn-sm max-sm:h-10 max-sm:flex-1";

  return (
    <div className={embedded ? undefined : "page"}>
      {heading}

      {kind === "resourcepack" && activeResourcePack?.url && (
        <section className="panel mb-5 flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
          <FileIcon name="pack.png" isFolder={false} size={48} />
          <div className="min-w-0 flex-1 basis-[200px]">
            <p className="text-[13.5px] font-medium text-ink">Players are offered this pack when they join</p>
            <p className="mono mt-0.5 truncate text-[12.5px] text-ink-muted" title={activeResourcePack.url}>{activeResourcePack.url}</p>
          </div>
          <button
            type="button"
            onClick={async () => {
              try {
                await axios.delete(`/api/servers/${serverId}/resourcepack/active`);
                await fetchActiveResourcePack();
                setStatusMsg({ text: `Players are no longer offered a pack.${restartNote}`, type: "success" });
              } catch (err: any) {
                setStatusMsg({ text: err.response?.data?.error || "The pack could not be taken back. Try again.", type: "error" });
              }
            }}
            className="btn btn-secondary btn-sm max-sm:h-10 max-sm:w-full"
          >
            Stop offering it
          </button>
        </section>
      )}

      {/* Stays in view: the button that caused it may be far down the list. */}
      {statusMsg && (
        <div className={`callout ${STATUS_CALLOUT[statusMsg.type]} sticky top-3 z-10 mb-4`} role={statusMsg.type === "error" ? "alert" : "status"}>
          <StatusIcon />
          <span className="min-w-0 flex-1 break-words">{statusMsg.text}</span>
          <button type="button" onClick={() => setStatusMsg(null)} className="btn btn-ghost btn-sm -my-1 shrink-0">
            Dismiss
          </button>
        </div>
      )}

      <section className="panel">
        <div className="panel-header flex-wrap !justify-start gap-3 !py-3">
          {hasInstalledFolder && (
            <div className="segmented max-sm:w-full max-sm:*:flex-1 max-sm:*:justify-center" role="group" aria-label="Show">
              <button type="button" aria-pressed={activeTab === "search"} onClick={() => setActiveTab("search")}>
                Browse
              </button>
              <button
                type="button"
                aria-pressed={activeTab === "installed"}
                onClick={() => {
                  setActiveTab("installed");
                  fetchInstalled();
                }}
              >
                {keepsFile ? "Saved" : "Installed"} {!installedFailure && <span className="num text-ink-faint">{installedItems.length}</span>}
              </button>
            </div>
          )}

          {activeTab === "search" ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                searchCatalog(query);
              }}
              className="flex w-full gap-2 sm:w-auto sm:max-w-md sm:flex-1"
            >
              <div className="field-icon min-w-0 flex-1">
                <Search />
                <input
                  type="search"
                  placeholder={`Search ${meta.many}`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  aria-label={`Search ${meta.many}`}
                />
              </div>
              <button type="submit" className="btn btn-secondary shrink-0">{loading && results.length > 0 && <Spinner />} Search</button>
            </form>
          ) : (
            <div className="flex flex-wrap items-center gap-2 max-sm:w-full max-sm:*:flex-1 sm:ml-auto">
              {updates.length > 0 && (
                <button type="button" onClick={handleUpdateAll} disabled={updatingAll} className="btn btn-primary btn-sm max-sm:h-10">
                  {updatingAll && <Spinner />} Update all ({updates.length})
                </button>
              )}
              {installedItems.length > 0 && (
                <button type="button" onClick={handleCheckUpdates} disabled={checkingUpdates} className="btn btn-secondary btn-sm max-sm:h-10">
                  {checkingUpdates ? <Spinner /> : <ArrowUpCircle />} Check for updates
                </button>
              )}
              <button type="button" onClick={fetchInstalled} disabled={loadingInstalled} className="btn btn-ghost btn-sm max-sm:h-10">
                <RefreshCw /> Refresh
              </button>
            </div>
          )}

          {activeTab === "search" && (kind === "mod" || kind === "modpack") && (
            <div className="segmented max-sm:w-full max-sm:*:flex-1 max-sm:*:justify-center" role="group" aria-label={`Which ${meta.many} to show`}>
              <button type="button" aria-pressed={serverOnly} onClick={() => setServerOnly(true)}>Runs on a server</button>
              <button type="button" aria-pressed={!serverOnly} onClick={() => setServerOnly(false)}>Everything</button>
            </div>
          )}
        </div>

        {activeTab === "search" ? (
          <>
            {/* One line that can be pushed sideways, so that a phone still shows what was found. */}
            <div className="border-b border-line">
              <div className="row-goes-on flex items-center gap-2 px-4 py-2.5" role="group" aria-label={kind === "datapack" ? "Categories and popular searches" : "Popular searches"}>
                {kind === "datapack" && (
                  <div className="segmented mr-1 shrink-0" role="group" aria-label="Category">
                    {DATAPACK_CATEGORIES.map((cat) => (
                      <button key={cat.id} type="button" aria-pressed={categoryFilter === cat.id} onClick={() => setCategoryFilter(cat.id)}>
                        {cat.label}
                      </button>
                    ))}
                  </div>
                )}
                <span className="mr-1 shrink-0 text-[12.5px] text-ink-muted">Popular</span>
                {POPULAR_TAGS[kind].map((tag) => (
                  <button
                    key={tag}
                    type="button"
                    aria-pressed={searched === tag}
                    onClick={() => {
                      setQuery(tag);
                      searchCatalog(tag);
                    }}
                    className="choice h-[30px] shrink-0 px-2.5 text-[12.5px] max-sm:h-10"
                  >
                    {tag}
                  </button>
                ))}
              </div>
            </div>

            {(kind === "mod" || kind === "modpack") && !serverOnly && (
              <div className="callout callout-warn m-4">
                <TriangleAlert />
                <span>
                  <strong>Showing everything, client only {meta.many} included.</strong> Those run in a player's own game and may crash a server.
                </span>
              </div>
            )}

            {loading && results.length === 0 ? (
              <Loading label={`Searching ${meta.many}`} />
            ) : searchError ? (
              <NotLoaded title={`The ${meta.many} could not be loaded`} text={searchError} onRetry={() => searchCatalog(searched)} />
            ) : results.length === 0 ? (
              <EmptyState
                art="signpost"
                title={`No ${meta.many} found`}
                text={
                  (kind === "mod" || kind === "modpack") && serverOnly
                    ? "Try another word. If you are looking for something that only runs in a player's game, switch to Everything."
                    : "Try another word, or one of the popular searches."
                }
              />
            ) : (
              <ul className={loading ? "pointer-events-none opacity-50" : undefined} aria-busy={loading}>
                {results.map((item) => {
                  const side = sideTagLook(item.sideTag);
                  const installing = isInstallingId === `install:${item.id}`;
                  const applying = isInstallingId === `apply_rp:${item.id}`;
                  const alreadyHere = installedProjects.has(item.id);
                  const nothingHere = item.madeFor === null;
                  return (
                    <li key={item.id} className="row row-hover flex-wrap gap-y-3 !py-3.5 lg:flex-nowrap">
                      <div className="flex min-w-0 flex-1 basis-[280px] items-start gap-3.5">
                        <AddonIcon src={item.iconUrl} file={kind === "mod" || kind === "plugin" ? ".jar" : ".zip"} />
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="min-w-0 truncate text-[14px] font-semibold text-ink" title={item.title}>{item.title}</span>
                            {showsSide(item.clientOnly) && <span className={side.className}>{side.label}</span>}
                            {nothingHere ? (
                              <span className="tag">Nothing for {lineOf(gameVersion)}</span>
                            ) : item.madeFor !== gameVersion && (
                              <span className="tag tag-warn">Newest for {item.madeFor}</span>
                            )}
                          </div>
                          <p className="mt-0.5 line-clamp-2 text-[13px] text-ink-muted lg:line-clamp-1">{item.description || "No description."}</p>
                          <p className="mt-1 flex flex-wrap gap-x-4 gap-y-0.5 text-[12.5px] text-ink-faint">
                            {item.author && <span>By {item.author}</span>}
                            <span><span className="num">{(item.downloads || 0).toLocaleString()}</span> downloads</span>
                            {item.categories.length > 0 && (
                              <span className="max-sm:hidden">{item.categories.slice(0, 3).map((cat) => cat.replace(/-/g, " ")).join(", ")}</span>
                            )}
                          </p>
                        </div>
                      </div>

                      <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-1.5 max-md:w-full">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-ghost btn-icon btn-sm max-sm:h-10 max-sm:w-10"
                          aria-label={`Open ${item.title} on Modrinth`}
                          title="Open on Modrinth"
                        >
                          <ExternalLink />
                        </a>
                        {kind === "shader" && (
                          <button
                            type="button"
                            onClick={async () => {
                              setStatusMsg(await copyText(item.url)
                                ? { text: `Link to ${item.title} copied. Send it to your players.`, type: "success" }
                                : { text: "This browser did not allow copying. Open the page on Modrinth and copy its address.", type: "error" });
                            }}
                            className={`btn btn-ghost ${actionSize}`}
                          >
                            <Copy /> Copy link
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => setModalProject(item)}
                          className={`btn ${actionSize} ${kind === "modpack" ? "btn-secondary" : "btn-ghost"}`}
                        >
                          {kind === "modpack" ? "Choose version" : "Versions"}
                        </button>
                        {kind !== "modpack" && (
                          alreadyHere ? (
                            <span className="tag tag-ok"><CheckCircle2 /> {keepsFile ? "Saved" : "Installed"}</span>
                          ) : !nothingHere && (
                            <button
                              type="button"
                              onClick={() => handleQuickAction(item, "install")}
                              disabled={isInstallingId !== null}
                              className={`btn ${kind === "resourcepack" ? "btn-ghost" : "btn-secondary"} ${actionSize}`}
                            >
                              {installing ? <Spinner /> : <Download />} {keepsFile ? "Save file" : "Install"}
                            </button>
                          )
                        )}
                        {kind === "resourcepack" && !nothingHere && (
                          <button
                            type="button"
                            onClick={() => handleQuickAction(item, "apply_rp")}
                            disabled={isInstallingId !== null}
                            className={`btn btn-secondary ${actionSize}`}
                            title="Players are offered this pack when they join"
                          >
                            {applying && <Spinner />} Offer to players
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            <p className="border-t border-line px-4 py-3 text-[12.5px] text-ink-muted">
              {kind === "modpack"
                ? `Installing a pack sets the server to the pack's mod loader and Minecraft version. It runs ${softwareLabel(serverType, gameVersion)} now.`
                : `${keepsFile ? "Save file" : "Install"} takes the newest finished version for ${softwareLabel(serverType, gameVersion)}. Use Versions to choose another.`}
            </p>
          </>
        ) : (
          <>
            {updates.length > 0 && (
              <div className="border-b border-line px-4 py-3">
                <p className="text-[13px] font-medium text-ink">
                  {updates.length === 1 ? "1 update available" : `${updates.length} updates available`}
                </p>
                <ul className="mt-1.5 space-y-1 text-[12.5px] text-ink-muted">
                  {updates.map((u) => (
                    <li key={u.currentFilename}>
                      {u.title}: <span className="mono">{u.currentVersion}</span> to <span className="mono text-ink">{u.latestVersion}</span>
                      {u.madeFor && `, made for the older ${u.madeFor}`}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {loadingInstalled && installedItems.length === 0 ? (
              <Loading label="Reading the folder" />
            ) : installedFailure ? (
              <NotLoaded title={`The ${keepsFile ? "saved" : "installed"} ${meta.many} could not be loaded`} error={installedFailure} onRetry={fetchInstalled} />
            ) : installedItems.length === 0 ? (
              <EmptyState
                art="crate"
                title={keepsFile ? `No ${meta.many} saved yet` : `No ${meta.many} installed yet`}
                text={`Find one in the catalogue and ${keepsFile ? "save" : "install"} it. It will be listed here.`}
                action={
                  <button type="button" onClick={() => setActiveTab("search")} className="btn btn-secondary">
                    Browse {meta.many}
                  </button>
                }
              />
            ) : (
              <ul>
                {installedItems.map((item) => {
                  const side = sideTagLook(item.sideTag || (item.clientOnly ? "client_only" : undefined));
                  const off = item.enabled === false;
                  const file = plainName(item.filename);
                  const named = Boolean(item.title) && item.title !== item.filename;
                  return (
                    <li key={item.filename} className="row flex-wrap gap-y-2 !py-3">
                      <div className="flex min-w-0 flex-1 basis-[240px] items-center gap-3.5">
                        <AddonIcon src={item.iconUrl} file={file} off={off} />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className={`min-w-0 break-all text-[13.5px] font-medium ${named ? "" : "mono"} ${off ? "text-ink-muted" : "text-ink"}`}>
                              {named ? item.title : file}
                            </span>
                            {off && <span className="tag">Switched off</span>}
                            {item.clientOnly && !keepsFile && <span className={side.className}>{side.label}</span>}
                          </div>
                          <p className="mt-0.5 flex flex-wrap gap-x-4 gap-y-0.5 text-[12.5px] text-ink-faint">
                            {named && <span className="mono break-all">{file}</span>}
                            <span>{formatFileSize(item.size)}</span>
                            {item.versionNumber && <span>Version <span className="mono">{item.versionNumber}</span></span>}
                            {item.modified > 0 && <span>{new Date(item.modified).toLocaleDateString()}</span>}
                          </p>
                        </div>
                      </div>

                      <div className="ml-auto flex shrink-0 items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleDeleteItem(item.filename)}
                          disabled={deletingFile === item.filename}
                          className="btn btn-ghost btn-sm hover:!text-bad max-sm:h-10"
                        >
                          {deletingFile === item.filename ? <Spinner /> : <Trash2 />} Remove
                        </button>
                        <Toggle
                          checked={!off}
                          onChange={() => handleToggleItem(item.filename)}
                          disabled={togglingFile === item.filename}
                          label={`Use ${named ? item.title : file}`}
                        />
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}

            {installedItems.length > 0 && (
              <p className="border-t border-line px-4 py-3 text-[12.5px] text-ink-muted">
                {!keepsFile && "A file that is switched off stays on the server but is not loaded. "}Updates are looked for only for files that came from the catalogue.
              </p>
            )}
          </>
        )}
      </section>

      {modalProject && (
        <AddonVersions
          isOpen={Boolean(modalProject)}
          onClose={closeVersions}
          serverId={serverId}
          projectId={modalProject.id}
          projectTitle={modalProject.title}
          projectIcon={modalProject.iconUrl}
          sideTag={modalProject.sideTag}
          clientOnly={modalProject.clientOnly}
          serverType={serverType}
          serverVersion={gameVersion}
          serverRunning={running}
          itemType={kind}
          installedFiles={installedFileNames}
          onInstallSuccess={async (filename, version, answer) => {
            if (answer.appliedServerPack) {
              setStatusMsg({
                text: `${filename} is now the server pack.${restartNote}`,
                type: "success",
              });
              await fetchActiveResourcePack();
            } else if (kind === "modpack") {
              const nowRuns = softwareLabel(answer.type, answer.gameVersion);
              const leftOut = answer.skippedFiles?.length || 0;
              setStatusMsg({
                text:
                  `Modpack installed. ${answer.downloadedCount || 0} files downloaded.` +
                  (nowRuns ? ` The pack is made for ${nowRuns}, and the server is set to match.` : "") +
                  (leftOut > 0 ? ` ${leftOut} ${leftOut === 1 ? "file was" : "files were"} left out: client only, or the download failed.` : ""),
                type: "success",
              });
            } else {
              const clientOnly = modalProject.clientOnly && kind === "mod";
              setStatusMsg({
                text: keepsFile
                  ? `${filename} saved.`
                  : `${filename} (${version}) installed.${alsoInstalled(answer)}${restartNote}${clientOnly ? " It is marked client only and may crash the server." : ""}`,
                type: clientOnly || answer.missingDependencies?.length > 0 ? "warn" : "success",
              });
              await fetchInstalled();
            }
          }}
        />
      )}
    </div>
  );
}
