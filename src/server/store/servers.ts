import { Refused } from "../panel/refused.js";
import { readJSON, updateJSON } from "./db.js";

/** A server as it is saved in the list of servers. */
export interface SavedServer {
  id: string;
  name: string;
  /** The software, such as PAPER. */
  type: string;
  version: string;
  port: number;
  /** Who it belongs to. */
  owner: string;
  runtimeType: "docker" | "local";
  containerId: string | null;
  status: string;
  startedAt?: string | null;
  [more: string]: any;
}

const FILE = "servers.json";

export const allServers = async (): Promise<SavedServer[]> => {
  const saved = await readJSON(FILE);
  return Array.isArray(saved) ? saved : [];
};

export const findServer = async (id: string): Promise<SavedServer | undefined> => (await allServers()).find((server) => server.id === id);

/** The server that a request is about. */
export async function theServer(id: string): Promise<SavedServer> {
  const server = await findServer(id);
  if (!server) throw new Refused(404, "Server not found");
  return server;
}

/** Changes the list, one change after the other. When it cannot be read, nothing is saved: a new one would lose every server. */
export const changeServers = (change: (servers: SavedServer[]) => SavedServer[]): Promise<SavedServer[]> =>
  updateJSON<SavedServer[]>(FILE, (servers) => {
    if (servers !== null && !Array.isArray(servers)) throw new Error("The list of servers can not be read.");
    return change(servers ?? []); // null: there never was one
  });

/** Changes what is saved about one server and nothing else, so that nothing saved in the meantime is lost. False when that server is gone. */
export async function saveServer(id: string, change: object): Promise<boolean> {
  let found = false;
  await changeServers((servers) => servers.map((server) => {
    if (server.id !== id) return server;
    found = true;
    return { ...server, ...change };
  }));
  return found;
}

export const removeServer = (id: string) => changeServers((servers) => servers.filter((server) => server.id !== id));
