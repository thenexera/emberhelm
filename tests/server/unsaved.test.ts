// On a full disk nothing can be saved. Whoever asks for it is told so, and the panel goes on.
import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import axios from "axios";
import bcrypt from "bcryptjs";
import fsExtra from "fs-extra";
import { PROJECT_ROOT, SANDBOX, bob, listen, loadPanelModule, localServer, onClose, owner, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();
const REQUESTS: [string, string, any, object?][] = [
  ["POST", "/auth/register", null, { username: "visitor", password: "a-test-password", confirmPassword: "a-test-password" }],
  ["PUT", "/auth/username", bob, { newUsername: "bobby" }],
  ["PUT", "/auth/password", bob, { oldPassword: "the old one", newPassword: "the new one" }],
  ["POST", "/auth/2fa/setup", bob, {}],
  ["POST", "/auth/2fa/enable", bob, { code: "123456" }],
  ["POST", "/auth/2fa/disable", bob, { code: "123456" }],
  ["PUT", "/system/settings", owner, { panelName: "Home" }],
  ["DELETE", "/system/activity", owner],
  ["POST", "/servers", owner, { name: "new", ram: 1, port: 26999, type: "NODEJS", version: "20" }],
  ["PUT", "/servers/one/ipalias", owner, { ipAlias: "play.example.org" }],
  ["PUT", "/servers/one/owner", owner, { owner: owner.id }],
  ["PUT", "/servers/one/auto-restart", owner, { autoRestart: true }],
  ["PUT", "/servers/one/suspend", owner, { suspendDuration: "24_hours" }],
  ["PUT", "/servers/one/resources", owner, { ram: 2, cpu: 100, disk: 10 }],
  ["POST", "/servers/one/schedules", owner, { type: "backup", name: "x", intervalMinutes: 60 }],
];

const fillTheDisk = (t: any) => {
  const full = () => { throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }); };
  for (const write of ["writeJson", "writeFile"]) t.mock.method(fsExtra, write as any, async () => full());
  t.mock.method(fs, "writeSync", full); // not even the lock of a file
};

test("whoever asks for something that cannot be saved gets an answer", { timeout: 50_000 }, async (t) => {
  write("users.json", [owner, { ...bob, password: await bcrypt.hash("the old one", 4) }]);
  write("servers.json", [localServer("one", { port: 26100 })]);
  fillTheDisk(t);
  const silent: string[] = [];
  for (const [method, route, as, body] of REQUESTS) {
    const answer = await Promise.race([
      panel.request(method, `/api${route}`, { as, body }),
      new Promise<null>((give) => setTimeout(() => give(null), 1500)),
    ]);
    if (!answer) silent.push(`${method} ${route}`);
    else assert.ok(answer.status >= 400, `${method} ${route} says ${answer.status}, but nothing was saved`);
  }
  assert.deepEqual(silent, [], "no answer");
});

test("on a full disk people with two-step sign-in still get in to make room, and each code works once", async (t) => {
  const { generateTotpCode, generateBase32Secret } = await loadPanelModule("src/server/accounts/totp.ts");
  const secret = generateBase32Secret();
  write("users.json", [{ ...owner, username: "boss", password: await bcrypt.hash("the right one", 4), twoFactorEnabled: true, twoFactorSecret: secret }]);
  fillTheDisk(t);
  const known = { username: "boss", password: "the right one" };
  const [first, second] = [0, 1].map((offset) => generateTotpCode(secret, offset));
  const verify = async (code: string) => {
    const { pendingToken } = (await panel.request("POST", "/api/auth/login", { body: known })).body;
    return await panel.request("POST", "/api/auth/2fa/verify-login", { body: { pendingToken, code } });
  };

  assert.equal((await verify("000 00x")).status, 401);
  const { status, body } = await verify(first);
  assert.equal(status, 200, body.error);
  assert.match((await verify(first)).body.error, /used already/, "whoever saw it could use it again");
  assert.equal((await verify(second)).status, 200);
  assert.equal((await verify(second)).status, 401);
});

test("on a full disk people whom the panel knows get in with Google, and nobody else", async (t) => {
  let name = "boss";
  axios.defaults.adapter = async (config) =>
    ({ data: { users: [{ email: `${name}@example.com`, localId: `google-${name}`, emailVerified: true, photoUrl: "https://example.com/face.png" }] }, status: 200, statusText: "OK", headers: {}, config }) as any;
  write("settings.json", { enableGoogleLogin: true, firebaseApiKey: "key" });
  write("users.json", [{ ...owner, email: "boss@example.com", googleId: "google-boss" }]); // a face would be added, if it could be saved
  fillTheDisk(t);
  const signIn = () => panel.request("POST", "/api/auth/google", { body: { idToken: name } });

  const { status, body } = await signIn();
  assert.equal(status, 200, body.error);
  assert.equal((await panel.request("GET", "/api/auth/me", { headers: { authorization: `Bearer ${body.token}` } })).body.user.id, owner.id);
  name = "visitor";
  const newcomer = await signIn();
  assert.ok(newcomer.status >= 400 && !newcomer.body.token, "an account that was not saved is none");
});

test("a mistake that cannot be written down does not end the panel", { skip: process.platform === "win32", timeout: 50_000 }, async () => {
  const home = path.join(SANDBOX, "home");
  fs.mkdirSync(path.join(home, "crash.log"), { recursive: true }); // nothing can be written into it, as on a full disk
  const free = await listen(() => {}); // a port that is free a moment later
  const port = String(Number(new URL(free).port) + 1);
  const mistake = `data:text/javascript,process.on("SIGUSR2", () => { Promise.reject(new Error("a mistake")); })`;
  const running = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), "--import", mistake, path.join(PROJECT_ROOT, "src/server/index.ts")],
    { cwd: home, stdio: "ignore", env: { ...process.env, PORT: port, PANEL_TYPE: "main", JWT_SECRET: "only for this test, only for this test", DISABLE_BACKGROUND_WORKERS: "true" } });
  onClose(() => running.kill("SIGKILL"));
  const answers = () => fetch(`http://127.0.0.1:${port}/api/health`).then((res) => res.ok, () => false);
  for (let i = 0; i < 100 && !(await answers()); i++) await new Promise((r) => setTimeout(r, 200));
  assert.ok(await answers(), "the panel did not start");
  running.kill("SIGUSR2");
  await new Promise((r) => setTimeout(r, 1000));
  assert.equal(running.exitCode, null, "the panel has ended");
  assert.ok(await answers());
});
