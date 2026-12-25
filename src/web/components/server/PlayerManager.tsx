import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { RefreshCw, TriangleAlert } from "lucide-react";
import { io, Socket } from "socket.io-client";
import { useAuth } from "../../context/AuthContext";
import axios from "axios";
import { whoIsOnline, type OnlinePlayer } from "../../lib/playersOnline";
import { EmptyState, Loading, NotLoaded, Spinner, confirmDialog, isRunning, toast } from "../ui";

// The four lists, and what each can do to a player whose name you type.
type View = "online" | "ops" | "whitelist" | "banned";
const VIEWS: { key: View; label: string; action: string; button: string; command: (who: string) => string }[] = [
  { key: "online", label: "Online", action: "kick", button: "Kick", command: (who) => `kick ${who} Kicked by admin.` },
  { key: "ops", label: "Operators", action: "op", button: "Make operator", command: (who) => `op ${who}` },
  { key: "whitelist", label: "Whitelist", action: "whitelist", button: "Add to whitelist", command: (who) => `whitelist add ${who}` },
  { key: "banned", label: "Banned", action: "ban", button: "Ban", command: (who) => `ban ${who} Banned by admin.` },
];

// What the notice says once a command has gone to the server. The panel only knows that the
// command was sent, not what the game made of it, so the wording does not claim more than that.
const SENT: Record<string, (who: string) => string> = {
  op: (who) => `Asked the server to make ${who} an operator.`,
  deop: (who) => `Asked the server to remove ${who} as an operator.`,
  kick: (who) => `Asked the server to kick ${who}.`,
  ban: (who) => `Asked the server to ban ${who}.`,
  "ban-ip": (who) => `Asked the server to ban the address ${who} plays from.`,
  whitelist: (who) => `Asked the server to add ${who} to the whitelist.`,
  unwhitelist: (who) => `Asked the server to remove ${who} from the whitelist.`,
  "whitelist-off": () => "Asked the server to switch the whitelist off.",
  pardon: (who) => `Asked the server to unban ${who}.`,
  "pardon-ip": (who) => `Asked the server to unban the address ${who}.`,
};

// What is asked first, because it throws somebody out and keeps them out. The name may have been typed wrong.
const QUESTIONS: Record<string, (who: string) => { title: string; body: string }> = {
  ban: (who) => ({ title: `Ban ${who}?`, body: `${who} is thrown out and stays out until you unban them.` }),
  "ban-ip": (who) => ({
    title: `Ban the address ${who} plays from?`,
    body: "Everybody who plays from this address is thrown out and stays out until you unban it. People in one home usually share an address.",
  }),
};

/** A player's face, let into the stone. Until it is there, or when there is none, the first letter of the name. */
function Face({ name, picture = false }: { name: string; picture?: boolean }) {
  return (
    <span className="thumb relative flex h-10 w-10 items-center justify-center text-[15px] font-semibold !text-ink-muted" aria-hidden="true">
      {name.charAt(0).toUpperCase()}
      {picture && (
        <img
          src={`https://minotar.net/avatar/${name}/40.png`}
          alt=""
          loading="lazy"
          className="absolute inset-0 h-full w-full"
          onError={(e) => { e.currentTarget.hidden = true; }}
        />
      )}
    </span>
  );
}

