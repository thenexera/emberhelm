// How a server is doing: who plays on it, what its console says is wrong, and what takes up its room.
import { Router } from "express";
import path from "path";
import { isGame, isApp } from "../../../shared/software.js";
import { readTextWithin, writeWithin } from "../../files/serverFolder.js";
import { analyzeServerLogs, logsOfLastStart } from "../../game/diagnostics.js";
import { forgetNote, notesFor } from "../../game/notes.js";
import { pingMinecraftServer } from "../../game/ping.js";
import { deleteOldLogs, storageOf } from "../../game/storage.js";
import { clearSessionLocks, worldDirsOf } from "../../game/world.js";
import { Refused } from "../../panel/refused.js";
import type { SavedServer } from "../../store/servers.js";
import { need, onServer } from "../ask.js";

export const health = Router();

const ping = ({ type, port }: SavedServer) => (isApp(type) ? null : pingMinecraftServer(Number(port)));

health.get("/:id/online", onServer("console", async ({ server }) => ({ online: (await ping(server))?.onlinePlayers ?? null })));

/** Lists that the game keeps in its folder: operators, the whitelist and who is banned. */
health.get("/:id/players", onServer("console", async ({ folder }) => {
  const read = (name: string) => readTextWithin(folder, path.join(folder, name));
  const list = async (name: string): Promise<unknown[]> => {
    try {
      const entries = JSON.parse(await read(name) ?? "[]");
      return Array.isArray(entries) ? entries : [];
    } catch {
      return []; // the game is writing it at this moment, or somebody has edited it
    }
  };
  const [ops, whitelist, banned, bannedIps, settings] = await Promise.all([
    list("ops.json"), list("whitelist.json"), list("banned-players.json"), list("banned-ips.json"), read("server.properties"),
  ]);
  return { ops, whitelist, whitelistOn: /^white-list\s*=\s*true/m.test(settings ?? ""), banned, bannedIps };
}));

health.get("/:id/diagnostics", onServer("console", async ({ server, id }) => {
  const [logs, answer, storage] = await Promise.all([logsOfLastStart(server), ping(server), storageOf(id)]);
  return { issues: [...notesFor(server), ...analyzeServerLogs(logs, server)], ping: answer, storage };
}));

health.post("/:id/diagnostics/fix", onServer("console", async ({ req, server, user, folder }) => {
  const fix = String(req.body.fixAction);
  need(server, user, "files");
  if (fix.startsWith("note-")) await forgetNote(server, fix);
  else if (fix === "accept_eula" && isGame(server.type)) await writeWithin(folder, path.join(folder, "eula.txt"), "eula=true\n");
  else if (fix === "clear_session_lock") {
    await worldDirsOf(folder); // says why it cannot, when the settings name no world of this server
    await clearSessionLocks(folder);
  }
  else throw new Refused(400, "The panel cannot do this by itself.");
}));

health.post("/:id/logs/prune", onServer("files", async ({ folder }) => ({ success: true, ...await deleteOldLogs(folder) })));
