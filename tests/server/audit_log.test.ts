import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { byDay, byPanel, inWords, type AuditEvent } from "../../src/web/lib/auditLog.ts";

const event = (id: string, when: Date, more: Partial<AuditEvent> = {}): AuditEvent =>
  ({ id, timestamp: when.toISOString(), actorId: "u1", actorName: "alex", action: "server_stop", category: "server", details: "", severity: "info", ...more });

test("events are gathered under the day they happened on, newest first", () => {
  const now = new Date(2026, 11, 25, 9, 0);
  const days = byDay([
    event("a", new Date(2026, 11, 25, 0, 5)),
    event("b", new Date(2026, 11, 24, 23, 50)),
    event("c", new Date(2026, 11, 24, 2, 0)),
    event("d", new Date(2026, 11, 20, 12, 0)),
    event("e", new Date(2025, 11, 31, 12, 0)),
  ], now, "en-GB");
  // Whether a comma follows the weekday depends on the Node version.
  assert.deepEqual(days.map((d) => [d.day.replace(",", ""), d.events.map((e) => e.id).join("")]), [
    ["Today", "a"], ["Yesterday", "bc"], ["Sunday 20 December", "d"], ["Wednesday 31 December 2025", "e"],
  ]);
});

test("no events, no days", () => assert.deepEqual(byDay([], new Date()), []));

test("every action the panel records has words of its own", () => {
  const server = path.resolve(import.meta.dirname, "../../src/server");
  const files = readdirSync(server, { recursive: true }).map(String).filter((file) => file.endsWith(".ts"));
  const actions = new Set(files.flatMap((file) => {
    const code = readFileSync(path.join(server, file), "utf8");
    const said = [...code.matchAll(/\bnote\(\{?[\s\S]*?,\s*([^\n]+)/g), ...code.matchAll(/action: ([^\n]+)/g)];
    return said.flatMap(([, words]) => [...words.matchAll(/"([a-z0-9]+(?:_[a-z0-9]+)+)"/g)].map((found) => found[1]));
  }));
  assert.ok(actions.size >= 20, `only ${actions.size} actions were found`);
  for (const action of actions) assert.notEqual(inWords(action).toLowerCase(), action.replace(/_/g, " "), action);
});

test("an unknown action is still readable", () => {
  assert.equal(inWords("lamp_lit"), "Lamp lit");
  assert.equal(inWords(""), "");
});

test("the panel's own work is told apart from somebody unknown at the door", () => {
  assert.equal(byPanel({ actorId: "system", category: "backup" }), true);
  assert.equal(byPanel({ actorId: "system", category: "security" }), false);
  assert.equal(byPanel({ actorId: "u1", category: "server" }), false);
});
