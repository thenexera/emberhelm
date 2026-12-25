// Whoever asks the panel for something gets an answer, also when it fails in a way nobody expected.
import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { listen, loadPanelModule, owner, read, startPanel, write } from "../helpers/panel.ts";

const { answerFailure } = await loadPanelModule("src/server/http/middleware/answers.ts");
const { answer: answering } = await loadPanelModule("src/server/http/ask.ts");
const { Refused } = await loadPanelModule("src/server/panel/refused.ts");
const pause = (ms: number) => new Promise((next) => setTimeout(next, ms));

const inner = express.Router();
inner.get("/later", answering(async () => { await pause(5); throw new Error("The list is damaged."); }));
inner.get("/mistake", answering(async () => { await pause(5); (undefined as any).name; }));
inner.get("/at-once", answering(() => { throw new Error("The list is damaged."); }));
inner.get("/no-reason", answering(() => Promise.reject()));
inner.get("/refused", answering(async () => { await pause(5); throw new Refused(409, "Not now.", { until: "tomorrow" }); }));
inner.get("/after-the-answer", answering(async ({ res }: any) => { res.json({ text: "a".repeat(40_000_000) }); throw new Error("something small afterwards"); }));
inner.get("/half-way", answering(async ({ res }: any) => { res.write("the first half"); await pause(20); throw new Error("the disk is gone"); }));
inner.get("/fine", answering(async () => "fine"));
inner.get("/nothing-to-say", answering(async () => {}));
inner.get("/named/:name", answering(({ req }: any) => req.params.name));
const outer = express.Router();
outer.use("/inner", inner);
outer.use(answerFailure);
const url = await listen(express().use("/api", outer));
const ask = async (route: string) => {
  const answer = await fetch(`${url}/api/inner${route}`, { signal: AbortSignal.timeout(3000) });
  return [answer.status, await answer.json()];
};
const ANY = "This did not work, because of a mistake in the panel. Its log says more.";

test("a request that fails is answered, with the panel's own words when it has some", async () => {
  assert.deepEqual(await ask("/later"), [500, { error: "The list is damaged." }]);
  assert.deepEqual(await ask("/at-once"), [500, { error: "The list is damaged." }]);
  assert.deepEqual(await ask("/mistake"), [500, { error: ANY }]);
  assert.deepEqual(await ask("/no-reason"), [500, { error: ANY }]);
  assert.deepEqual(await ask("/refused"), [409, { error: "Not now.", until: "tomorrow" }]);
  assert.deepEqual(await ask("/fine"), [200, "fine"]);
  assert.deepEqual(await ask("/nothing-to-say"), [200, { success: true }]);
});

test("an address that makes no sense is the fault of whoever asked", async () => {
  assert.deepEqual(await ask("/named/%zz"), [400, { error: "The panel could not read this request." }]);
});

test("an answer that is on its way arrives in full, whatever fails after it", async () => {
  const [status, body] = await ask("/after-the-answer");
  assert.equal(status, 200);
  assert.equal(body.text.length, 40_000_000);
});

test("an answer that fails half way does not look like a whole one, and nobody waits for the rest", async () => {
  const answer = await fetch(`${url}/api/inner/half-way`, { signal: AbortSignal.timeout(3000) });
  await assert.rejects(answer.text(), (err: any) => err.name !== "TimeoutError");
});

test("whoever cannot save because a file is damaged is told which one", async () => {
  write("users.json", [owner]);
  write("settings.json", "{ damaged");
  const panel = await startPanel();
  const { status, body } = await panel.request("PUT", "/api/system/settings", { as: owner, body: { panelName: "Home" } });
  assert.equal(status, 500);
  assert.match(body.error, /^The file with the panel's settings \(\.data\/settings\.json\) is damaged, and there is no good copy of it\./);
  assert.equal(read("settings.json"), "{ damaged", "nothing was saved over it");
});
