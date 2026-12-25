/** The lines a console shows. History can reach the page more than once; new output arrives once. */

const MOST_LINES = 500;
/** Whoever reads further up keeps more, or the text would run away under their eyes. */
const MOST_WHILE_READING = 5000;

/** What a console shows. Each line keeps its number while others come and go, so that the page can tell them apart. */
export interface Log {
  first: number; // the number of the first line
  lines: string[];
}
export const NOTHING: Log = { first: 0, lines: [] };

const newest = (first: number, lines: string[], isReading?: boolean): Log => {
  const tooMany = Math.max(0, lines.length - (isReading ? MOST_WHILE_READING : MOST_LINES));
  return { first: first + tooMany, lines: lines.slice(tooMany) };
};
const linesOf = (text: string) => text.split(/\r?\n/).filter((line) => line.trim());

/** Lines the page or the panel added itself, which a server's own log does not contain. */
const isOwnNote = (line: string) => line.startsWith("> ") || line.startsWith("[System");

/** Adds something the server has just written. */
export function addOutput(shown: Log, text: string, isReading?: boolean): Log {
  const lines = linesOf(text);
  return lines.length === 0 ? shown : newest(shown.first, [...shown.lines, ...lines], isReading);
}

/**
 * Where in `history` the last line shown is: past its end when the history is a moment older than what is shown.
 * Of all the ways to lay the two side by side, the one with the longest run of equal lines at the end counts. -1 if none has any.
 */
function lastShownIn(history: string[], serverLines: string[]): number {
  let longest = 0;
  let found = -1;
  for (let end = history.length + serverLines.length - 2; end >= 0; end--) {
    const inHistory = Math.min(end, history.length - 1);
    const inShown = serverLines.length - 1 - (end - inHistory);
    let run = 0;
    while (run <= inHistory && run <= inShown && history[inHistory - run] === serverLines[inShown - run]) run++;
    if (run > longest) [longest, found] = [run, end];
  }
  return found;
}

/** Brings the console up to date with a copy of the server's recent log, without repeating what is already there. */
export function addHistory(shown: Log, text: string, isReading?: boolean): Log {
  const history = linesOf(text);
  if (history.length === 0) return shown;

  const serverLines = shown.lines.filter((line) => !isOwnNote(line));
  const end = lastShownIn(history, serverLines);
  if (end === -1) return newest(shown.first + shown.lines.length, history); // nothing shown yet, or the log has started over

  const newer = history.slice(end + 1);
  const start = end - serverLines.length + 1;
  const older = start > 0 && history.slice(start).every((line, i) => i >= serverLines.length || serverLines[i] === line) ? history.slice(0, start) : [];
  return older.length + newer.length === 0 ? shown : newest(shown.first - older.length, [...older, ...shown.lines, ...newer], isReading);
}

/** One line of the log, taken apart so that it can be drawn and sorted out. */
export interface LogLine {
  kind: "info" | "good" | "warn" | "error" | "typed" | "note";
  time: string;
  /** The plugin, the mod, the part of the server or the player that wrote it, when the line says so. */
  from: string;
  text: string;
  /** Set when a person says it. Nothing may be concluded from it, because people can write what they like. */
  said?: true;
  /** For a line of a stack trace: how far below the line it belongs to. 0 for a line that stands by itself. */
  below: number;
}

