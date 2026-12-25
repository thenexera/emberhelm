import React, { useCallback, useState, useEffect } from "react";
import { LoadingOverlay } from "../layout/LoadingOverlay";
import { ChevronDown, Lock, RotateCw, Trash2, TriangleAlert } from "lucide-react";
import axios from "axios";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useSettings } from "../../context/SettingsContext";
import SearchableDropdown from "../ui/SearchableDropdown";
import CategorizedVersionDropdown from "../ui/CategorizedVersionDropdown";
import { SoftwareIcon } from "../../art/Pictures";
import { useServers } from "../../hooks/usePanelData";
import { getJavaVersionForMinecraft } from "../../../shared/minecraftJava";
import { scheduleSummary } from "../../lib/schedules";
import { softwareLabel } from "../../../shared/serverStatus";
import { isApp, isGame, isNode, isVelocity } from "../../../shared/software";
import { addonsOf, chosenJava, versionToShow, withOwnVersion } from "../../../shared/softwareChoice";
import { isStepDown } from "../../lib/versionLines";
import { EmptyState, Field, Modal, Spinner, ToggleRow, confirmDialog, isRunning, toast } from "../ui";

/** Something on this page could not be loaded: what, and a way to ask again. */
function Missing({ children, onRetry }: { children: React.ReactNode; onRetry: () => void }) {
  return (
    <div className="callout callout-bad mt-2 items-center" role="alert">
      <TriangleAlert />
      <span className="min-w-0 flex-1">{children}</span>
      <button type="button" onClick={onRetry} className="btn btn-ghost btn-sm -my-1 shrink-0"><RotateCw /> Try again</button>
    </div>
  );
}

