// Reading, changing and writing a Minecraft server.properties file.

export type Properties = Record<string, string>;

/** What the game itself uses for a setting that is not in the file. A new server's file holds only a few lines until its first start. */
const GAME_DEFAULTS: Properties = {
  "online-mode": "true",
  "pvp": "true",
  "hardcore": "false",
  "allow-flight": "false",
  "enable-command-block": "false",
  "gamemode": "survival",
  "difficulty": "easy",
  "max-players": "20",
  "motd": "A Minecraft Server",
  "view-distance": "10",
};

/** Settings that became rules of the world in 1.21.9, and the names of these rules there and since 1.21.11. */
const NOW_RULES: Record<string, [string, string]> = {
  "pvp": ["pvp", "pvp"],
  "enable-command-block": ["commandBlocksEnabled", "command_blocks_work"],
  "allow-nether": ["allowEnteringNetherUsingPortals", "allow_entering_nether_using_portals"],
  "spawn-monsters": ["spawnMonsters", "spawn_monsters"],
};

/** The rule that has taken the place of a setting in this version of the game, which no longer reads its line. Empty when it still does. */
export function ruleInstead(key: string, version: string): string {
  const since = (first: string) => version.localeCompare(first, undefined, { numeric: true }) >= 0; // "latest" comes after every number
  return since("1.21.9") ? NOW_RULES[key]?.[since("1.21.11") ? 1 : 0] ?? "" : "";
}

/** What applies: the file's own value, or else the game's. */
export const valueOf = (properties: Properties, key: string): string => properties[key] ?? GAME_DEFAULTS[key] ?? "";

/** Which of somebody's edits differ from what applied before them. Setting one back takes it off the list. */
export const changedKeys = (saved: Properties, edits: Properties): string[] =>
  Object.keys(edits).filter((key) => edits[key] !== valueOf(saved, key));

function readLine(line: string): [key: string, value: string] | null {
  const at = line.indexOf("=");
  if (at === -1 || line.trimStart().startsWith("#")) return null;
  return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
}

export function parseProperties(file: string): Properties {
  return Object.fromEntries(file.split("\n").map(readLine).filter((line) => line !== null));
}

/** The file with the edits written into it. Comments, order and untouched lines stay as they are; a setting the file lacks goes last. */
export function serializeProperties(file: string, edits: Properties): string {
  const missing = new Set(Object.keys(edits));
  const lines = file.split("\n").map((line) => {
    const key = readLine(line)?.[0];
    if (key === undefined || !(key in edits)) return line;
    missing.delete(key);
    return `${key}=${edits[key]}`;
  });
  if (missing.size === 0) return lines.join("\n");
  if (lines[lines.length - 1].trim() === "") lines.pop();
  return [...lines, ...Array.from(missing, (key) => `${key}=${edits[key]}`), ""].join("\n");
}

/** What is wrong with a typed number, or nothing when it can be saved. */
export const numberProblem = (value: string, least: number, most: number): string =>
  /^\d+$/.test(value.trim()) && +value >= least && +value <= most ? "" : `Type a whole number from ${least} to ${most}.`;

/* ── The message in the server list ─────────────────────────────────────── */

/** The game's own colours, by the letter or number that follows the § sign. */
export const MOTD_COLOURS: Record<string, { name: string; hex: string }> = {
  "0": { name: "Black", hex: "#000000" }, "1": { name: "Dark blue", hex: "#0000aa" }, "2": { name: "Dark green", hex: "#00aa00" },
  "3": { name: "Dark aqua", hex: "#00aaaa" }, "4": { name: "Dark red", hex: "#aa0000" }, "5": { name: "Purple", hex: "#aa00aa" },
  "6": { name: "Gold", hex: "#ffaa00" }, "7": { name: "Grey", hex: "#aaaaaa" }, "8": { name: "Dark grey", hex: "#555555" },
  "9": { name: "Blue", hex: "#5555ff" }, a: { name: "Green", hex: "#55ff55" }, b: { name: "Aqua", hex: "#55ffff" },
  c: { name: "Red", hex: "#ff5555" }, d: { name: "Pink", hex: "#ff55ff" }, e: { name: "Yellow", hex: "#ffff55" }, f: { name: "White", hex: "#ffffff" },
};

/** The message as people read and type it. The file keeps a second line as \n, and that stays visible. */
export const motdFromFile = (value: string): string =>
  value.replace(/\\(?:u([0-9a-f]{4})|([:=#! ]))/gi, (_, code, sign) => (code ? String.fromCharCode(parseInt(code, 16)) : sign));
/** Anything but plain letters goes into the file as a code, because older versions of the game misread the sign itself. */
export const motdToFile = (typed: string): string =>
  typed.replace(/[^\x20-\x7e]/g, (sign) => `\\u${sign.charCodeAt(0).toString(16).padStart(4, "0")}`).replace(/^ /, "\\ ");

interface MotdPiece { text: string; color: string; bold: boolean; italic: boolean; underline: boolean; strike: boolean }

/** The message as the game draws it: two lines at most, each in pieces that look the same. No colour means the game's plain grey. */
export function motdLines(value: string): MotdPiece[][] {
  const plain = { color: "", bold: false, italic: false, underline: false, strike: false };
  let look = plain;
  return motdFromFile(value).split("\\n").slice(0, 2).map((line) => {
    const pieces: MotdPiece[] = [];
    // Every other part is the letter after a § sign.
    line.split(/§(.)/).forEach((part, i) => {
      if (i % 2 === 0) { if (part) pieces.push({ ...look, text: part }); return; }
      const code = part.toLowerCase();
      if (MOTD_COLOURS[code]) look = { ...plain, color: MOTD_COLOURS[code].hex };
      else if (code === "l") look = { ...look, bold: true };
      else if (code === "o") look = { ...look, italic: true };
      else if (code === "n") look = { ...look, underline: true };
      else if (code === "m") look = { ...look, strike: true };
      else if (code === "r") look = plain;
    });
    return pieces;
  });
}
