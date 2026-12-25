// What a server is: its owner, its address, its limits, its version, and whether it may run at all.
import { Router } from "express";
import { getJavaVersionForMinecraft } from "../../../shared/minecraftJava.js";
import { isAdmin } from "../../../shared/serverRights.js";
import { isApp, isProxy, isVelocity } from "../../../shared/software.js";
import { onlyInContainer } from "../../../shared/softwareChoice.js";
import { giveServer } from "../../accounts/serverAccess.js";
import { updateContainerResources } from "../../game/docker/containers.js";
import { limitsFrom } from "../../game/newServer.js";
import { leaveNote } from "../../game/notes.js";
import { stopServer } from "../../game/power.js";
import { createServerRuntime, isServerRunning, leaveServerRuntime } from "../../game/runtime.js";
import { findInvalidRuntimeField } from "../../game/runtimeFields.js";
import { holding } from "../../game/serverLock.js";
import { isSuspension, suspension, suspensionWords } from "../../game/suspensions.js";
import { connectToVelocity, proxyOf } from "../../game/velocity.js";
import { backupBefore, runtimeSettings, takeVersion } from "../../game/versionChange.js";
import { isDeveloperPanel } from "../../panel/instance.js";
import { Refused } from "../../panel/refused.js";
import { type SavedServer, saveServer, theServer } from "../../store/servers.js";
import { alone, need, note, onServer } from "../ask.js";
import { forPages } from "./list.js";

export const settings = Router();

const byAdmin = (_server: SavedServer, user: { role: string }) => isAdmin(user);
const inContainer = (server: SavedServer) => Boolean(server.containerId) && server.runtimeType !== "local";

async function needStopped(server: SavedServer): Promise<void> {
  if (server.containerId && await isServerRunning(server)) throw new Refused(400, "Stop the server before you change this.");
}

settings.put("/:id/owner", onServer(byAdmin, async (ask) => {
  const { name, former, sftpEnded } = await giveServer(ask.id, ask.req.body.owner);
  await note(ask, "server_owner_changed",
    `"${name}" owns it now.${former ? ` Before it was "${former}".` : ""}${sftpEnded ? " The server's SFTP password was removed, because they knew it." : ""}`,
    { category: "security" });
  return { success: true, sftpEnded };
}));

settings.put("/:id/ipalias", onServer("settings", async ({ req, id }) => {
  await saveServer(id, { ipAlias: String(req.body.ipAlias ?? "").trim().slice(0, 255) });
}));

settings.put("/:id/auto-restart", onServer("settings", async (ask) => {
  const { req, server, id, user } = ask;
  server.autoRestart = Boolean(req.body.autoRestart);
  await saveServer(id, { autoRestart: server.autoRestart });
  if (inContainer(server)) await updateContainerResources(server);
  await note(ask, "autorestart_updated", server.autoRestart ? "It starts again by itself after a crash." : "It stays off after a crash.");
  return { success: true, autoRestart: server.autoRestart, server: forPages(server, user) };
}));

/** New limits only count for a container that starts anew, so a running one is stopped. */
settings.put("/:id/resources", onServer(byAdmin, alone(async (ask) => {
  const { req, server, id, user } = ask;
  const limits = limitsFrom(req.body, server as any);
  const autoRestart = Boolean(req.body.autoRestart ?? server.autoRestart);
  Object.assign(server, limits, { autoRestart });
  await saveServer(id, { ...limits, autoRestart });
  if (inContainer(server)) {
    if (await isServerRunning(server)) await stopServer(server);
    await updateContainerResources(server);
  }
  await note(ask, "resources_updated", `It may use ${limits.ram} GB of memory, ${limits.cpu}% of a processor core and ${limits.disk} GB of disk space.`);
  return forPages(server, user);
})));

/**
 * For the length of time that is sent. Null lifts a suspension. It does not wait for anything else that is being done to
 * the server: a start that is under way sees by itself that the server is suspended now.
 */
