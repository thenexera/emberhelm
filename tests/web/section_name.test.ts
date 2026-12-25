import test from "node:test";
import assert from "node:assert/strict";
import { sectionOf } from "../../src/web/lib/section.ts";

const servers = [
  { id: "a1", name: "Survival SMP" },
  { id: "b2", name: "Lobby proxy" },
];

test("a server's page is named after the server, on every tab", () => {
  assert.deepEqual(sectionOf("/servers/a1", servers), { label: "Survival SMP", to: "/servers" });
  assert.deepEqual(sectionOf("/servers/b2/files", servers), { label: "Lobby proxy", to: "/servers" });
});

test("a server that is not in the list yet is just called a server", () => {
  assert.deepEqual(sectionOf("/servers/zz", servers), { label: "Server", to: "/servers" });
  assert.deepEqual(sectionOf("/servers/a1", null), { label: "Server", to: "/servers" });
});

test("the other pages keep their own names", () => {
  assert.deepEqual(sectionOf("/", servers), { label: "Overview" });
  assert.deepEqual(sectionOf("/servers", servers), { label: "Servers" });
  assert.deepEqual(sectionOf("/servers/create", servers), { label: "New server", to: "/servers" });
  assert.deepEqual(sectionOf("/admin/settings", servers), { label: "Settings" });
  assert.deepEqual(sectionOf("/account", servers), { label: "Your account" });
  assert.deepEqual(sectionOf("/nowhere", servers), { label: "" });
});
