// The panel's own tunnel at playit.gg. It can carry several servers at once.
import { Router } from "express";
import { PRODUCT_NAME } from "../../../shared/brand.js";
import { PANEL_AGENT, installPlayit, playitStatus, prepareTunnel, resetPlayit, secretKeyFrom, startPlayit, stopPlayit } from "../../game/playit.js";
import { panelEvents } from "../../panel/events.js";
import { readJSON, updateJSON } from "../../store/db.js";
import { allServers } from "../../store/servers.js";
import { forAdmin } from "../ask.js";

export const panelTunnel = Router();

const secretKey = async (): Promise<string | undefined> => (await readJSON("settings.json"))?.playitSecretKey;

panelTunnel.get("/", forAdmin(async () => ({
  ...await playitStatus(PANEL_AGENT, await secretKey()),
  servers: (await allServers()).map(({ id, name, port }) => ({ id, name, port })),
})));

panelTunnel.post("/install", forAdmin(() => installPlayit()));

panelTunnel.post("/start", forAdmin(async ({ req }) => {
  const typed = req.body.secretKey === undefined ? {} : { playitSecretKey: secretKeyFrom(req.body.secretKey) };
  await updateJSON("settings.json", (now: any) => ({ ...now, ...typed, enablePlayit: true }));
  panelEvents.emit("settings_updated");
  return { success: true, ...await startPlayit(PANEL_AGENT, await secretKey()) };
}));

panelTunnel.post("/stop", forAdmin(() => stopPlayit(PANEL_AGENT)));

panelTunnel.post("/reset", forAdmin(async () => {
  await updateJSON("settings.json", ({ playitSecretKey, ...rest }: any = {}) => rest);
  await resetPlayit(PANEL_AGENT);
}));

panelTunnel.post("/prepare", forAdmin(async ({ req: { body } }) =>
  prepareTunnel(PANEL_AGENT, await secretKey() ?? "", { tunnelType: "minecraft-java", ...body, name: body.name || `${PRODUCT_NAME} tunnel` })));