const COLOUR_CODES = /\x1B(?:[@-Z\\-_]|\[[0-?]*[ -/]*[@-~])/g;
const TIME = /^\[?(?:\d{1,2}[A-Za-z]{3}\d{4} )?(\d{1,2}:\d{2}:\d{2})(?:[.,]\d+)?\]?\s*/;
const LEVEL = /^\[?(?:[^\]]*\/)?(TRACE|DEBUG|INFO|WARN|WARNING|ERROR|SEVERE|FATAL)\]:?\s*/;
const FROM = /^(?:\[([^[\]]{1,80})\]|\(([^()]{1,80})\)):?\s+(?=\S)/;
/** Minecraft writes this before every message nobody has signed: on many servers that is all of them, so it says nothing. */
const UNSIGNED = /^\[Not Secure\]\s+/;
/** What a player says: "<name> hello". Java writes "<init>" and "<clinit>" for a method. */
const PLAYER = /^<(?!(?:cl)?init>)([^<>\s]{1,40})>\s+(?=\S)/;
const TRACE = /^\s+\S|^Caused by: |^[\w$]+(?:\.[\w$]+)+(?::|$)/;
const FAILURE = /^(?:Exception in |Traceback |[\w$.]*(?:Exception|Error)(?::|$)|(?:error|fatal|npm err!)\b)/i;
const GOOD = /^Done \([\d.,]+s\)!|^\S+ joined the game$/;

/** "net.minecraft.server.MinecraftServer/" -> "MinecraftServer", "FabricLoader/GameProvider" -> "FabricLoader". */
const shortWriter = (name: string) => name.split("/")[0].split(".").pop() ?? name;

export function readLines(raw: string[]): LogLine[] {
  let above: LogLine | undefined;
  return raw.map((line) => (above = readLine(line.replace(COLOUR_CODES, ""), above)));
}

function readLine(line: string, above?: LogLine): LogLine {
  if (line.startsWith("> ")) return { kind: "typed", time: "", from: "", text: line.slice(2), below: 0 };
  const own = /^\[System( Error)?\]\s*(.*)$/.exec(line);
  if (own) return { kind: own[1] ? "error" : "note", time: "", from: "Panel", text: own[2], below: 0 };

  if (above && (above.kind === "warn" || above.kind === "error") && TRACE.test(line)) {
    return { kind: above.kind, time: "", from: "", text: line, below: above.below + 1 };
  }

  let rest = line;
  const take = (pattern: RegExp) => {
    const found = pattern.exec(rest);
    if (found) rest = rest.slice(found[0].length);
    return found;
  };
  const time = take(TIME)?.[1] ?? "";
  const level = take(LEVEL)?.[1];
  const isUnsigned = Boolean(take(UNSIGNED));
  const player = take(PLAYER)?.[1];
  const writer = player ? null : take(FROM);
  const said = isUnsigned || Boolean(player) || writer?.[1] === "Server"; // the last one: with the command "say"
  const kind = level === "WARN" || level === "WARNING" ? "warn"
    : level === "ERROR" || level === "SEVERE" || level === "FATAL" || (!level && !said && FAILURE.test(rest)) ? "error"
    : !said && GOOD.test(rest) ? "good" : "info";
  return { kind, time, from: player ?? (writer ? shortWriter(writer[1] ?? writer[2]) : ""), text: rest, below: 0, ...(said && { said }) };
}

/** How many warnings and errors there are, a stack trace counting with the line it belongs to. */
export function problemsIn(lines: LogLine[]): { warn: number; error: number } {
  const count = (kind: LogLine["kind"]) => lines.filter((line) => line.kind === kind && line.below === 0).length;
  return { warn: count("warn"), error: count("error") };
}

/** Commands typed before, for the arrow keys. The newest is last. */
export function rememberCommand(past: string[], command: string): string[] {
  return [...past.filter((earlier) => earlier !== command), command].slice(-50);
}

/** The commands offered until someone saves their own: only ones the server's software knows. */
export function starterCommands(type?: string | null): string[] {
  switch ((type ?? "").toUpperCase()) {
    case "VELOCITY":
    case "BUNGEECORD":
    case "WATERFALL":
      return ["glist"];
    case "NODEJS":
    case "NODE":
    case "PYTHON":
    case "PYTHON3":
      return [];
    case "PAPER":
    case "PURPUR":
    case "FOLIA":
    case "SPIGOT":
      return ["list", "save-all", "whitelist list", "tps"];
    default:
      return ["list", "save-all", "whitelist list"];
  }
}
