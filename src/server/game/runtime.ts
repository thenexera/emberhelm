// Starts, stops and watches servers, whether they run in a container or directly on this machine.
import { Refused } from "../panel/refused.js";
import { findServer, saveServer } from "../store/servers.js";
import { attachContainerSocket, getContainerLogs, sendContainerCommand } from "./docker/console.js";
import {
  createServerContainer, deleteContainer, getContainerStats, getContainerStatus, joinProxyNetwork, killContainer,
  prepareContainer, putContainerAway, startContainer, stopContainer, updateContainerResources,
} from "./docker/containers.js";
import { getDocker } from "./docker/engine.js";
import {
  createLocalServer, getLocalServerLogs, getLocalServerStats, getLocalServerStatus, killLocalServer,
  sendLocalServerCommand, startLocalServer, stopLocalServer,
} from "./local.js";
import { forgetRunning, rememberRunning } from "./runningRecord.js";

const isLocal = (server: any): boolean => server.runtimeType === "local";

// The record of running servers must never get in the way of starting or stopping one.
const complain = (error: unknown) => console.error("Could not write down which servers run:", error);
const noteStarted = (server: any) => rememberRunning(server.id).catch(complain);
const noteStopped = (server: any) => forgetRunning(server.id).catch(complain);

export const createServerRuntime = (server: any): Promise<string> => (isLocal(server) ? createLocalServer(server) : createServerContainer(server));

/** A suspension that comes while a server is being started finds nothing to stop yet. */
const refuseSuspended = async (server: any) => {
  if (!(await findServer(server.id))?.suspended) return;
  await stopServerRuntime(server);
  throw new Refused(403, "This server was suspended meanwhile, so it was not started.");
};

export async function startServerRuntime(server: any): Promise<void> {
  if (!isLocal(server)) {
    // Starting a server may give it a new container, when its settings have changed.
    const containerId = await prepareContainer(server);
    if (containerId !== server.containerId) {
      server.containerId = containerId;
      await saveServer(server.id, { containerId });
    }
    await updateContainerResources(server, true);
    if (server.proxyNetwork) await joinProxyNetwork(server);
  }
  await refuseSuspended(server);
  await (isLocal(server) ? startLocalServer(server) : startContainer(server.containerId));
  await noteStarted(server);
  await refuseSuspended(server);
}

export async function stopServerRuntime(server: any): Promise<void> {
  await noteStopped(server);
  await (isLocal(server) ? stopLocalServer(server.id) : stopContainer(server.containerId));
}

export async function killServerRuntime(server: any): Promise<void> {
  await noteStopped(server);
  await (isLocal(server) ? killLocalServer(server.id) : killContainer(server.containerId, server.id));
}

export async function deleteServerRuntime(server: any): Promise<void> {
  await noteStopped(server);
  await (isLocal(server) ? stopLocalServer(server.id) : deleteContainer(server.containerId));
}

/** Takes away what a server ran in before it was given something else. What only its container holds stays on the machine. */
export const leaveServerRuntime = (before: any, server: any): Promise<void> =>
  isLocal(before) ? stopLocalServer(before.id) : putContainerAway(before.containerId, server);

const NOT_MADE = { State: { Running: false, Status: "exited", StartedAt: null } };

/** What is known about a server's program. Null when Docker does not say. */
export async function getServerRuntimeStatus(server: any): Promise<any> {
  if (isLocal(server)) return getLocalServerStatus(server.id);
  return server.containerId ? await getContainerStatus(server.containerId) : NOT_MADE;
}

/**
 * Whether a server runs, for work on its files that would damage the world of one that does. Fails when Docker does
 * not say: no answer is not the same as no.
 */
export const isServerRunning = async (server: any): Promise<boolean> => {
  const patience = new Promise<never>((_, fail) => setTimeout(() => fail(new Error("no answer")), 15_000).unref());
  try {
    const status: any = await Promise.race([getServerRuntimeStatus(server), patience]);
    if (status) return Boolean(status.State?.Running);
    const container = getDocker().getContainer(server.containerId);
    return Boolean(((await Promise.race([container.inspect(), patience])) as any).State?.Running);
  } catch (error: any) {
    if (error?.statusCode === 404) return false; // there is no such container
    throw new Error("Docker does not answer, so the panel cannot tell whether this server is running. Nothing was changed. Make sure that Docker runs, then try again.");
  }
};

export const getServerRuntimeStats = (server: any): Promise<any> =>
  isLocal(server) ? getLocalServerStats(server.id) : getContainerStats(server.containerId);

/** What a server has printed; with `since`, a container tells only about its last start. */
export const getServerRuntimeLogs = (server: any, since?: string): Promise<string> =>
  isLocal(server) ? getLocalServerLogs(server.id) : getContainerLogs(server.containerId, since);

/** Follows what a server prints. Without a container, it tells the panel by itself. */
export const attachServerRuntimeSocket = async (server: any): Promise<void> => {
  if (!isLocal(server)) await attachContainerSocket(server.containerId, server.id);
};

export const sendServerRuntimeCommand = async (server: any, command: string): Promise<void> =>
  isLocal(server) ? sendLocalServerCommand(server.id, command) : await sendContainerCommand(server.containerId, command, server.id);
