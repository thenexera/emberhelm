// What a server does by itself at planned times: a backup, a restart, or a command.
import fs from "fs-extra";
import path from "path";
import crypto from "crypto";
import { PRODUCT_NAME } from "../../shared/brand.js";
import { backupTime } from "../../shared/backups.js";
import { makeBackup } from "../files/backups.js";
import { backupsOf } from "../files/folders.js";
import { recordAuditEvent } from "../panel/audit.js";
import { Refused } from "../panel/refused.js";
import { readJSON, updateJSON } from "../store/db.js";
import { findServer, theServer } from "../store/servers.js";
import { restartServer } from "./power.js";
import { getServerRuntimeStatus, sendServerRuntimeCommand } from "./runtime.js";
import { holding } from "./serverLock.js";

type ScheduleTaskType = "backup" | "restart" | "command";

interface ServerSchedule {
  id: string;
  serverId: string;
  name: string;
  type: ScheduleTaskType;
  intervalMinutes: number;
  retentionCount: number;
  warningMessage: string;
  command: string;
  enabled: boolean;
  /** The moment the plan starts from. One that is made switched off has none yet. */
  firstRunAt?: string;
  lastRunAt: string | null;
  nextRunAt: string | null;
  lastStatus: "idle" | "running" | "success" | "error";
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}

const SCHEDULES_FILE = "schedules.json";
const MINUTE_MS = 60_000;
/** How long after its planned moment a run is still made. Later than that the panel was off, and the run is left out. */
const LATE_MS = 5 * MINUTE_MS;
/** Schedules that are running, or waiting for another one of the same server to finish. */
const activeScheduleRuns = new Set<string>();

/** The first planned moment still to come. Each run is a whole number of intervals after the first one, so nothing drifts. */
function nextPlanned(firstRunAt: string | null | undefined, intervalMinutes: number): string {
  const now = Date.now();
  const first = Date.parse(firstRunAt ?? "") || now;
  const step = (intervalMinutes || 60) * MINUTE_MS;
  return new Date(first > now ? first : first + (Math.floor((now - first) / step) + 1) * step).toISOString();
}

const nextRunOf = (saved: ServerSchedule): string | null =>
  saved.enabled ? nextPlanned(saved.firstRunAt ?? saved.nextRunAt, saved.intervalMinutes) : null;

/** What is wrong with the first run somebody asks for, or nothing when a plan can start there. */
export function firstRunProblem(value: unknown): string {
  if (value === undefined || value === null) return "";
  const when = /^\d{4}-\d\d-\d\dT[\d:.]+(Z|[+-]\d\d:\d\d)$/.test(String(value)) ? Date.parse(String(value)) : NaN;
  return Math.abs(when - Date.now()) <= 366 * 24 * 60 * MINUTE_MS
    ? ""
    : "The first run must be a date and time like 2026-12-26T04:00:00Z, at most a year away.";
}

/** A whole number within these limits, or the other one when somebody sends none. */
const within = (value: unknown, least: number, most: number, otherwise: number) => {
  const number = Math.floor(Number(value ?? NaN));
  return Number.isFinite(number) ? Math.max(least, Math.min(most, number)) : otherwise;
};
const text = (value: unknown, most: number, otherwise: string) => (value === undefined ? otherwise : String(value).slice(0, most));

/** A schedule as it is saved, from what somebody sends about a new one or about one that is there. */
function scheduleFrom(serverId: string, sent: Partial<ServerSchedule>, before?: ServerSchedule): ServerSchedule {
  const type = (["backup", "restart", "command"] as const).find((known) => known === sent.type) ?? before?.type ?? "backup";
  const intervalMinutes = within(sent.intervalMinutes, 5, 43_200, before?.intervalMinutes ?? 360);
  const enabled = sent.enabled === undefined ? before?.enabled ?? true : Boolean(sent.enabled);

  // Another interval starts a new plan. Whatever else is changed, the plan stays.
  const plan = before?.intervalMinutes === intervalMinutes ? before.firstRunAt ?? before.nextRunAt : null;
  const firstRunAt = sent.firstRunAt ? new Date(sent.firstRunAt).toISOString() : plan ?? (enabled ? nextPlanned(null, intervalMinutes) : undefined);
  const next = before?.enabled && firstRunAt === plan ? before.nextRunAt : null;

  const now = new Date().toISOString();
  return {
    id: before?.id ?? crypto.randomUUID(),
    serverId, type, intervalMinutes, enabled, firstRunAt,
    name: text(sent.name, 80, "").trim() || before?.name || `Every ${intervalMinutes} minutes`,
    retentionCount: within(sent.retentionCount, 1, 50, before?.retentionCount ?? 5),
    warningMessage: text(sent.warningMessage, 240, before?.warningMessage ?? "The server restarts in 3 seconds."),
    command: text(sent.command, 500, before?.command ?? ""),
    nextRunAt: enabled ? next ?? nextPlanned(firstRunAt, intervalMinutes) : null,
    lastRunAt: before?.lastRunAt ?? null,
    lastStatus: before?.lastStatus ?? "idle",
    lastError: before?.lastError ?? null,
    createdAt: before?.createdAt ?? now,
    updatedAt: now,
  };
}

