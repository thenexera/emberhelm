import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT, SANDBOX, bob, exists, owner, posixShell, read, startPanel, write } from "../helpers/panel.ts";
import { endOfUpdate, updateFacts, type UpdateOutcome } from "../../src/shared/updateOutcome.ts";

/** The button that updates the panel. The script behind it has its own tests in scripts/update.test.ts. */
const skip = posixShell("bash") && fs.existsSync("/proc/self/cmdline") ? false : "needs bash and /proc";
const { version: VERSION } = JSON.parse(fs.readFileSync(path.join(PROJECT_ROOT, "package.json"), "utf8"));
const admin = { id: "admin-ann", username: "ann", role: "admin", passwordVersion: 0 };
const failed: UpdateOutcome = {
  at: "2026-12-25T04:50:00Z", result: "failed", from: "3.0.0 (1249d61)", to: "3.1.0 (e61526b)",
  reason: "The new version could not be built, so nothing was changed.", details: "error during build", aside: [],
};

/** Stands in for update.sh: at work until the file "go" appears. */
const SCRIPT = `#!/bin/bash
mkdir -p .data; echo $$ > .backup/update.lock; echo "started" >> starts; echo "$NON_INTERACTIVE" > .data/no-questions
until [ -e go ]; do sleep 0.05; done
cat outcome > .data/last_update.json; rm .backup/update.lock
`;
const inPanel = (file: string) => path.join(SANDBOX, file);
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const status = async (as: object) => (await panel.request("GET", "/api/system/update-status", { as })).body;
const press = (as: object = owner) => panel.request("POST", "/api/system/update", { as });
async function letItEnd() {
  fs.writeFileSync(inPanel("go"), "");
  for (let i = 0; i < 100 && (await status(owner)).running; i++) await wait(50);
}

const panel = await startPanel();
beforeEach(() => {
  write("users.json", [owner, admin, bob].map((u) => ({ ...u, password: "$2b$10$not-a-real-hash" })));
  for (const file of ["go", "starts", ".backup", ".data/last_update.json"]) fs.rmSync(inPanel(file), { recursive: true, force: true });
  fs.writeFileSync(inPanel("update.sh"), SCRIPT);
  fs.writeFileSync(inPanel("outcome"), JSON.stringify(failed));
});

test("the update does not descend from the panel, which PM2 stops with all its descendants", { skip }, async () => {
  assert.equal((await press()).status, 200);
  let id = read("../.backup/update.lock").trim();
  const line = [id];
  while (Number(id) > 1) line.push((id = /^PPid:\s*(\d+)/m.exec(fs.readFileSync(`/proc/${id}/status`, "utf8"))![1]));
  await letItEnd();
  assert.ok(!line.includes(String(process.pid)), `the panel is ${process.pid}, the update and its parents are ${line}`);
  assert.equal(read("no-questions").trim(), "true", "it would wait for an answer nobody can give");
});

test("a second press while one runs is refused in plain words", { skip }, async () => {
  const both = await Promise.all([press(), press(admin)]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 409]);
  const again = await press();
  assert.equal(again.status, 409);
  assert.match(again.body.error, /already running/i);
  await letItEnd();
  assert.equal(fs.readFileSync(inPanel("starts"), "utf8"), "started\n");
});

test("while it runs and afterwards the panel knows how things are", { skip }, async () => {
  assert.deepEqual(await status(owner), { version: VERSION, running: false, last: null });
  await press();
  assert.equal((await status(owner)).running, true);
  await letItEnd();
  assert.deepEqual(await status(admin), { version: VERSION, running: false, last: failed });
});

test("somebody without admin rights cannot start it, and learns only whether there is a new version", { skip }, async () => {
  assert.equal((await press(bob)).status, 403);
  assert.ok(!exists("../starts"));
  write("last_update.json", failed);
  assert.deepEqual(await status(bob), { version: VERSION, running: false, last: { at: failed.at, result: "failed" } });
});

test("a script that ends at once is not called started for ever", { skip }, async () => {
  fs.writeFileSync(inPanel("update.sh"), "cat outcome > .data/last_update.json");
  assert.equal((await press()).status, 200);
  assert.deepEqual(await status(owner), { version: VERSION, running: false, last: failed });
});

test("a start that does not work says so, and the next press is not blocked", { skip }, async () => {
  fs.rmSync(inPanel("update.sh"));
  const answer = await press();
  assert.equal(answer.status, 500);
  assert.match(answer.body.error, /bash update\.sh/);
  fs.writeFileSync(inPanel("update.sh"), SCRIPT);
  assert.equal((await press()).status, 200);
  await letItEnd();
});

test("a number a power cut left in the lock is not taken for an update", { skip }, async () => {
  fs.mkdirSync(inPanel(".backup"));
  fs.writeFileSync(inPanel(".backup/update.lock"), `${process.pid}\n`);
  assert.equal((await status(owner)).running, false);
});

test("the notice claims a new version only when there is one", () => {
  const done = (last: Partial<UpdateOutcome> | null) => endOfUpdate(last as UpdateOutcome | null);
  assert.deepEqual(done({ ...failed, result: "updated" }), { tone: "ok", title: "The panel has been updated.", text: "Reload this page to use the new version.", reload: true });
  assert.match(done({ ...failed, result: "unchanged" })!.title, /already the newest version/);
  for (const result of ["failed", "refused"] as const) {
    const words = done({ ...failed, result })!;
    assert.deepEqual([words.title, words.text, words.reload], ["The panel was not updated.", failed.reason, false]);
  }
});

test("people without admin rights are told about a new version and about nothing else", () => {
  assert.equal(endOfUpdate({ at: failed.at, result: "updated" })!.reload, true);
  for (const result of ["unchanged", "refused", "failed", "unfinished"] as const) assert.equal(endOfUpdate({ at: failed.at, result }), null);
  assert.equal(endOfUpdate(null), null);
});

test("the last update in the settings: what happened, when, and why", () => {
  const now = new Date("2026-12-25T06:00:00Z");
  const facts = (last: Partial<UpdateOutcome>) => updateFacts({ ...failed, ...last }, now);
  assert.match(facts({}).title, /^Not updated today at /);
  assert.equal(facts({}).text, failed.reason);
  assert.equal(facts({}).tone, "bad");
  assert.equal(facts({ result: "refused" }).tone, "warn");
  assert.match(facts({ result: "updated" }).title, /^Updated today at /);
  assert.equal(facts({ result: "updated" }).text, "From version 3.0.0 (1249d61) to 3.1.0 (e61526b).");
  assert.match(facts({ result: "unchanged" }).title, /^Checked today at /);
  assert.equal(facts({ result: "unchanged" }).text, "Version 3.0.0 (1249d61) is the newest one.");
  assert.match(facts({ result: "unfinished", at: "2026-12-24T04:50:00Z" }).title, /^Cut off yesterday at /);
});
