import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ChevronRight, Plus, Search, Trash2, TriangleAlert, Wrench, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { io, Socket } from "socket.io-client";
import { useAuth } from "../../context/AuthContext";
import axios from "axios";
import { addHistory, addOutput, NOTHING, problemsIn, readLines, rememberCommand, starterCommands, type LogLine } from "../../lib/consoleLog";
import { formatDuration, formatGb, hostStrain, lampsLit, trendTop } from "../../lib/telemetry";
import { useHostStats } from "../../hooks/usePanelData";
import { hasServerAccess, mayOpenSection } from "../../../shared/serverRights";
import { isApp } from "../../../shared/software";
import { FileIcon, Thing } from "../../art/Pictures";
import { CopyButton, EmptyState, Meter, Spinner, confirmDialog, statusTone, toast } from "../ui";

interface ServerStats {
  cpu: number;
  ram: number;
  disk: number | null; // GB; null while unknown, or when the files are on another node
  limitRam: number;
  limitCpu: number;
  limitDisk: number;
  netIn?: number;
  netOut?: number;
  startedAt?: string | null;
  status?: string;
}

interface ServerConsoleProps {
  serverId: string;
  server?: any;
}

const STATS_POLL_MS = 3000;
const KEPT = 40; // two minutes of readings
/** The section of the server's page where a problem is solved that the panel cannot solve by itself. */
const FIXED_IN: Record<string, string> = { open_plugins: "plugins", open_mods: "mods", switch_java: "settings", open_properties: "properties" };

const keep = <T,>(list: T[], next: T) => [...list, next].slice(-KEPT);

function formatSize(mb: number) {
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 1 : 0)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function formatRate(bytes: number) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB/s`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB/s`;
}

const savedList = (key: string): string[] | null => {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "null");
    return Array.isArray(saved) ? saved : null;
  } catch {
    return null;
  }
};
const saveList = (key: string, list: string[]) => {
  try { localStorage.setItem(key, JSON.stringify(list)); } catch {}
};

const VIEWS = [
  { key: "all", label: "All", none: "" },
  { key: "warn", label: "Warnings", none: "No warnings so far." },
  { key: "error", label: "Errors", none: "No errors so far." },
] as const;
type View = (typeof VIEWS)[number]["key"];

const WORD: Partial<Record<LogLine["kind"], string>> = { warn: "Warning", error: "Error" };
const TRACE_SHOWN = 2; // lines of a stack trace; the rest is folded away until someone wants it

