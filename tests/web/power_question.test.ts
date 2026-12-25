import test from "node:test";
import assert from "node:assert/strict";
import { powerQuestion } from "../../src/web/lib/powerQuestion.ts";

const survival = { name: "Survival SMP", type: "PAPER" };

test("the question names the server and what is about to happen to it", () => {
  const stop = powerQuestion(survival, "stop", 0);
  assert.equal(stop.title, "Stop Survival SMP?");
  assert.equal(stop.confirmLabel, "Stop");
  assert.equal(stop.body, "Nobody is playing right now. The server stays off until someone starts it again.");
  const restart = powerQuestion(survival, "restart", 0);
  assert.equal(restart.title, "Restart Survival SMP?");
  assert.equal(restart.confirmLabel, "Restart");
  assert.equal(restart.body, "Nobody is playing right now. The server comes back by itself.");
});

test("it says how many players would be sent off", () => {
  assert.match(powerQuestion(survival, "stop", 1).body, /^1 player is online and will be disconnected\. /);
  assert.match(powerQuestion(survival, "restart", 12).body, /^12 players are online and will be disconnected\. /);
});

test("when the number is not known it does not claim that nobody is there", () => {
  assert.match(powerQuestion(survival, "stop", undefined).body, /^Anyone who is playing will be disconnected\. /);
});

test("an app has no players", () => {
  for (const type of ["NODEJS", "PYTHON", "python3"]) {
    assert.equal(powerQuestion({ name: "Bot", type }, "stop", undefined).body, "The app stays off until someone starts it again.");
  }
});
