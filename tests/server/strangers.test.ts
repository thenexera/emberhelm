import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import axios from "axios";
import jwt from "jsonwebtoken";
import { bob, loadPanelModule, localServer, owner, read, readJson, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();
const from = (address: string) => ({ "x-forwarded-for": address });

beforeEach(() => {
  write("users.json", [owner, bob].map((u) => ({ ...u, password: "$2b$10$not-a-real-hash" })));
  write("servers.json", [localServer("one")]);
  write("settings.json", {});
  write("audit.json", []);
});

test("another way to write the same address does not give new guesses", async () => {
  const guess = async (route: string) =>
    (await panel.request("POST", route, { body: { username: "bob", password: "wrong" }, headers: from("203.0.113.20") })).status;
  for (let i = 0; i < 12; i++) assert.equal(await guess("/api/auth/login"), 401);
  for (const spelling of ["/api/auth/login", "/api/auth/LOGIN", "/api/auth/login/", "/API/Auth/Login/", "/api/auth/login?x=1"]) {
    assert.equal(await guess(spelling), 429, spelling);
  }
});

test("an address that was refused too often is let in again after its time, also when the clock is put right meanwhile", async (t) => {
  const guess = async () => (await panel.request("POST", "/api/auth/login", { body: { username: "bob", password: "wrong" }, headers: from("203.0.113.40") }));
  const [now, passed] = [Date.now, performance.now.bind(performance)];
  let ahead = 24 * 60 * 60_000, later = 0;
  t.mock.method(Date, "now", () => now() + ahead + later);
  t.mock.method(performance, "now", () => passed() + later);

  for (let i = 0; i < 12; i++) assert.equal((await guess()).status, 401);
  ahead = 0;
  assert.equal((await guess()).status, 429);
  later = 5 * 60_000 + 1000;
  assert.equal((await guess()).status, 401, "the five minutes are over");
});

test("a stranger cannot fill the activity list with long names", async () => {
  await panel.request("POST", "/api/auth/login", { body: { username: "x".repeat(50_000), password: "wrong" }, headers: from("203.0.113.21") });
  const entry = readJson("audit.json").find((e: any) => e.actorName.startsWith("xxx"));
  assert.equal(entry.action, "auth_login_failed");
  assert.ok(JSON.stringify(entry).length < 2_000, `${JSON.stringify(entry).length} characters for one entry`);
});

test("only somebody who is signed in may send much at once", async () => {
  const much = (body: object, more: object) => panel.request("POST", "/api/servers/one/files/save", { body, ...more });
  const file = { filePath: "big.txt", content: "x".repeat(1_000_000) };
  const stranger = await much(file, {});
  assert.equal(stranger.status, 413);
  assert.match(stranger.body.error, /too much/i);
  assert.equal((await much(file, { headers: { authorization: "Bearer of a session that has ended" } })).status, 401, "they have to sign in again, not to send less");
  assert.equal((await panel.request("POST", "/api/auth/login", { body: { username: "x".repeat(300_000), password: "x" } })).status, 413);
  const saved = await much(file, { as: bob });
  assert.equal(saved.status, 200, String(saved.raw));
  assert.equal(read("servers/one/big.txt").length, 1_000_000);
});

test("a request that cannot be read is answered in words", async () => {
  const { status, body } = await panel.request("POST", "/api/auth/login", { headers: { "content-type": "application/json" }, form: '{"broken"' as any });
  assert.equal(status, 400);
  assert.equal(typeof body?.error, "string");
});

const googleSays = (more: object = {}) => {
  axios.defaults.adapter = async (config) => {
    const name = JSON.parse(config.data).idToken;
    return { data: { users: [{ email: `${name}@example.com`, localId: `google-${name}`, emailVerified: true, ...more }] }, status: 200, statusText: "OK", headers: {}, config };
  };
};
const withGoogle = (name: string) => panel.request("POST", "/api/auth/google", { body: { idToken: name }, headers: from("203.0.113.22") });

test("Google opens no new account while signing up is turned off", async () => {
  googleSays();
  write("settings.json", { enableGoogleLogin: true, firebaseApiKey: "key", enableRegistration: false });
  const { status, body } = await withGoogle("visitor");
  assert.equal(status, 403);
  assert.match(body.error, /sign.*up|new accounts/i);
  assert.equal(readJson("users.json").length, 2);

  write("users.json", [owner, { ...bob, email: "BOB@example.com" }]);
  assert.equal((await withGoogle("bob")).body.user.id, bob.id, "who has an account gets in");
});

test("an address that Google has not checked opens nobody's account", async () => {
  write("settings.json", { enableGoogleLogin: true, firebaseApiKey: "key" });
  write("users.json", [{ ...owner, email: "boss@example.com" }]);
  for (const emailVerified of [false, undefined]) {
    googleSays({ emailVerified });
    assert.equal((await withGoogle("boss")).status, 401, String(emailVerified));
  }
});

test("people who come from Google at the same moment all keep their account", async () => {
  googleSays();
  write("settings.json", { enableGoogleLogin: true, firebaseApiKey: "key" });
  const names = ["ana", "ben", "cem", "dia", "eva", "fin", "gus", "bob"];
  const answers = await Promise.all(names.map(withGoogle));
  assert.deepEqual(answers.map((a) => a.status), names.map(() => 200));
  const saved = readJson("users.json");
  assert.equal(saved.length, 2 + names.length);
  assert.equal(new Set(saved.map((u: any) => u.username.toLowerCase())).size, saved.length, "two of them have the same name");
  for (const { body } of answers) {
    assert.equal((await panel.request("GET", "/api/auth/me", { headers: { authorization: `Bearer ${body.token}` } })).status, 200);
  }
});

test("somebody who makes an account without help is in the activity list, once", async () => {
  googleSays();
  write("settings.json", { enableGoogleLogin: true, firebaseApiKey: "key" });
  const password = "long enough";
  await panel.request("POST", "/api/auth/register", { body: { username: "dora", password, confirmPassword: password }, headers: from("203.0.113.23") });
  await withGoogle("emil");
  await withGoogle("emil");
  const made = readJson("audit.json").filter((e: any) => e.action === "user_registered").reverse();
  assert.deepEqual(made.map((e: any) => [e.actorName, e.category, e.ip]), [["dora", "auth", "203.0.113.23"], ["emil", "auth", "203.0.113.22"]]);
  assert.match(made[1].details, /Google/);
});

test("a secret that stands in the examples opens nothing", async () => {
  const { getJwtSecret } = await loadPanelModule("src/server/accounts/jwt.ts");
  for (const known of ["change-me-to-a-strong-random-secret", "your-secure-random-jwt-secret"]) {
    process.env.JWT_SECRET = ` ${known} `;
    const forged = jwt.sign(owner, known);
    assert.equal((await panel.request("GET", "/api/system/users", { headers: { authorization: `Bearer ${forged}` } })).status, 401, known);
    assert.notEqual(getJwtSecret(), known);
  }
  process.env.JWT_SECRET = "a secret of our own";
  assert.equal(getJwtSecret(), "a secret of our own");
  delete process.env.JWT_SECRET;
});