export default function ServerSettings({ serverId, server, onChanged }: { serverId: string, server: any, onChanged: () => Promise<unknown> }) {
  const { isDevPanel } = useSettings();
  const { servers, state: serversState, refresh: refreshServers } = useServers();
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [typedName, setTypedName] = useState("");
  const [isDeletingAction, setIsDeletingAction] = useState(false);
  // Kept the same between renders so the open dialog is not disturbed each time the server's state is refreshed.
  const closeDelete = useCallback(() => setShowDeleteConfirm(false), []);
  const [users, setUsers] = useState<any[]>([]);
  const [usersFailed, setUsersFailed] = useState(false);
  const [owner, setOwner] = useState(server?.owner || "");
  const [ipAlias, setIpAlias] = useState(server?.ipAlias || "");
  const [isSaving, setIsSaving] = useState(false);
  const [isSavingAlias, setIsSavingAlias] = useState(false);

  /** What the catalogue lists for the chosen software. Null while it is asked, "failed" when it gave no answer. */
  const [versions, setVersions] = useState<string[] | null | "failed">(null);
  const [versionsAttempt, setVersionsAttempt] = useState(0);
  const [selectedVersion, setSelectedVersion] = useState(server?.version || "");
  const [selectedType, setSelectedType] = useState((server?.type || "PAPER").toUpperCase());
  const [isChangingVersion, setIsChangingVersion] = useState(false);
  const [javaVersion, setJavaVersion] = useState(chosenJava(server ?? {}));
  const [dockerImage, setDockerImage] = useState(server?.dockerImage || "");
  const [startupCommand, setStartupCommand] = useState(server?.startupCommand || "");
  const [showExpert, setShowExpert] = useState(Boolean(javaVersion || dockerImage || startupCommand));
  /** Null until they are known. The page then says what schedules do, not that there are none. */
  const [schedules, setSchedules] = useState<any[] | null>(null);
  const [autoRestart, setAutoRestart] = useState<boolean>(Boolean(server?.autoRestart));
  const [isSavingAutoRestart, setIsSavingAutoRestart] = useState(false);
  const [isMigratingRuntime, setIsMigratingRuntime] = useState(false);
  const [showMigrateConfirm, setShowMigrateConfirm] = useState(false);
  const [migrationMessage, setMigrationMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);
  const [linkBackendId, setLinkBackendId] = useState<string>("");
  const [linkAliasName, setLinkAliasName] = useState<string>("");
  const [isLinkingNetwork, setIsLinkingNetwork] = useState(false);
  const [linkMessage, setLinkMessage] = useState<{ text: string; type: "success" | "error" } | null>(null);

  const navigate = useNavigate();
  const { user } = useAuth();

  /** The version it runs, for as long as its own software is the one chosen. */
  const ownVersion: string | null = selectedType === (server?.type || "PAPER").toUpperCase() ? server?.version ?? null : null;

  useEffect(() => {
    // Only the newest question counts: an older answer may arrive after it.
    let isNewest = true;
    setVersions(null);
    axios.get(`/api/system/versions?type=${selectedType}`).then((res) => {
      if (!isNewest) return;
      const listed: string[] = Array.isArray(res.data) ? res.data : [];
      setVersions(listed);
      setSelectedVersion((chosen: string) => versionToShow(listed, chosen, ownVersion));
    }).catch(() => {
      if (!isNewest) return;
      setVersions("failed");
      setSelectedVersion((chosen: string) => versionToShow([], chosen, ownVersion));
    });
    return () => { isNewest = false; };
  }, [selectedType, ownVersion, versionsAttempt]);

  const isAdmin = user?.role === "admin" || user?.role === "owner";

  const fetchUsers = async () => {
    try {
      const res = await axios.get("/api/system/users");
      setUsers(res.data);
      setUsersFailed(false);
    } catch {
      setUsersFailed(true);
    }
  };

  useEffect(() => {
    if (isAdmin) fetchUsers();
  }, [isAdmin]);

  useEffect(() => {
    axios.get(`/api/servers/${serverId}/schedules`).then((res) => setSchedules(res.data.schedules)).catch(() => setSchedules(null));
  }, [serverId]);

  useEffect(() => {
    setAutoRestart(Boolean(server?.autoRestart));
  }, [server?.autoRestart]);

  const handleToggleAutoRestart = async (nextVal: boolean) => {
    setAutoRestart(nextVal);
    try {
      setIsSavingAutoRestart(true);
      await axios.put(`/api/servers/${serverId}/auto-restart`, { autoRestart: nextVal });
    } catch (e) {
      setAutoRestart(!nextVal);
      toast.error(e);
    } finally {
      setIsSavingAutoRestart(false);
    }
  };

  if (!server) return null;
  const canManage = isAdmin || server.owner === user?.id
    || server.subUsers?.some((su: any) => su.userId === user?.id && su.permissions?.includes("settings"));

  const handleDelete = async () => {
    try {
      setShowDeleteConfirm(false);
      setIsDeletingAction(true);
      await axios.delete(`/api/servers/${serverId}`);
      toast.success(`${server.name} deleted.`);
      // Whoever has gone on to another page stays there. This one may be gone already: the server leaves the list before its files do.
      if (location.pathname.startsWith(`/servers/${serverId}`)) navigate("/servers");
    } catch(e) {
      toast.error(e);
      setIsDeletingAction(false);
    }
  };

  const handleChangeVersion = async () => {
    const sure = isGeneric || await confirmDialog({
      title: softwareChanged ? `Change ${server.name} to ${nextSoftware}?` : `Install ${nextSoftware} again?`,
      body: [
        "The panel first saves a backup of every file, then downloads the software. The settings files of Paper, Spigot and Bukkit go back to how they come.",
        leavesBehind && `${nextSoftware} does not load ${leavesBehind}. The ones this server has stay in their folder, unused.`,
        goesBack && (getsNewWorld
          ? "The world it has now cannot be opened by the older version. It is put aside, and the server starts with a new one."
          : "Its world was saved by a newer version. Blocks, items and creatures that the older one does not have disappear from the world."),
      ].filter(Boolean).join("\n\n"),
      confirmLabel: softwareChanged ? "Change software" : "Install again",
      danger: goesBack,
    });
    if (!sure) return;
    setIsChangingVersion(true);
    try {
      await axios.put(`/api/servers/${serverId}/version`, {
        version: selectedVersion,
        type: selectedType,
        javaVersion,
        dockerImage,
        startupCommand,
      });
      // Not by loading the page again: that would break off an upload, and typed text would be gone.
      await onChanged();
      void refreshServers();
      toast.success(isGeneric ? "Changes saved." : `${server.name} now runs ${nextSoftware}.`);
    } catch (e: any) {
      toast.error(e);
    } finally {
      setIsChangingVersion(false);
    }
  };

  const handleUpdateOwner = async () => {
    try {
      setIsSaving(true);
      const { data } = await axios.put(`/api/servers/${serverId}/owner`, { owner });
      toast.success("Owner changed.");
      if (data?.sftpEnded) toast.info("The SFTP password of this server no longer works, because its owner before knew it. Make a new one on the SFTP page.");
      void onChanged();
    } catch(e) {
      toast.error(e);
    } finally {
      setIsSaving(false);
    }
  };

  const handleUpdateIpAlias = async () => {
    try {
      setIsSavingAlias(true);
      await axios.put(`/api/servers/${serverId}/ipalias`, { ipAlias });
      toast.success("Address saved.");
    } catch(e) {
      toast.error(e);
    } finally {
      setIsSavingAlias(false);
    }
  };

  const handleLinkVelocityBackend = async () => {
    try {
      setIsLinkingNetwork(true);
      setLinkMessage(null);
      const res = await axios.post(`/api/servers/${serverId}/network/link`, {
        backendServerId: backendId,
        aliasName: linkAliasName,
      });
      setLinkMessage({ text: res.data?.message || "Server connected. Restart both servers for it to take effect.", type: "success" });
    } catch (err: any) {
      setLinkMessage({ text: err.response?.data?.error || "The server could not be connected to this proxy.", type: "error" });
    } finally {
      setIsLinkingNetwork(false);
    }
  };

  const runsLocally = server.runtimeType === 'local';
  // Without a container the server's programs may do anything on this machine, so that is for who runs the panel.
  const mayConvert = isDevPanel && (isAdmin || runsLocally);

  const handleMigrateRuntime = async () => {
    const target = server.runtimeType === 'local' ? 'docker' : 'local';
    setShowMigrateConfirm(true);
    const sure = await confirmDialog({
      title: `Convert ${server.name} to run ${target === 'local' ? 'as a local process' : 'in a Docker container'}?`,
      body: target === 'local'
        ? "The server's Docker container is removed and the server is set up again as a local process on this machine. Its files are not touched.\n\nStop the server first, or the change is refused."
        : "The server's local process is cleared and a Docker container is made for it in its place. Its files are not touched.\n\nStop the server first, or the change is refused.",
      confirmLabel: "Convert server",
      danger: true,
    });
    if (!sure) {
      setShowMigrateConfirm(false);
      return;
    }
    setIsMigratingRuntime(true);
    setMigrationMessage(null);
    setShowMigrateConfirm(false);
    try {
      await axios.put(`/api/servers/${serverId}/migrate-runtime`, { targetRuntime: target });
      setMigrationMessage({
        text: `Converted. The server now runs ${target === 'local' ? 'as a local process' : 'in a Docker container'}.`,
        type: "success"
      });
      await onChanged();
      void refreshServers();
    } catch (err: any) {
      setMigrationMessage({
        text: err.response?.data?.error || err.message || "The server could not be converted.",
        type: "error"
      });
    } finally {
      setIsMigratingRuntime(false);
    }
  };

  const running = isRunning(server.status);
  const isGeneric = isApp(server?.type);
  const runsNode = isNode(server?.type);
  const listed = Array.isArray(versions) ? versions : [];
  const autoDetectedJava = getJavaVersionForMinecraft(selectedVersion, selectedType);
  const goesBack = isStepDown(server, { type: selectedType, version: selectedVersion });
  const getsNewWorld = goesBack && selectedVersion.startsWith("1.") && !server.version.startsWith("1.");
  // Until the versions of another software are known, the version still chosen is one of the old software.
  const waiting = versions === null && ownVersion === null;
  const nextSoftware = softwareLabel(selectedType, waiting ? "" : selectedVersion);
  const softwareChanged = ownVersion === null || selectedVersion !== ownVersion;
  const leavesBehind = addonsOf(server.type) !== addonsOf(selectedType) && addonsOf(server.type);
  // Any game server can stand behind this proxy. Another proxy or a program cannot.
  const backends = servers.filter((s) => s.id !== serverId && isGame(s.type));
  const backendId = linkBackendId || backends[0]?.id || "";

  return (
    <div className="page">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="section-title">Settings</h2>
          <p className="mt-1 text-[13px] text-ink-muted">The software this server runs, when it restarts, its address and its owner.</p>
        </div>
      </div>

      {canManage ? (
        <div className="max-w-[860px] space-y-5">
          {/* Software. Minecraft servers choose their software and version; Node.js and Python servers only a version. */}
          <section className="panel relative z-30">
            {/* The object on the shelf follows the choice, so the change can be seen before it is made. */}
            <div className="flex border-b border-line">
              <span className="scene flex w-[104px] shrink-0 items-center justify-center border-r border-line sm:h-[124px] sm:w-[180px]" style={{ "--look": "58%" } as React.CSSProperties} aria-hidden="true">
                <SoftwareIcon type={selectedType} size={76} />
              </span>
              <div className="flex min-w-0 flex-1 flex-col justify-center px-4 py-4 sm:px-6">
                <h3 className="text-[18px] font-semibold leading-snug text-ink">{softwareLabel(server.type, server.version)}</h3>
                <p className="mt-1 text-[13px] text-ink-muted" role="status">
                  {softwareChanged
                    ? <>This is what it runs now. You chose <strong className="font-semibold text-ink">{nextSoftware}</strong>, which is not installed yet.</>
                    : "This is what the server runs now."}
                </p>
              </div>
            </div>
            <div className="panel-body">
              {running && (
                <div className="callout callout-warn mb-5">
                  <TriangleAlert />
                  <span>The server is running. Stop it before you change anything here.</span>
                </div>
              )}

              {isGeneric ? (
                <div className="max-w-[560px] space-y-4">
                  <p className="text-[13px] text-ink-muted">Upload your project in the Files tab, then start it from the Console.</p>

                  <Field label="Language" hint="Set when the server was created. It cannot be changed." htmlFor="runtime-language">
                    <input id="runtime-language" type="text" value={runsNode ? "Node.js (JavaScript and TypeScript)" : "Python 3"} readOnly disabled />
                  </Field>

                  <Field label={runsNode ? "Node.js version" : "Python version"}>
                    <SearchableDropdown
                      label="Version"
                      value={selectedVersion}
                      onChange={setSelectedVersion}
                      options={withOwnVersion(listed, ownVersion).map(v => ({ value: v, label: runsNode ? `Node.js v${v}` : `Python ${v}` }))}
                      placeholder={versions === null ? "Loading the versions" : "Select version"}
                      searchPlaceholder="Search versions"
                      disabled={isChangingVersion}
                    />
                    {versions === "failed" && <Missing onRetry={() => setVersionsAttempt(versionsAttempt + 1)}>The versions could not be loaded.</Missing>}
                  </Field>

                  <Field
                    label="Startup command"
                    htmlFor="startup-command"
                    hint={runsNode
                      ? "Leave it empty to run index.js, app.js or the start script in package.json."
                      : "Leave it empty to run main.py, app.py or bot.py."}
                  >
                    <input
                      id="startup-command"
                      type="text"
                      value={startupCommand}
                      onChange={e => setStartupCommand(e.target.value)}
                      placeholder={runsNode ? "node index.js" : "python3 -u main.py"}
                      disabled={isChangingVersion}
                      className="font-mono"
                    />
                  </Field>

                  <Field label="Docker image (optional)" htmlFor="docker-image">
                    <input
                      id="docker-image"
                      type="text"
                      value={dockerImage}
                      onChange={e => setDockerImage(e.target.value)}
                      placeholder={runsNode ? "node:20-alpine" : "python:3.11-slim"}
                      disabled={isChangingVersion}
                      className="font-mono"
                    />
                  </Field>
                </div>
              ) : (
                <div className="max-w-[560px] space-y-4">
                  <Field label="Software" htmlFor="software-type" hint={runsLocally ? "Quilt, NeoForge and Forge only run in a Docker container, so they are left out here." : undefined}>
                    <select
                      id="software-type"
                      value={selectedType}
                      onChange={e => setSelectedType(e.target.value)}
                      disabled={isChangingVersion}
                    >
                      <option value="PAPER">Paper</option>
                      <option value="PURPUR">Purpur</option>
                      <option value="FOLIA">Folia</option>
                      <option value="SPIGOT">Spigot</option>
                      <option value="FABRIC">Fabric</option>
                      {["QUILT", "NEOFORGE", "FORGE"].filter((type) => !runsLocally || type === server.type?.toUpperCase()).map((type) => (
                        <option key={type} value={type}>{softwareLabel(type)}</option>
                      ))}
                      <option value="VANILLA">Vanilla</option>
                      <option value="BUNGEECORD">BungeeCord</option>
                      <option value="WATERFALL">Waterfall</option>
                      <option value="VELOCITY">Velocity</option>
                    </select>
                  </Field>

                  <Field label="Version">
                    <CategorizedVersionDropdown
                      label="Version"
                      value={waiting ? "" : selectedVersion}
                      onChange={setSelectedVersion}
                      versions={withOwnVersion(listed, ownVersion)}
                      software={selectedType}
                      disabled={isChangingVersion}
                      placeholder={versions === null ? "Loading the versions" : "Select version"}
                    />
                    {versions === "failed" && <Missing onRetry={() => setVersionsAttempt(versionsAttempt + 1)}>The versions of {softwareLabel(selectedType)} could not be loaded.</Missing>}
                  </Field>

                  <button type="button" aria-expanded={showExpert} onClick={() => setShowExpert(!showExpert)} className="btn btn-ghost btn-sm -ml-2 max-sm:h-10">
                    <ChevronDown className={showExpert ? "rotate-180" : ""} /> Java, container and startup command
                  </button>

                  {showExpert && (
                    <div className="space-y-4 border-l-2 border-line pl-4">
                    <Field
                      label="Java version"
                      htmlFor="java-version"
                      hint={!javaVersion ? (
                        <>Java {autoDetectedJava} is chosen automatically for {selectedVersion || "this version"}.</>
                      ) : (
                        <>
                          {javaVersion === autoDetectedJava
                            ? <>Java {javaVersion} is the right one for {selectedVersion || "this version"}.</>
                            : <>Java {javaVersion} was picked by hand. Java {autoDetectedJava} is recommended for {selectedVersion || "this version"}.</>}
                          {" "}
                          <button type="button" onClick={() => setJavaVersion("")} className="link">Choose automatically</button>
                        </>
                      )}
                    >
                      <select
                        id="java-version"
                        value={javaVersion}
                        onChange={e => setJavaVersion(e.target.value)}
                        disabled={isChangingVersion}
                      >
                        <option value="">Choose automatically (Java {autoDetectedJava})</option>
                        {javaVersion === "26" && <option value="26">Java 26 (its container has Java 25)</option>}
                        <option value="25">Java 25 (needed for Paper 26.x)</option>
                        <option value="21">Java 21 (for 1.20.5 to 1.21.x)</option>
                        <option value="17">Java 17 (for 1.18 to 1.20.4)</option>
                        <option value="16">Java 16 (for 1.17)</option>
                        <option value="11">Java 11 (for 1.13 to 1.16)</option>
                        <option value="8">Java 8 (for 1.12.2 and older)</option>
                      </select>
                    </Field>

                    <Field label="Docker image" htmlFor="docker-image">
                      <input
                        id="docker-image"
                        type="text"
                        value={dockerImage}
                        onChange={e => setDockerImage(e.target.value)}
                        placeholder="ghcr.io/pterodactyl/yolks:java_17"
                        disabled={isChangingVersion}
                        className="font-mono"
                      />
                    </Field>

                    <Field label="Startup command" htmlFor="startup-command">
                      <input
                        id="startup-command"
                        type="text"
                        value={startupCommand}
                        onChange={e => setStartupCommand(e.target.value)}
                        placeholder="java -Xms1G -Xmx4G -jar server.jar --nogui"
                        disabled={isChangingVersion}
                        className="font-mono"
                      />
                    </Field>
                    </div>
                  )}

                  {goesBack && (
                    <div className="callout callout-warn">
                      <TriangleAlert />
                      <span>
                        <strong>This is a step down from {server.version} to {selectedVersion}.</strong>{" "}
                        {getsNewWorld
                          ? <>The older version cannot open the current world. The panel saves a full backup to the Backups tab and moves the world into a folder whose name starts with <code className="mono text-ink">world_archive</code>, so the server starts with a new world. Java {autoDetectedJava} is recommended for {selectedVersion}.</>
                          : "An older version does not know everything that a newer one has saved: blocks, items and creatures it does not have disappear from the world. The panel saves a full backup to the Backups tab first."}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
            <div className="panel-footer flex-wrap gap-y-3">
              <p className="min-w-0 flex-1 basis-[260px] text-[12.5px] text-ink-muted">
                The panel saves a backup of every file first.
              </p>
              <button type="button" onClick={handleChangeVersion} disabled={isChangingVersion || running || waiting || !selectedVersion} className="btn btn-primary max-sm:h-auto max-sm:min-h-10 max-sm:w-full">
                {isChangingVersion && <Spinner />}
                {isGeneric ? "Save changes" : softwareChanged ? `Change to ${nextSoftware}` : "Install again"}
              </button>
            </div>
          </section>

          <section className="panel">
            <div className="panel-header"><h3 className="section-title">When it restarts</h3></div>
            <div className="panel-body divide-y divide-line !py-1">
              <ToggleRow
                title="Start again after a crash"
                text={`If the server stops with an error, Docker starts its container again, up to 3 times. The container keeps its limits of ${server?.ram || 1} GB of memory and ${server?.cpu || 100}% CPU. This applies to servers that run in Docker.`}
                checked={autoRestart}
                onChange={handleToggleAutoRestart}
                disabled={isSavingAutoRestart}
              />
              <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2.5 py-3">
                <div className="min-w-0 flex-1 basis-[240px]">
                  <p className="text-[13.5px] font-medium text-ink">Schedules</p>
                  <p className="num mt-0.5 text-[12.5px] text-ink-muted">
                    Restart the server, back it up or send a console command on a timer.{schedules && ` ${scheduleSummary(schedules)}`}
                  </p>
                </div>
                <Link to={`/servers/${serverId}/backup#schedules`} className="btn btn-secondary btn-sm shrink-0 max-sm:h-10">Open schedules</Link>
              </div>
            </div>
          </section>

          {isVelocity(server?.type) && (
            <section className="panel">
              <div className="panel-header"><h3 className="section-title">Servers behind this proxy</h3></div>
              <div className="panel-body">
                <p className="max-w-[68ch] text-[13px] text-ink-muted">
                  Connect a Paper or Purpur server to this Velocity proxy with modern forwarding. The panel updates <code className="mono text-ink">forwarding.secret</code> and <code className="mono text-ink">velocity.toml</code> here and <code className="mono text-ink">paper-global.yml</code> on the other server, and sets <code className="mono text-ink">online-mode=false</code> there.
                </p>
                {linkMessage && (
                  <div className={`callout mt-4 ${linkMessage.type === "success" ? "callout-ok" : "callout-bad"}`} role={linkMessage.type === "success" ? "status" : "alert"}>
                    <span>{linkMessage.text}</span>
                  </div>
                )}
                <div className="mt-4 max-w-[560px] space-y-4">
                  <Field label="Server to connect" htmlFor="link-backend">
                    <select id="link-backend" value={backendId} onChange={(e) => setLinkBackendId(e.target.value)}>
                      {backends.length === 0 && <option value="">{serversState === "loading" ? "Loading the servers" : "No server to connect"}</option>}
                      {backends.map((s) => (
                        <option key={s.id} value={s.id}>{s.name} ({softwareLabel(s.type) || "Server"}, port {s.port})</option>
                      ))}
                    </select>
                    {serversState === "error" && backends.length === 0 && <Missing onRetry={refreshServers}>The servers could not be loaded.</Missing>}
                  </Field>
                  <Field label="Name on the proxy" hint="The name the proxy lists this server under. Leave it empty to use the server's own name." htmlFor="link-alias">
                    <input
                      id="link-alias"
                      type="text"
                      value={linkAliasName}
                      onChange={(e) => setLinkAliasName(e.target.value)}
                      className="font-mono"
                    />
                  </Field>
                </div>
              </div>
              <div className="panel-footer">
                <button type="button" disabled={isLinkingNetwork || !backendId} onClick={handleLinkVelocityBackend} className="btn btn-secondary">
                  {isLinkingNetwork && <Spinner />}
                  Connect server
                </button>
              </div>
            </section>
          )}

          <section className="panel">
            <div className="panel-header"><h3 className="section-title">Address</h3></div>
            <div className="panel-body">
              <Field
                label="Address shown for this server"
                hint="A domain or IP address the panel shows in place of its own. It only changes what is shown: the domain must already point at this machine."
                htmlFor="ip-alias"
                className="max-w-[560px]"
              >
                <input
                  id="ip-alias"
                  type="text"
                  value={ipAlias}
                  onChange={e => setIpAlias(e.target.value)}
                  placeholder="play.example.com"
                  className="font-mono"
                />
              </Field>
            </div>
            <div className="panel-footer">
              <button type="button" onClick={handleUpdateIpAlias} disabled={isSavingAlias || ipAlias === (server.ipAlias || "")} className="btn btn-secondary">
                {isSavingAlias && <Spinner />}
                Save address
              </button>
            </div>
          </section>

          {isAdmin ? (
            <section className="panel relative z-20">
              <div className="panel-header"><h3 className="section-title">Owner</h3></div>
              <div className="panel-body">
                <Field label="This server belongs to" hint="The owner can manage the server and change these settings." className="max-w-[560px]">
                  <SearchableDropdown
                    label="Owner"
                    value={owner}
                    onChange={setOwner}
                    options={users.map(u => ({ value: u.id, label: `${u.username} (${u.role})` }))}
                    placeholder={usersFailed ? "Not known right now" : "Select an owner"}
                    searchPlaceholder="Search users"
                  />
                  {usersFailed && <Missing onRetry={fetchUsers}>The people on this panel could not be loaded.</Missing>}
                </Field>
              </div>
              <div className="panel-footer">
                <button type="button" onClick={handleUpdateOwner} disabled={isSaving || owner === server.owner} className="btn btn-secondary">
                  {isSaving && <Spinner />}
                  Change owner
                </button>
              </div>
            </section>
          ) : null}

          {/* On the main panel the way a server runs is fixed, so it is only stated. The developer panel can convert it: see the danger zone. */}
          {!isDevPanel && (
            <section className="panel">
              <div className="panel-header">
                <h3 className="section-title">How the server runs</h3>
                <span className="tag shrink-0"><Lock size={12} /> Locked on this panel</span>
              </div>
              <div className="panel-body">
                <p className="max-w-[68ch] text-[13px] text-ink-muted">
                  This server runs {runsLocally ? "as a local process on this machine" : "in a Docker container"}. That is set when the panel is installed and cannot be changed here. To change it, use the developer panel on port 3000 or reinstall the panel.
                </p>
              </div>
            </section>
          )}

          {(mayConvert || isAdmin) && (
            <section className="panel panel-danger">
              <div className="panel-header"><h3 className="section-title">Danger zone</h3></div>

              {mayConvert && (
                <div className="row flex-wrap items-start gap-y-3 !py-4">
                  <div className="min-w-0 flex-1 basis-[280px]">
                    <p className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink">
                      Change how the server runs
                      <span className="tag">Developer panel</span>
                    </p>
                    <p className="mt-0.5 max-w-[60ch] text-[12.5px] text-ink-muted">
                      This server runs {runsLocally ? "as a local process on this machine" : "in a Docker container"}. You can convert it to run {runsLocally ? "in a Docker container" : "as a local process"}. Its files are kept. Stop the server first.
                    </p>
                    {migrationMessage && (
                      <div className={`callout mt-3 ${migrationMessage.type === "success" ? "callout-ok" : "callout-bad"}`} role={migrationMessage.type === "success" ? "status" : "alert"}>
                        <span>{migrationMessage.text}</span>
                      </div>
                    )}
                  </div>
                  <button type="button" disabled={isMigratingRuntime || showMigrateConfirm} onClick={handleMigrateRuntime} className="btn btn-danger shrink-0">
                    {isMigratingRuntime && <Spinner />}
                    {runsLocally ? "Convert to Docker container" : "Convert to local process"}
                  </button>
                </div>
              )}

              {isAdmin && (
                <div className="row flex-wrap items-start gap-y-3 !py-4">
                  <div className="min-w-0 flex-1 basis-[280px]">
                    <p className="text-[13.5px] font-medium text-ink">Delete this server</p>
                    <p className="mt-0.5 max-w-[60ch] text-[12.5px] text-ink-muted">
                      Removes the server, its worlds, its files and its schedules from this machine. This cannot be undone.
                    </p>
                  </div>
                  <button type="button" disabled={isDeletingAction} onClick={() => { setTypedName(""); setShowDeleteConfirm(true); }} className="btn btn-danger shrink-0 max-sm:h-10">
                    <Trash2 /> Delete server
                  </button>
                </div>
              )}
            </section>
          )}
        </div>
      ) : (
        <div className="panel max-w-[860px]">
          <EmptyState
            art="gate"
            title="You cannot change these settings"
            text="Only this server's owner, or somebody they allowed to, can. Ask them if something here needs changing."
          />
        </div>
      )}

      <Modal
        open={showDeleteConfirm}
        onClose={closeDelete}
        title={<span className="wrap-anywhere">Delete {server.name}?</span>}
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeDelete}>Cancel</button>
            <button type="submit" form="delete-server" className="btn btn-danger" disabled={typedName.trim() !== server.name.trim()}>Delete server</button>
          </>
        }
      >
        <p className="text-[13.5px] leading-relaxed text-ink-muted">
          The server, its worlds, its files and its schedules are removed from this machine for good. Backups already made stay in the panel's data folder.
        </p>
        <form id="delete-server" className="mt-4" onSubmit={(e) => { e.preventDefault(); void handleDelete(); }}>
          <Field label={<>To go on, type its name: <strong className="wrap-anywhere text-ink">{server.name}</strong></>} htmlFor="delete-name">
            <input id="delete-name" type="text" value={typedName} onChange={(e) => setTypedName(e.target.value)} autoComplete="off" spellCheck={false} />
          </Field>
        </form>
      </Modal>

      {isChangingVersion && (
        <LoadingOverlay message={isGeneric ? "Saving your changes. Keep this page open." : "Updating the software. Keep this page open."} />
      )}
      {isDeletingAction && <LoadingOverlay message="Deleting the server" />}
    </div>
  );
}
