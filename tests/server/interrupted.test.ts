// What the panel finds when it starts again after it went down in the middle of making a server.
import test from "node:test";
import assert from "node:assert/strict";
import { loadPanelModule, localServer, readJson, write } from "../helpers/panel.ts";

const { releaseInterruptedServers } = await loadPanelModule("src/server/store/interrupted.ts");

test("a server that was being made does not say Installing for ever, so it can be started", async () => {
  const half = localServer("half", { status: "installing", containerId: null }), whole = localServer("whole", { status: "online" });
  write("servers.json", [half, whole]);
  await releaseInterruptedServers();
  assert.deepEqual(readJson("servers.json"), [{ ...half, status: "offline" }, whole]);
});

test("a panel without servers starts as well", async () => {
  write("servers.json", []);
  await releaseInterruptedServers();
  assert.deepEqual(readJson("servers.json"), []);
});
