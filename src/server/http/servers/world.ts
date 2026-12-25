import { randomUUID } from "crypto";
import { Router } from "express";
import fs from "fs-extra";
import path from "path";
import { TEMP } from "../../files/folders.js";
import { isServerRunning } from "../../game/runtime.js";
import { deleteDimension, worldDetails } from "../../game/world.js";
import { importWorld, packWorld } from "../../game/worldArchive.js";
import { Refused } from "../../panel/refused.js";
import { type ServerAsk, alone, note, onServer, sendDownload } from "../ask.js";
import { placeIn } from "./files.js";

export const world = Router();

async function needStopped({ server }: ServerAsk): Promise<void> {
  if (server.containerId && await isServerRunning(server)) throw new Refused(400, "Stop the server before you change its world.");
}

world.get("/:id/world/info", onServer("files", ({ folder }) => worldDetails(folder)));

world.post("/:id/world/reset", onServer("files", alone(async (ask) => {
  const names: Record<string, ["world" | "nether" | "end", string]> = { overworld: ["world", "The world"], nether: ["nether", "The Nether"], end: ["end", "The End"] };
  const [dimension, name] = names[ask.req.body.dimension] ?? [];
  if (!dimension) throw new Refused(400, "There is no such part of a world.");
  await needStopped(ask);
  await deleteDimension(ask.folder, dimension);
  await note(ask, "world_reset", `${name} was deleted. The game makes a new one.`, { severity: "warning" });
})));

/** Takes the world out of an archive that lies in the server's folder. */
world.post("/:id/world/import", onServer("files", alone(async (ask) => {
  const { req: { body }, id, folder } = ask;
  const archive = placeIn(folder, body.zipPath);
  if (!body.zipPath || !(await fs.stat(archive).catch(() => null))?.isFile()) throw new Refused(400, "This file is no longer there. Upload it again.");
  await needStopped(ask);
  await importWorld(id, folder, archive, String(body.targetFolderName || "world").trim());
  await note(ask, "world_imported", "The server has a new world from an upload.", { severity: "warning" });
})));

world.get("/:id/world/export", onServer("files", async ({ res, server, folder }) => {
  const zip = path.join(TEMP, `world-${randomUUID()}.zip`);
  try {
    const name = await packWorld(server, folder, zip);
    await sendDownload(res, zip, `${name}.zip`);
  } finally {
    await fs.remove(zip).catch(() => {});
  }
}));
