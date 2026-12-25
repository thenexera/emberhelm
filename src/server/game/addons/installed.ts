// The add-ons that a server has: files in a folder, and a list of which of them came from the catalogue.
import fs from "fs-extra";
import path from "path";
import type { InstalledItem, InstallableKind } from "../../../shared/modrinth.js";
import { fileIn, makeFolderWithin, onEntries, readTextWithin, removeWithin, staysWithin, writeWithin } from "../../files/serverFolder.js";
import { Refused } from "../../panel/refused.js";
import { worldDirsOf } from "../world.js";

type FromCatalogue = Pick<InstalledItem, "filename" | "projectId" | "versionId" | "versionNumber" | "title" | "iconUrl" | "sideTag" | "clientOnly"> & { kind: InstallableKind };

export const endingOf = (kind: InstallableKind): ".jar" | ".zip" => (kind === "mod" || kind === "plugin" ? ".jar" : ".zip");
const isOff = (filename: string) => /\.disabled$/i.test(filename);
const plain = (filename: string) => filename.replace(/\.disabled$/i, "").toLowerCase();
const same = (kind: InstallableKind, filename: string) => (one: FromCatalogue) => one.kind === kind && plain(one.filename) === plain(filename);

/** The folder a server takes its add-ons of a kind from. */
export async function folderFor(folder: string, kind: InstallableKind): Promise<string> {
  if (kind === "datapack") return path.join((await worldDirsOf(folder)).world, "datapacks");
  const name = { mod: "mods", plugin: "plugins", shader: "shaderpacks", resourcepack: "resourcepacks" }[kind];
  const place = path.join(folder, name);
  if (!staysWithin(folder, place)) throw new Refused(400, `The folder "${name}" of this server is a link to another place on this machine.`);
  return place;
}

const listFile = (folder: string) => path.join(folder, ".emberhelm-addons.json");

async function fromCatalogue(folder: string): Promise<FromCatalogue[]> {
  try {
    const list = JSON.parse(await readTextWithin(folder, listFile(folder)) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return []; // the owner of the server can write anything into it
  }
}

const saveList = (folder: string, list: FromCatalogue[]) => writeWithin(folder, listFile(folder), JSON.stringify(list, null, 2) + "\n");

/** Writes down where a file comes from, so that its updates can be found. */
export async function remember(folder: string, addon: FromCatalogue): Promise<void> {
  const isIt = same(addon.kind, addon.filename);
  await saveList(folder, [...(await fromCatalogue(folder)).filter((one) => !isIt(one)), addon]);
}

/** Every add-on of a kind that is there, the last one first. */
export async function installedAddons(folder: string, kind: InstallableKind): Promise<InstalledItem[]> {
  const place = await folderFor(folder, kind);
  await makeFolderWithin(folder, place);
  const known = await fromCatalogue(folder);
  const items: InstalledItem[] = [];
  for (const entry of await fs.readdir(place, { withFileTypes: true })) {
    if (!entry.isFile() || !plain(entry.name).endsWith(endingOf(kind))) continue;
    const stat = await fs.lstat(path.join(place, entry.name)).catch(() => null);
    if (!stat) continue; // deleted meanwhile
    items.push({
      ...known.find(same(kind, entry.name)), filename: entry.name, enabled: !isOff(entry.name), size: stat.size, modified: stat.mtimeMs,
    });
  }
  return items.sort((a, b) => b.modified - a.modified);
}

/** The name of an add-on that is there. */
async function named(folder: string, kind: InstallableKind, filename: unknown): Promise<{ place: string; name: string }> {
  const place = await folderFor(folder, kind);
  const name = await fileIn(place, filename);
  if (!name) throw new Refused(404, "This file is no longer there. Refresh the list.");
  return { place, name };
}

export async function removeAddon(folder: string, kind: InstallableKind, filename: unknown): Promise<void> {
  const { place, name } = await named(folder, kind, filename);
  await removeWithin(folder, path.join(place, name));
  const isIt = same(kind, name);
  await saveList(folder, (await fromCatalogue(folder)).filter((one) => !isIt(one)));
}

/** Switches an add-on off or on again. The game passes over a file that ends in ".disabled". */
export async function toggleAddon(folder: string, kind: InstallableKind, filename: unknown): Promise<{ filename: string; enabled: boolean }> {
  const { place, name } = await named(folder, kind, filename);
  const next = isOff(name) ? name.replace(/\.disabled$/i, "") : `${name}.disabled`;
  await onEntries(folder, [path.join(place, name), path.join(place, next)], (from, to) => fs.move(from, to, { overwrite: true }));
  return { filename: next, enabled: !isOff(next) };
}
