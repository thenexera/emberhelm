/** When schedules run: planned from one fixed moment on, so that nothing drifts and nothing piles up. */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SANDBOX, bob, emptyData, loadPanelModule, localServer, owner, readJson, startPanel, write } from "../helpers/panel.ts";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const BACKUPS = path.join(SANDBOX, ".data/backups/one");

const panel = await startPanel();
const { runDueSchedules, runScheduleNow } = await loadPanelModule("src/server/game/scheduler.ts");

beforeEach(() => {
  emptyData();
  write("users.json", [owner, bob]);
  write("servers.json", [localServer("one"), localServer("held", { suspended: true })]);
  write("servers/one/index.js", "// a program");
});

const iso = (when: number) => new Date(when).toISOString();
const saved = (id = "s1") => readJson("schedules.json").find((s: any) => s.id === id);
const activity = () => { try { return readJson("audit.json"); } catch { return []; } };
const post = (body: object) => panel.request("POST", "/api/servers/one/schedules", { as: bob, body: { type: "backup", ...body } });
const put = (id: string, body: object) => panel.request("PUT", `/api/servers/one/schedules/${id}`, { as: bob, body });
const isAbout = (when: string, expected: number) =>
  assert.ok(Math.abs(Date.parse(when) - expected) < 5000, `${when} instead of ${iso(expected)}`);

/** A saved daily backup, as today's panel writes it. */
const schedule = (extra: object = {}) => ({
  id: "s1", serverId: "one", name: "Nightly", type: "backup", intervalMinutes: 1440, retentionCount: 5, warningMessage: "",
  command: "", enabled: true, lastRunAt: null, nextRunAt: iso(Date.now() + DAY), firstRunAt: iso(Date.now() + DAY),
  lastStatus: "idle", lastError: null, createdAt: iso(0), updatedAt: iso(0), ...extra,
});
/** One from before schedules had a first moment. */
const old = (extra: object = {}) => ({ ...schedule(extra), firstRunAt: undefined });

test("a new schedule first runs at the moment asked for, or else one interval from now", async () => {
  const at = iso(Date.now() + 3 * 60 * MINUTE);
  const asked = await post({ intervalMinutes: 1440, firstRunAt: at });
  assert.equal(asked.status, 201);
  assert.equal(asked.body.schedule.nextRunAt, at);

  const plain = await post({ intervalMinutes: 360 });
  isAbout(plain.body.schedule.nextRunAt, Date.now() + 360 * MINUTE);
});

test("a first moment that has just passed counts as the start of the plan", async () => {
  const at = Date.now() - 2 * MINUTE;
  const { body } = await post({ intervalMinutes: 60, firstRunAt: iso(at) });
  assert.equal(body.schedule.nextRunAt, iso(at + 60 * MINUTE));
});

test("a first moment that is no date, has no time zone, or is more than a year away is refused", async () => {
  await post({ intervalMinutes: 1440 });
  const [{ id }] = readJson("schedules.json");
  for (const firstRunAt of ["tomorrow", "", 5, "2026", "2026-12-26T04:00", "2026-99-26T04:00:00Z", iso(Date.now() + 400 * DAY), iso(0)]) {
    for (const answer of [await post({ firstRunAt }), await put(id, { firstRunAt })]) {
      assert.equal(answer.status, 400, JSON.stringify(firstRunAt));
      assert.match(answer.body.error, /first run/i);
    }
  }
  assert.equal(readJson("schedules.json").length, 1);
});

test("the plan stays when a schedule is renamed, or switched off and on again", async () => {
  const first = Date.now() - 10 * DAY + 60 * MINUTE;
  write("schedules.json", [schedule({ firstRunAt: iso(first), nextRunAt: iso(first + 10 * DAY) })]);
  await put("s1", { name: "Every night", intervalMinutes: 1440 });
  assert.equal(saved().nextRunAt, iso(first + 10 * DAY));

  await put("s1", { enabled: false });
  assert.equal(saved().nextRunAt, null);
  await put("s1", { enabled: true });
  assert.equal(saved().nextRunAt, iso(first + 10 * DAY), "it moved away from its time of day");
});

test("another interval starts a new plan, at the moment asked for if there is one", async () => {
  write("schedules.json", [schedule()]);
  await put("s1", { intervalMinutes: 60 });
  isAbout(saved().nextRunAt, Date.now() + 60 * MINUTE);

  const at = iso(Date.now() + 5 * 60 * MINUTE);
  await put("s1", { intervalMinutes: 2880, firstRunAt: at });
  assert.equal(saved().nextRunAt, at);
});

test("the next run is counted from the planned moment and not from the end of the last run", async () => {
  const planned = Date.now() - 20_000;
  write("schedules.json", [schedule({ firstRunAt: iso(planned - 3 * DAY), nextRunAt: iso(planned) }), old({ id: "s2", nextRunAt: iso(planned) })]);
  await runDueSchedules();
  for (const id of ["s1", "s2"]) {
    assert.equal(saved(id).lastStatus, "success", saved(id).lastError);
    assert.equal(saved(id).nextRunAt, iso(planned + DAY));
  }
  assert.equal(fs.readdirSync(BACKUPS).length, 2);
});

