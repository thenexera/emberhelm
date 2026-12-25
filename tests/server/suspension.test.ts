// The page offers to suspend a server for 24 hours, a week or a month. That has to end by itself.
import test from "node:test";
import assert from "node:assert/strict";
import { bob, loadPanelModule, localServer, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const HOUR = 60 * 60 * 1000;
const engine = await startEngine();
const panel = await startPanel();
const { liftEndedSuspensions } = await loadPanelModule("src/server/game/suspensions.ts");
const suspend = (body: object, as = owner) => panel.request("PUT", "/api/servers/one/suspend", { as, body });
const server = () => readJson("servers.json")[0];

test.beforeEach(() => {
  write("users.json", [owner, bob]);
  write("servers.json", [localServer("one")]);
  write("audit.json", []);
});

test("a suspension for 24 hours is over after 24 hours", async () => {
  const before = Date.now();
  assert.equal((await suspend({ suspendDuration: "24_hours" })).status, 200);
  const ends = Date.parse(server().suspendedUntil);
  assert.ok(ends >= before + 24 * HOUR && ends <= Date.now() + 24 * HOUR);

  await liftEndedSuspensions(ends - 1);
  assert.equal(server().suspended, true);
  await liftEndedSuspensions(ends);
  assert.equal(server().suspended, false);
  assert.equal(server().suspendDuration, null, "the page shows it as not suspended");
  assert.deepEqual(readJson("audit.json").map((event: any) => event.action), ["suspension_ended", "server_suspended"]);
});

test("a week and months are as long as they are called", async () => {
  const days = async (suspendDuration: string) => {
    await suspend({ suspendDuration });
    return (Date.parse(server().suspendedUntil) - Date.now()) / (24 * HOUR);
  };
  assert.equal(Math.round(await days("1_week")), 7);
  const month = await days("1_month"), two = await days("2_months");
  assert.ok(month > 27 && month < 32, String(month));
  assert.ok(two > 58 && two < 63, String(two));
});

test("one without an end stays until an administrator lifts it", async () => {
  await suspend({ suspendDuration: "permanent" });
  await liftEndedSuspensions(Date.now() + 10 * 365 * 24 * HOUR);
  assert.equal(server().suspended, true);
  await suspend({ suspendDuration: null });
  assert.equal(server().suspended, false);
  assert.equal(readJson("audit.json")[0].action, "suspension_lifted");
});

test("what is not a length of time suspends nobody", async () => {
  for (const body of [{}, { suspended: false }, { suspendDuration: "" }, { suspendDuration: "forever" }, { suspendDuration: "toString" }]) {
    assert.equal((await suspend(body)).status, 400, JSON.stringify(body));
    assert.ok(!server().suspended, JSON.stringify(body));
  }
  assert.equal((await suspend({ suspendDuration: "permanent" }, bob)).status, 403);
  assert.ok(!server().suspended);
});

test("a server that is suspended while it starts does not run", { skip: engine.skip }, async () => {
  for (const moment of [/^POST \/containers\/create$/, /^POST \/containers\/[^/]+\/start$/]) {
    engine.containers.clear();
    write("servers.json", [localServer("one", { runtimeType: "docker", containerId: null, type: "PAPER", version: "1.21.4", status: "offline" })]);
    write("servers/one/server.jar", "present, so nothing is downloaded");
    engine.before = async (call) => {
      if (!moment.test(call)) return;
      engine.before = undefined;
      assert.equal((await suspend({ suspendDuration: "permanent" })).status, 200);
    };
    const start = await panel.request("POST", "/api/servers/one/start", { as: owner });
    assert.match(start.body.error ?? "", /suspended/, String(moment));
    assert.deepEqual([...engine.containers.values()].map(({ running }) => running), [false], String(moment));
    assert.equal(server().status, "offline");
  }
});
