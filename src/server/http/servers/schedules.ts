import { Router } from "express";
import { hasServerAccess, scheduleNeeds } from "../../../shared/serverRights.js";
import {
  createServerSchedule, deleteServerSchedule, firstRunProblem, listServerSchedules, runScheduleNow, theSchedule, updateServerSchedule,
} from "../../game/scheduler.js";
import { Refused } from "../../panel/refused.js";
import { type ServerAsk, need, note, onServer } from "../ask.js";

export const schedules = Router();

/** The schedule that is asked for, when somebody may do what it does. */
async function schedule({ req, server, user, id }: ServerAsk) {
  const found = await theSchedule(id, req.params.scheduleId);
  need(server, user, scheduleNeeds(found.type));
  return found;
}

const checkFirstRun = (value: unknown) => {
  const problem = firstRunProblem(value);
  if (problem) throw new Refused(400, problem);
};

schedules.get("/:id/schedules", onServer(
  (server, user) => ["backup", "restart", "settings"].some((right) => hasServerAccess(server, user, right)),
  async ({ id }) => ({ schedules: await listServerSchedules(id) }),
));

schedules.post("/:id/schedules", onServer("", async (ask) => {
  const { req: { body }, res, server, user, id } = ask;
  need(server, user, scheduleNeeds(body.type));
  checkFirstRun(body.firstRunAt);
  const created = await createServerSchedule(id, body);
  await note(ask, "schedule_created", `The schedule "${created.name}" was made.`, { category: "schedule" });
  res.status(201);
  return { success: true, schedule: created };
}));

schedules.put("/:id/schedules/:scheduleId", onServer("", async (ask) => {
  const { req: { body }, server, user, id } = ask;
  const before = await schedule(ask);
  if (body.type) need(server, user, scheduleNeeds(body.type)); // making something else of a schedule ends what it did before
  checkFirstRun(body.firstRunAt);
  const changed = await updateServerSchedule(id, before.id, body);
  await note(ask, "schedule_changed", `The schedule "${before.name}" was changed.`, { category: "schedule" });
  return { success: true, schedule: changed };
}));

schedules.delete("/:id/schedules/:scheduleId", onServer("", async (ask) => {
  const { id, name } = await schedule(ask);
  await deleteServerSchedule(id);
  await note(ask, "schedule_deleted", `The schedule "${name}" was deleted.`, { category: "schedule" });
}));

schedules.post("/:id/schedules/:scheduleId/run", onServer("", async (ask) => {
  const ran = await runScheduleNow(await schedule(ask));
  return { success: ran.lastStatus !== "error", schedule: ran };
}));
