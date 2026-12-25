import type { Server, Socket } from "socket.io";
import { panelEvents } from "../panel/events.js";
import { hasServerAccess } from "../../shared/serverRights.js";
import { allServers, findServer } from "../store/servers.js";
import { attachServerRuntimeSocket, getServerRuntimeLogs } from "./runtime.js";
import { NotLetIn, personOf } from "../accounts/people.js";

/** What a server has printed lately. */
export async function readConsoleHistory(server: any): Promise<string> {
  const log = (await getServerRuntimeLogs(server)).trim();
  return log && `${log}\n`;
}

const FORBIDDEN = "[System] Forbidden: You do not have permission to view this server console.\n";
const roomOf = (serverId: string) => `server_${serverId}`;
const personBehind = (socket: Socket) => personOf(String(socket.handshake.auth?.token ?? ""));

/**
 * Sends console lines to the people who have a server open.
 *
 * What was written before they came is sent once, as "log_history": the page also reads it from
 * GET /logs, so it has to be able to tell a repeat from new output. New output is "log".
 */
export function serveConsoles(io: Server) {
  io.use((socket, next) => {
    personBehind(socket).then(() => next(), () => next(new Error("Authentication error")));
  });

  for (const [event, name] of [["log", "log"], ["status", "status_change"], ["clear_logs", "clear_logs"]]) {
    panelEvents.on(event, (serverId: string, ...what: unknown[]) => void io.to(roomOf(serverId)).emit(name, ...what));
  }

  io.on("connection", (socket) => {
    socket.on("joinServer", async (serverId) => {
      try {
        const server = await findServer(serverId);
        if (!server || !hasServerAccess(server, await personBehind(socket), "console")) {
          socket.emit("log", FORBIDDEN);
          return;
        }

        socket.join(roomOf(serverId));
        const history = await readConsoleHistory(server);
        if (history) socket.emit("log_history", history);
        await attachServerRuntimeSocket(server);
      } catch (e) {
        if (e instanceof NotLetIn) return void socket.disconnect(true);
        console.error(`The console of ${serverId} could not be read:`, e);
      }
    });

    socket.on("leaveServer", (serverId) => {
      socket.leave(roomOf(serverId));
    });
  });

  closeToThoseWithoutRights(io);
}

/** A console that is open stays open for days, so it has to be closed when its reader may no longer read it. */
function closeToThoseWithoutRights(io: Server) {
  const check = async () => {
    const readers = [...io.sockets.sockets.values()].filter((s) => [...s.rooms].some((room) => room.startsWith(roomOf(""))));
    if (!readers.length) return;
    const servers = await allServers();
    for (const socket of readers) {
      try {
        const person = await personBehind(socket);
        for (const room of [...socket.rooms].filter((r) => r.startsWith(roomOf("")))) {
          const server = servers.find((s) => roomOf(s.id) === room);
          if (server && hasServerAccess(server, person, "console")) continue;
          socket.leave(room);
          if (server) socket.emit("log", FORBIDDEN);
        }
      } catch (err) {
        if (err instanceof NotLetIn) socket.disconnect(true);
        else console.error("Could not check who reads the consoles:", err);
      }
    }
  };
  const checkNow = () => void check().catch((err) => console.error("Could not check who reads the consoles:", err));

  panelEvents.on("saved", (file: string) => {
    if (["users.json", "servers.json", "api_keys.json"].includes(file)) checkNow();
  });
  // For what changes without being saved by this process: a session that has run out, the developer panel next door.
  setInterval(checkNow, 60_000).unref();
}