export default function PlayerManager({ serverId, server }: { serverId: string; server?: { status?: string } }) {
  // Everything here is done with the game's own commands, so the server has to be up to hear them.
  const awake = isRunning(server?.status);
  // Who is online: null until the server has said so. It is asked with "list", and may not answer at all.
  const [players, setPlayers] = useState<OnlinePlayer[] | null>(null);
  const [silent, setSilent] = useState(false);
  const [askFailure, setAskFailure] = useState<unknown>(null);
  const patience = useRef<number | undefined>(undefined);
  const nameField = useRef<HTMLInputElement>(null);
  const [loadingAction, setLoadingAction] = useState<{ player: string; action: string } | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [typed, setTyped] = useState("");
  const [view, setView] = useState<View>("online");
  const [playerLists, setPlayerLists] = useState<{
    ops: any[];
    whitelist: any[];
    whitelistOn: boolean;
    banned: any[];
    bannedIps: any[];
  } | null>(null);
  // Why the operators, whitelist and bans could not be read, if they could not.
  const [failure, setFailure] = useState<unknown>(null);
  const { token } = useAuth();

  const fetchPlayerLists = async () => {
    if (!serverId) return;
    try {
      const res = await axios.get(`/api/servers/${serverId}/players`);
      if (res.data) {
        setPlayerLists({
          ops: Array.isArray(res.data.ops) ? res.data.ops : [],
          whitelist: Array.isArray(res.data.whitelist) ? res.data.whitelist : [],
          whitelistOn: Boolean(res.data.whitelistOn),
          banned: Array.isArray(res.data.banned) ? res.data.banned : [],
          bannedIps: Array.isArray(res.data.bannedIps) ? res.data.bannedIps : [],
        });
      }
      setFailure(null);
    } catch (e) {
      setFailure(e);
    }
  };

  useEffect(() => {
    fetchPlayerLists();
  }, [serverId]);

  const askWhoIsOnline = async () => {
    window.clearTimeout(patience.current);
    setSilent(false);
    setAskFailure(null);
    try {
      await axios.post(`/api/servers/${serverId}/command`, { command: "list" });
      patience.current = window.setTimeout(() => setSilent(true), 6000);
    } catch (e) {
      setAskFailure(e);
    }
  };

  // Socket listener for dynamic player joins/leaves
  useEffect(() => {
    if (!token || !serverId || !awake) return;

    const socket: Socket = io({
      auth: { token },
      reconnectionAttempts: 5,
    });

    socket.on("connect", () => {
      socket.emit("joinServer", serverId);
      void askWhoIsOnline();
    });

    const readLog = (data: unknown) => {
      if (typeof data === "string") setPlayers((before) => whoIsOnline(before, data));
    };
    socket.on("log_history", readLog);
    socket.on("log", readLog);

    return () => {
      window.clearTimeout(patience.current);
      socket.emit("leaveServer", serverId);
      socket.disconnect();
      setPlayers(null);
    };
  }, [serverId, token, awake]);

  /** Sends a command about a player. False when the question before it was answered with no, or the server could not be reached. */
  const handleAction = async (player: string, action: string, command: string) => {
    const question = QUESTIONS[action]?.(player);
    if (question && !(await confirmDialog({ ...question, confirmLabel: "Ban", danger: true }))) return false;
    try {
      setLoadingAction({ player, action });
      await axios.post(`/api/servers/${serverId}/command`, { command });
      toast.success(SENT[action] ? SENT[action](player) : `Sent "${command}" to the server.`);
      setTimeout(fetchPlayerLists, 700);
      return true;
    } catch (e) {
      console.error(e);
      toast.error(e);
      return false;
    } finally {
      setTimeout(() => setLoadingAction(null), 1000);
    }
  };

  const handleRefresh = async () => {
    try {
      setIsRefreshing(true);
      await Promise.all([awake && askWhoIsOnline(), fetchPlayerLists()]);
    } finally {
      setTimeout(() => setIsRefreshing(false), 500);
    }
  };

  const list = VIEWS.find((option) => option.key === view)!;
  const name = typed.trim();
  const wanted = (who?: string) => String(who ?? "").toLowerCase().includes(name.toLowerCase());

  const actByName = async ({ action, command }: (typeof VIEWS)[number]) => {
    if (name && awake && (await handleAction(name, action, command(name)))) setTyped("");
  };

  const isBusy = (player: string, action: string) => loadingAction?.player === player && loadingAction?.action === action;
  const online = awake ? players : [];
  const lists = playerLists ?? { ops: [], whitelist: [], whitelistOn: false, banned: [], bannedIps: [] };
  // How many are on each list, once that is known.
  const counts: Record<View, number | undefined> = {
    online: online?.length,
    ops: playerLists?.ops.length,
    whitelist: playerLists?.whitelist.length,
    banned: playerLists ? lists.banned.length + lists.bannedIps.length : undefined,
  };
  const problem = view === "online" ? awake && !online && askFailure : failure;

  /** A button on one row of a list. */
  const rowButton = (player: string, action: string, command: string, label: string, danger = false) => (
    <button
      type="button"
      onClick={() => handleAction(player, action, command)}
      disabled={!awake || isBusy(player, action)}
      title={awake ? undefined : "Start the server first"}
      className={`btn btn-ghost btn-sm ${danger ? "hover:!text-bad" : ""}`}
    >
      {isBusy(player, action) && <Spinner />} {label}
    </button>
  );

  const row = (key: string, who: string, detail: React.ReactNode, actions: React.ReactNode, tag?: string) => (
    <li key={key} className={`row row-hover gap-y-1 ${view === "online" ? "@max-[600px]:flex-wrap" : ""}`}>
      <div className={`flex min-w-0 flex-1 items-center gap-3 ${view === "online" ? "@max-[600px]:basis-full" : ""}`}>
        <Face name={who} picture={view === "online"} />
        <div className="min-w-0">
          <p className="flex items-center gap-2 text-[13.5px] font-medium text-ink">
            <span className="truncate">{who}</span>
            {tag && <span className="tag shrink-0">{tag}</span>}
          </p>
          {detail && <p className="mt-0.5 break-words text-[12px] text-ink-faint">{detail}</p>}
        </div>
      </div>
      <div className={`flex shrink-0 items-center gap-1 ${view === "online" ? "-mr-2 @max-[600px]:-ml-2.5 @max-[600px]:mr-0" : "-mr-2"}`}>{actions}</div>
    </li>
  );

  const rows: React.ReactNode[] =
    view === "online"
      ? (online ?? []).filter((player) => wanted(player.name)).map((player) => {
          const isOperator = lists.ops.some((entry) => entry.name === player.name);
          return row(player.name, player.name, player.joinedAt && `Joined at ${player.joinedAt}`, (
            <>
              {!isOperator && rowButton(player.name, "op", `op ${player.name}`, "Make operator")}
              {rowButton(player.name, "kick", `kick ${player.name} Kicked by admin.`, "Kick")}
              {rowButton(player.name, "ban", `ban ${player.name} Banned by admin.`, "Ban", true)}
              {rowButton(player.name, "ban-ip", `ban-ip ${player.name}`, "Ban address", true)}
            </>
          ), isOperator ? "Operator" : undefined);
        })
      : view === "ops"
        ? lists.ops.filter((entry) => wanted(entry.name)).map((entry) =>
            row(entry.uuid || entry.name, entry.name, <span className="mono max-md:hidden">{entry.uuid}</span>, rowButton(entry.name, "deop", `deop ${entry.name}`, "Remove operator", true)))
        : view === "whitelist"
          ? lists.whitelist.filter((entry) => wanted(entry.name)).map((entry) =>
              row(entry.uuid || entry.name, entry.name, <span className="mono max-md:hidden">{entry.uuid}</span>, rowButton(entry.name, "unwhitelist", `whitelist remove ${entry.name}`, "Remove", true)))
          : [
              ...lists.banned.filter((entry) => wanted(entry.name)).map((entry) =>
                row(entry.uuid || entry.name, entry.name, entry.reason, rowButton(entry.name, "pardon", `pardon ${entry.name}`, "Unban"))),
              ...lists.bannedIps.filter((entry) => wanted(entry.ip)).map((entry) =>
                row(entry.ip, entry.ip, entry.reason, rowButton(entry.ip, "pardon-ip", `pardon-ip ${entry.ip}`, "Unban address"))),
            ];

  const nobody = {
    online: !awake
      ? <EmptyState art="campfire" title="The server is not running" text="Start it, and whoever joins appears here." />
      : online
        ? <EmptyState art="campfire" title="No one is online" text="Players appear here when they join the server." />
        : <EmptyState art="campfire" title="No answer yet" text="The server was asked who is online and has not said so. Players appear here when they join." />,
    ops: <EmptyState art="key" title="No operators" text="Operators can use every command. To add one, type a name above and choose Make operator." />,
    whitelist: <EmptyState art="ledger" title="The whitelist is empty" text="To add a player, type a name above and choose Add to whitelist." />,
    banned: <EmptyState art="gate" title="No one is banned" text="Banned players and addresses are listed here, with a way to unban them." />,
  }[view];

  return (
    <div className="page">
      <h2 className="section-title">Players</h2>
      <p className="mb-5 mt-1 max-w-[68ch] text-[13px] text-ink-muted">
        Who is online, and who is an operator, on the whitelist or banned.{!awake && " These lists can only be changed while the server runs."}
      </p>

      {/* Minecraft starts new servers like this since 26.3. */}
      {lists.whitelistOn && !lists.whitelist.length && (
        <div className="callout callout-warn mb-4 flex-wrap">
          <TriangleAlert />
          <p className="min-w-0 flex-1 basis-[220px]">
            <strong>{lists.ops.length ? "Only operators can join this server." : "Nobody can join this server."}</strong> Its whitelist is on and nobody is on
            it. {awake ? "Add the players you want to let in, or switch the whitelist off." : "Start the server to add players here, or switch the whitelist off in Properties."}
          </p>
          {awake ? (
            <span className="flex flex-wrap gap-2">
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => { setView("whitelist"); nameField.current?.focus(); }}>Add a player</button>
              <button type="button" className="btn btn-secondary btn-sm" disabled={isBusy("", "whitelist-off")} onClick={() => handleAction("", "whitelist-off", "whitelist off")}>Switch it off</button>
            </span>
          ) : (
            <Link to={`/servers/${serverId}/properties`} className="btn btn-secondary btn-sm">Open Properties</Link>
          )}
        </div>
      )}

      <section className="panel" aria-label={list.label}>
        <div className="panel-header flex-wrap !px-3">
          <div className="segmented max-sm:grid max-sm:w-full max-sm:grid-cols-4" role="group" aria-label="List">
            {VIEWS.map((option) => (
              <button key={option.key} type="button" aria-pressed={view === option.key} onClick={() => setView(option.key)} className="max-sm:!h-12 max-sm:flex-col max-sm:justify-center max-sm:!gap-0.5 max-sm:!px-1">
                {option.label} <span className="num text-ink-faint">{counts[option.key] ?? "–"}</span>
              </button>
            ))}
          </div>
          <form onSubmit={(e) => { e.preventDefault(); void actByName(list); }} className="flex items-center gap-2 max-sm:w-full">
            <input
              ref={nameField}
              type="text"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="Player name"
              aria-label="Player name"
              autoComplete="off"
              autoCapitalize="off"
              spellCheck={false}
              className="min-w-0 flex-1 sm:w-48"
            />
            {/* Whoever is online can be banned from here as well, not only kicked. */}
            {VIEWS.filter((option) => option === list || (view === "online" && option.key === "banned")).map((option) => (
              <button
                key={option.key}
                type={option === list ? "submit" : "button"}
                onClick={option === list ? undefined : () => actByName(option)}
                disabled={!name || !awake}
                title={awake ? undefined : "Start the server first"}
                className={`btn max-sm:px-2.5 ${option.key === "banned" ? "btn-danger" : "btn-secondary"}`}
              >
                {isBusy(name, option.action) && <Spinner />} {option.button}
              </button>
            ))}
            <button type="button" onClick={handleRefresh} disabled={isRefreshing} className="btn btn-ghost btn-icon -mr-1.5" aria-label="Refresh" title="Refresh">
              {isRefreshing ? <Spinner /> : <RefreshCw />}
            </button>
          </form>
        </div>

        {problem ? (
          <NotLoaded title={view === "online" ? "The server could not be asked who is online" : "The player lists could not be loaded"} error={problem} onRetry={handleRefresh} />
        ) : counts[view] === undefined && !(view === "online" && silent) ? (
          <Loading className="py-16" label={view === "online" ? "Asking the server who is online" : "Loading the lists"} />
        ) : !counts[view] ? nobody : rows.length === 0 ? (
          <p className="px-4 py-5 text-[13px] text-ink-muted">No one here has that in their name.</p>
        ) : (
          <ul className="@container">{rows}</ul>
        )}
      </section>
    </div>
  );
}
