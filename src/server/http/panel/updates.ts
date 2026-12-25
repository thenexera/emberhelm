import { Router } from "express";
import { isAdmin } from "../../../shared/serverRights.js";
import { panelEvents } from "../../panel/events.js";
import { isUpdating, lastUpdate, startUpdate } from "../../panel/selfUpdate.js";
import { VERSION } from "../../panel/version.js";
import { answer, forAdmin } from "../ask.js";

export const updates = Router();

updates.post("/update", forAdmin(async () => {
  await startUpdate();
  panelEvents.emit("system_update_started");
}));

/** Everybody may know that an update runs, and whether the panel is a new version now. What went wrong is for administrators. */
updates.get("/update-status", answer(async ({ user }) => {
  const running = await isUpdating(); // first: once this is false, the outcome is the final one
  const last = await lastUpdate();
  return { version: VERSION, running, last: last && (isAdmin(user) ? last : { at: last.at, result: last.result }) };
}));
