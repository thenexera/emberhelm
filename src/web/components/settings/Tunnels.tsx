import { useEffect, useState } from "react";
import axios from "axios";
import { Link } from "react-router-dom";
import { Download, ExternalLink, Globe, Key, Play, RefreshCw, Square, Trash2 } from "lucide-react";
import { PRODUCT_NAME } from "../../../shared/brand";
import { useSettings } from "../../context/SettingsContext";
import { useServers } from "../../hooks/usePanelData";
import { ServerScene } from "../../art/Pictures";
import { CopyButton, Lamp, Loading, NotLoaded, Spinner, confirmDialog, isRunning } from "../ui";
import { SectionHead } from "../ui/SectionHead";
import { type Message, Notice, Steps, saidBy } from "./parts";

/** What GET /api/system/tunnel says about the panel's own Playit agent. */
interface Agent {
  status: string;
  binaryInstalled?: boolean;
  binaryVersion?: string | null;
  claimed?: boolean;
  claimLink?: string | null;
  hasSecretKey?: boolean;
  logs?: string;
  publicAddresses?: string[];
  tunnels?: { name?: string; portType?: string; localTarget?: string; publicAddress: string; directAddress?: string }[];
}

const Name = ({ children }: { children: string }) => <strong className="font-medium text-ink">{children}</strong>;
const STEPS = [
  <><Name>Start the agent and claim it.</Name> Starting it gives you a claim link. If you already have an agent on playit.gg, paste its secret key below instead.</>,
  <><Name>Add a tunnel on playit.gg.</Name> Make a Minecraft Java tunnel that points to <code className="mono text-ink">127.0.0.1:&lt;port&gt;</code>, or use Create Minecraft tunnel here once the agent is claimed.</>,
  <><Name>Share the public address.</Name> Players join with the <code className="mono text-ink">*.joinmc.link</code> or <code className="mono text-ink">*.ply.gg</code> address.</>,
];

