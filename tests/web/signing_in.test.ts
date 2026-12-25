import test from "node:test";
import assert from "node:assert/strict";
import { sessionEnded, whyNotSignedIn } from "../../src/web/lib/signingIn.ts";

const failed = (url: string, status: number, data: unknown = {}, headers = {}) => ({ config: { url }, response: { status, data, headers } });
const lineDown = (url: string) => ({ config: { url }, message: "Network Error" });
const LOGIN = "/api/auth/login";

test("a session ends only when the panel itself no longer accepts it", () => {
  assert.equal(sessionEnded(failed("/api/auth/me", 401, { error: "Session expired" })), true);
  assert.equal(sessionEnded(lineDown("/api/auth/me")), false, "a lost connection, or a page that is reloaded while it loads");
  assert.equal(sessionEnded(failed("/api/auth/me", 503)), false, "a panel that is restarting");
  assert.equal(sessionEnded(failed("/api/auth/password", 401, { error: "Incorrect old password" })), false, "a slip on the account page");
});

test("what the panel says itself is passed on", () => {
  assert.equal(whyNotSignedIn(failed(LOGIN, 401, { error: "The name or the password is wrong." }), ""), "The name or the password is wrong.");
  const noOwner = "This panel has no owner yet. On the server, run 'npm run createuser' in the panel folder, then sign in.";
  assert.equal(whyNotSignedIn(failed(LOGIN, 403, { error: noOwner }), ""), noOwner);
});

test("nobody is told to check their password when the panel did not answer", () => {
  for (const error of [lineDown(LOGIN), failed(LOGIN, 502, "<html>Bad gateway</html>"), failed(LOGIN, 503, "")]) {
    assert.match(whyNotSignedIn(error, "Check the username"), /did not answer/);
  }
});

test("after too many tries the message says how long to wait", () => {
  const said = (seconds?: string) => whyNotSignedIn(failed(LOGIN, 429, { error: "Too many login attempts." }, seconds ? { "retry-after": seconds } : {}), "");
  assert.match(said("200"), /wait 4 minutes/i);
  assert.match(said("12"), /wait a minute/i);
  assert.match(said(), /wait a few minutes/i);
});

test("an answer without an explanation gets the page's own words", () => {
  assert.equal(whyNotSignedIn(failed(LOGIN, 400), "Could not sign in."), "Could not sign in.");
  assert.equal(whyNotSignedIn(failed(LOGIN, 500, "<html>"), "Could not sign in."), "Could not sign in.");
});
