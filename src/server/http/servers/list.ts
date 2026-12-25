// What the pages show about servers: the list, one of them, and what it uses.
import { Router } from "express";
import { withIslands } from "../../../shared/islands.js";
import { hasServerAccess, ownsServer } from "../../../shared/serverRights.js";
import type { Person } from "../../accounts/people.js";
import { sizeOfServer } from "../../files/diskUse.js";
import { isReady } from "../../game/readiness.js";
import { getServerRuntimeStats, getServerRuntimeStatus } from "../../game/runtime.js";
import { type SavedServer, allServers } from "../../store/servers.js";
import { answer, onServer } from "../ask.js";

export const list = Router();

/** Whether a server runs, since when, and whether players can join it. */
async function now(server: SavedServer) {
  const state = (await getServerRuntimeStatus(server))?.State;
  if (!state?.Running) return { status: "offline", startedAt: null };
  const startedAt: string = state.StartedAt || server.startedAt || new Date().toISOString();
  return { status: "online", startedAt, ready: await isReady(server, startedAt) };
}

/** A server as somebody may see it. The key of its tunnel is only for the tunnel's own page, and what others may do on it only for who decides that. */
export function forPages({ playitSecretKey, ...server }: SavedServer, user: Person) {
  if (!server.subUsers || ownsServer(server, user)) return server;
  return { ...server, subUsers: server.subUsers.filter((one: any) => one.userId === user.id) };
}

/** A server that is being made, or that was never made, has nothing yet that could run. */
const withStatus = async (server: SavedServer): Promise<SavedServer> => (server.containerId ? { ...server, ...await now(server) } : server);

list.get("/", answer(async ({ user }) => {
  const own = withIslands(await allServers()).filter((server) => hasServerAccess(server, user));
  return Promise.all(own.map(async (server) => forPages(await withStatus(server), user)));
}));

list.get("/:id", onServer("", async ({ server, user }) => {
  const { island } = withIslands(await allServers()).find((one) => one.id === server.id)!; // the islands of the others decide about its own
  return forPages(await withStatus({ ...server, island }), user);
}));

list.get("/:id/stats", onServer("", async ({ server, id }) => {
  const [state, diskBytes, used] = await Promise.all([
    now(server), sizeOfServer(id), server.containerId ? getServerRuntimeStats(server) : { cpu: 0, ram: 0 },
  ]);
  return {
    ...used, ...state, diskBytes,
    disk: diskBytes / 1024 ** 3, // in GB, like its limit
    isRunning: state.status === "online",
    uptimeSeconds: state.startedAt ? Math.max(0, Math.floor((Date.now() - Date.parse(state.startedAt)) / 1000)) : 0,
    limitRam: server.ram * 1024,
    limitCpu: server.cpu,
    limitDisk: server.disk,
  };
}));