const inList = (saved: unknown): ServerSchedule[] => (Array.isArray(saved) ? saved : []);
const allSchedules = async () => inList(await readJSON(SCHEDULES_FILE));
const changeSchedules = (change: (list: ServerSchedule[]) => ServerSchedule[]) => updateJSON(SCHEDULES_FILE, (saved) => change(inList(saved)));

export const listServerSchedules = async (serverId: string) => (await allSchedules()).filter((schedule) => schedule.serverId === serverId);

/** One schedule of a server. */
export async function theSchedule(serverId: string, id: string): Promise<ServerSchedule> {
  const found = (await listServerSchedules(serverId)).find((schedule) => schedule.id === id);
  if (!found) throw new Refused(404, "This schedule does not exist any more.");
  return found;
}

export async function createServerSchedule(serverId: string, sent: Partial<ServerSchedule>): Promise<ServerSchedule> {
  const created = scheduleFrom(serverId, sent);
  await changeSchedules((list) => [...list, created]);
  return created;
}

/** What comes back is how it is saved now, or null when it has been deleted meanwhile. */
export const updateServerSchedule = (serverId: string, id: string, sent: Partial<ServerSchedule>) =>
  change(id, (saved) => scheduleFrom(serverId, sent, saved));

export const deleteServerSchedule = (id: string) => changeSchedules((list) => list.filter((schedule) => schedule.id !== id));

export const deleteAllSchedulesForServer = (serverId: string) => changeSchedules((list) => list.filter((schedule) => schedule.serverId !== serverId));

/** Changes a saved schedule. What comes back is how it is saved now, or null when it has been deleted. */
async function change(id: string, changes: (saved: ServerSchedule) => Partial<ServerSchedule>): Promise<ServerSchedule | null> {
  let result: ServerSchedule | null = null;
  await changeSchedules((list) => list.map((saved) =>
    saved.id === id ? (result = { ...saved, ...changes(saved), updatedAt: new Date().toISOString() }) : saved));
  return result;
}

/** Keeps the newest backups of one schedule. The date in their names decides: the one on the disk is new again after a move. */
async function pruneOldAutoBackups(folder: string, own: string, keep: number): Promise<void> {
  const made = (await fs.readdir(folder))
    .filter((name) => name.startsWith(own))
    .map((name) => ({ name, when: backupTime({ filename: name, createdAt: "" }) }))
    .filter(({ when }) => when)
    .sort((a, b) => b.when.localeCompare(a.when));
  for (const { name } of made.slice(keep)) await fs.remove(path.join(folder, name));
}

async function backup({ id, serverId, retentionCount }: ServerSchedule): Promise<void> {
  const own = `auto-backup-${id.slice(0, 8)}-`;
  await makeBackup(await theServer(serverId), `${own}${new Date().toISOString().replace(/[:.]/g, "-")}.zip`);
  await pruneOldAutoBackups(backupsOf(serverId), own, retentionCount);
}

