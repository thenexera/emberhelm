import test from "node:test";
import assert from "node:assert/strict";
import { backupReason, backupTime } from "../../src/shared/backups.ts";
import { dayAndTime, fromNow } from "../../src/web/lib/when.ts";

test("a backup says why it was made", () => {
  assert.equal(backupReason("backup-2026-12-24T19-47-50-946Z.zip"), "Made by hand");
  assert.equal(backupReason("auto-backup-2026-12-24T19-47-50-946Z.zip"), "Made by a schedule");
  assert.equal(backupReason("pre-version-1.21.4-1766600000000.zip"), "Made before the software was changed from 1.21.4");
  assert.equal(backupReason("pre-version-old-1766600000000.zip"), "Made before the software was changed");
  assert.equal(backupReason("pre_world_import_2026-12-24T19-47-50-946Z.zip"), "Made before a world was imported");
  assert.equal(backupReason("my own copy.zip"), "", "a file somebody put there says nothing about itself");
});

test("a backup keeps its own date when the panel is moved to another machine", () => {
  const copied = "2026-12-25T21:38:00.000Z";
  const at = (filename: string) => backupTime({ filename, createdAt: copied });
  assert.equal(at("backup-2026-12-24T19-47-50-946Z.zip"), "2026-12-24T19:47:50.946Z");
  assert.equal(at("auto-backup-2026-12-24T19-47-50-946Z.zip"), "2026-12-24T19:47:50.946Z");
  assert.equal(at("pre_world_import_2026-12-24T19-47-50-946Z.zip"), "2026-12-24T19:47:50.946Z");
  assert.equal(at("pre-version-1.21.4-1766600000000.zip"), "2025-12-24T18:13:20.000Z");
  assert.equal(at("my own copy.zip"), copied, "without a date in its name a file goes by the time on the disk");
  assert.equal(at("backup-2026-99-99T99-99-99-999Z.zip"), copied, "this is no date");
});

test("time is told from now, in one unit", () => {
  const now = Date.UTC(2026, 11, 25, 12);
  const minutes = (n: number) => now + n * 60_000;
  assert.equal(fromNow(minutes(0), now), "just now");
  assert.equal(fromNow(minutes(-1), now), "1 minute ago");
  assert.equal(fromNow(minutes(-59), now), "59 minutes ago");
  assert.equal(fromNow(minutes(-230), now), "3 hours ago");
  assert.equal(fromNow(minutes(-60 * 24 * 6), now), "6 days ago");
  assert.equal(fromNow(minutes(-60 * 24 * 40), now), "1 month ago");
  assert.equal(fromNow(minutes(90), now), "in 1 hour");
  assert.equal(fromNow(minutes(0.5), now), "in less than a minute");
});

test("a day close by is named, and a far one keeps its year", () => {
  const now = new Date(2026, 11, 25, 9);
  assert.match(dayAndTime(new Date(2026, 11, 25, 1, 17), now), /^Today at .*1.17/);
  assert.match(dayAndTime(new Date(2026, 11, 24, 23, 59), now), /^Yesterday at /);
  assert.match(dayAndTime(new Date(2026, 11, 21, 16, 5), now), /21.* at /);
  assert.doesNotMatch(dayAndTime(new Date(2026, 11, 21, 16, 5), now), /2026/);
  assert.match(dayAndTime(new Date(2025, 11, 21, 16, 5), now), /2025.* at /);
});
