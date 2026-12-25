// One schedule that cannot be saved does not hold up the others.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import fsExtra from "fs-extra";
import { bob, loadPanelModule, localServer, owner, readJson, write } from "../helpers/panel.ts";

const { runDueSchedules } = await loadPanelModule("src/server/game/scheduler.ts");
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

test("a backup that is due is still made after another schedule could not be saved", async (t) => {
  write("users.json", [owner, bob]);
  write("servers.json", [localServer("s")]);
  write("servers/s/world.txt", "a world");
  const plan = { serverId: "s", type: "backup", enabled: true, intervalMinutes: 60, retentionCount: 5, warningMessage: "", command: "", lastStatus: "idle", lastError: null, createdAt: ago(0), updatedAt: ago(0) };
  write("schedules.json", [{ ...plan, id: "hourly", name: "hourly", nextRunAt: ago(1000) }, { ...plan, id: "late", name: "late", nextRunAt: ago(10 * 86_400_000) }]);

  const full = async () => { throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }); };
  const disk = ["writeJson", "writeFile"].map((name) => t.mock.method(fsExtra, name as any, full));
  await runDueSchedules().catch(() => {});
  for (const { mock } of disk) mock.restore();

  await runDueSchedules();
  assert.equal(readJson("schedules.json")[0].lastStatus, "success");
  assert.equal(fs.readdirSync(".data/backups/s").length, 1);
});
