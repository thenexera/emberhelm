import test from "node:test";
import assert from "node:assert/strict";
import { nextFreePort } from "../../src/web/lib/freePort.ts";

const on = (...ports: unknown[]) => ports.map((port) => ({ port })) as { port?: number }[];

test("the first server gets the port Minecraft uses by itself", () => {
  assert.equal(nextFreePort([]), 25565);
});

test("a port another server has is never suggested", () => {
  assert.equal(nextFreePort(on(25565)), 25566);
  assert.equal(nextFreePort(on(25565, 25566, 25567, 25568, 25577)), 25569);
});

test("a gap between other servers is used", () => {
  assert.equal(nextFreePort(on(25565, 25567)), 25566);
});

test("a port saved as text counts as taken, and a server without one does not matter", () => {
  assert.equal(nextFreePort(on("25565", undefined, null, "")), 25566);
});

test("a server's remote console, ten ports further on, is kept clear in both directions", () => {
  assert.equal(nextFreePort(on(25575)), 25566, "25565 would put its remote console on another server's port");
  assert.equal(nextFreePort(on(...Array.from({ length: 10 }, (_, i) => 25565 + i))), 25585);
});
