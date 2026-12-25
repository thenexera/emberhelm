// A server without Docker can outlive the panel that started it: while the panel is restarted, or when it dies. The
// next panel knows about it, and does not start a second one on the same world.
import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { loadPanelModule, read, write } from "../helpers/panel.ts";
import { ask, becomes, begin, end, lastPid, linux, needs, notes, startedByAnotherPanel, status, thatPanelDies } from "../helpers/program.ts";

const { resumeRunningServers } = await loadPanelModule("src/server/game/runningServers.ts");
beforeEach(begin);
afterEach(end);

test("a server that still saves when the panel is back is not started a second time", linux, async () => {
  needs(4);
  write("servers/w/world/session.lock", "of the one that still saves");
  await startedByAnotherPanel();
  process.kill(lastPid(), "SIGINT"); // pm2 tells the panel and its servers to stop
  await thatPanelDies();

  const resuming = resumeRunningServers();
  await new Promise((next) => setTimeout(next, 1500));
  assert.deepEqual(notes(), ["started"]);
  assert.equal(read("servers/w/world/session.lock"), "of the one that still saves");
  assert.deepEqual((await resuming).started, ["w"]);
  assert.deepEqual(notes(), ["started", "saved", "started"], "two of them wrote into the same world");
});

test("a server that outlived its panel is seen, and gets time to save before it is started again", linux, async () => {
  needs(1);
  await startedByAnotherPanel();
  const first = lastPid();
  await thatPanelDies();
  await becomes("online");
  assert.equal((await ask("start")).status, 200);
  assert.deepEqual(notes(), ["started", "saved", "started"]);
  assert.notEqual(lastPid(), first);
  assert.equal((await ask("stop")).status, 200);
  assert.deepEqual(notes(), ["started", "saved", "started", "saved"]);
});

test("a server that outlived its panel can be stopped", linux, async () => {
  needs(1);
  await startedByAnotherPanel();
  await thatPanelDies();
  assert.equal((await ask("stop")).status, 200);
  assert.deepEqual(notes(), ["started", "saved"]);
  assert.equal(await status(), "offline");
});

test("a server that the other panel runs is left alone", linux, async () => {
  needs(1);
  await startedByAnotherPanel();
  await becomes("online");
  assert.deepEqual((await resumeRunningServers()).started, []);
  assert.match((await ask("start")).body.message, /already running/);
  assert.deepEqual(notes(), ["started"]);
  assert.equal((await ask("stop")).status, 200);
  assert.deepEqual(notes(), ["started", "saved"]);
});
