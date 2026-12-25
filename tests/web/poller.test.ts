import test from "node:test";
import assert from "node:assert/strict";
import { createPoller } from "../../src/web/hooks/poller.ts";

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test("the first listener starts the loading, and gets the result", async () => {
  let calls = 0;
  const poller = createPoller(async () => { calls++; return ["a"]; }, { every: 1000, initial: [] as string[] });
  assert.deepEqual(poller.get(), { data: [], state: "loading" });
  const stop = poller.subscribe(() => {});
  await wait(10);
  assert.deepEqual(poller.get(), { data: ["a"], state: "ready" });
  assert.equal(calls, 1);
  stop();
});

test("many listeners share one request", async () => {
  let calls = 0;
  const poller = createPoller(async () => ++calls, { every: 1000, initial: 0 });
  const stops = [poller.subscribe(() => {}), poller.subscribe(() => {}), poller.subscribe(() => {})];
  await wait(10);
  assert.equal(calls, 1);
  stops.forEach((stop) => stop());
});

test("it keeps asking while someone listens, and stops when nobody does", async () => {
  let calls = 0;
  const poller = createPoller(async () => ++calls, { every: 20, initial: 0 });
  const stop = poller.subscribe(() => {});
  for (let i = 0; i < 200 && calls < 3; i++) await wait(10);
  const whileListening = calls;
  assert.ok(whileListening >= 3, `asked ${whileListening} times in two seconds`);
  stop();
  await wait(60);
  assert.ok(calls <= whileListening + 1, "no more requests once the last listener has gone");
});

test("a failed request keeps the last good answer and says there was an error", async () => {
  let fail = false;
  const poller = createPoller(async () => { if (fail) throw new Error("offline"); return "good"; }, { every: 15, initial: "" });
  const stop = poller.subscribe(() => {});
  await wait(10);
  fail = true;
  await wait(40);
  assert.deepEqual(poller.get(), { data: "good", state: "error" });
  fail = false;
  await wait(40);
  assert.equal(poller.get().state, "ready");
  stop();
});

test("listeners are told when the answer changes, and refresh asks at once", async () => {
  let value = 1, told = 0;
  const poller = createPoller(async () => value, { every: 1000, initial: 0 });
  const stop = poller.subscribe(() => told++);
  await wait(10);
  value = 2;
  await poller.refresh();
  assert.equal(poller.get().data, 2);
  assert.ok(told >= 2);
  stop();
});

test("the state object stays the same until something changes", async () => {
  const poller = createPoller(async () => "same", { every: 15, initial: "" });
  const stop = poller.subscribe(() => {});
  await wait(10);
  const first = poller.get();
  await wait(40);
  assert.equal(poller.get(), first);
  stop();
});

test("it does not ask while the page is hidden", async () => {
  let calls = 0, visible = false;
  const poller = createPoller(async () => ++calls, { every: 15, initial: 0, isVisible: () => visible });
  const stop = poller.subscribe(() => {});
  await wait(50);
  assert.equal(calls, 1, "only the first load");
  visible = true;
  await wait(50);
  assert.ok(calls >= 2);
  stop();
});

test("leaving and coming back during a request does not make it ask more often", async () => {
  let calls = 0;
  const poller = createPoller(async () => { calls++; await wait(10); return calls; }, { every: 30, initial: 0 });
  for (let i = 0; i < 4; i++) poller.subscribe(() => {})(); // comes and goes while the first request is under way
  const stop = poller.subscribe(() => {});
  await wait(20);
  const before = calls;
  await wait(400);
  stop();
  // One request and one pause take 40 ms or longer.
  assert.ok(calls - before <= 11, `asked ${calls - before} times in 400 ms`);
});
