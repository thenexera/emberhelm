import test from "node:test";
import assert from "node:assert/strict";
import { firstRun, howOften, scheduleSummary, whenItRuns } from "../../src/web/lib/schedules.ts";
import { dayAndTime, onDay } from "../../src/web/lib/when.ts";

const now = new Date(2026, 11, 25, 15, 30);
const at = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);

test("a time between runs is told in the largest unit that fits", () => {
  assert.equal(howOften(5), "every 5 minutes");
  assert.equal(howOften(60), "every hour");
  assert.equal(howOften(90), "every 90 minutes");
  assert.equal(howOften(720), "every 12 hours");
  assert.equal(howOften(1440), "every day");
  assert.equal(howOften(2880), "every 2 days");
});

test("a time between runs of whole days comes with the time of day", () => {
  assert.match(howOften(1440, at(26, 4)), /^every day at \D*4.00/);
  assert.match(howOften(2880, at(26, 4).toISOString()), /^every 2 days at \D*4.00/);
  assert.equal(howOften(2160, at(26, 4)), "every 36 hours", "here the time differs from run to run");
  assert.equal(howOften(60, at(26, 4)), "every hour");
});

test("from a day on, the first run is the next moment with the time that was chosen", () => {
  assert.deepEqual(firstRun(1440, "04:00", now), at(26, 4));
  assert.deepEqual(firstRun(1440, "15:31", now), at(25, 15, 31));
  assert.deepEqual(firstRun(1440, "15:30", now), at(26, 15, 30), "this minute has begun already");
  assert.deepEqual(firstRun(2160, "23:59", now), at(25, 23, 59));
  assert.deepEqual(firstRun(360, "04:00", now), at(25, 21, 30), "shorter ones are counted from now");
  assert.deepEqual(firstRun(1440, "04:00", new Date(2026, 11, 31, 5)), new Date(2027, 0, 1, 4));
});

test("a new schedule says when it runs", () => {
  assert.match(whenItRuns(1440, "04:00", now), /^First run tomorrow at \D*4.00.*, then every day at that time\.$/);
  assert.match(whenItRuns(2880, "23:00", now), /^First run today at .*, then every 2 days at that time\.$/);
  assert.match(whenItRuns(2160, "04:00", now), /^First run tomorrow at \D*4.00.*, then every 36 hours\.$/);
  assert.match(whenItRuns(360, "04:00", now), /^First run today at \D*9.30.*, then every 6 hours\.$/);
});

test("tomorrow is named, and a day keeps its capital inside a sentence", () => {
  assert.match(dayAndTime(at(26, 0, 5), now), /^Tomorrow at /);
  assert.match(onDay(at(26, 0, 5), now), /^tomorrow at /);
  assert.match(onDay(at(25, 1), now), /^today at /);
  assert.match(onDay(at(27, 1), now), /^Sunday, /);
});

test("the settings page counts the schedules and names the next run", () => {
  const on = (when: Date) => ({ enabled: true, nextRunAt: when.toISOString() });
  const off = { enabled: false, nextRunAt: null };
  assert.equal(scheduleSummary([], now), "None yet.");
  assert.match(scheduleSummary([on(at(26, 4))], now), /^1 schedule, next run tomorrow at /);
  assert.match(scheduleSummary([on(at(27, 4)), off, on(at(25, 21, 30))], now), /^3 schedules, next run today at \D*9.30/);
  assert.equal(scheduleSummary([off], now), "1 schedule, switched off.");
  assert.equal(scheduleSummary([off, off], now), "2 schedules, all switched off.");
});
