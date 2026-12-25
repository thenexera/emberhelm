import { type SavedServer, allServers, changeServers } from "./servers.js";

const wasBeingMade = (server: SavedServer) => server.status === "installing";

/**
 * A server that was being made when the panel went down would say "Installing" for ever, and its page offers no way
 * to start it. Whatever is missing is made when it starts, so it counts as stopped.
 */
export async function releaseInterruptedServers(): Promise<void> {
  if (!(await allServers()).some(wasBeingMade)) return;
  await changeServers((servers) => servers.map((server) => (wasBeingMade(server) ? { ...server, status: "offline" } : server)));
}
