// When a schedule runs, in words. The server plans every run from the first one on, so the time of day stays the same.
import { onDay, timeOf } from "./when.ts";

/** Minutes. From here on people choose the time of day; what is shorter is counted from now. */
export const A_DAY = 1440;

/** "every hour", "every 90 minutes", "every 2 days". Whole days can come with the time of any of the runs: "every day at 4:00 AM". */
export function howOften(minutes: number, aRun?: string | Date | null): string {
  const [count, unit] = minutes % A_DAY === 0 ? [minutes / A_DAY, "day"] : minutes % 60 === 0 ? [minutes / 60, "hour"] : [minutes, "minute"];
  const every = count === 1 ? `every ${unit}` : `every ${count} ${unit}s`;
  return aRun && unit === "day" ? `${every} at ${timeOf(aRun)}` : every;
}

/** When a schedule made now first runs: the next moment with this time of day ("04:00"), or for shorter ones an interval from now. */
export function firstRun(minutes: number, time: string, now = new Date()): Date {
  if (minutes < A_DAY) return new Date(now.getTime() + minutes * 60_000);
  const [hour, minute] = time.split(":").map(Number);
  const first = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hour, minute);
  if (first <= now) first.setDate(first.getDate() + 1);
  return first;
}

/** "First run tomorrow at 4:00 AM, then every day at that time." */
export const whenItRuns = (minutes: number, time: string, now = new Date()): string =>
  `First run ${onDay(firstRun(minutes, time, now), now)}, then ${howOften(minutes)}${minutes % A_DAY === 0 ? " at that time" : ""}.`;

/** "3 schedules, next run today at 9:30 PM." */
export function scheduleSummary(schedules: { enabled: boolean; nextRunAt: string | null }[], now = new Date()): string {
  if (schedules.length === 0) return "None yet.";
  const count = schedules.length === 1 ? "1 schedule" : `${schedules.length} schedules`;
  const next = schedules.flatMap((s) => (s.enabled && s.nextRunAt ? [Date.parse(s.nextRunAt)] : []));
  if (next.length > 0) return `${count}, next run ${onDay(Math.min(...next), now)}.`;
  return `${count}, ${schedules.length === 1 ? "" : "all "}switched off.`;
}
