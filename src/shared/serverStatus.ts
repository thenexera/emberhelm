// How a server's reported state is worded and coloured everywhere in the panel.
export type StatusTone = "ok" | "busy" | "bad" | "warn" | "off";

const BUSY = new Set(["starting", "stopping", "restarting", "installing", "updating"]);
const FAULT = new Set(["error", "crashed", "failed"]);

const clean = (status?: string | null) => (typeof status === "string" ? status.trim().toLowerCase() : "");

export function statusTone(status?: string | null, suspended = false): StatusTone {
  if (suspended) return "warn";
  const state = clean(status);
  if (state === "online") return "ok";
  if (BUSY.has(state)) return "busy";
  if (FAULT.has(state)) return "bad";
  return "off";
}

export function statusLabel(status?: string | null, suspended = false): string {
  if (suspended) return "Suspended";
  const state = clean(status) || "offline";
  return state[0].toUpperCase() + state.slice(1);
}

/** The state to show for a server. It runs for a minute or more before players can join; until then it is starting. */
export const shownStatus = (server: { status?: string | null; ready?: boolean }) =>
  server.ready === false && clean(server.status) === "online" ? "starting" : server.status;

/** True only while the server is up and usable. */
export const isRunning = (status?: string | null, suspended = false) => !suspended && clean(status) === "online";

/** How far the panel has got with loading a list. */
type ListState = "loading" | "ready" | "error";

/** How many servers are up, in a sentence. An empty list means "none" only once the panel has been told so. */
export function serversLine(servers: { status?: string | null; suspended?: boolean }[], state: ListState): string {
  const total = servers.length;
  if (state === "loading") return "Loading your servers.";
  if (total === 0) return state === "ready" ? "Nothing is set up here yet." : "";
  const running = servers.filter((server) => isRunning(server.status, server.suspended)).length;
  if (total === 1) return running ? "Your server is running." : "Your server is not running.";
  if (running === 0) return `None of your ${total} servers are running.`;
  if (running === total) return `All ${total} servers are running.`;
  return `${running} of ${total} servers ${running === 1 ? "is" : "are"} running.`;
}

/** What to say where a list would be when it has nothing in it. */
export const emptyListNote = (state: ListState) =>
  state === "loading" ? "Loading." : state === "error" ? "Could not be loaded." : "None yet.";

const SOFTWARE: Record<string, string> = {
  paper: "Paper", spigot: "Spigot", bukkit: "Bukkit", purpur: "Purpur", folia: "Folia", vanilla: "Vanilla",
  fabric: "Fabric", forge: "Forge", neoforge: "NeoForge", quilt: "Quilt", velocity: "Velocity",
  bungeecord: "BungeeCord", waterfall: "Waterfall", bedrock: "Bedrock", nodejs: "Node.js", node: "Node.js",
  python: "Python", python3: "Python",
};

/** "PAPER", "1.21.10" -> "Paper 1.21.10". */
export function softwareLabel(type?: string | null, version?: string | null): string {
  const key = clean(type);
  const name = key ? SOFTWARE[key] ?? key[0].toUpperCase() + key.slice(1) : "";
  const number = String(version ?? "").trim();
  return [name, number.toLowerCase() === "latest" ? "" : number].filter(Boolean).join(" ");
}

/** The address players type to join. Empty when the server has no port yet. */
export function serverAddress(server: { ipAlias?: string | null; port?: number | null }, panelHost: string): string {
  if (!server.port) return "";
  const alias = (server.ipAlias ?? "").trim();
  // An owner may have typed the whole address, port included.
  if (/:\d+$/.test(alias)) return alias;
  return `${alias || panelHost}:${server.port}`;
}

/** Why friends cannot use an address: it leads to this computer, or into the home network. Empty when nothing speaks against it. */
export function addressLimit(address: string): string {
  const host = address.trim().toLowerCase().replace(/^\[(.*)\](:\d+)?$/, "$1").replace(/^([^:]*):\d+$/, "$1");
  if (/^(localhost|.*\.localhost|127(\.\d+){3}|::1)$/.test(host)) return "Works on this computer only";
  const atHome = /^(10|192\.168|169\.254|172\.(1[6-9]|2\d|3[01]))(\.\d+)+$|\.local$|^f([cd]|e80)[0-9a-f]*:|^[a-z][^.:]*$/;
  return atHome.test(host) ? "Works in your home network only" : "";
}
