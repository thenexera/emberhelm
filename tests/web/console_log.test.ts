import test from "node:test";
import assert from "node:assert/strict";
import * as log from "../../src/web/lib/consoleLog.ts";

const { problemsIn, readLines, rememberCommand, starterCommands } = log;
const addHistory = (lines: string[], text: string, isReading?: boolean) => log.addHistory({ first: 0, lines }, text, isReading).lines;
const addOutput = (lines: string[], text: string, isReading?: boolean) => log.addOutput({ first: 0, lines }, text, isReading).lines;

const history = "[12:00:01] one\n[12:00:02] two\r\n\n[12:00:03] three\n";
const lines = ["[12:00:01] one", "[12:00:02] two", "[12:00:03] three"];

test("history that arrives twice is shown once", () => {
  assert.deepEqual(addHistory([], history), lines);
  assert.deepEqual(addHistory(addHistory([], history), history), lines);
});

test("later history adds only what is new, and keeps the commands you typed", () => {
  const shown = [...lines, "> list"];
  assert.deepEqual(addHistory(shown, history + "[12:00:04] four\n"), [...shown, "[12:00:04] four"]);
});

test("a line that arrives before the history does not hide the older lines", () => {
  assert.deepEqual(addHistory(["[12:00:03] three"], history), lines);
  assert.deepEqual(addHistory(["[12:00:02] two", "> list"], history), ["[12:00:01] one", "[12:00:02] two", "> list", "[12:00:03] three"]);
});

test("the panel's own message is not repeated", () => {
  const note = "[System] Sandbox mode. No historical logs available.";
  assert.deepEqual(addHistory(addHistory([], note), note), [note]);
});

test("a copy of the log that is a moment older than what is shown takes nothing away", () => {
  const shown = [...lines, "[12:00:04] four", "[12:00:05] five"];
  assert.deepEqual(addHistory(shown, history), shown);
  assert.deepEqual(addHistory(shown.slice(1), history), shown, "and still brings the older lines");
  assert.deepEqual(addHistory(["[12:00:02] two", "> list", "[12:00:03] three", "[12:00:04] four"], history), ["[12:00:01] one", "[12:00:02] two", "> list", "[12:00:03] three", "[12:00:04] four"]);
});

test("a line that the server repeats does not lead a copy of the log astray", () => {
  const shown = ["start", "tick", "one", "tick", "two", "tick"];
  assert.deepEqual(addHistory(shown, "start\ntick\none\ntick\ntwo\n"), shown, "the copy is a moment older");
  assert.deepEqual(addHistory(shown, "start\ntick\none\ntick\ntwo\ntick\nthree\n"), [...shown, "three"], "the copy is a moment newer");
  assert.deepEqual(addHistory(["tick", "tick", "tick"], "tick\ntick\n"), ["tick", "tick", "tick"], "nobody can tell, so nothing is said twice");
});

test("a log that started over replaces the old one", () => {
  assert.deepEqual(addHistory(lines, "[13:00:00] fresh start\n"), ["[13:00:00] fresh start"]);
});

test("new output is always added, even when the server repeats itself", () => {
  assert.deepEqual(addOutput(addOutput([], "tick\n"), "tick\n"), ["tick", "tick"]);
  assert.deepEqual(addOutput(["a"], "\r\n  \n"), ["a"]);
});

test("only the newest 500 lines are kept", () => {
  const many = Array.from({ length: 600 }, (_, i) => `line ${i}`);
  assert.equal(addHistory([], many.join("\n")).length, 500);
  const shown = addOutput(many.slice(0, 499), "x\ny\nz\n");
  assert.equal(shown.length, 500);
  assert.deepEqual(shown.slice(-3), ["x", "y", "z"]);
});

test("whoever reads further up keeps the lines in front of them, but not without end", () => {
  const many = Array.from({ length: 600 }, (_, i) => `line ${i}`);
  assert.deepEqual(addOutput(many, "x\n", true), [...many, "x"]);
  assert.deepEqual(addHistory(many, [...many, "x"].join("\n"), true), [...many, "x"]);
  assert.equal(addOutput(Array.from({ length: 50_000 }, () => "tick"), "x\n", true).length, 5000);
});

test("a line keeps its number while others come before it, after it, or go", () => {
  const numbered = (shown: log.Log) => new Map(shown.lines.map((line, i) => [line, shown.first + i]));
  const before = log.addOutput(log.NOTHING, "[12:00:02] two\n[12:00:03] three\n");
  const number = numbered(before).get("[12:00:03] three");
  const older = log.addHistory(before, history);
  assert.equal(older.lines.length, 3);
  assert.equal(numbered(older).get("[12:00:03] three"), number, "when older lines come before it");
  const cut = log.addOutput(older, Array.from({ length: 499 }, (_, i) => `line ${i}`).join("\n"));
  assert.equal(cut.lines[0], "[12:00:03] three");
  assert.equal(numbered(cut).get("[12:00:03] three"), number, "when the oldest ones are taken away");
  const fresh = log.addHistory(cut, "[13:00:00] fresh start\n");
  assert.ok(!([...numbered(cut).values()].includes(fresh.first)), "a new log begins with new numbers");
});

test("the starter commands are ones the software knows", () => {
  assert.ok(starterCommands("PAPER").includes("tps"));
  assert.ok(starterCommands("FABRIC").includes("list") && !starterCommands("FABRIC").includes("tps"));
  assert.deepEqual(starterCommands("VELOCITY"), ["glist"]);
  assert.deepEqual(starterCommands("NODEJS"), []);
  assert.ok(starterCommands(undefined).includes("list"));
});

