import React, { useState, useEffect } from "react";
import { AlertCircle, Check, CheckCircle2, ExternalLink, KeyRound, Play, Plus, RefreshCw, RotateCcw, Square } from "lucide-react";
import axios from "axios";
import { Niche } from "../components/server/Niche";
import { CopyButton, Field, Spinner, confirmDialog } from "../components/ui";

/** One numbered step of the set-up. It shows a tick once done, and its number in the accent colour while it is the next thing to do. */
function Step({ number, title, done = false, current = false, children }: { number: number; title: string; done?: boolean; current?: boolean; children: React.ReactNode }) {
  return (
    <li className="flex gap-3.5 border-b border-line px-4 py-4 last:border-b-0">
      <span
        className={`step-mark num mt-0.5 ${done ? "is-done" : current ? "is-current" : ""}`}
      >
        {done ? <Check size={14} aria-label={`Step ${number} done`} /> : number}
      </span>
      <div className="min-w-0 flex-1">
        <h4 className="text-[13.5px] font-medium text-ink">{title}</h4>
        <div className="mt-1 max-w-[68ch] text-[13px] leading-relaxed text-ink-muted">{children}</div>
      </div>
    </li>
  );
}

export default function PlayitTunnel({ serverId }: { serverId: string }) {
  const [status, setStatus] = useState<"running" | "stopped" | "checking">("checking");
  const [claimLink, setClaimLink] = useState<string | null>(null);
  const [tunnels, setTunnels] = useState<any[]>([]);
  const [publicAddresses, setPublicAddresses] = useState<string[]>([]);
  const [claimed, setClaimed] = useState<boolean>(false);
  const [hasSecretKey, setHasSecretKey] = useState<boolean>(false);
  const [secretInput, setSecretInput] = useState<string>("");
  const [serverPort, setServerPort] = useState<string | number>(25565);
  const [logs, setLogs] = useState<string>("");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  /** Apart from the message above, which is about something somebody pressed: this one goes when the next answer comes. */
  const [statusError, setStatusError] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  // Which button was pressed, so the spinner shows on that one only.
  const [pressed, setPressed] = useState<string>("");

  useEffect(() => {
    fetchStatus();
    const interval = setInterval(fetchStatus, 5000);
    return () => clearInterval(interval);
  }, [serverId]);

  const applyResponseData = (data: any) => {
    if (!data) return;
    if (data.status) setStatus(data.status);
    setClaimLink(data.claimLink || null);
    setTunnels(Array.isArray(data.tunnels) ? data.tunnels : []);
    setPublicAddresses(Array.isArray(data.publicAddresses) ? data.publicAddresses : []);
    setClaimed(Boolean(data.claimed));
    setHasSecretKey(Boolean(data.hasSecretKey));
    if (data.serverPort) setServerPort(data.serverPort);
    if (data.logs !== undefined) setLogs(data.logs);
  };

  const fetchStatus = async () => {
    try {
      const res = await axios.get(`/api/servers/${serverId}/playit`);
      applyResponseData(res.data);
      setStatusError(null);
    } catch (e: any) {
      setStatusError(e?.response?.data?.error || "The tunnel's status could not be loaded. The panel will keep trying.");
    }
  };

  const generateTunnel = async (useSecret = false) => {
    setIsProcessing(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const payload = useSecret ? { secretKey: secretInput.trim() } : {};
      const res = await axios.post(`/api/servers/${serverId}/playit/start`, payload);
      applyResponseData(res.data);
      if (useSecret) setSecretInput("");
      setInfoMsg(res.data.claimLink ? "Tunnel started. Open the claim link in step 2 to connect it to your playit.gg account." : "Tunnel started.");
    } catch (e: any) {
      setErrorMsg(e?.response?.data?.error || "The tunnel could not be started. Look at the agent output below for the reason.");
    } finally {
      setIsProcessing(false);
    }
  };

  const stopTunnel = async () => {
    setIsProcessing(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await axios.post(`/api/servers/${serverId}/playit/stop`);
      setStatus("stopped");
      setClaimLink(null);
      setTunnels([]);
      setPublicAddresses([]);
      setInfoMsg("Tunnel stopped.");
      fetchStatus();
    } catch (e: any) {
      setErrorMsg(e?.response?.data?.error || "The tunnel could not be stopped. Try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  const resetTunnel = async () => {
    const sure = await confirmDialog({
      title: "Reset this tunnel?",
      body: "The saved secret key and this agent's link to your playit.gg account are removed, and a new agent starts with a new claim link. The public address will change, so players need the new one.",
      confirmLabel: "Reset tunnel",
      danger: true,
    });
    if (!sure) return;
    setIsProcessing(true);
    setErrorMsg(null);
    setInfoMsg(null);
    setLogs("");
    setClaimLink(null);
    try {
      await axios.post(`/api/servers/${serverId}/playit/reset`);
      const res = await axios.post(`/api/servers/${serverId}/playit/start`);
      applyResponseData(res.data);
      setInfoMsg("Tunnel reset. A new agent has started.");
    } catch (e: any) {
      setErrorMsg(e?.response?.data?.error || "The tunnel could not be reset. Try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  const prepareMcTunnel = async () => {
    setIsProcessing(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      await axios.post(`/api/servers/${serverId}/playit/prepare`, {
        portType: "tcp",
        tunnelType: "minecraft-java",
      });
      setInfoMsg("Minecraft tunnel created.");
      await fetchStatus();
    } catch (e: any) {
      setErrorMsg(e?.response?.data?.error || "The Minecraft tunnel could not be created. Try again.");
    } finally {
      setIsProcessing(false);
    }
  };

  const press = (name: string, action: () => void) => () => {
    setPressed(name);
    action();
  };
  const spinning = (name: string) => isProcessing && pressed === name;

  const localTarget = `127.0.0.1:${serverPort}`;
  const addresses = tunnels.length > 0
    ? tunnels.map((t: any) => ({
        name: t.name || t.portType,
        target: t.localTarget || "",
        addr: t.publicAddress,
        directAddr: t.directAddress && t.directAddress !== t.publicAddress ? t.directAddress : "",
      }))
    : publicAddresses.map((addr: string) => ({ name: "", target: "", addr, directAddr: "" }));
  const hasAddress = addresses.length > 0;
  const running = status === "running";
  // The first step that is still to do.
  const nextStep = !running ? 1 : !claimed ? 2 : !hasAddress ? 3 : 4;

  return (
    <div className="page">
      <div className="mb-5">
        <h2 className="section-title">Tunnel</h2>
        <p className="mt-1 max-w-[68ch] text-[13px] text-ink-muted">
          A playit.gg tunnel gives this server a public address, so players can join without you opening a port on your router.
        </p>
      </div>

      {(errorMsg || statusError) && (
        <div className="callout callout-bad mb-5" role="alert">
          <AlertCircle />
          <span>{errorMsg || statusError}</span>
        </div>
      )}

      {infoMsg && (
        <div className="callout callout-ok mb-5" role="status">
          <CheckCircle2 />
          <span>{infoMsg}</span>
        </div>
      )}

      <section className="panel mb-5 flex flex-col lg:flex-row">
        <Niche art="signpost" look={66} asleep={!running} className="h-[140px] shrink-0 border-b border-line lg:h-auto lg:min-h-[190px] lg:w-[270px] lg:border-b-0 lg:border-r" />
        <div className="flex min-w-0 flex-1 flex-col justify-center p-4 sm:p-5 lg:px-7">
          <h3 className="flex items-center gap-3 text-[18px] font-semibold leading-snug text-ink">
            <span className={`lamp ${status === "checking" ? "lamp-busy" : running ? "lamp-ok" : ""}`} aria-hidden="true" />
            {status === "checking" ? "Looking at the tunnel" : !running ? "The tunnel is off" : hasAddress ? "Players can join" : "The tunnel is running"}
          </h3>
          <p className="mt-1.5 text-[13px] text-ink-muted">
            {hasAddress ? "This is the address they type into Minecraft."
              : running ? "It has no public address yet. The steps below show what is left to do."
              : status === "stopped" && "Nobody can join through it until you start it."}
          </p>

          {addresses.map((item: any, idx: number) => (
            <div key={idx} className="mt-3">
              <div className="well flex items-center gap-2 py-1 pl-3 pr-1">
                <span className="mono min-w-0 flex-1 break-all text-[15px] text-ink">{item.addr}</span>
                <CopyButton value={item.addr} label="Copy address" className="btn btn-ghost btn-sm shrink-0 max-sm:h-10" />
              </div>
              {(item.name || item.target) && (
                <p className="mt-1.5 text-[12.5px] text-ink-muted">
                  {item.name}
                  {item.target && <>{item.name ? ", sent on to " : "Sent on to "}<span className="mono">{item.target}</span></>}
                </p>
              )}
              {item.directAddr && (
                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[12.5px] text-ink-muted">
                  If it does not work, try <span className="mono select-all break-all text-ink">{item.directAddr}</span>
                  <CopyButton value={item.directAddr} />
                </p>
              )}
            </div>
          ))}

          <div className="mt-4 flex flex-wrap gap-2 max-sm:*:h-10 max-sm:*:flex-1">
            {!running ? (
              <button
                type="button"
                onClick={press("start", () => generateTunnel(false))}
                disabled={isProcessing || status === "checking"}
                className="btn btn-primary"
              >
                {spinning("start") ? <Spinner /> : <Play />} Start tunnel
              </button>
            ) : (
              <>
                <button type="button" onClick={press("restart", () => generateTunnel(false))} disabled={isProcessing} className="btn btn-secondary">
                  {spinning("restart") ? <Spinner /> : <RefreshCw />} Restart
                </button>
                <button type="button" onClick={press("stop", stopTunnel)} disabled={isProcessing} className="btn btn-secondary">
                  {spinning("stop") ? <Spinner /> : <Square />} Stop
                </button>
                <button type="button" onClick={press("reset", resetTunnel)} disabled={isProcessing} className="btn btn-ghost hover:!text-bad">
                  {spinning("reset") ? <Spinner /> : <RotateCcw />} Reset
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      <section className="panel mb-5">
        <div className="panel-header">
          <h3 className="section-title">Set up</h3>
        </div>
        <ol>
          <Step number={1} title="Start the tunnel" done={running} current={nextStep === 1}>
            Press Start tunnel. The panel then runs the playit.gg agent for this server.
          </Step>

          <Step number={2} title="Claim the agent on playit.gg" done={claimed} current={nextStep === 2}>
            Open the claim link and sign in to playit.gg. That connects this server's agent to your account.
            {claimLink ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <code className="mono well min-w-0 flex-1 basis-[240px] truncate px-2.5 py-1.5 text-ink" title={claimLink}>{claimLink}</code>
                <CopyButton value={claimLink} label="Copy link" />
                <a href={claimLink} target="_blank" rel="noreferrer" className={`btn btn-sm ${nextStep === 2 ? "btn-primary" : "btn-secondary"}`}>
                  <ExternalLink /> Open claim link
                </a>
              </div>
            ) : (
              !claimed && <p className="mt-2 text-[12.5px] text-ink-faint">The claim link appears here once the tunnel has started.</p>
            )}
          </Step>

          <Step number={3} title="Create the Minecraft tunnel" done={hasAddress} current={nextStep === 3}>
            The panel can create a Minecraft Java tunnel on playit.gg for you. To set one up on playit.gg yourself instead, give it this
            local address:
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <code className="mono well px-2.5 py-1.5 text-ink">{localTarget}</code>
              <CopyButton value={localTarget} label="Copy local address" />
            </div>
            <div className="mt-3">
              <button
                type="button"
                onClick={press("prepare", prepareMcTunnel)}
                disabled={isProcessing || !running || !claimed}
                className={`btn btn-sm ${nextStep === 3 ? "btn-primary" : "btn-secondary"}`}
              >
                {spinning("prepare") ? <Spinner /> : <Plus />} Create Minecraft tunnel
              </button>
              {(!running || !claimed) && <p className="mt-2 text-[12.5px] text-ink-faint">Available once the tunnel is running and the agent is claimed.</p>}
            </div>
          </Step>

          <Step number={4} title="Give players the address" current={nextStep === 4}>
            {hasAddress
              ? "The public address is at the top of this page. Players type it into Minecraft to join, and it works for as long as the tunnel is running."
              : "Once the tunnel exists, its public address appears at the top of this page. Players type it into Minecraft to join."}
          </Step>
        </ol>
      </section>

      <section className="panel mb-5">
        <div className="panel-header">
          <h3 className="section-title">Use an agent you already have</h3>
          {hasSecretKey && <span className="tag tag-ok">Key saved</span>}
        </div>
        <div className="panel-body">
          <Field
            label="Secret key"
            htmlFor="playit-secret"
            hint={
              <>
                Instead of claiming a new agent, paste the secret key of one listed at <span className="mono">playit.gg/account/agents</span>.
                {hasSecretKey && " A key is already saved; a new one replaces it."}
              </>
            }
            className="max-w-[560px]"
          >
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                id="playit-secret"
                type="password"
                autoComplete="off"
                className="mono"
                value={secretInput}
                onChange={(e) => setSecretInput(e.target.value)}
                placeholder={hasSecretKey ? "Paste a new key to replace the saved one" : "Paste the secret key"}
              />
              <button
                type="button"
                onClick={press("secret", () => generateTunnel(true))}
                disabled={isProcessing || !secretInput.trim()}
                className="btn btn-secondary shrink-0"
              >
                {spinning("secret") ? <Spinner /> : <KeyRound />} Save key and start
              </button>
            </div>
          </Field>
        </div>
      </section>

      <section className="panel overflow-hidden">
        <div className="panel-header">
          <h3 className="section-title">Agent output</h3>
        </div>
        <pre className="terminal h-[320px] overflow-y-auto whitespace-pre-wrap break-words p-3.5">
          {logs || "No output yet. It appears here once the tunnel has started."}
        </pre>
      </section>
    </div>
  );
}
