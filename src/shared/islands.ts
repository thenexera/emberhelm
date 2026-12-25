// Which picture stands for which server. Every server gets a floating island of its own and keeps
// it for good. The pictures themselves are in src/web/assets/islands, one pair of files per name.

type IslandKind = "game" | "modded" | "proxy" | "app";

export const ISLANDS: Record<IslandKind, readonly string[]> = {
  game: [
    "tea-house", "windmill", "castle", "oasis", "frost-cabin", "harbour", "autumn-manor", "treehouse", "mushroom-village",
    "jungle-temple", "swamp-hut", "stone-circle", "ember-forge", "market", "arena", "longhouse", "lighthouse", "balloon",
    "monastery", "mine-camp", "watermill", "terraces", "ice-palace", "shipwreck", "rose-chapel",
  ],
  modded: ["gearworks", "crystal-mine", "airship", "glasshouse", "colossus", "drill-rig"],
  proxy: ["portal-arch", "drawbridge", "crossroads", "cable-car", "viaduct", "beacons"],
  app: ["observatory", "library", "clock-tower", "radio-mast", "vault", "orrery"],
};
const ALL = Object.values(ISLANDS).flat();
const KNOWN = new Set(ALL);

const KIND_OF: Record<string, IslandKind> = {
  FABRIC: "modded", FORGE: "modded", NEOFORGE: "modded", QUILT: "modded",
  VELOCITY: "proxy", BUNGEECORD: "proxy", WATERFALL: "proxy",
  NODEJS: "app", NODE: "app", PYTHON: "app", PYTHON3: "app",
};
/** The family of islands that suits a server's software. */
export const islandKind = (type?: string | null): IslandKind => KIND_OF[String(type ?? "").toUpperCase()] ?? "game";

interface Islander { id: string; type?: string | null; island?: string; createdAt?: string }

function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822519);
  return (h ^ (h >>> 13)) >>> 0;
}
const startingAt = (names: readonly string[], n: number) => { const at = n % names.length; return [...names.slice(at), ...names.slice(0, at)]; };

/** Which stretch of the night sky lies behind a server's island: how far along the picture, in percent. */
export const skyOf = (id: string): number => hash(`sky of ${id}`) % 101;

/** An island for a server, given the ones already taken: its own family first, then any free one, then the least shared. */
export function pickIsland(server: Pick<Islander, "id" | "type">, taken: readonly string[]): string {
  const own = ISLANDS[islandKind(server.type)], n = hash(server.id);
  const choices = [...startingAt(own, n), ...startingAt(ALL.filter((name) => !own.includes(name)), n)];
  const uses = new Map<string, number>();
  for (const name of taken) uses.set(name, (uses.get(name) ?? 0) + 1);
  const least = Math.min(...choices.map((name) => uses.get(name) ?? 0));
  return choices.find((name) => (uses.get(name) ?? 0) === least)!;
}

/** The same servers, each with an island. Saved ones stay; the rest are given out oldest server first. */
export function withIslands<T extends Islander>(servers: readonly T[]): (T & { island: string })[] {
  const islands = new Map<T, string>();
  for (const server of servers) if (KNOWN.has(server.island ?? "")) islands.set(server, server.island!);
  const waiting = servers.filter((server) => !islands.has(server)).sort((a, b) => (a.createdAt ?? "").localeCompare(b.createdAt ?? ""));
  for (const server of waiting) islands.set(server, pickIsland(server, [...islands.values()]));
  return servers.map((server) => ({ ...server, island: islands.get(server)! }));
}
