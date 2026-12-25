// Puts add-ons from the catalogue into a server, with what they need, and keeps them up to date.
import path from "path";
import fs from "fs-extra";
import { type AddonUpdateInfo, type InstallableKind, type SideCompatibilityTag, findFitting, newestFinished } from "../../../shared/modrinth.js";
import { fileIn, removeWithin } from "../../files/serverFolder.js";
import { type Version, type Wish, findFile, mainFile, projectOfVersion, titleOf, versionsOf } from "./catalogue.js";
import { fetchInto } from "./download.js";
import { gameVersionOf } from "./gameVersion.js";
import { endingOf, folderFor, installedAddons, remember, toggleAddon } from "./installed.js";

/** What nobody has asked for is fetched only up to here. */
const MOST_NEEDED = 8;

/** Installs what an add-on needs. What could not be found for this server comes back by its title. */
async function installNeeded(needs: Version["needs"], projectId: string, place: string, folder: string, type: string, gameVersion: string) {
  const [installedDependencies, missingDependencies]: [string[], string[]] = [[], []];
  const there = new Set((await fs.readdir(place)).map((name) => name.toLowerCase()));
  const seen = new Set([projectId]);
  for (const need of needs) {
    if (installedDependencies.length >= MOST_NEEDED) break;
    let project = need.projectId ?? "";
    try {
      project ||= await projectOfVersion(need.versionId!);
      if (seen.has(project)) continue;
      seen.add(project);
      const versions = await versionsOf(project);
      const wanted = versions.find(({ id }) => id === need.versionId);
      const fitting = wanted ? null : findFitting(versions, type, gameVersion, "mod");
      const version = wanted ?? (fitting && newestFinished(fitting.versions));
      const file = version && mainFile(version);
      if (!file) throw new Error("nothing is published for this server");
      if (there.has(path.basename(file.filename).toLowerCase())) continue;
      const saved = await fetchInto(folder, place, file.url, file.filename, ".jar");
      there.add(saved.toLowerCase());
      installedDependencies.push(fitting && !fitting.exact ? `${saved} (made for ${fitting.gameVersion})` : saved);
    } catch (error: any) {
      console.warn(`${project || need.versionId} was not installed, although an add-on needs it:`, error.message);
      missingDependencies.push(await titleOf(project || need.versionId!));
    }
  }
  return { installedDependencies, missingDependencies };
}

interface NewAddon extends Wish {
  kind: InstallableKind;
  title?: string;
  iconUrl?: string | null;
  sideTag?: SideCompatibilityTag;
  clientOnly?: boolean;
}

export async function installAddon(server: any, folder: string, wish: NewAddon) {
  const { kind, projectId, title, iconUrl, sideTag, clientOnly } = wish;
  const place = await folderFor(folder, kind);
  const gameVersion = await gameVersionOf(server, folder);
  const { version, file } = await findFile(wish, server.type, gameVersion, kind);
  const filename = await fetchInto(folder, place, file.url, file.filename, endingOf(kind));
  const needed = kind === "mod" || kind === "plugin"
    ? await installNeeded(version.needs, projectId, place, folder, server.type, gameVersion)
    : { installedDependencies: [], missingDependencies: [] };
  await remember(folder, {
    filename, kind, projectId, versionId: version.id, versionNumber: version.versionNumber, title: title || filename, iconUrl, sideTag, clientOnly,
  });
  return { filename, version: version.versionNumber, ...needed };
}

/** The newer files that there are for what a server has. */
export async function findUpdates(server: any, folder: string, kind: InstallableKind): Promise<AddonUpdateInfo[]> {
  const known = (await installedAddons(folder, kind)).filter((item) => item.projectId);
  if (!known.length) return [];
  const gameVersion = await gameVersionOf(server, folder);
  const updates = await Promise.all(known.map(async (item): Promise<AddonUpdateInfo | null> => {
    const versions = await versionsOf(item.projectId!).catch(() => []); // it was taken out of the catalogue
    const fitting = findFitting(versions, server.type, gameVersion, kind);
    if (!fitting) return null;
    const latest = newestFinished(fitting.versions);
    // Somebody may have chosen a newer one that is not finished. Going back from it would be no update.
    const own = fitting.versions.find(({ id }) => id === item.versionId);
    if (!mainFile(latest) || (own && own.datePublished >= latest.datePublished) || latest.versionNumber === item.versionNumber) return null;
    return {
      currentFilename: item.filename, projectId: item.projectId!, title: item.title || item.filename,
      currentVersion: item.versionNumber || "an unknown version", latestVersion: latest.versionNumber, latestVersionId: latest.id,
      madeFor: fitting.exact ? undefined : fitting.gameVersion,
    };
  }));
  return updates.filter((update) => update !== null);
}

export async function installUpdates(server: any, folder: string, kind: InstallableKind, updates: AddonUpdateInfo[]) {
  const place = await folderFor(folder, kind);
  const [updated, failed]: [string[], string[]] = [[], []];
  for (const { currentFilename, projectId, title, latestVersionId } of updates) {
    try {
      // The list can be older than the last add-on that somebody switched off or removed.
      const name = String(currentFilename).replace(/\.disabled$/i, "");
      const old = (await fileIn(place, name)) ?? (await fileIn(place, `${name}.disabled`));
      if (!old) continue;
      const { iconUrl, sideTag, clientOnly } = (await installedAddons(folder, kind)).find((item) => item.filename === old) ?? {};
      const { filename } = await installAddon(server, folder, { kind, projectId: String(projectId), title, versionId: String(latestVersionId), iconUrl, sideTag, clientOnly });
      if (old !== filename) await removeWithin(folder, path.join(place, old));
      if (/\.disabled$/i.test(old)) await toggleAddon(folder, kind, filename);
      updated.push(filename);
    } catch (error: any) {
      failed.push(`${title}: ${error.message}`);
    }
  }
  return { updated, failed };
}
