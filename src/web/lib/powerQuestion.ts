const APPS = ["nodejs", "node", "python", "python3"];

/** What to ask before a server is stopped or restarted. `online` is undefined while the number of players is not known. */
export function powerQuestion(server: { name: string; type?: string }, action: "stop" | "restart", online: number | undefined) {
  const word = action === "stop" ? "Stop" : "Restart";
  const isApp = APPS.includes((server.type ?? "").toLowerCase());
  const players = isApp ? ""
    : online === undefined ? "Anyone who is playing will be disconnected. "
    : online === 0 ? "Nobody is playing right now. "
    : `${online} ${online === 1 ? "player is" : "players are"} online and will be disconnected. `;
  const afterwards = `The ${isApp ? "app" : "server"} ${action === "stop" ? "stays off until someone starts it again" : "comes back by itself"}.`;
  return { title: `${word} ${server.name}?`, body: players + afterwards, confirmLabel: word };
}
