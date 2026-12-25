import { Router } from "express";
import * as power from "../../game/power.js";
import { getServerRuntimeStatus, sendServerRuntimeCommand } from "../../game/runtime.js";
import { readConsoleHistory } from "../../game/consoleFeed.js";
import { Refused } from "../../panel/refused.js";
import { alone, note, onServer } from "../ask.js";

export const switches = Router();

switches.post("/:id/start", onServer("start", alone(async (ask) => {
  const { startedAt, ranAlready } = await power.startServer(ask.server);
  if (ranAlready) return { success: true, startedAt, message: "Server is already running" };
  await note(ask, "server_start", `The server "${ask.server.name}" was started.`);
  return { success: true, startedAt };
})));

switches.post("/:id/stop", onServer("stop", alone(async (ask) => {
  await power.stopServer(ask.server);
  await note(ask, "server_stop", `The server "${ask.server.name}" was stopped.`);
})));

switches.post("/:id/restart", onServer("restart", alone(async (ask) => {
  const { startedAt } = await power.restartServer(ask.server);
  await note(ask, "server_restart", `The server "${ask.server.name}" was started again.`);
  return { success: true, startedAt };
})));

switches.post("/:id/kill", onServer("kill", async (ask) => {
  await power.killServer(ask.server);
  await note(ask, "server_stop", `The server "${ask.server.name}" was cut off.`, { severity: "warning" });
}));

switches.post("/:id/command", onServer("console", async ({ req, server }) => {
  if (typeof req.body.command !== "string") throw new Refused(400, "There is no command to send.");
  if (!(await getServerRuntimeStatus(server))?.State?.Running) {
    throw new Refused(409, "The server is not running, so it cannot hear commands. Start it first.");
  }
  await sendServerRuntimeCommand(server, req.body.command);
}));

switches.get("/:id/logs", onServer("console", async ({ server }) => ({ logs: await readConsoleHistory(server) })));
