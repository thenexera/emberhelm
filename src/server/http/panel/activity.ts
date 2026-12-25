// The list of what everybody has done on the panel.
import { Router } from "express";
import { clearAuditEvents, listAuditEvents } from "../../panel/audit.js";
import { forAdmin, note } from "../ask.js";

export const activity = Router();

activity.get("/", forAdmin(async ({ req: { query } }) =>
  ({ events: await listAuditEvents(Number(query.limit) || 150, String(query.category || "all")) })));

activity.delete("/", forAdmin(async (ask) => {
  await clearAuditEvents();
  await note(ask, "audit_cleared", "The list of activity was cleared.", { category: "system", severity: "warning" });
}));
