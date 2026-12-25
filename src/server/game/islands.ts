import { withIslands } from "../../shared/islands.js";
import { allServers, changeServers } from "../store/servers.js";

/** Gives servers without an island, such as those of a restored list, one of their own for good. Runs once when the panel starts. */
export async function saveMissingIslands(): Promise<void> {
  const servers = await allServers();
  if (withIslands(servers).some((server, i) => server.island !== servers[i].island)) await changeServers(withIslands);
}
