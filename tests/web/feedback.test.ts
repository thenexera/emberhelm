import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { answerConfirm, confirmDialog, dismissToast, feedbackState, resetFeedback, subscribeFeedback, toast, whyNotLoaded } from "../../src/web/components/ui/feedback.ts";

beforeEach(() => resetFeedback());

test("a notice is shown with its kind and text", () => {
  toast.success("Backup created");
  toast.error("Could not reach the node");
  assert.deepEqual(feedbackState().toasts.map((t) => [t.kind, t.message]), [
    ["success", "Backup created"],
    ["error", "Could not reach the node"],
  ]);
});

test("dismissing a notice removes only that one", () => {
  const first = toast.info("one");
  toast.info("two");
  dismissToast(first);
  assert.deepEqual(feedbackState().toasts.map((t) => t.message), ["two"]);
});

test("a flood of notices keeps the four newest", () => {
  for (let i = 1; i <= 7; i++) toast.info(`notice ${i}`);
  assert.deepEqual(feedbackState().toasts.map((t) => t.message), ["notice 4", "notice 5", "notice 6", "notice 7"]);
});

test("the same notice twice in a row is shown once", () => {
  toast.error("Save failed");
  toast.error("Save failed");
  assert.equal(feedbackState().toasts.length, 1);
});

test("anything that is not text still becomes a readable notice", () => {
  toast.error(new Error("Disk is full"));
  toast.error({ response: { data: { error: "Port 25565 is already in use" } } });
  toast.error(undefined);
  assert.deepEqual(feedbackState().toasts.map((t) => t.message), ["Disk is full", "Port 25565 is already in use", "Something went wrong."]);
});

test("a request that failed without a reason is told in plain words, not in those of the program behind it", () => {
  const failed = (status: number, data?: unknown) => Object.assign(new Error(`Request failed with status code ${status}`), { response: { status, data } });
  toast.error(failed(500));
  toast.error(failed(403, "<html>"));
  toast.error(Object.assign(new Error("Network Error"), { request: {} }));
  toast.error("Request failed with status code 502");
  const shown = feedbackState().toasts.map((t) => t.message);
  assert.deepEqual(shown, [
    "The panel could not do that. Try again in a moment.",
    "You do not have access to this. Ask the owner if you need it.",
    "The panel did not answer. Check your connection, then try again.",
    "The panel could not do that. Try again in a moment.",
  ]);
});

test("a question waits for its answer", async () => {
  const asked = confirmDialog({ title: "Delete this world?", confirmLabel: "Delete world", danger: true });
  assert.equal(feedbackState().confirm?.title, "Delete this world?");
  answerConfirm(true);
  assert.equal(await asked, true);
  assert.equal(feedbackState().confirm, null);
});

test("declining answers no", async () => {
  const asked = confirmDialog({ title: "Stop the server?" });
  answerConfirm(false);
  assert.equal(await asked, false);
});

test("a second question waits its turn", async () => {
  const first = confirmDialog({ title: "First" });
  const second = confirmDialog({ title: "Second" });
  assert.equal(feedbackState().confirm?.title, "First");
  answerConfirm(true);
  assert.equal(feedbackState().confirm?.title, "Second");
  answerConfirm(false);
  assert.deepEqual(await Promise.all([first, second]), [true, false]);
});

test("the page is told whenever something changes", () => {
  let calls = 0;
  const stop = subscribeFeedback(() => calls++);
  toast.info("hello");
  void confirmDialog({ title: "Sure?" });
  answerConfirm(false);
  stop();
  toast.info("not counted");
  assert.equal(calls, 3);
});

test("something that would not load says why, as far as the panel knows", () => {
  assert.equal(whyNotLoaded(new Error("Network Error")), "The panel did not answer. Check your connection, then try again.");
  assert.equal(whyNotLoaded({ response: { status: 403, data: { error: "Forbidden: Access denied to this server" } } }), "You do not have access to this. Ask the server's owner if you need it.");
  assert.equal(whyNotLoaded({ response: { status: 500, data: { error: "EACCES: permission denied" } } }), "The panel could not read it (EACCES: permission denied). Try again in a moment.");
  assert.equal(whyNotLoaded({ response: { status: 502, data: "<html>" } }), "The panel could not read it. Try again in a moment.");
});
