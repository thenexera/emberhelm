// Plugins, mods, packs and shaders, from the catalogue or uploaded.
import { Router } from "express";
import { type AddonKind, type InstallableKind, SEARCHABLE_KINDS } from "../../../shared/modrinth.js";
import { softwareLabel } from "../../../shared/serverStatus.js";
import { takesMods, takesPlugins } from "../../../shared/software.js";
import { searchCatalogue, versionsOf } from "../../game/addons/catalogue.js";
import { gameVersionOf } from "../../game/addons/gameVersion.js";
import { findUpdates, installAddon, installUpdates } from "../../game/addons/install.js";
import { installedAddons, removeAddon, toggleAddon } from "../../game/addons/installed.js";
import { installModpack } from "../../game/addons/modpack.js";
import { offerNoPack, offerPack, offeredPack } from "../../game/addons/resourcePack.js";
import { isServerRunning } from "../../game/runtime.js";
import { Refused } from "../../panel/refused.js";
import { type ServerAsk, alone, need, note, onServer } from "../ask.js";

export const addons = Router();

/** Work with add-ons of the kind that a request names. Plugins and mods have rights of their own, the others are ordinary files. */
const withKind = (work: (ask: ServerAsk, kind: InstallableKind) => unknown) => onServer("", (ask) => {
  const kind = ask.req.query.kind ?? ask.req.body?.kind;
  if (!["mod", "plugin", "datapack", "shader", "resourcepack"].includes(kind)) throw new Refused(400, "There is no such kind of add-on.");
  need(ask.server, ask.user, kind === "mod" ? "mods" : kind === "plugin" ? "plugins" : "files");
  return work(ask, kind);
});

function needProject({ projectId }: any): string {
  if (!projectId) throw new Refused(400, "Choose something from the catalogue first.");
  return String(projectId);
}

/** Which project, version and file of the catalogue a request means. */
const wishIn = (body: any) => ({
  projectId: needProject(body), versionId: body.versionId && String(body.versionId), fileUrl: body.fileUrl && String(body.fileUrl),
});

addons.get("/:id/addons/search", onServer("", async ({ req: { query }, server, folder }) => {
  const kind = String(query.kind) as AddonKind;
  if (!SEARCHABLE_KINDS.includes(kind)) throw new Refused(400, "There is no such kind of add-on.");
  const gameVersion = await gameVersionOf(server, folder);
  const found = await searchCatalogue({
    kind, gameVersion, type: server.type, query: String(query.q ?? "").trim(), category: query.category && String(query.category), serverOnly: query.serverOnly === "true",
  });
  return { ...found, gameVersion };
}));

addons.get("/:id/addons/versions", onServer("", ({ req }) => versionsOf(needProject(req.query))));

addons.get("/:id/addons/installed", withKind(async ({ folder }, kind) => ({ items: await installedAddons(folder, kind) })));
addons.get("/:id/addons/updates", withKind(async ({ server, folder }, kind) => ({ updates: await findUpdates(server, folder, kind) })));

addons.post("/:id/addons/install", withKind(async (ask, kind) => {
  const { req: { body }, server, folder } = ask;
  if (kind === "plugin" && !takesPlugins(server.type)) throw new Refused(400, `${softwareLabel(server.type)} does not take plugins.`);
  if (kind === "mod" && !takesMods(server.type)) throw new Refused(400, `${softwareLabel(server.type)} does not take mods. Fabric, Forge, NeoForge and Quilt do.`);
  const { title, iconUrl, sideTag, clientOnly } = body;
  const installed = await installAddon(server, folder, { ...wishIn(body), kind, title, iconUrl, sideTag, clientOnly });
  await note(ask, "addon_installed", `"${title || installed.filename}" was installed, version ${installed.version}.`);
  return { success: true, ...installed };
}));

addons.post("/:id/addons/toggle", withKind(async ({ req, folder }, kind) => ({ success: true, ...await toggleAddon(folder, kind, req.body.filename) })));

addons.post("/:id/addons/update", withKind(async ({ req: { body }, server, folder }, kind) => {
  const updates = Array.isArray(body.updates) ? body.updates : await findUpdates(server, folder, kind);
  return { success: true, ...await installUpdates(server, folder, kind, updates) };
}));

addons.delete("/:id/addons/:filename", withKind(async (ask, kind) => {
  await removeAddon(ask.folder, kind, ask.req.params.filename);
  await note(ask, "addon_removed", `"${ask.req.params.filename}" was removed.`);
}));

addons.post("/:id/modpacks/install", onServer("mods", alone(async (ask) => {
  const { req: { body }, server, folder } = ask;
  const { projectId, versionId } = wishIn(body);
  if (server.containerId && await isServerRunning(server)) throw new Refused(400, "Stop the server before you install a modpack.");
  const installed = await installModpack(server, folder, projectId, versionId);
  await note(ask, "modpack_installed", `A modpack was installed, version ${installed.version}.`);
  return { success: true, ...installed };
})));

addons.get("/:id/resourcepack/active", onServer("files", ({ folder }) => offeredPack(folder)));
addons.post("/:id/resourcepack/apply", onServer("files", async ({ req, server, folder }) => ({ success: true, ...await offerPack(server, folder, wishIn(req.body)) })));
addons.delete("/:id/resourcepack/active", onServer("files", ({ folder }) => offerNoPack(folder)));