settings.put("/:id/suspend", onServer(byAdmin, async (ask) => {
  const { server, id, user } = ask;
  const length = ask.req.body.suspendDuration;
  if (length !== null && !isSuspension(length)) throw new Refused(400, "This is not a length of time that a server can be suspended for.");
  const wasSuspended = Boolean(server.suspended);
  const change = suspension(length);
  await saveServer(id, change);
  if (length === null) {
    if (wasSuspended) await note(ask, "suspension_lifted", `The suspension of "${server.name}" was lifted.`);
  } else {
    await note(ask, "server_suspended", `The server "${server.name}" was suspended ${suspensionWords(length)}.`, { severity: "warning" });
    if (server.containerId && await isServerRunning(server)) await stopServer(server);
  }
  return forPages({ ...server, ...change }, user);
}));

/** The Java for a version, unless somebody has picked another one than the panel did before. */
const javaFor = (server: SavedServer, version: string, type: string, picked: unknown): string =>
  !picked || picked === getJavaVersionForMinecraft(server.version, server.type) ? getJavaVersionForMinecraft(version, type) : String(picked);

settings.put("/:id/version", onServer("settings", alone(async (ask) => {
  const { req: { body }, server } = ask;
  const invalid = findInvalidRuntimeField(body);
  if (!body.version || invalid) throw new Refused(400, invalid ?? "Choose a version first.");
  await needStopped(server);
  const type = String(body.type || server.type).toUpperCase();
  if (server.runtimeType === "local" && onlyInContainer(type)) throw new Refused(400, `${onlyInContainer(type)} This server runs without one.`);

  const next = {
    ...server, type, version: String(body.version),
    javaVersion: isApp(type) ? body.javaVersion ?? server.javaVersion : javaFor(server, body.version, type, body.javaVersion),
    dockerImage: body.dockerImage ?? server.dockerImage,
    startupCommand: body.startupCommand ?? server.startupCommand,
  };
  await backupBefore(server);
  await takeVersion(server, next);
  await note(ask, "server_version_changed", `It runs ${type.toLowerCase()} ${next.version} now. Before it was ${String(server.type).toLowerCase()} ${server.version}.`);
  return { success: true, version: next.version, type };
})));

/** Has a server run in a container from now on, or without one. The panel for everybody keeps to what was chosen when it was installed. */
settings.put("/:id/migrate-runtime", onServer("settings", alone(async (ask) => {
  const { req, server, id, user, folder } = ask;
  const runtimeType = req.body.targetRuntime;
  if (!isDeveloperPanel()) throw new Refused(403, "How servers run was decided when this panel was installed. Only the developer panel can change it for one of them.");
  if (runtimeType !== "docker" && runtimeType !== "local") throw new Refused(400, "A server runs in Docker or without it.");
  // Without a container, the server's programs may do on this machine whatever the panel may do.
  if (runtimeType === "local" && !isAdmin(user)) throw new Refused(403, "Only the panel's owner or an administrator can let a server run without a container.");
  if (runtimeType === "local" && onlyInContainer(server.type)) throw new Refused(400, onlyInContainer(server.type));
  await needStopped(server);

  // What it is to run in from now on comes first, because that can fail.
  const next: SavedServer = { ...server, runtimeType };
  next.containerId = await createServerRuntime(next);
  await saveServer(id, runtimeSettings(next));
  if (server.containerId && server.runtimeType !== runtimeType) await leaveServerRuntime(server, next);
  if (isProxy(server.type) || await proxyOf(folder, server.version)) {
    await leaveNote(next, isProxy(server.type) ? "Connect the servers to this proxy again." : "Connect this server to its proxy again.",
      "It runs in another way now, so the proxy and its servers do not find each other where they were. The settings page of the proxy connects them.");
  }
  return { success: true, server: forPages(next, user), runtimeType };
})));

/** Puts a server behind a Velocity proxy. It changes both of them, so nobody may start either meanwhile. */
settings.post("/:id/network/link", onServer("settings", alone(async (ask) => {
  const { req: { body }, server: proxy, user } = ask;
  const backend = await theServer(String(body.backendServerId));
  need(backend, user, "settings");
  if (!isVelocity(proxy.type)) throw new Refused(400, "Only a Velocity proxy can be connected here.");
  const linked = await holding(backend.id, () => connectToVelocity(proxy, backend, body.aliasName));
  await note(ask, "server_linked", `Players reach "${backend.name}" through it now.`);
  return { success: true, ...linked };
})));
