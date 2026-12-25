// The resource pack that a server offers to everybody who joins. It is a line in its settings: the game fetches the pack itself.
import path from "path";
import { parseProperties, serializeProperties } from "../../../shared/serverProperties.js";
import { readTextWithin, writeWithin } from "../../files/serverFolder.js";
import { type Wish, findFile } from "./catalogue.js";
import { gameVersionOf } from "./gameVersion.js";

const settingsOf = (folder: string) => path.join(folder, "server.properties");

async function change(folder: string, settings: Record<string, string>): Promise<void> {
  await writeWithin(folder, settingsOf(folder), serializeProperties(await readTextWithin(folder, settingsOf(folder)) ?? "", settings));
}

export async function offeredPack(folder: string) {
  const settings = parseProperties(await readTextWithin(folder, settingsOf(folder)) ?? "");
  return { url: settings["resource-pack"] ?? "", required: settings["require-resource-pack"] === "true" };
}

export async function offerPack(server: any, folder: string, wish: Wish): Promise<{ filename: string }> {
  const { file } = await findFile(wish, server.type, await gameVersionOf(server, folder), "resourcepack");
  await change(folder, { "resource-pack": file.url, "resource-pack-sha1": file.sha1 ?? "" });
  return { filename: file.filename };
}

export const offerNoPack = (folder: string) => change(folder, { "resource-pack": "", "resource-pack-sha1": "", "require-resource-pack": "false" });