/** Tells the players first, when there is something to tell them. Gives back a note when the server does not run and nobody waits for it. */
async function restart({ serverId, warningMessage }: ServerSchedule, isByHand: boolean): Promise<string | null> {
  const isRunning = Boolean((await getServerRuntimeStatus(await theServer(serverId)))?.State?.Running);
  if (!isRunning && !isByHand) return "The server was not running, so it was not restarted.";
  await holding(serverId, async () => {
    const warning = warningMessage.trim();
    if (isRunning && warning) {
      const command = /^say /i.test(warning) ? warning : `say [${PRODUCT_NAME}] ${warning}`;
      const isTold = await sendServerRuntimeCommand(await theServer(serverId), command).then(() => true, () => false);
      if (isTold) await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    await restartServer(await theServer(serverId));
  });
  return null;
}

/** Gives back a note when there was nobody to send the command to. By hand that is an error: somebody waits for it. */
async function sendCommand({ serverId, command }: ServerSchedule, isByHand: boolean): Promise<string | null> {
  if (!command.trim()) throw new Error("This schedule has no command to send.");
  const server = await theServer(serverId);
  if ((await getServerRuntimeStatus(server))?.State?.Running) {
    await sendServerRuntimeCommand(server, command.trim());
    return null;
  }
  const note = "The server was not running, so the command was not sent.";
  if (isByHand) throw new Error(note);
  return note;
}

/** Carries out a schedule. Its caller has put it into activeScheduleRuns; here it is taken out again. */
async function runSingleSchedule(schedule: ServerSchedule, isByHand: boolean): Promise<ServerSchedule> {
  try {
    const lastRunAt = new Date().toISOString();
    // The plan moves on before the work begins, so that a panel that is stopped in the middle of it does not begin again.
    const saved = await change(schedule.id, (now) => ({ lastStatus: "running", lastError: null, nextRunAt: nextRunOf(now) }));
    if (!saved) return schedule; // deleted while it waited for its turn

    const writeDown = async (action: string, details: string, severity: "info" | "warning") => recordAuditEvent({
      actorName: "Schedule", action, severity, details, category: schedule.type === "backup" ? "backup" : "schedule",
      targetId: schedule.serverId, targetName: (await findServer(schedule.serverId))?.name,
    });
    let note: string | null = null;
    let trouble: string | null = null;
    try {
      if (schedule.type === "command") note = await sendCommand(schedule, isByHand);
      else if (schedule.type === "restart") note = await restart(schedule, isByHand);
      else await backup(schedule);
      const done = { backup: `made a backup and keeps the newest ${schedule.retentionCount}`, restart: "restarted the server", command: "" }[schedule.type];
      if (!note && done) await writeDown(`schedule_${schedule.type}_complete`, `The schedule "${schedule.name}" ${done}.`, "info");
    } catch (error: any) {
      trouble = error.message || "This did not work.";
      console.error(`The schedule ${schedule.id} (${schedule.type}) failed:`, error);
      await writeDown(schedule.type === "backup" ? "schedule_backup_failed" : "schedule_task_failed", `The schedule "${schedule.name}" failed: ${trouble}`, "warning");
    }

    const outcome = { lastRunAt, lastStatus: trouble ? "error" as const : "success" as const, lastError: trouble || note };
    return (await change(schedule.id, (now) => ({ ...outcome, nextRunAt: nextRunOf(now) }))) ?? { ...saved, ...outcome };
  } finally {
    activeScheduleRuns.delete(schedule.id);
  }
}

export async function runScheduleNow(schedule: ServerSchedule): Promise<ServerSchedule> {
  if (activeScheduleRuns.has(schedule.id)) throw new Refused(409, "This schedule is already running.");
  activeScheduleRuns.add(schedule.id);
  return await runSingleSchedule(schedule, true);
}

/** Carries out what is due. The schedules of one server take turns, so that a backup is not made in the middle of a restart. */
export async function runDueSchedules(): Promise<void> {
  const due: ServerSchedule[] = [];
  for (const schedule of await allSchedules()) {
    if (!schedule.enabled || activeScheduleRuns.has(schedule.id)) continue;
    const late = Date.now() - (Date.parse(schedule.nextRunAt ?? "") || 0);
    if (late < 0) continue;
    if (late > LATE_MS) {
      await change(schedule.id, (saved) => ({
        nextRunAt: nextRunOf(saved),
        lastStatus: "idle",
        lastError: "The panel was off at the planned time, so this run was left out.",
      })).catch((err) => console.error(`The schedule ${schedule.id} could not be saved:`, err));
      continue;
    }
    activeScheduleRuns.add(schedule.id);
    due.push(schedule);
  }

  due.sort((a, b) => a.type.localeCompare(b.type)); // backup, command, restart
  await Promise.all([...new Set(due.map((schedule) => schedule.serverId))].map(async (serverId) => {
    for (const schedule of due) {
      if (schedule.serverId !== serverId) continue;
      await runSingleSchedule(schedule, false).catch((err) => console.error(`The schedule ${schedule.id} could not be saved:`, err));
    }
  }));
}

export function initScheduler(): void {
  setInterval(() => void runDueSchedules().catch((error) => console.error("The schedules could not be carried out:", error)), 30_000).unref();
}
