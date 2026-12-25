import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import { loadPanelModule, readJson, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();
const credentials = { username: "someone", password: "a-long-password" };
// What a reverse proxy adds for a visitor from the internet.
const remote = { "x-forwarded-for": "203.0.113.7" };

beforeEach(() => {
  process.env.NODE_ENV = "development";
  write("users.json", []);
});

test("a remote visitor cannot become owner by logging in first", async () => {
  const res = await panel.request("POST", "/api/auth/login", { body: credentials, headers: remote });
  assert.deepEqual(readJson("users.json"), [], "an account was created for the visitor");
  assert.equal(res.status, 403);
  assert.match(res.body.error, /createuser/, "should say how to create the owner");
});

test("a remote visitor cannot pass as local with a forged address", async () => {
  for (const forged of ["127.0.0.1", "::1", "localhost"]) {
    const res = await panel.request("POST", "/api/auth/login", { body: credentials, headers: { "x-forwarded-for": forged } });
    assert.equal(res.status, 403, `accepted X-Forwarded-For: ${forged}`);
  }
  assert.deepEqual(readJson("users.json"), []);
});

test("a remote visitor cannot register and then be promoted to owner", async () => {
  const signUp = { ...credentials, confirmPassword: credentials.password };
  await panel.request("POST", "/api/auth/register", { body: signUp, headers: remote });
  const res = await panel.request("POST", "/api/auth/login", { body: credentials, headers: remote });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.role, "user");
  assert.equal(readJson("users.json")[0].role, "user");
});

test("the first Google sign-in from a remote visitor does not become owner", async () => {
  write("settings.json", { enableGoogleLogin: true, firebaseApiKey: "key" });
  axios.defaults.adapter = async (config) => ({
    data: { users: [{ email: "visitor@example.com", localId: "g1", emailVerified: true }] },
    status: 200, statusText: "OK", headers: {}, config,
  });
  const res = await panel.request("POST", "/api/auth/google", { body: { idToken: "token" }, headers: remote });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(readJson("users.json")[0].role, "user");
});

test("a developer on the same machine still becomes owner on first login", async () => {
  const res = await panel.request("POST", "/api/auth/login", { body: credentials });
  assert.equal(res.status, 200);
  assert.equal(res.body.user.role, "owner");
});

test("production never creates an owner from a login", async () => {
  process.env.NODE_ENV = "production";
  const res = await panel.request("POST", "/api/auth/login", { body: credentials });
  assert.equal(res.status, 401);
  assert.deepEqual(readJson("users.json"), []);
});

test("only direct loopback connections count as local", async () => {
  const { isLocalRequest } = await loadPanelModule("src/server/panel/localRequest.ts");
  const from = (remoteAddress: string | undefined, headers: object = {}) => isLocalRequest({ socket: { remoteAddress }, headers });
  for (const address of ["127.0.0.1", "127.8.8.8", "::1", "::ffff:127.0.0.1"]) assert.equal(from(address), true, address);
  for (const address of ["172.17.0.1", "192.168.1.5", "10.0.0.2", "::ffff:10.0.0.2", "203.0.113.7", "", undefined]) {
    assert.equal(from(address), false, String(address));
  }
  for (const header of ["x-forwarded-for", "x-real-ip", "forwarded", "x-forwarded-host", "cf-connecting-ip"]) {
    assert.equal(from("127.0.0.1", { [header]: "127.0.0.1" }), false, header);
  }
});
