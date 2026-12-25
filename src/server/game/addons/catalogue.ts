// What the catalogue at modrinth.com has: add-ons, their versions, and which of them suits a server.
import axios from "axios";
import {
  type AddonKind, type SideCompatibilityTag, type UnifiedAddonHit, type UnifiedAddonVersion,
  closestGameVersion, findFitting, lineOf, newestFinished,
} from "../../../shared/modrinth.js";
import { softwareLabel } from "../../../shared/serverStatus.js";
import { isProxy, takesMods } from "../../../shared/software.js";
import { Refused } from "../../panel/refused.js";
import { USER_AGENT } from "../../panel/userAgent.js";

async function ask(path: string, params?: object): Promise<any> {
  const { data } = await axios.get(`https://api.modrinth.com/v2/${path}`, { params, headers: { "User-Agent": USER_AGENT }, timeout: 15_000 });
  return data;
}
const listed = (value: unknown): any[] => (Array.isArray(value) ? value : []);

let newest: { version: string; until: number } | undefined;
/** The newest finished version of the game. It is asked for once an hour. */
export async function newestRelease(): Promise<string> {
  if (!newest || newest.until < Date.now()) {
    const versions = await ask("tag/game_version");
    newest = { version: versions.find((one: any) => one.version_type === "release").version, until: Date.now() + 3600_000 };
  }
  return newest.version;
}

function sideTagOf(kind: AddonKind, onClient = "unknown", onServer = "unknown"): SideCompatibilityTag {
  if (kind === "shader" || kind === "resourcepack" || onServer === "unsupported") return "client_only";
  if (onClient === "required" && onServer !== "unknown") return "client_and_server";
  return onServer === "required" ? "server_only" : "server_optional";
}

interface Search { kind: AddonKind; query: string; category?: string; serverOnly: boolean; type: string; gameVersion: string }

export async function searchCatalogue({ kind, query, category, serverOnly, type, gameVersion }: Search): Promise<{ results: UnifiedAddonHit[]; totalHits: number }> {
  const facets = [[`project_type:${kind}`]];
  const software = type.toLowerCase();
  if (kind === "plugin" && isProxy(type)) facets.push([`categories:${software}`]);
  if (kind === "mod" && takesMods(type)) facets.push([`categories:${software}`, ...(software === "quilt" ? ["categories:fabric"] : [])]);
  if (category && category !== "all") facets.push([`categories:${category}`]);
  if (serverOnly) facets.push(["server_side!=unsupported"]);

  const found = await ask("search", { query, facets: JSON.stringify(facets), limit: 24 });
  const results = listed(found.hits).map((hit): UnifiedAddonHit => {
    const sideTag = sideTagOf(kind, hit.client_side, hit.server_side);
    return {
      id: String(hit.project_id), title: String(hit.title || hit.slug), description: String(hit.description ?? ""),
      author: hit.author, iconUrl: hit.icon_url || null, url: `https://modrinth.com/${kind}/${hit.slug || hit.project_id}`,
      categories: listed(hit.categories), downloads: Number(hit.downloads) || 0, sideTag, clientOnly: sideTag === "client_only",
      // A pack brings its own version of the game with it.
      madeFor: kind === "modpack" || !gameVersion ? gameVersion : closestGameVersion(listed(hit.versions), gameVersion),
    };
  });
  return { results, totalHits: Number(found.total_hits) || results.length };
}

/** A version as the catalogue describes it, with the other projects that it needs. */
export interface Version extends UnifiedAddonVersion {
  needs: { projectId?: string; versionId?: string }[];
}

export async function versionsOf(projectId: string): Promise<Version[]> {
  return listed(await ask(`project/${encodeURIComponent(projectId)}/version`)).map((version) => ({
    id: String(version.id), name: String(version.name || version.version_number), versionNumber: String(version.version_number || version.name),
    gameVersions: listed(version.game_versions), loaders: listed(version.loaders), versionType: version.version_type || "release",
    datePublished: String(version.date_published ?? ""),
    files: listed(version.files).map((file) => ({
      url: String(file.url), filename: String(file.filename), primary: Boolean(file.primary), size: Number(file.size) || 0, sha1: file.hashes?.sha1,
    })),
    needs: listed(version.dependencies).filter((other) => other.dependency_type === "required")
      .map((other) => ({ projectId: other.project_id ?? undefined, versionId: other.version_id ?? undefined })),
  }));
}

export const projectOfVersion = async (versionId: string): Promise<string> => String((await ask(`version/${encodeURIComponent(versionId)}`)).project_id);
export const titleOf = (projectId: string): Promise<string> => ask(`project/${encodeURIComponent(projectId)}`).then((project) => String(project.title), () => projectId);

export const mainFile = ({ files }: UnifiedAddonVersion) => files.find((file) => file.primary) ?? files[0];

/** The version to install when nobody has chosen one. Anything but a file for the server's own version is for people to decide. */
function choose(versions: Version[], type: string, gameVersion: string, kind: AddonKind): Version {
  const fitting = findFitting(versions, type, gameVersion, kind);
  if (fitting?.exact) return newestFinished(fitting.versions) as Version;
  const server = kind === "plugin" || kind === "mod" ? softwareLabel(type, gameVersion) : `Minecraft ${gameVersion}`;
  if (!fitting) throw new Refused(409, `Nothing is published for ${server}${gameVersion ? ` or an older ${lineOf(gameVersion)} release` : ""}.`);
  const { id, versionNumber } = newestFinished(fitting.versions);
  throw new Refused(409, `Nothing is published for ${server} yet. The newest file for an older release is ${versionNumber}, made for ${fitting.gameVersion}.`,
    { older: { gameVersion: fitting.gameVersion, versionId: id, versionNumber } });
}

/** What somebody wants of a project: this version and this file of it, or else what suits the server. */
export interface Wish { projectId: string; versionId?: string; fileUrl?: string }

/** The version and the file that a wish comes down to. Only what the catalogue has counts, whatever address was sent. */
export async function findFile({ projectId, versionId, fileUrl }: Wish, type: string, gameVersion: string, kind: AddonKind) {
  const versions = await versionsOf(projectId);
  const version = versionId ? versions.find(({ id }) => id === versionId) : choose(versions, type, gameVersion, kind);
  const file = version && (version.files.find(({ url }) => url === fileUrl) ?? mainFile(version));
  if (!version || !file) throw new Refused(400, "This version is no longer in the catalogue. Choose another one.");
  return { version, file };
}