test("runs that were missed while the panel was off are left out, and the plan goes on", async () => {
  const planned = Date.now() - 3 * DAY - 2 * 60 * MINUTE;
  write("schedules.json", [schedule({ firstRunAt: iso(planned), nextRunAt: iso(planned) }), old({ id: "s2", nextRunAt: iso(planned) })]);
  await runDueSchedules();
  for (const id of ["s1", "s2"]) {
    assert.equal(saved(id).nextRunAt, iso(planned + 4 * DAY));
    assert.equal(saved(id).lastRunAt, null);
    assert.match(saved(id).lastError, /panel was off/, "the list says why nothing happened");
    assert.notEqual(saved(id).lastStatus, "error");
  }
  assert.equal(fs.existsSync(BACKUPS), false);
});

test("a run by hand does not move the plan", async () => {
  const next = iso(Date.now() + 5 * 60 * MINUTE);
  write("schedules.json", [schedule({ firstRunAt: next, nextRunAt: next }), old({ id: "s2", nextRunAt: next })]);
  for (const id of ["s1", "s2"]) {
    assert.equal((await runScheduleNow(saved(id))).lastStatus, "success");
    assert.equal(saved(id).nextRunAt, next);
  }
});

test("a schedule keeps the newest of its own backups, by the date in their names", async () => {
  const theirs = (id: string, day: number) => `auto-backup-${id}-2026-12-0${day}T04-00-00-000Z.zip`;
  const nightly = "aaaaaaaa-0000-4000-8000-000000000000", hourly = "bbbbbbbb-0000-4000-8000-000000000000";
  const others = [
    theirs("bbbbbbbb", 1), "backup-2026-12-01T04-00-00-000Z.zip", "pre-version-1.21.4-1764561600000.zip",
    "auto-backup-of-my-own.zip", "auto-backup-2026-12-04T04-00-00-000Z.zip", "auto-backup-2026-12-01T04-00-00-000Z.zip.part",
  ];
  const own = [theirs("aaaaaaaa", 1), theirs("aaaaaaaa", 2), theirs("aaaaaaaa", 3)];
  [...own, ...others].forEach((name, i) => {
    write(`backups/one/${name}`, "zip");
    const copied = new Date(Date.now() - i * MINUTE); // moving the panel left the oldest with the newest date
    fs.utimesSync(path.join(BACKUPS, name), copied, copied);
  });
  write("schedules.json", [schedule({ id: nightly, retentionCount: 3 }), schedule({ id: hourly })]);

  assert.equal((await runScheduleNow(saved(nightly))).lastStatus, "success");
  const left = fs.readdirSync(BACKUPS);
  const made = left.filter((name) => /^auto-backup-aaaaaaaa-.*Z\.zip$/.test(name) && !own.includes(name));
  assert.equal(made.length, 1, left.join(" "));
  assert.deepEqual(left.filter((name) => !made.includes(name)).sort(), [...others, own[1], own[2]].sort());
});

test("a restart is refused while the server is suspended", async () => {
  write("schedules.json", [schedule({ serverId: "held", type: "restart" })]);
  const byHand = await runScheduleNow(saved("s1"));
  assert.equal(byHand.lastStatus, "error");
  assert.match(byHand.lastError, /suspended/);
  assert.equal(readJson("servers.json").find((s: any) => s.id === "held").status, "offline");
});

test("what a stopped server can not do is a note on the timer, and an error only by hand", async () => {
  const due = { nextRunAt: iso(Date.now() - 1000), firstRunAt: iso(Date.now() - 1000), intervalMinutes: 5 };
  write("schedules.json", [
    schedule({ id: "say", type: "command", command: "say hello", ...due }),
    schedule({ id: "again", type: "restart", ...due }),
    schedule({ id: "held", type: "restart", serverId: "held", ...due }),
  ]);
  await runDueSchedules();
  for (const id of ["say", "again", "held"]) {
    assert.notEqual(saved(id).lastStatus, "error", saved(id).lastError);
    assert.match(saved(id).lastError, /not running/);
  }
  assert.deepEqual(activity(), [], "a run that did nothing is no news");

  const byHand = await runScheduleNow(saved("say"));
  assert.equal(byHand.lastStatus, "error");
  assert.match(byHand.lastError, /not running/);
});

test("due at the same moment, a server's backup is finished before its restart", async () => {
  const due = { nextRunAt: iso(Date.now() - 1000), firstRunAt: iso(Date.now() - 1000) };
  write("schedules.json", [schedule({ id: "again", type: "restart", ...due }), schedule({ id: "copy", ...due })]);
  await runDueSchedules();
  assert.ok(saved("copy").updatedAt <= saved("again").lastRunAt, `${saved("copy").updatedAt} after ${saved("again").lastRunAt}`);
});

test("making and changing a schedule is written down", async () => {
  const { body } = await post({ name: "Nightly" });
  await put(body.schedule.id, { enabled: false });
  assert.deepEqual(activity().map((e: any) => [e.action, e.actorName]), [["schedule_changed", "bob"], ["schedule_created", "bob"]]);
  assert.match(activity()[0].details, /Nightly/);
});