const read = (...raw: string[]) => readLines(raw);

test("the time, the level and the writer are taken out of a line, however the software writes them", () => {
  const cases: [string, string, string, string, string][] = [
    ["[12:00:01 INFO]: Starting minecraft server version 1.21.10", "info", "12:00:01", "", "Starting minecraft server version 1.21.10"],
    ["[12:00:02 WARN]: [Essentials] Version mismatch", "warn", "12:00:02", "Essentials", "Version mismatch"],
    ["[12:00:03] [Server thread/INFO]: Preparing level \"world\"", "info", "12:00:03", "", "Preparing level \"world\""],
    ["[12:00:04] [main/WARN] (FabricLoader/GameProvider) Mod is old", "warn", "12:00:04", "FabricLoader", "Mod is old"],
    ["[25Dec2026 12:00:05.123] [Server thread/ERROR] [net.minecraft.server.MinecraftServer/]: Exception stopping the server", "error", "12:00:05", "MinecraftServer", "Exception stopping the server"],
    ["[12:00:06 INFO] [luckperms]: Loading configuration", "info", "12:00:06", "luckperms", "Loading configuration"],
    ["12:00:07 [SEVERE] Could not bind to host", "error", "12:00:07", "", "Could not bind to host"],
    ["\u001b[32m[12:00:08 INFO]: Coloured\u001b[0m", "info", "12:00:08", "", "Coloured"],
    ["Listening on port 3000", "info", "", "", "Listening on port 3000"],
  ];
  for (const [raw, kind, time, from, text] of cases) assert.deepEqual(read(raw), [{ kind, time, from, text, below: 0 }], raw);
});

test("a word such as error or plugin in an ordinary line does not make it a warning", () => {
  for (const text of ["[12:00:01 INFO]: Loading plugin Vault v1.7.3", "[12:00:01 INFO]: Stopping server", "[12:00:01 INFO]: 0 errors found"]) {
    assert.equal(read(text)[0].kind, "info", text);
  }
});

test("a stack trace belongs to the line above it", () => {
  const lines = read(
    "[12:00:01 WARN]: Could not pass event PlayerJoinEvent",
    "java.lang.NullPointerException: world",
    "\tat com.example.Shop.open(Shop.java:42) ~[Shop.jar:?]",
    "Caused by: java.io.IOException: gone",
    "\t... 12 more",
    "[12:00:02 INFO]: Steve joined the game",
  );
  assert.deepEqual(lines.map((line) => [line.kind, line.below]), [["warn", 0], ["warn", 1], ["warn", 2], ["warn", 3], ["warn", 4], ["good", 0]]);
  assert.deepEqual(problemsIn(lines), { warn: 1, error: 0 });
});

test("an exception with nothing above it is an error of its own", () => {
  assert.deepEqual(read("[12:00:01 INFO]: ok", "Exception in thread \"main\" java.lang.OutOfMemoryError: Java heap space").map((line) => [line.kind, line.below]), [["info", 0], ["error", 0]]);
  assert.equal(read("Traceback (most recent call last):")[0].kind, "error");
  assert.equal(read("TypeError: x is not a function")[0].kind, "error");
});

test("what you typed and what the panel says are told apart from the server's own lines", () => {
  assert.deepEqual(read("> whitelist add Steve")[0], { kind: "typed", time: "", from: "", text: "whitelist add Steve", below: 0 });
  assert.deepEqual(read("[System] Server started.")[0], { kind: "note", time: "", from: "Panel", text: "Server started.", below: 0 });
  assert.equal(read("[System Error] The fix could not be applied")[0].kind, "error");
});

test("the good news stands out", () => {
  assert.equal(read('[12:00:01 INFO]: Done (12.431s)! For help, type "help"')[0].kind, "good");
  assert.equal(read("[12:00:01] [Server thread/INFO]: Alex joined the game")[0].kind, "good");
  assert.equal(read("[12:00:01] [Server thread/INFO]: <Alex> I am Done (really)!")[0].kind, "info");
});

test("commands are remembered newest last, each once, fifty at most", () => {
  assert.deepEqual(rememberCommand(["list", "tps"], "list"), ["tps", "list"]);
  const many = Array.from({ length: 60 }, (_, i) => `say ${i}`).reduce(rememberCommand, [] as string[]);
  assert.equal(many.length, 50);
  assert.equal(many.at(-1), "say 59");
});

test("what players say stands beside their name, without the note that Minecraft puts before every unsigned message", () => {
  const said = (line: string) => { const { kind, from, text } = readLines([line])[0]; return { kind, from, text }; };
  assert.deepEqual(said("[11:24:15 INFO]: <OakAndOwl> the bridge is finished!"), { kind: "info", from: "OakAndOwl", text: "the bridge is finished!" });
  assert.deepEqual(said("[11:24:15 INFO]: [Not Secure] <OakAndOwl> the bridge is finished!"), { kind: "info", from: "OakAndOwl", text: "the bridge is finished!" });
  assert.deepEqual(said("[11:24:15] [Server thread/INFO]: [Not Secure] [Server] Fair at noon"), { kind: "info", from: "Server", text: "Fair at noon" });
  assert.deepEqual(said("[11:24:15 INFO]: <OakAndOwl> error: no more cake"), { kind: "info", from: "OakAndOwl", text: "error: no more cake" });
  assert.deepEqual(said("[11:24:15 INFO]: <OakAndOwl> Nell joined the game"), { kind: "info", from: "OakAndOwl", text: "Nell joined the game" });
  assert.equal(said("[11:24:15 INFO]: <init> was called").text, "<init> was called", "a method's name is no player's");
});