const LogRow = React.memo(function LogRow({ kind, time, from, text, below }: LogLine) {
  const word = below === 0 && WORD[kind];
  // The long names in a stack trace may only be broken after a dot, a slash or a bracket.
  const words = below === 0 ? text : text.split(/(?<=[./(])/).map((part, i) => <React.Fragment key={i}>{part}<wbr /></React.Fragment>);
  return (
    <div className={`log-line log-${kind} ${below > 0 ? "is-below" : ""}`}>
      {time && <span className="log-time">{time} </span>}
      {word && <span className="log-word">{word} </span>}
      {from && <span className="log-from">{from} </span>}
      {words}
    </div>
  );
});

/** One reading in the side column: its name, its value, and a meter when it is a share of a limit. */
function Reading({ label, value, of, share, children }: { label: string; value: string; of?: string; share?: number; children?: React.ReactNode }) {
  return (
    <div className="px-4 py-3">
      <div className="flex items-baseline justify-between gap-3">
        <span className="shrink-0 text-[13px] text-ink-muted">{label}</span>
        <span className="num min-w-0 truncate text-right text-[12.5px] text-ink-faint">
          <span className="text-[14px] font-semibold text-ink">{value}</span>
          {of && ` of ${of}`}
        </span>
      </div>
      {share !== undefined && <Meter value={share} className="mt-2" label={label} />}
      {children}
    </div>
  );
}

/** The last readings as columns of small lamps. What goes out hangs below what comes in, so the two are told apart by place. */
function Trend({ values, out, limit, label }: { values: number[]; out?: number[]; limit: number; label: string }) {
  const rows = out ? 4 : 6;
  const top = trendTop(out ? [...values, ...out] : values, limit);
  const field = (readings: number[], className?: string) => (
    <span className={className} style={{ height: `calc(${rows * 3} * var(--t))` }}>
      {readings.map((value, i) => <i key={i} style={{ height: `calc(${lampsLit(value, top, rows) * 3} * var(--t))` }} />)}
    </span>
  );
  return (
    <div className="trend mt-3" role="img" aria-label={label}>
      {field(values)}
      {out && field(out, "is-out")}
    </div>
  );
}

const TrendNote = ({ highest }: { highest: string }) => (
  <p className="num mt-2 flex justify-between gap-3 text-[11.5px] text-ink-faint">
    <span>Last 2 minutes</span>
    <span>Highest {highest}</span>
  </p>
);

export default function ServerConsole({ serverId, server }: ServerConsoleProps) {
  const { token, user } = useAuth();
  const mayChangeFiles = hasServerAccess(server, user, "files");
  const navigate = useNavigate();
  const [log, setLog] = useState(NOTHING);
  const logs = log.lines;
  const [view, setView] = useState<View>("all");
  const [find, setFind] = useState("");
  const [unfolded, setUnfolded] = useState<string[]>([]); // the lines whose whole stack trace is shown
  const [diagnostics, setDiagnostics] = useState<any>(null);
  const [fixingDiag, setFixingDiag] = useState<string | null>(null);
  const [pruningLogs, setPruningLogs] = useState(false);

  const [command, setCommand] = useState("");
  const [past, setPast] = useState<string[]>(() => savedList(`emberhelm_commands_${serverId}`) ?? []);
  // How many commands back the arrow keys have gone, and what was being typed before that.
  const [back, setBack] = useState(0);
  const draft = useRef("");
  const [macros, setMacros] = useState<string[]>(() => savedList(`emberhelm_macros_${serverId}`) ?? starterCommands(server?.type));
  const [addingMacro, setAddingMacro] = useState(false);
  const [newMacroInput, setNewMacroInput] = useState("");

  const [stats, setStats] = useState<ServerStats>({
    cpu: 0, ram: 0, disk: null, limitRam: (server?.ram || 1) * 1024, limitCpu: server?.cpu || 100, limitDisk: server?.disk || 10, status: server?.status || 'offline'
  });
  // False until the first reading arrives, and again when readings stop coming: then nothing is shown as measured.
  const [measured, setMeasured] = useState(false);
  const [cpuHist, setCpuHist] = useState<number[]>([]);
  const [ramHist, setRamHist] = useState<number[]>([]);
  // Bytes a second.
  const [netHist, setNetHist] = useState<{ in: number; out: number }[]>([]);

  // Whether the console follows the end of the log. The second one knows it before the page is drawn again.
  const [atBottom, setAtBottom] = useState(true);
  const follows = useRef(true);
  const lastTop = useRef(0);
  const follow = useCallback((on: boolean) => {
    follows.current = on;
    setAtBottom(on);
  }, []);
  const [uptime, setUptime] = useState(0);

  const bodyRef = useRef<HTMLDivElement>(null);
  const prevNetRef = useRef({ netIn: 0, netOut: 0, timestamp: 0 });
  const isVisible = useRef(true);
  const isTouchingRef = useRef(false);
  const scrollTimeoutRef = useRef<any>(null);
  const lastCopy = useRef("");
  const timesEmptied = useRef(0);
  const isLooking = useRef(false); // for certain lines: they may be old ones
  const keepsMore = () => !follows.current || isLooking.current;
  /** A line of the page's own among those of the server. */
  const note = (line: string) => setLog((shown) => ({ ...shown, lines: [...shown.lines, line] }));

  /* ── Visibility Check ── */
  useEffect(() => {
    const handleVisibilityChange = () => {
      isVisible.current = !document.hidden;
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, []);

  /* ── Catch up with the server's log every few seconds, in case a line was missed ── */
  useEffect(() => {
    let alive = true;
    
    const syncLogs = async (patience: number) => {
      if (!isVisible.current) return;
      const before = timesEmptied.current;
      try {
        const { data } = await axios.get(`/api/servers/${serverId}/logs`);
        const copy: string = data?.logs || "";
        // Its newest lines may still be on their way here as new output, and would then be shown twice.
        await new Promise((done) => setTimeout(done, patience));
        if (!alive || before !== timesEmptied.current || !copy.trim() || copy === lastCopy.current) return;
        lastCopy.current = copy;
        setLog((shown) => addHistory(shown, copy, keepsMore()));
      } catch (err) {}
    };

    syncLogs(0);
    const iv = setInterval(() => syncLogs(300), 2500);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [serverId]);

  /* ── Socket stream ── */
  useEffect(() => {
    if (!token || !serverId) return;
    const socket: Socket = io({
      auth: { token },
      transports: ["websocket", "polling"],
      reconnectionAttempts: 5,
      reconnectionDelay: 2000,
    });
    socket.on("connect", () => {
      socket.emit("joinServer", serverId);
    });

    socket.on("clear_logs", () => {
      setLog(NOTHING);
      lastCopy.current = "";
      timesEmptied.current++;
    });

    socket.on("log", (data: string) => {
      if (typeof data === "string") setLog((shown) => addOutput(shown, data, keepsMore()));
    });

    // What was written before the page opened, or while the connection was down.
    socket.on("log_history", (data: string) => {
      if (typeof data === "string") setLog((shown) => addHistory(shown, data, keepsMore()));
    });
    return () => {
      socket.emit("leaveServer", serverId);
      socket.removeAllListeners();
      socket.disconnect();
    };
  }, [serverId, token]);

  /* ── Fetch stats (Polling) ── */
  useEffect(() => {
    let alive = true;
    let failCount = 0;
    
    const pull = async () => {
      if (!alive) return;
      if (!isVisible.current) return; // Skip polling if tab is hidden
      
      try {
        const { data } = await axios.get<ServerStats>(`/api/servers/${serverId}/stats`);
        if (alive && data) {
          failCount = 0;
          setMeasured(true);
          setStats((p) => ({
            ...p,
            cpu: data.cpu ?? p.cpu,
            ram: data.ram ?? p.ram,
            disk: data.disk === undefined ? p.disk : data.disk,
            limitRam: data.limitRam ?? p.limitRam,
            limitCpu: data.limitCpu ?? p.limitCpu,
            limitDisk: data.limitDisk ?? p.limitDisk,
            startedAt: data.startedAt ?? p.startedAt,
            status: data.status ?? p.status,
          }));

          setCpuHist((h) => keep(h, data.cpu ?? 0));
          setRamHist((h) => keep(h, data.ram ?? 0));

          const now = Date.now();
          const before = prevNetRef.current;
          if (before.timestamp > 0 && data.netIn !== undefined && data.netOut !== undefined) {
            const seconds = (now - before.timestamp) / 1000;
            // The counters start again from zero when the server restarts.
            const restarted = data.netIn < before.netIn || data.netOut < before.netOut;
            const rate = restarted ? { in: 0, out: 0 } : { in: (data.netIn - before.netIn) / seconds, out: (data.netOut - before.netOut) / seconds };
            setNetHist((h) => keep(h, rate));
          }
          prevNetRef.current = { netIn: data.netIn || 0, netOut: data.netOut || 0, timestamp: now };
        }
      } catch { 
         failCount++;
         if (failCount > 3) {
            setMeasured(false);
            setStats(p => ({ ...p, cpu: 0, ram: 0, disk: null }));
         }
      }
    };
    
    pull();
    const iv = setInterval(pull, STATS_POLL_MS);
    return () => {
      alive = false;
      clearInterval(iv);
    };
  }, [serverId]);

  /* ── Diagnostics, Live MC Ping, & Storage Breakdown ── */
  const fetchDiagnostics = useCallback(async () => {
    if (!isVisible.current) return;
    try {
      const { data } = await axios.get(`/api/servers/${serverId}/diagnostics`);
      setDiagnostics(data);
    } catch {}
  }, [serverId]);

  useEffect(() => {
    fetchDiagnostics();
    const iv = setInterval(fetchDiagnostics, 10000);
    return () => clearInterval(iv);
  }, [fetchDiagnostics]);

  const sendCommand = async (typed: string) => {
    const clean = typed.trim();
    if (!clean) return;
    const next = rememberCommand(past, clean);
    setPast(next);
    saveList(`emberhelm_commands_${serverId}`, next);
    note(`> ${clean}`);
    follow(true);
    try {
      await axios.post(`/api/servers/${serverId}/command`, { command: clean });
    } catch (err: any) {
      note(`[System Error] The command was not sent: ${err?.message}`);
    }
  };

  const handleDiagnosticFix = async (issue: any) => {
    if (FIXED_IN[issue.fixAction]) return navigate(`/servers/${serverId}/${FIXED_IN[issue.fixAction]}`);
    try {
      setFixingDiag(issue.id);
      const res = await axios.post(`/api/servers/${serverId}/diagnostics/fix`, { fixAction: issue.fixAction });
      note(`[System] ${res.data?.message || "Fix applied."}`);
      await fetchDiagnostics();
    } catch (err: any) {
      note(`[System Error] The fix could not be applied: ${err.response?.data?.error || err.message}`);
    } finally {
      setFixingDiag(null);
    }
  };

  const handlePruneLogs = async () => {
    const sure = await confirmDialog({
      title: "Delete old logs?",
      body: "The log files of earlier runs are deleted for good. The log of the current run is kept.",
      confirmLabel: "Delete old logs",
      danger: true,
    });
    if (!sure) return;
    try {
      setPruningLogs(true);
      const res = await axios.post(`/api/servers/${serverId}/logs/prune`);
      const removed = res.data?.removed || 0;
      toast.success(removed === 0 ? "There were no old logs to delete." : `Deleted ${removed} old log ${removed === 1 ? "file" : "files"}.`);
      await fetchDiagnostics();
    } catch (err) {
      toast.error(err);
    } finally {
      setPruningLogs(false);
    }
  };

  const saveMacros = (next: string[]) => {
    setMacros(next);
    saveList(`emberhelm_macros_${serverId}`, next);
  };

  /* ── Uptime ── */
  useEffect(() => {
    const start = stats.status === "online" || stats.status === "running" ? Date.parse(stats.startedAt ?? "") : NaN;
    const tick = () => setUptime(start > 0 ? Math.max(0, Math.floor((Date.now() - start) / 1000)) : 0);
    tick(); // not only after the first second: until then a server that has run for hours would read "<1m"
    const iv = setInterval(tick, 1000);
    return () => clearInterval(iv);
  }, [stats.startedAt, stats.status]);

  /* ── Log lines ── */
  const lines = useMemo(() => readLines(logs), [logs]);
  const problems = useMemo(() => problemsIn(lines), [lines]);
  const wanted = find.trim().toLowerCase();
  useEffect(() => { isLooking.current = view !== "all" || wanted !== ""; }, [view, wanted]);
  const shown = useMemo(
    () => lines.map((line, i) => ({ line, i })).filter(({ line, i }) => (view === "all" || line.kind === view) && (!wanted || logs[i].toLowerCase().includes(wanted))),
    [lines, logs, view, wanted],
  );

  /* ── Scroll handling ── */
  // Whoever reads the end of the log keeps seeing it, when lines arrive and when the window changes its size.
  useEffect(() => {
    const el = bodyRef.current;
    if (!el || !atBottom) return;
    const watcher = new ResizeObserver(() => {
      if (!follows.current || isTouchingRef.current) return;
      el.scrollTop = el.scrollHeight;
      lastTop.current = el.scrollTop;
    });
    watcher.observe(el); // the first answer comes at once
    return () => watcher.disconnect();
  }, [shown, atBottom]);

  // More lines may have come before the page hears of its own scrolling. Only whoever scrolls up stops following.
  const onScroll = useCallback(() => {
    const el = bodyRef.current;
    if (!el) return;
    const toEnd = el.scrollHeight - el.scrollTop - el.clientHeight;
    const wentUp = el.scrollTop < lastTop.current && toEnd > 1;
    lastTop.current = el.scrollTop;
    if (wentUp) follow(false);
    else if (toEnd < 35) follow(true);
  }, [follow]);

  /* ── Send command ── */
  const send = (e: React.FormEvent) => {
    e.preventDefault();
    void sendCommand(command);
    setCommand("");
    setBack(0);
  };

  /** The up and down keys bring back what was sent before. */
  const browse = (e: React.KeyboardEvent) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    const next = Math.max(0, Math.min(past.length, back + (e.key === "ArrowUp" ? 1 : -1)));
    if (next === back) return;
    if (back === 0) draft.current = command;
    setBack(next);
    setCommand(next === 0 ? draft.current : past[past.length - next]);
  };

  // The box and the crosses are gone once they are used, so the keyboard goes to what stands at the end of the row.
  const endOfRow = useRef<any>(null);
  const wasAdding = useRef(false);
  useEffect(() => {
    if (!addingMacro && wasAdding.current) endOfRow.current?.focus();
    wasAdding.current = addingMacro;
  }, [addingMacro]);

  const addMacro = () => {
    const val = newMacroInput.trim();
    if (val && !macros.includes(val)) saveMacros([...macros, val]);
    setNewMacroInput("");
    setAddingMacro(false);
  };

  const isOnline = stats.status === "online" || stats.status === "running";
  const isMeasured = isOnline && measured;
  const strain = hostStrain(useHostStats().stats);
  const asleep = ["off", "bad"].includes(statusTone(stats.status));
  const isGame = !isApp(server?.type);
  const ping = isOnline ? diagnostics?.ping : null;
  const issues = Array.isArray(diagnostics?.issues) ? diagnostics.issues : [];
  const nothingWritten = !lines.some((line) => line.kind !== "note" && line.kind !== "typed");
  const netNow = netHist[netHist.length - 1] ?? { in: 0, out: 0 };

  const storage = diagnostics?.storage;
  const storageRows: [string, number, React.ReactNode][] = storage
    ? [
        ["Worlds", storage.worldsBytes, <Thing name="overworld" size={26} />],
        ["Plugins and mods", storage.addonsBytes, <FileIcon name=".jar" isFolder={false} size={24} />],
        ["Logs", storage.logsBytes, <FileIcon name=".log" isFolder={false} size={24} />],
        ["Backups", storage.backupsBytes, <FileIcon name=".zip" isFolder={false} size={24} />],
      ]
    : [];

  return (
    <div className="flex min-h-0 flex-1 flex-col p-4 max-lg:min-h-[auto] sm:p-6 lg:px-8 [@media(max-height:760px)]:py-4">
      <div className="flex flex-1 flex-col gap-4 lg:min-h-0 lg:flex-row lg:gap-5">
        <div className="flex min-w-0 flex-col gap-3 lg:min-h-0 lg:flex-1">
          {/* Problems found in the log, each with the fix the panel can make */}
          {issues.length > 0 && (
            <div className="shrink-0 space-y-2">
              {issues.map((issue: any) => (
                <div
                  key={issue.id}
                  className={`callout flex-wrap sm:flex-nowrap ${issue.severity === "error" ? "callout-bad" : issue.severity === "info" ? "callout-info" : "callout-warn"}`}
                >
                  <TriangleAlert />
                  <span className="min-w-0 flex-1 basis-[200px]">
                    <strong className="block">{issue.title}</strong>
                    {issue.detail}
                  </span>
                  {issue.fixAction && (FIXED_IN[issue.fixAction] ? mayOpenSection(server, user, FIXED_IN[issue.fixAction]) : mayChangeFiles) && (
                    <button
                      type="button"
                      disabled={fixingDiag === issue.id}
                      onClick={() => handleDiagnosticFix(issue)}
                      className="btn btn-secondary btn-sm shrink-0"
                    >
                      {fixingDiag === issue.id ? <Spinner /> : <Wrench />}
                      {issue.fixLabel || "Fix this"}
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* On a phone the log and the command field are in sight together. Its height does not follow the browser's address bar as that comes and goes. */}
          <section className={`panel @container ${isOnline ? "is-alive" : ""} flex h-[max(100svh-284px,min(400px,100svh-80px))] flex-col lg:h-auto lg:min-h-[320px] lg:flex-1`} aria-label="Console">
            {/* What to show of the log */}
            <div className="panel-header shrink-0 !px-3 max-sm:gap-1 max-sm:!px-2 @max-[530px]:flex-wrap">
              <div className="segmented" role="group" aria-label="Lines to show">
                {VIEWS.map(({ key, label }) => (
                  <button key={key} type="button" aria-pressed={view === key} onClick={() => setView(key)}>
                    {label} {key !== "all" && <span className="num text-ink-faint">{problems[key]}</span>}
                  </button>
                ))}
              </div>
              <div className="flex min-w-0 items-center gap-1.5 sm:@max-[530px]:w-full max-lg:[@media(max-height:600px)]:w-auto">
                <div className="field-icon hidden min-w-0 sm:block sm:w-48 sm:@max-[530px]:flex-1 max-lg:[@media(max-height:600px)]:hidden">
                  <Search />
                  <input
                    type="text"
                    value={find}
                    onChange={(e) => setFind(e.target.value)}
                    placeholder="Find in the log"
                    aria-label="Find in the log"
                    autoComplete="off"
                    spellCheck={false}
                    className="min-h-[32px] py-1"
                  />
                </div>
                <CopyButton value={shown.map(({ i }) => logs[i]).join("\n")} label="Copy log" className="btn btn-ghost btn-sm" />
              </div>
            </div>

            {/* The log */}
            <div className="relative flex min-h-0 flex-1 flex-col">
              <div
                ref={bodyRef}
                onScroll={onScroll}
                onTouchStart={() => {
                  isTouchingRef.current = true;
                }}
                onTouchEnd={() => {
                  isTouchingRef.current = false;
                  clearTimeout(scrollTimeoutRef.current);
                  scrollTimeoutRef.current = setTimeout(onScroll, 120);
                }}
                // While it follows, the browser must not scroll by itself when the oldest lines are taken away.
                style={{ WebkitOverflowScrolling: "touch", touchAction: "pan-y", overflowAnchor: atBottom ? "none" : "auto" }}
                tabIndex={0}
                role="region"
                aria-label="Server log"
                className="terminal log flex min-h-0 flex-1 select-text flex-col overflow-y-auto overflow-x-hidden focus-visible:-outline-offset-2 lg:overscroll-contain"
              >
                {shown.map(({ line, i }, at) => {
                  const owner = logs[i - line.below];
                  if (line.below <= TRACE_SHOWN || wanted || unfolded.includes(owner)) return <LogRow key={log.first + i} {...line} />;
                  if (line.below > TRACE_SHOWN + 1) return null;
                  let end = at + 1;
                  while (shown[end]?.line.below > line.below) end++;
                  return (
                    <button key={log.first + i} type="button" onClick={() => setUnfolded([...unfolded, owner])} className={`log-line log-${line.kind} is-below`}>
                      <span className="link">{end - at === 1 ? "1 more line" : `${end - at} more lines`}</span>
                    </button>
                  );
                })}
                {nothingWritten && view === "all" && !wanted ? (
                  <EmptyState
                    art="ledger"
                    className="my-auto !py-4 font-sans [&_.spot]:w-[216px]"
                    title={asleep ? "Nothing written yet" : "Waiting for the first line"}
                    text={asleep ? "Everything the server writes appears here once you start it." : "What the server writes appears here as it happens."}
                  />
                ) : shown.length === 0 && (
                  <p className="log-line log-note">{wanted ? "No line here has that in it." : VIEWS.find((option) => option.key === view)?.none}</p>
                )}
              </div>

              {!atBottom && (
                <button type="button" onClick={() => follow(true)} className="btn btn-secondary btn-sm absolute bottom-4 right-5 z-10">
                  <ArrowDown /> Latest output
                </button>
              )}
            </div>

            {/* What to say to the server */}
            <div className="shrink-0 border-t border-line">
              <form onSubmit={send} className="flex items-center gap-2.5 px-3 pt-3">
                <div className="field-icon min-w-0 flex-1">
                  <ChevronRight className="!text-accent" />
                  <input
                    value={command}
                    onChange={(e) => { setCommand(e.target.value); setBack(0); }}
                    onKeyDown={browse}
                    type="text"
                    placeholder={asleep ? "Start the server to send it commands" : "Type a command"}
                    aria-label="Command"
                    title={past.length > 0 ? "The up arrow brings back earlier commands" : undefined}
                    disabled={asleep}
                    autoComplete="off"
                    autoCapitalize="off"
                    spellCheck={false}
                    className="min-h-[40px] font-mono"
                  />
                </div>
                <button type="submit" className="btn btn-primary h-10" disabled={asleep || !command.trim()}>
                  Send
                </button>
              </form>

              <div className="row-goes-on flex items-center gap-2 px-3 pb-3.5 pt-3 sm:max-h-[132px] sm:flex-wrap max-lg:[@media(max-height:600px)]:flex-nowrap" role="group" aria-label="Saved commands">
                {macros.map((m) => (
                  <span key={m} className="block-button">
                    <button
                      type="button"
                      onClick={() => sendCommand(m)}
                      disabled={asleep}
                      className="h-7 px-2.5 font-mono text-[12px] disabled:opacity-50 max-sm:h-10 max-sm:px-3"
                      title={asleep ? "Start the server first" : `Run ${m}`}
                    >
                      {m}
                    </button>
                    <button
                      type="button"
                      onClick={() => { saveMacros(macros.filter((x) => x !== m)); endOfRow.current?.focus(); }}
                      className="flex h-7 w-6 items-center justify-center text-ink-muted hover:text-bad max-sm:h-10 max-sm:w-9"
                      aria-label={`Remove ${m} from saved commands`}
                      title="Remove"
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
                {addingMacro ? (
                  <span className="inline-flex shrink-0 items-center gap-1">
                    <input
                      ref={endOfRow}
                      type="text"
                      value={newMacroInput}
                      onChange={(e) => setNewMacroInput(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" && e.key !== "Escape") return;
                        e.preventDefault(); // or the same press would also press the button that gets the keyboard
                        if (e.key === "Enter") addMacro();
                        else { setAddingMacro(false); setNewMacroInput(""); }
                      }}
                      placeholder="time set day"
                      aria-label="Command to save"
                      autoComplete="off"
                      autoCapitalize="off"
                      spellCheck={false}
                      className="h-8 min-h-0 w-44 px-2 py-0 font-mono text-[16px] max-sm:h-10 sm:text-[12px]"
                      autoFocus
                    />
                    <button type="button" onClick={addMacro} disabled={!newMacroInput.trim()} className="btn btn-ghost btn-sm">Save</button>
                    <button
                      type="button"
                      onClick={() => { setAddingMacro(false); setNewMacroInput(""); }}
                      className="btn btn-ghost btn-icon btn-sm"
                      aria-label="Cancel"
                      title="Cancel"
                    >
                      <X />
                    </button>
                  </span>
                ) : (
                  <button ref={endOfRow} type="button" onClick={() => setAddingMacro(true)} className="btn btn-ghost btn-sm shrink-0">
                    <Plus /> Save a command
                  </button>
                )}
              </div>
            </div>
          </section>
        </div>

        {/* Readings. The column scrolls to the edge of the window, so nothing is cut off above it. */}
        <aside className="grid shrink-0 items-start gap-4 sm:grid-cols-2 lg:-my-6 lg:-ml-4 lg:-mr-8 lg:flex lg:w-[336px] lg:flex-col lg:items-stretch lg:overflow-y-auto lg:py-6 lg:pl-4 lg:pr-5 xl:w-[360px] lg:[@media(max-height:760px)]:-my-4 lg:[@media(max-height:760px)]:py-4">
          <section className="panel shrink-0">
            <div className="panel-header">
              <h2 className="section-title">Readings</h2>
              {ping && <span className="tag tag-ok num">Answers in {ping.latencyMs} ms</span>}
            </div>
            <div className="divide-y divide-line">
              {isMeasured ? (
                <>
                  <dl className={`grid divide-x divide-line ${isGame ? "grid-cols-2" : ""}`}>
                    {isGame && (
                      <div className="px-4 py-3">
                        <dt className="text-[12.5px] text-ink-muted">Players</dt>
                        <dd className="num mt-0.5 text-[17px] font-semibold text-ink">
                          {ping ? <>{ping.onlinePlayers} <span className="text-[12.5px] font-normal text-ink-faint">of {ping.maxPlayers}</span></> : <span className="text-[13px] font-normal text-ink-faint">Not known yet</span>}
                        </dd>
                      </div>
                    )}
                    <div className="px-4 py-3">
                      <dt className="text-[12.5px] text-ink-muted">Running for</dt>
                      <dd className="num mt-0.5 text-[17px] font-semibold text-ink">{formatDuration(uptime)}</dd>
                    </div>
                  </dl>
                  <Reading label="CPU" value={`${stats.cpu.toFixed(0)}%`} of={`${stats.limitCpu}%`} share={stats.limitCpu > 0 ? (stats.cpu / stats.limitCpu) * 100 : 0}>
                    <Trend values={cpuHist} limit={stats.limitCpu} label="CPU use over the last two minutes" />
                    <TrendNote highest={`${Math.max(0, ...cpuHist).toFixed(0)}%`} />
                  </Reading>
                  <Reading label="Memory" value={formatSize(stats.ram)} of={formatSize(stats.limitRam)} share={stats.limitRam > 0 ? (stats.ram / stats.limitRam) * 100 : 0}>
                    <Trend values={ramHist} limit={stats.limitRam} label="Memory use over the last two minutes" />
                    <TrendNote highest={formatSize(Math.max(0, ...ramHist))} />
                  </Reading>
                  <div className="px-4 py-3">
                    <p className="flex items-baseline justify-between gap-3 text-[13px] text-ink-muted">
                      Coming in <span className="num text-[14px] font-semibold text-ink">{formatRate(netNow.in)}</span>
                    </p>
                    <Trend values={netHist.map((rate) => rate.in)} out={netHist.map((rate) => rate.out)} limit={100 * 1024} label="Network traffic over the last two minutes" />
                    <p className="mt-2 flex items-baseline justify-between gap-3 text-[13px] text-ink-muted">
                      Going out <span className="num text-[14px] font-semibold text-ink">{formatRate(netNow.out)}</span>
                    </p>
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-3.5 px-4 py-4">
                  <Thing name="machine" size={52} className={asleep ? "opacity-55" : ""} />
                  <p className="text-[12.5px] leading-relaxed text-ink-muted">
                    {asleep ? `${isGame ? "Players, CPU" : "CPU"}, memory and network are measured while the server runs.` : "Waiting for the first reading."}
                  </p>
                </div>
              )}
              <Reading
                label="Disk"
                value={formatGb(stats.disk)}
                of={formatGb(stats.limitDisk)}
                share={stats.disk !== null && stats.disk !== undefined && stats.limitDisk > 0 ? (stats.disk / stats.limitDisk) * 100 : undefined}
              />
              {strain && (
                <p className="flex items-center gap-2 px-4 py-3 text-[12.5px] text-warn" role="status">
                  <TriangleAlert size={15} className="shrink-0" /> <span className="text-balance">{strain}</span>
                </p>
              )}
            </div>
          </section>

          {storage && (
            <section className="panel shrink-0">
              <div className="panel-header">
                <h2 className="section-title">Storage</h2>
                {mayChangeFiles && (
                  <button type="button" disabled={pruningLogs} onClick={handlePruneLogs} className="btn btn-ghost btn-sm -mr-2 hover:!text-bad">
                    {pruningLogs ? <Spinner /> : <Trash2 />} Delete old logs
                  </button>
                )}
              </div>
              {storageRows.map(([label, bytes, icon]) => (
                <div key={label} className="row !py-1.5 text-[13px]">
                  <span className="flex w-7 shrink-0 justify-center">{icon}</span>
                  <span className="min-w-0 flex-1 text-ink-muted">{label}</span>
                  <span className="num font-medium text-ink">{formatSize((bytes || 0) / (1024 * 1024))}</span>
                </div>
              ))}
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}
