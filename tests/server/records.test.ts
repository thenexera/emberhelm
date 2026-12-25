// The lists that the panel keeps in .data: two panels share them, one of them can be killed at any moment, and
// somebody can edit them by hand. Nothing that was saved may be lost by that.
import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { PROJECT_ROOT, SANDBOX, bob, loadPanelModule, localServer, owner, readJson, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();
const db = await loadPanelModule("src/server/store/db.ts");
const { saveServer } = await loadPanelModule("src/server/store/servers.ts");
const records = await loadPanelModule("src/server/store/records.ts");
records.tellOfRescues();
const inData = () => fs.readdirSync(".data");
const thirty = Array.from({ length: 30 }, (_, i) => localServer(`s${i}`, { port: 26000 + i }));
const idsIn = (file: string) => readJson(file).map((entry: any) => entry.id);
const until = async (isSo: () => unknown, what: string, seconds = 15) => {
  for (const end = Date.now() + seconds * 1000; !isSo(); await new Promise((next) => setTimeout(next, 20))) if (Date.now() > end) assert.fail(`never happened: ${what}`);
};
/** Its copy is made a moment after a record is saved. */
const isCopied = (file: string) => until(() => { try { return fs.readFileSync(`.data/${file}.last`, "utf8") === fs.readFileSync(`.data/${file}`, "utf8"); } catch { return false; } }, `the copy of ${file}`);
const said = () => (fs.existsSync(".data/audit.json") ? readJson("audit.json") : []).filter((entry: any) => /^record_/.test(entry.action));

const others: ChildProcess[] = [];
afterEach(async () => {
  for (const other of others) other.kill("SIGKILL");
  await Promise.all(others.splice(0).map(ended));
});

/** Another panel that shares this folder, as far as saving goes: a real process of its own. */
function otherPanel(work: string, folder = SANDBOX): ChildProcess & { said: () => string[] } {
  const file = path.join(SANDBOX, `other-${Math.random()}.mts`);
  fs.writeFileSync(file, `import { pathToFileURL } from "node:url";
    const db = await import(${JSON.stringify(new URL(`file://${path.join(PROJECT_ROOT, "src/server/store/db.ts").replace(/\\/g, "/")}`).href)});
    const say = (word) => process.stdout.write(word + "\\n");
    ${work}`);
  const child: any = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), file], { cwd: folder, stdio: ["ignore", "pipe", "inherit"] });
  let text = "";
  child.stdout.on("data", (part: Buffer) => (text += part));
  child.said = () => text.split("\n").slice(0, -1);
  others.push(child);
  return child;
}
const ended = (child: ChildProcess) => new Promise((resolve) => child.exitCode !== null || child.signalCode ? resolve(null) : child.once("close", resolve));
const adding = (name: string, times: number) => `
  for (let n = 0; n < ${times}; n++) {
    await db.updateJSON("servers.json", (all) => [...(all ?? []), { id: "${name}-" + n }]);
    say("${name}-" + n);
  }`;

beforeEach(async () => {
  await new Promise((next) => setTimeout(next, 50)); // the last copies are made
  for (const name of inData()) if (/\.json/.test(name)) fs.rmSync(`.data/${name}`, { recursive: true, force: true });
  write("users.json", [owner, bob]);
  write("settings.json", { defaultRuntime: "local" });
});

test("three panels that change the same list at the same moment do not undo each other's changes", async () => {
  write("servers.json", thirty);
  const three = ["a", "b", "c"].map((name) => otherPanel(adding(name, 150)));
  const seen: number[] = [];
  while (three.some((other) => other.exitCode === null)) {
    seen.push(readJson("servers.json").length, (await db.readJSON("servers.json")).length);
    await new Promise((next) => setTimeout(next, 1));
  }
  assert.deepEqual(three.map((other) => other.exitCode), [0, 0, 0]);
  const ids = idsIn("servers.json");
  assert.equal(ids.length, 30 + 3 * 150);
  assert.equal(new Set(ids).size, ids.length);
  assert.ok(seen.length > 100);
  assert.ok(seen.every((count, i) => count >= (seen[i - 1] ?? 30)), "while it is saved, somebody saw a list that was empty or shorter");
  assert.deepEqual(inData().filter((name) => /servers\.json\..*(tmp|lock)/.test(name)), []);
});

// Three pairs side by side, each with lists of its own: what a killed panel leaves behind holds up the other one for seconds.
test("a panel that is killed while it saves loses nothing, and does not hold up the other one for long", async () => void await Promise.all(["x", "y", "z"].map(async (pair) => {
  const lists = `../pair-${pair}/.data`;
  const folder = path.join(SANDBOX, `pair-${pair}`);
  write(`${lists}/settings.json`, {});
  write(`${lists}/servers.json`, thirty);
  const steady = otherPanel(`for (let n = 0; n < 4000 && !(await db.readJSON("settings.json")).stop; n++) {
    await db.updateJSON("servers.json", (all) => [...(all ?? []), { id: "steady-" + n }]);
    say("steady-" + n);
    await new Promise((next) => setTimeout(next, 2));
  }`, folder);
  const saved: string[] = [];
  for (let i = 0; i < 2; i++) {
    const victim = otherPanel(adding(`victim${i}`, 4000), folder);
    await until(() => victim.said().length > 2, "a first save");
    await new Promise((next) => setTimeout(next, Math.random() * 60));
    victim.kill("SIGKILL");
    await ended(victim);
    saved.push(...victim.said());
  }
  write(`${lists}/settings.json`, { stop: true });
  await ended(steady);
  const there = new Set(idsIn(`${lists}/servers.json`));
  assert.deepEqual([...thirty.map((s) => s.id), ...saved, ...steady.said()].filter((id) => !there.has(id)), [], "these were saved, and are gone");
  assert.equal(steady.exitCode, 0);
})));

test("the lock of a panel that was killed is taken away after a few seconds", async () => {
  write("servers.json", thirty);
  const victim = otherPanel(`await db.updateJSON("servers.json", () => { say("in"); return new Promise(() => setInterval(() => {}, 1000)); });`);
  await until(() => victim.said().includes("in"), "the lock");
  const started = Date.now();
  const saving = saveServer("s3", { status: "online" });
  await new Promise((next) => setTimeout(next, 1500));
  assert.equal(readJson("servers.json")[3].status, "offline", "the other panel is still at it");
  victim.kill("SIGKILL");
  assert.equal(await saving, true);
  assert.ok(Date.now() - started < 9000, `it took ${Date.now() - started} ms`);
  assert.equal(readJson("servers.json")[3].status, "online");
  assert.equal(readJson("servers.json").length, 30);
});

test("a panel that stood still in the middle of saving does not undo what the other one saved meanwhile", { skip: process.platform === "win32" }, async () => {
  write("servers.json", thirty);
  const slow = otherPanel(`await db.updateJSON("servers.json", async (all) => {
    say("in");
    await new Promise((next) => setTimeout(next, 300));
    return [...all, { id: "slow" }];
  }); say("done");`);
  await until(() => slow.said().includes("in"), "the lock");
  slow.kill("SIGSTOP"); // as when the machine has no memory left, or is put to sleep
  await db.updateJSON("servers.json", (all: any) => [...all, { id: "quick" }]);
  assert.equal(readJson("servers.json").length, 31);
  slow.kill("SIGCONT");
  await until(() => slow.said().includes("done"), "the slow one saves as well");
  assert.deepEqual(idsIn("servers.json").slice(30), ["quick", "slow"]);
});

test("the end of the panel gives the lock back", async () => {
  write("servers.json", thirty);
  const leaving = otherPanel(`setTimeout(() => process.exit(0), 300); await db.updateJSON("servers.json", () => { say("in"); return new Promise(() => {}); });`);
  await ended(leaving);
  assert.deepEqual(leaving.said(), ["in"]);
  assert.deepEqual(inData().filter((name) => name.endsWith(".lock")), []);
});

test("a list that is gone is taken from its copy, and the activity list says so", async () => {
  await db.writeJSON("servers.json", thirty);
  await isCopied("servers.json");
  fs.rmSync(".data/servers.json");
  assert.equal((await panel.request("GET", "/api/servers", { as: owner })).body.length, 30);
  await until(() => said().length, "a note in the activity list");
  assert.equal(readJson("servers.json").length, 30);
  assert.equal(said().length, 1);
  assert.match(said()[0].details, /^The list of servers \(\.data\/servers\.json\) was gone\. The panel put back its last good copy, from /);
});

test("a list with a typing error in it is not replaced by the one new entry", async () => {
  await db.writeJSON("servers.json", thirty);
  await isCopied("servers.json");
  const broken = JSON.stringify(thirty, null, 2).replace('"name": "s7",', '"name": "s7"');
  write("servers.json", broken);
  const made = await panel.request("POST", "/api/servers", { as: owner, body: { name: "new", ram: 1, port: 30555, type: "NODEJS", version: "20" } });
  assert.equal(made.status, 200, JSON.stringify(made.body));
  assert.equal(readJson("servers.json").length, 31);
  await until(() => said().length, "a note in the activity list");
  assert.equal(said().length, 1);
  const aside = inData().filter((name) => name.startsWith("servers.json.damaged-"));
  assert.equal(aside.length, 1);
  assert.equal(fs.readFileSync(`.data/${aside[0]}`, "utf8"), broken, "whoever edited it can go on from there");
  assert.ok(said()[0].details.includes(aside[0]), said()[0].details);
});

test("a damaged list without a copy stays as it is, and says so to whoever wants to save", async () => {
  const broken = '[{"id":"a","serverId":"s1","name":"Nightly","type":"backup"},]';
  write("servers.json", thirty);
  write("schedules.json", broken);
  const { status, body } = await panel.request("POST", "/api/servers/s3/schedules", { as: owner, body: { type: "backup", intervalMinutes: 60 } });
  assert.equal(status, 500);
  assert.match(body.error, /The list of schedules \(\.data\/schedules\.json\) is damaged/);
  assert.equal(fs.readFileSync(".data/schedules.json", "utf8"), broken);
});

test("a panel that starts for the first time begins with empty lists, without a word", async () => {
  for (const name of inData()) if (/\.json/.test(name)) fs.rmSync(`.data/${name}`);
  fs.rmSync(".data/servers", { recursive: true, force: true });
  await records.prepareRecords();
  assert.deepEqual([readJson("users.json"), readJson("servers.json"), readJson("settings.json")], [[], [], {}]);
  assert.deepEqual(said(), []);
});

test("a panel that starts takes the last good copy of a list that is damaged or gone", async () => {
  await db.writeJSON("servers.json", thirty);
  await db.writeJSON("users.json", [owner, bob]);
  await Promise.all([isCopied("servers.json"), isCopied("users.json")]);
  fs.rmSync(".data/servers.json");
  write("users.json", ""); // as a power cut can leave it
  await records.prepareRecords();
  assert.equal(readJson("servers.json").length, 30);
  assert.deepEqual(readJson("users.json"), [owner, bob]);
  assert.equal(said().length, 2);
});

test("a list that the panel before this one lost while saving is taken from what it had written", async () => {
  // Older versions took the old file away and then put the new one in its place. A kill in between left this.
  fs.writeFileSync(".data/servers.json.1234.1766000000000.tmp", JSON.stringify(thirty));
  fs.writeFileSync(".data/servers.json.1234.1766000000001.tmp", JSON.stringify(thirty).slice(0, 500));
  await new Promise((next) => setTimeout(next, 10));
  await records.prepareRecords();
  assert.equal(readJson("servers.json").length, 30);
  assert.match(said()[0].details, /The list of servers/);
  assert.deepEqual(inData().filter((name) => name.endsWith(".tmp")), []);
});

test("a panel that finds one of its lists gone, and no copy, says so before it goes on with an empty one", async () => {
  await records.prepareRecords();
  assert.deepEqual(readJson("servers.json"), []);
  assert.match(said()[0].details, /The list of servers \(\.data\/servers\.json\) was gone, and there is no copy of it/);
});

test("a panel that starts leaves a damaged list without a copy alone, and says so", async () => {
  write("servers.json", "[{ half a li");
  await records.prepareRecords();
  assert.equal(fs.readFileSync(".data/servers.json", "utf8"), "[{ half a li");
  assert.match(said()[0].details, /The list of servers \(\.data\/servers\.json\) is damaged/);
});

test("a list that was changed by hand while the panel was off is used as it is, and copied", async () => {
  await db.writeJSON("servers.json", thirty);
  await isCopied("servers.json");
  write("servers.json", thirty.slice(0, 10));
  await records.prepareRecords();
  await isCopied("servers.json");
  assert.equal(readJson("servers.json").length, 10);
  assert.deepEqual(said(), []);
});
