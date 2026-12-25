// The names of the panel's small pictures. The files are in src/web/assets, and their source in tools/art.

/** Little scenes for a screen with nothing in it yet. */
export const SPOTS = [
  "plot", "strongbox", "clock", "campfire", "crate", "signpost", "workbench", "key", "bell", "ledger", "gate", "broken-bridge", "easel", "prism", "contraption", "home", "rack",
] as const;
export type SpotName = (typeof SPOTS)[number];

/** The views behind the pages for someone who is not signed in: the village to sign in, the castle to create an account. */
export const ARRIVAL_SCENES = ["village", "castle"] as const;
export type ArrivalScene = (typeof ARRIVAL_SCENES)[number];

/** How many groups of lanterns each view has. They come on in this order: the tower, the houses round it, the near islands, the far ones. */
export const ARRIVAL_LIGHTS = 4;

/** The three dimensions of a world, and a machine that runs servers. */
export const THINGS = ["overworld", "nether", "end", "machine"] as const;
export type ThingName = (typeof THINGS)[number];

/** An object for each kind of software a server can run. The plain block of turf stands for any other. */
export const SOFTWARE_ART = [
  "vanilla", "paper", "purpur", "folia", "spigot", "fabric", "quilt", "forge", "neoforge", "bungeecord", "velocity", "nodejs", "python",
] as const;
type SoftwareArt = (typeof SOFTWARE_ART)[number];

const ALSO_KNOWN_AS: Record<string, SoftwareArt> = { bukkit: "spigot", waterfall: "bungeecord", node: "nodejs", python3: "python" };

export function softwareArt(type?: string | null): SoftwareArt {
  const name = String(type ?? "").toLowerCase();
  return ALSO_KNOWN_AS[name] ?? SOFTWARE_ART.find((art) => art === name) ?? "vanilla";
}

/** An object for each kind of file, and a chest for a folder. A plain cut stone stands for any other file. */
export const FILE_ART = ["chest", "jar", "box", "book", "cog", "painting", "stone"] as const;
type FileArt = (typeof FILE_ART)[number];

const ENDINGS: [FileArt, string][] = [
  ["jar", "jar"],
  ["box", "zip tar gz tgz rar 7z mrpack"],
  ["book", "txt log md"],
  ["cog", "json json5 yml yaml properties conf cfg ini toml xml js ts py sh bat"],
  ["painting", "png jpg jpeg gif webp avif ico bmp svg"],
];
const BY_ENDING = new Map(ENDINGS.flatMap(([art, endings]) => endings.split(" ").map((ending) => [ending, art] as const)));

/** How Minecraft names the folders of a world's dimensions. */
const WORLD_FOLDERS: [RegExp, ThingName][] = [[/^world$/, "overworld"], [/(_nether|^dim-1)$/, "nether"], [/(_the_end|^dim1)$/, "end"]];

export function fileArt(name: string, isFolder: boolean): FileArt | ThingName {
  const plain = name.toLowerCase().replace(/\.disabled$/, "");
  if (isFolder) return WORLD_FOLDERS.find(([like]) => like.test(plain))?.[1] ?? "chest";
  return BY_ENDING.get(plain.slice(plain.lastIndexOf(".") + 1)) ?? "stone";
}
