// Starts and stops servers, for whoever asks: somebody on a page, a schedule, or the panel itself once the machine is
// back. The caller holds the server, so that nothing else happens to it meanwhile, unless it is to go off whatever goes on:
// killServer, and stopServer for one that was suspended.
import { folderOf } from "../files/folders.js";
import { panelEvents } from "../panel/events.js";
import { Refused } from "../panel/refused.js";
import { type SavedServer, saveServer } from "../store/servers.js";
import {
  attachServerRuntimeSocket, createServerRuntime, getServerRuntimeStatus, killServerRuntime, startServerRuntime, stopServerRuntime,
} from "./runtime.js";
import { holding } from "./serverLock.js";
import { clearSessionLocks } from "./world.js";

/** Servers that are stopping because somebody pressed Stop. These can be killed before they are done. */
const stopping = new Set<string>();

const stateOf = async (server: SavedServer) => (await getServerRuntimeStatus(server))?.State;
const isGone = (error: any): boolean => error?.statusCode === 404 || /no such container/i.test(String(error?.message));

/** Saves whether a server runs, and tells the pages that show it. */
export async function sayRunning(id: string, startedAt: string | null): Promise<void> {
  const status = { status: startedAt ? "online" : "offline", startedAt };
  await saveServer(id, status);
  panelEvents.emit("status", id, status);
}

async function bringUp(server: SavedServer): Promise<string> {
  const makeContainer = async () => {
    server.containerId = await createServerRuntime(server);
    await saveServer(server.id, { containerId: server.containerId });
  };
  panelEvents.emit("clear_logs", server.id);
  if (!server.containerId) await makeContainer();
  try {
    await startServerRuntime(server);
  } catch (error) {
    if (!isGone(error)) throw error;
    await makeContainer(); // somebody has removed it
    await startServerRuntime(server);
  }

  const state = await stateOf(server);
  if (!state?.Running) {
    await sayRunning(server.id, null);
    throw new Error("The server ended again right after its start. Its console says why.");
  }
  const startedAt = state.StartedAt || new Date().toISOString();
  await sayRunning(server.id, startedAt);
  await attachServerRuntimeSocket(server).catch((error) => console.error(`The console of ${server.id} could not be opened:`, error));
  return startedAt;
}

async function bringDown(server: SavedServer): Promise<void> {
  await stopServerRuntime(server).catch((error) => { if (!isGone(error)) throw error; });
  if ((await stateOf(server))?.Running) await killServerRuntime(server);
  await sayRunning(server.id, null);
}

const refuseSuspended = (server: SavedServer) => {
  if (server.suspended) throw new Refused(403, "This server is suspended, so it cannot be started.");
};

/** Starts a server unless it runs already, and tells since when it does. */
export async function startServer(server: SavedServer): Promise<{ startedAt: string; ranAlready: boolean }> {
  refuseSuspended(server);
  const state = await stateOf(server);
  if (state?.Running && !state.LeftOver) return { startedAt: server.startedAt || state.StartedAt, ranAlready: true };
  if (!state?.LeftOver) await clearSessionLocks(folderOf(server.id)); // one from before the panel was restarted still saves, and ends first
  return { startedAt: await bringUp(server), ranAlready: false };
}

export async function stopServer(server: SavedServer): Promise<void> {
  stopping.add(server.id);
  try {
    await bringDown(server);
  } finally {
    stopping.delete(server.id);
  }
}

export async function restartServer(server: SavedServer): Promise<{ startedAt: string }> {
  refuseSuspended(server);
  if (server.containerId) await bringDown(server);
  return { startedAt: await bringUp(server) };
}

/** Ends a server at once, also one that takes too long to stop. */
export async function killServer(server: SavedServer): Promise<void> {
  const kill = async () => {
    await killServerRuntime(server);
    await sayRunning(server.id, null);
  };
  await (stopping.has(server.id) ? kill() : holding(server.id, kill));
}