export function Tunnels() {
  const { fetchSettings } = useSettings();
  const { servers } = useServers();
  const [agent, setAgent] = useState<Agent | null>(null);
  const [failure, setFailure] = useState<unknown>(null);
  const [typedKey, setTypedKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);

  const load = () => axios.get<Agent>("/api/system/tunnel").then(({ data }) => { setAgent(data); setFailure(null); }, setFailure);
  useEffect(() => {
    void load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, []);

  /** Has the panel do something with the agent, then shows how that ended and how the agent is now. */
  const run = async (path: string, body: object, done: (answer: any) => string, otherwise: string) => {
    setBusy(true);
    setMessage(null);
    try {
      const { data } = await axios.post(`/api/system/tunnel/${path}`, body);
      setMessage({ type: "success", text: done(data) });
      setTypedKey("");
      await load();
    } catch (error) {
      setMessage({ type: "error", text: saidBy(error, otherwise) });
    }
    setBusy(false);
  };

  const install = () => run("install", {}, ({ version }) => `Playit agent ${version ? `${version} ` : ""}installed.`, "The Playit agent could not be installed. Try again.");
  const start = async (secretKey?: string) => {
    await run("start", { secretKey }, ({ claimLink }) => `The agent is running.${claimLink ? " Open the claim link below to add it to your Playit.gg account." : ""}`, "The Playit agent could not be started. Try again.");
    void fetchSettings(); // starting it turns the tunnels on
  };
  const stop = () => run("stop", {}, () => "The agent is stopped.", "The Playit agent could not be stopped. Try again.");
  const makeTunnel = () => run("prepare", { portType: "tcp", tunnelType: "minecraft-java", name: `${PRODUCT_NAME} Minecraft tunnel` },
    () => "A Minecraft Java tunnel is ready on Playit.gg.", "The tunnel could not be created. Try again, or add it yourself on playit.gg.");
  const reset = async () => {
    const sure = await confirmDialog({
      title: "Reset the agent?",
      body: "The saved key is removed and the public address ends. Players need the new address you get afterwards.",
      confirmLabel: "Reset agent",
      danger: true,
    });
    if (sure) await run("reset", {}, () => "The agent was reset and its saved key removed. Start the agent to get a new claim link.", "The Playit agent could not be reset. Try again.");
  };

  if (!agent) {
    return (
      <div className="panel">
        {failure
          ? <NotLoaded title="The state of the Playit agent could not be loaded" error={failure} onRetry={load} />
          : <Loading label="Asking the Playit agent" />}
      </div>
    );
  }

  const running = agent.status === "running";
  const addresses = agent.tunnels?.length
    ? agent.tunnels.map((t) => ({ name: t.name || t.portType || "", target: t.localTarget || "", addr: t.publicAddress, directAddr: t.directAddress && t.directAddress !== t.publicAddress ? t.directAddress : "" }))
    : (agent.publicAddresses ?? []).map((addr) => ({ name: "", target: "", addr, directAddr: "" }));

  return (
    <>
      <section className={`panel ${running ? "is-alive" : ""}`}>
        <SectionHead
          art={<ServerScene server={{ id: "playit", island: "portal-arch" }} lit={running} />}
          title="Playit.gg tunnels"
          text="A tunnel gives a server on this machine a public address that players can join. A small program, the Playit agent, keeps it open."
          status={
            <>
              <span className={`tag ${running ? "tag-ok" : ""}`}><Lamp tone={running ? "ok" : "off"} />{running ? "Agent running" : "Agent stopped"}</span>
              {!(agent.binaryInstalled && !agent.binaryVersion) && (
                <span className={`tag ${agent.binaryInstalled ? "" : "tag-warn"}`}>
                  {agent.binaryInstalled ? <>Version <span className="mono">{agent.binaryVersion}</span></> : "Not installed"}
                </span>
              )}
            </>
          }
        />
        <div className="panel-body space-y-5">
          <Steps steps={STEPS} />

          <Notice message={message} />

          <div className="flex flex-wrap gap-2">
            {!agent.binaryInstalled && (
              <button type="button" className="btn btn-secondary" onClick={install} disabled={busy}>
                {busy ? <Spinner /> : <Download />} Install agent
              </button>
            )}

            {!running ? (
              <button type="button" className="btn btn-primary" onClick={() => start()} disabled={busy}>
                {busy ? <Spinner /> : <Play />} Start agent
              </button>
            ) : (
              <>
                <button type="button" className="btn btn-secondary" onClick={stop} disabled={busy}>
                  <Square /> Stop agent
                </button>
                <button type="button" className="btn btn-secondary" onClick={() => start()} disabled={busy}>
                  <RefreshCw /> Restart agent
                </button>
                {agent.claimed && (
                  <button type="button" className="btn btn-secondary" onClick={makeTunnel} disabled={busy}>
                    <Globe /> Create Minecraft tunnel
                  </button>
                )}
                <button type="button" className="btn btn-danger" onClick={reset} disabled={busy}>
                  <Trash2 /> Reset agent
                </button>
              </>
            )}
          </div>

          <div className="max-w-[560px] border-t border-line pt-5">
            <label className="field-label" htmlFor="playit-secret-key">Agent secret key (optional)</label>
            <div className="flex flex-wrap gap-2">
              <input
                id="playit-secret-key"
                type="password"
                className="mono min-w-0 flex-1 basis-[220px]"
                value={typedKey}
                onChange={(e) => setTypedKey(e.target.value)}
                placeholder={agent.hasSecretKey ? "Enter a new key to replace the saved one" : "Paste the agent's secret key"}
                autoComplete="off"
              />
              <button type="button" className="btn btn-secondary" onClick={() => start(typedKey.trim())} disabled={busy || !typedKey.trim()}>
                <Key /> Save key and connect
              </button>
            </div>
            <p className="field-hint">
              {agent.hasSecretKey
                ? "A key is saved on the panel."
                : "On playit.gg, open Agents and copy the Secret key."}
            </p>
          </div>

          {agent.claimLink && (
            <div className="well flex flex-wrap items-center gap-3 p-3">
              <div className="min-w-0 flex-1 basis-[220px]">
                <p className="text-[13px] font-medium text-ink">Claim link</p>
                <p className="mono truncate text-ink-muted" title={agent.claimLink}>{agent.claimLink}</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <CopyButton value={agent.claimLink} className="btn btn-secondary btn-sm" />
                <a href={agent.claimLink} target="_blank" rel="noreferrer" className="btn btn-primary btn-sm">
                  <ExternalLink /> Claim agent
                </a>
              </div>
            </div>
          )}

          {addresses.length > 0 && (
            <div>
              <p className="field-label">Public addresses</p>
              <div className="well">
                {addresses.map((item, idx) => (
                  <div key={idx} className="row flex-wrap !px-3">
                    <div className="min-w-0 flex-1 basis-[220px]">
                      <p className="mono truncate text-ink" title={item.addr}>{item.addr}</p>
                      {(item.name || item.target) && (
                        <p className="truncate text-[12px] text-ink-faint">
                          {item.name}
                          {item.name && item.target ? ", " : ""}
                          {item.target && <>sends players to <span className="mono">{item.target}</span></>}
                        </p>
                      )}
                      {item.directAddr && (
                        <p className="mt-0.5 text-[12px] text-ink-muted">
                          Direct IPv4 address, in case the name does not work: <span className="mono select-all text-ink">{item.directAddr}</span>
                        </p>
                      )}
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-1">
                      {item.directAddr && <CopyButton value={item.directAddr} label="Copy IPv4" />}
                      <CopyButton value={item.addr} label="Copy address" />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      {servers.length > 0 && (
        <section className="panel">
          <div className="panel-header">
            <h2 className="section-title">Tunnel for each server</h2>
          </div>
          {servers.map((server) => {
            const running = isRunning(server.status, server.suspended);
            return (
              <div key={server.id} className={`row ${running ? "lamplit-row" : ""}`}>
                <ServerScene server={server} lit={running} className="scene-tile h-12 w-16" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-semibold text-ink">{server.name}</p>
                  <p className="text-[12.5px] text-ink-muted">Point its tunnel to <span className="mono">127.0.0.1:{server.port}</span></p>
                </div>
                <Link to={`/servers/${server.id}/playit`} className="btn btn-secondary btn-sm shrink-0" aria-label={`Set up the tunnel for ${server.name}`}>Set up</Link>
              </div>
            );
          })}
        </section>
      )}

      <section className="panel overflow-hidden">
        <div className="panel-header">
          <h2 className="section-title">Agent log</h2>
          <button type="button" className="btn btn-ghost btn-sm" onClick={load}>
            <RefreshCw /> Refresh
          </button>
        </div>
        <pre className="terminal max-h-64 overflow-y-auto whitespace-pre-wrap break-words p-4">
          {agent.logs || "The agent is stopped, or it has not written anything yet."}
        </pre>
      </section>
    </>
  );
}
