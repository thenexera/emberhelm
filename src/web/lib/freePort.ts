/** Minecraft's own port. A server's remote console is set up ten ports further on. */
const USUAL = 25565;
const CONSOLE = 10;

/** A port to suggest for a new server: Minecraft's own, or the next one that no other server needs. */
export function nextFreePort(servers: { port?: number }[]): number {
  const taken = new Set(servers.map((server) => Number(server.port)));
  let port = USUAL;
  while (taken.has(port) || taken.has(port - CONSOLE) || taken.has(port + CONSOLE)) port++;
  return port;
}
