// What the panel knows about add-ons from modrinth.com, and which of their files a server can use.
import { isProxy, takesMods } from "./software.ts";

export type InstallableKind = "mod" | "plugin" | "datapack" | "shader" | "resourcepack";
export type AddonKind = InstallableKind | "modpack";
export const SEARCHABLE_KINDS: AddonKind[] = ["mod", "plugin", "datapack", "modpack", "shader", "resourcepack"];
export type SideCompatibilityTag = "server_only" | "server_optional" | "client_and_server" | "client_only";

export interface UnifiedAddonHit {
  id: string;
  title: string;
  description: string;
  author?: string;
  iconUrl: string | null;
  url: string;
  categories: string[];
  downloads: number;
  sideTag: SideCompatibilityTag;
  clientOnly: boolean;
  /** The game version this server would take a file for, or null when nothing is published for its line. */
  madeFor: string | null;
}

export interface UnifiedAddonVersion {
  id: string;
  name: string;
  versionNumber: string;
  gameVersions: string[];
  loaders: string[];
  versionType: "release" | "beta" | "alpha";
  datePublished: string;
  files: { url: string; filename: string; primary: boolean; size: number; sha1?: string }[];
}

/** A file that a server has. What follows its date is only known when it came from the catalogue. */
export interface InstalledItem {
  filename: string;
  enabled: boolean;
  size: number;
  modified: number;
  projectId?: string;
  versionId?: string;
  versionNumber?: string;
  title?: string;
  iconUrl?: string | null;
  sideTag?: SideCompatibilityTag;
  clientOnly?: boolean;
}

export interface AddonUpdateInfo {
  currentFilename: string;
  projectId: string;
  title: string;
  currentVersion: string;
  latestVersion: string;
  latestVersionId: string;
  /** Set when the file is for an older release than the server's own. */
  madeFor?: string;
}

/** The release line of a game version by the name people know it: 1.21.x, or 26.x since the game counts by year. */
export const lineOf = (version: string): string => `${/^1\.\d+|^\d+/.exec(version)?.[0] ?? version}.x`;

/**
 * The game version a server takes files for: its own when something is published for it, or else the nearest older release
 * of the same line. A newer version, a snapshot or another line is never the answer.
 */
export function closestGameVersion(published: string[], own: string): string | null {
  if (published.includes(own)) return own;
  const byAge = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });
  return published
    .filter((version) => /^\d+(\.\d+)+$/.test(version) && lineOf(version) === lineOf(own) && byAge(version, own) < 0)
    .sort(byAge)
    .pop() ?? null;
}

/** What the catalogue calls the software, or the game, that can load a file on this server. */
function loadersFor(serverType: string, kind: AddonKind): string[] {
  const type = serverType.toUpperCase();
  const isModded = takesMods(type);
  if (kind === "datapack") return ["datapack"];
  if (kind === "shader") return ["iris", "optifine", "canvas", "vanilla"];
  if (kind === "resourcepack") return ["minecraft"];
  if (kind === "modpack") return isModded ? [type.toLowerCase()] : ["fabric", "forge", "neoforge", "quilt"];
  if (type === "WATERFALL") return ["waterfall", "bungeecord"];
  if (type === "QUILT") return ["quilt", "fabric"];
  return isModded || isProxy(type) ? [type.toLowerCase()] : ["paper", "spigot", "purpur", "bukkit", "folia"];
}

interface Fitting {
  gameVersion: string;
  /** False when the files are for an older release than the server's own. */
  exact: boolean;
  /** Newest first. */
  versions: UnifiedAddonVersion[];
}

/** What of a project a server can use, or null when that is nothing. */
export function findFitting(versions: UnifiedAddonVersion[], serverType: string, serverVersion: string, kind: AddonKind): Fitting | null {
  const loaders = loadersFor(serverType, kind);
  const loadable = versions.filter((v) => v.loaders.length === 0 || v.loaders.some((loader) => loaders.includes(loader.toLowerCase())));
  // A proxy passes on players of any version, so it does not matter which one its files name.
  if (isProxy(serverType)) return loadable.length > 0 ? { gameVersion: serverVersion, exact: true, versions: loadable } : null;
  const gameVersion = closestGameVersion(loadable.flatMap((v) => v.gameVersions), serverVersion);
  return gameVersion === null
    ? null
    : { gameVersion, exact: gameVersion === serverVersion, versions: loadable.filter((v) => v.gameVersions.includes(gameVersion)) };
}

/** The newest finished one, or the newest of all while none is finished. */
export const newestFinished = (versions: UnifiedAddonVersion[]): UnifiedAddonVersion =>
  versions.find((v) => v.versionType === "release") ?? versions[0];

export const formatFileSize = (bytes: number): string => {
  if (!bytes || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(1024));
  return `${(bytes / Math.pow(1024, i)).toFixed(1)} ${units[i]}`;
};
