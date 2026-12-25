import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import { SANDBOX, exists, loadPanelModule, readJson, write } from "../helpers/panel.ts";

const { takeLead } = await loadPanelModule("src/server/panel/leader.ts");
const file = path.join(SANDBOX, ".data", ".bg_leader.json");
const someoneElse = process.ppid; // a program that surely runs, and is no panel
const lead = (from: object) => { write(".bg_leader.json", from); return takeLead(file, { port: 6767 }); };

test("a panel that runs already keeps the schedules and SFTP to itself", async () => {
  assert.equal(await lead({ pid: someoneElse, startedAt: Date.now() - 1000 }), false);
  assert.equal(readJson(".bg_leader.json").pid, someoneElse);
});

test("a panel that ended without a word leaves its place", async () => {
  assert.equal(await lead({ pid: 2 ** 22 + 5, startedAt: Date.now() - 1000 }), true);
  assert.equal(readJson(".bg_leader.json").pid, process.pid);
  write(".bg_leader.json", "half a fi");
  assert.equal(await takeLead(file), true);
});

test("after a power cut, another program that got the same number is not taken for the panel", async () => {
  const beforeBoot = Date.now() - os.uptime() * 1000 - 60_000;
  assert.equal(await lead({ pid: someoneElse, startedAt: beforeBoot }), true, "nobody would run the schedules and SFTP");
  assert.equal(readJson(".bg_leader.json").pid, process.pid);
  assert.equal(await lead({ pid: someoneElse }), true, "a file without a time is older than this rule");
});

test("of two that start at the same moment one takes it", async () => {
  write(".bg_leader.json", {});
  assert.deepEqual((await Promise.all([takeLead(file), takeLead(file)])).sort(), [false, true]);
  assert.equal(exists(".bg_leader.json"), true);
});
