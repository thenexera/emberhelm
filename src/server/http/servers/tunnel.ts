import { Router } from "express";
import { playitStatus, prepareTunnel, resetPlayit, secretKeyFrom, startPlayit, stopPlayit } from "../../game/playit.js";
import { Refused } from "../../panel/refused.js";
import { readJSON } from "../../store/db.js";
import { saveServer } from "../../store/servers.js";
import { type ServerAsk, onServer } from "../ask.js";

export const tunnel = Router();

async function needTunnels(): Promise<void> {
  if ((await readJSON("settings.json"))?.enablePlayit) return;
  throw new Refused(403, "Tunnels are turned off on this panel. An administrator can turn them on in the settings.");
}

const place = ({ server }: ServerAsk) => ({ serverPort: server.port, serverName: server.name });

tunnel.get("/:id/playit", onServer("settings", async (ask) =>
  ({ ...await playitStatus(ask.id, ask.server.playitSecretKey), ...place(ask) })));

tunnel.post("/:id/playit/start", onServer("settings", async (ask) => {
  await needTunnels();
  const { req: { body }, server, id } = ask;
  if (body.secretKey !== undefined) {
    server.playitSecretKey = secretKeyFrom(body.secretKey);
    await saveServer(id, { playitSecretKey: server.playitSecretKey });
  }
  return { success: true, ...await startPlayit(id, server.playitSecretKey), ...place(ask) };
}));

tunnel.post("/:id/playit/stop", onServer("settings", ({ id }) => stopPlayit(id)));

tunnel.post("/:id/playit/reset", onServer("settings", async ({ id }) => {
  await saveServer(id, { playitSecretKey: undefined });
  await resetPlayit(id);
}));

tunnel.post("/:id/playit/prepare", onServer("settings", async ({ req: { body }, server, id }) => {
  await needTunnels();
  await prepareTunnel(id, server.playitSecretKey ?? "", { ...body, name: body.name || server.name });
}));
