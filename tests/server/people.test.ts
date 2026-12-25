import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { PROJECT_ROOT, SANDBOX, alice, bob, exists, loadPanelModule, localServer, owner, readJson, startPanel, write } from "../helpers/panel.ts";

const admin = { id: "admin-ann", username: "ann", role: "admin", passwordVersion: 0 };

beforeEach(() => {
  write("users.json", [owner, admin, bob, alice].map((u) => ({ ...u, password: "$2b$10$not-a-real-hash" })));
  write("servers.json", [localServer("one"), localServer("two")]);
  write("api_keys.json", []);
  write("sftp_users.json", []);
});

const panel = await startPanel();
const person = (id: string) => readJson("users.json").find((u: any) => u.id === id);
const change = (id: string, to: object) => write("users.json", readJson("users.json").map((u: any) => (u.id === id ? { ...u, ...to } : u)));
const withKey = (key: string, method: string, route: string, body?: object) =>
  panel.request(method, route, { body, headers: { authorization: `Bearer ${key}` } });
const makeKey = async (as: object, body: object = { label: "script" }) => (await panel.request("POST", "/api/system/api-keys", { as, body })).body;

test("somebody can do what they may do now, not what they could do when they signed in", async () => {
  assert.equal((await panel.request("GET", "/api/system/users", { as: admin })).status, 200);
  assert.equal((await panel.request("PUT", `/api/system/users/${admin.id}/role`, { as: owner, body: { newRole: "user" } })).status, 200);

  assert.equal((await panel.request("GET", "/api/system/users", { as: admin })).status, 403, "still an admin with the old session");
  assert.equal((await panel.request("GET", "/api/system/api-keys", { as: admin })).status, 403);
  assert.deepEqual((await panel.request("GET", "/api/servers", { as: admin })).body, [], "still sees everybody's servers");
  const { body } = await panel.request("GET", "/api/auth/me", { as: admin });
  assert.equal(body.user.role, "user");
});

test("a session ends with the password it was made with, and with the account", async () => {
  await panel.request("PUT", `/api/system/users/${bob.id}/password`, { as: owner, body: { newPassword: "something new" } });
  assert.equal((await panel.request("GET", "/api/servers", { as: bob })).status, 401);
  await panel.request("DELETE", `/api/system/users/${alice.id}`, { as: owner });
  assert.equal((await panel.request("GET", "/api/servers", { as: alice })).status, 401);
});

test("only who runs the panel sees the names of all accounts", async () => {
  assert.equal((await panel.request("GET", "/api/system/users", { as: bob })).status, 403);
  assert.equal((await panel.request("GET", "/api/system/users", { as: admin })).body.length, 4);
});

test("an API key ends when its maker is no admin any more", async () => {
  const { key } = await makeKey(admin);
  assert.equal((await withKey(key, "GET", "/api/servers")).body.length, 2);
  change(admin.id, { role: "user" });
  assert.equal((await withKey(key, "GET", "/api/servers")).status, 401);
  change(admin.id, { role: "admin" });
  await panel.request("DELETE", `/api/system/users/${admin.id}`, { as: owner });
  assert.equal((await withKey(key, "GET", "/api/servers")).status, 401);
  assert.deepEqual(readJson("api_keys.json"), [], "the key of a deleted person is still in the list");
});

test("a key is made only as it will really work", async () => {
  const wrong = async (body: object) => (await panel.request("POST", "/api/system/api-keys", { as: owner, body })).status;
  assert.equal(await wrong({ label: "a", expires_at: "next week" }), 400);
  assert.equal(await wrong({ label: "a", expires_at: "2020-01-01" }), 400);
  assert.deepEqual(readJson("api_keys.json"), []);
  assert.deepEqual((await makeKey(owner, { label: "a", expires_at: "2999-01-01" })).expires_at, "2999-01-01T00:00:00.000Z");

  write("api_keys.json", readJson("api_keys.json").map((k: any) => ({ ...k, expires_at: "next week" })));
  const { key } = await makeKey(owner);
  write("api_keys.json", readJson("api_keys.json").map((k: any) => ({ ...k, expires_at: "next week" })));
  assert.equal((await withKey(key, "GET", "/api/servers")).status, 401, "an end that nobody can read never comes");
});

test("keys that are made, used and deleted at the same time do not undo each other", async () => {
  const first = await makeKey(owner);
  const [made] = await Promise.all([
    Promise.all(Array.from({ length: 12 }, () => makeKey(owner))),
    ...Array.from({ length: 12 }, () => withKey(first.key, "GET", "/api/servers")),
    panel.request("DELETE", `/api/system/api-keys/${first.id}`, { as: owner }),
  ]);
  assert.deepEqual(readJson("api_keys.json").map((k: any) => k.id).sort(), made.map((k: any) => k.id).sort());
});

test("an account needs a name of its own, a real password and a real role", async () => {
  const make = async (body: object) => (await panel.request("POST", "/api/system/users", { as: owner, body })).status;
  const right = { username: "carol", password: "long enough", role: "user" };
  assert.equal(await make({ ...right, username: "BOB" }), 400, "nobody could tell BOB from bob");
  assert.equal(await make({ ...right, username: "   " }), 400);
  assert.equal(await make({ ...right, username: "b\u200bob" }), 400, "an invisible character");
  assert.equal(await make({ ...right, username: "x".repeat(5000) }), 400);
  assert.equal(await make({ ...right, password: "x" }), 400);
  assert.equal(await make({ ...right, role: "king" }), 400);
  assert.equal(readJson("users.json").length, 4);
  assert.equal(await make({ ...right, username: " carol " }), 200);
  assert.equal(readJson("users.json")[4].username, "carol");
});

test("people who sign up at the same moment all get their account", async () => {
  const answers = await Promise.all(["dora", "emil", "finn", "gina", "DORA"].map((username) =>
    panel.request("POST", "/api/auth/register", { body: { username, password: "secret-1", confirmPassword: "secret-1" } })));
  assert.deepEqual(answers.map((a) => a.status).sort(), [201, 201, 201, 201, 400]);
  assert.equal(readJson("users.json").length, 8);
});

test("rights are given only to people who exist, and only rights that exist", async () => {
  const give = async (userId: string, permissions: unknown) =>
    (await panel.request("POST", "/api/servers/one/subusers", { as: bob, body: { userId, permissions } })).status;
  assert.equal(await give("nobody", ["start"]), 400);
  assert.equal(await give(alice.id, ["everything"]), 400);
  assert.equal(await give(alice.id, undefined), 400);
  assert.equal(await give(bob.id, ["start"]), 400, "it is his server");
  assert.equal(readJson("servers.json")[0].subUsers, undefined);
  assert.equal(await give(alice.id, ["start", "files"]), 200);
  assert.deepEqual(readJson("servers.json")[0].subUsers, [{ userId: alice.id, permissions: ["start", "files"] }]);
});

test("who loses the right to the files can not come back with the server's SFTP password", async () => {
  const give = (permissions: string[]) => panel.request("POST", "/api/servers/one/subusers", { as: bob, body: { userId: alice.id, permissions } });
  const sftp = () => readJson("sftp_users.json").map((u: any) => u.serverId);
  const newPasswords = () => write("sftp_users.json", [{ serverId: "one", username: "one", password: "x" }, { serverId: "two", username: "two", password: "x" }]);

  await give(["start", "files"]);
  newPasswords();
  assert.equal((await give(["files"])).body.sftpEnded, false);
  assert.deepEqual(sftp(), ["one", "two"], "she can still read the files, so nothing has to end");
  assert.equal((await give(["start"])).body.sftpEnded, true);
  assert.deepEqual(sftp(), ["two"]);

  newPasswords();
  await panel.request("DELETE", `/api/servers/one/subusers/${alice.id}`, { as: bob });
  assert.deepEqual(sftp(), ["one", "two"], "she did not know this password");
  await give(["files"]);
  await panel.request("DELETE", `/api/servers/one/subusers/${alice.id}`, { as: bob });
  assert.deepEqual(sftp(), ["two"]);
});

test("an SFTP password ends when somebody who may know it can no longer read the files", async () => {
  const as = (made?: { id: string }) => (made ? { madeBy: made.id } : {}); // without a maker: from before this was written down
  const passwords = (one: object, two: object) =>
    write("sftp_users.json", [{ serverId: "one", username: "one", ...one }, { serverId: "two", username: "two", ...two }]);
  const left = () => readJson("sftp_users.json").map((u: any) => u.serverId);
  const doIt = async (method: string, route: string, body?: object, who: object = owner) => {
    const answer = await panel.request(method, route, { as: who, body });
    assert.equal(answer.status, 200, `${route}: ${answer.raw}`);
    return answer.body.sftpEnded;
  };

  passwords(as(admin), as(bob));
  assert.equal(await doIt("PUT", `/api/system/users/${admin.id}/role`, { newRole: "user" }), 1);
  assert.deepEqual(left(), ["two"], "she made the first one, and is no admin any more");
  change(admin.id, { role: "admin" });
  write("servers.json", [localServer("one", { owner: admin.id }), localServer("two")]);
  passwords(as(admin), as());
  await doIt("PUT", `/api/system/users/${admin.id}/role`, { newRole: "user" });
  assert.deepEqual(left(), ["one"], "her own server stays hers, and she may know the other password");

  write("servers.json", [localServer("one"), localServer("two")]);
  passwords(as(admin), as(bob));
  assert.equal(await doIt("PUT", `/api/system/users/${bob.id}/password`, { newPassword: "something new" }), 1);
  assert.deepEqual(left(), ["one"], "a new password throws out whoever got in with the old one");
  passwords(as(), as(admin));
  await doIt("PUT", `/api/system/users/${bob.id}/password`, { newPassword: "something else" });
  assert.deepEqual(left(), ["two"]);

  passwords(as(bob), as(bob));
  assert.equal(await doIt("PUT", "/api/servers/one/owner", { owner: alice.id }), true);
  assert.deepEqual(left(), ["two"], "bob has no more to do with the first server");
  write("servers.json", [localServer("one"), localServer("two", { subUsers: [{ userId: alice.id, permissions: ["files"] }] })]);
  await doIt("PUT", "/api/servers/two/owner", { owner: alice.id });
  assert.deepEqual([left(), readJson("servers.json")[1].subUsers], [[], []], "an owner is not also somebody with some rights");

  write("servers.json", [localServer("one"), localServer("two", { owner: alice.id })]);
  passwords(as(admin), as(admin));
  await doIt("DELETE", `/api/system/users/${bob.id}`);
  assert.deepEqual(left(), ["two"], "it was his server, whoever made its password");
  change(admin.id, { role: "admin" });
  await doIt("DELETE", `/api/system/users/${admin.id}`);
  assert.deepEqual(left(), []);
});

test("somebody who changes their own password ends the SFTP passwords they made", async () => {
  const bcrypt = (await import("bcryptjs")).default;
  change(bob.id, { password: await bcrypt.hash("the old one", 4) });
  assert.equal((await panel.request("POST", "/api/servers/one/sftp", { as: bob })).status, 200);
  assert.equal((await panel.request("POST", "/api/servers/two/sftp", { as: owner })).status, 200);
  assert.deepEqual(readJson("sftp_users.json").map((u: any) => u.madeBy), [bob.id, owner.id]);
  assert.equal((await panel.request("PUT", "/api/auth/password", { as: bob, body: { oldPassword: "the old one", newPassword: "the new one" } })).body.sftpEnded, 1);
  assert.deepEqual(readJson("sftp_users.json").map((u: any) => u.serverId), ["two"]);
  await panel.request("POST", "/api/servers/two/sftp", { as: admin });
  assert.equal(readJson("sftp_users.json")[0].madeBy, admin.id);
});

test("a server is given only to somebody who exists, and the activity list says so", async () => {
  write("audit.json", []);
  const give = async (to: unknown) => (await panel.request("PUT", "/api/servers/one/owner", { as: owner, body: { owner: to } })).status;
  assert.equal(await give("nobody-at-all"), 400);
  assert.equal(await give({ id: alice.id }), 400);
  assert.equal(readJson("servers.json")[0].owner, bob.id);
  assert.equal(await give(alice.id), 200);
  assert.equal(readJson("servers.json")[0].owner, alice.id);
  assert.deepEqual(readJson("audit.json").map((e: any) => [e.action, e.targetId, e.details]), [["server_owner_changed", "one", '"alice" owns it now. Before it was "bob".']]);
});

test("an API key runs servers and accounts, but cannot make itself at home", async () => {
  const { key, id } = await makeKey(owner);
  const refused: [string, string, object?][] = [
    ["POST", "/api/system/api-keys", { label: "another" }],
    ["DELETE", `/api/system/api-keys/${id}`],
    ["POST", "/api/system/users", { username: "mallory", password: "long enough", role: "admin" }],
    ["PUT", `/api/system/users/${bob.id}/role`, { newRole: "admin" }],
    ["PUT", `/api/system/users/${admin.id}/password`, { newPassword: "long enough" }],
    ["DELETE", `/api/system/users/${admin.id}`],
    ["PUT", "/api/system/settings", { firebaseApiKey: "mine" }],
    ["PUT", "/api/auth/password", { oldPassword: "x", newPassword: "long enough" }],
    ["PUT", "/api/auth/username", { newUsername: "mallory" }],
    ["POST", "/api/auth/2fa/setup"],
    ["POST", "/api/auth/2fa/enable", { code: "123456" }],
    ["POST", "/api/auth/2fa/disable", { code: "123456" }],
  ];
  for (const [method, route, body] of refused) {
    const answer = await withKey(key, method, route, body);
    assert.equal(answer.status, 403, `${method} ${route}: ${answer.raw}`);
    assert.match(answer.body.error, /API key/);
  }
  assert.equal(readJson("api_keys.json").length, 1);

  const { body: carol } = await withKey(key, "POST", "/api/system/users", { username: "carol", password: "long enough", role: "user" });
  assert.equal((await withKey(key, "PUT", `/api/system/users/${carol.id}/password`, { newPassword: "another one" })).status, 200);
  assert.equal((await withKey(key, "DELETE", `/api/system/users/${carol.id}`)).status, 200);
  assert.equal((await withKey(key, "PUT", "/api/system/settings", { panelName: "Mill" })).status, 200);
});

test("only the owner says through which Google project people sign in", async () => {
  write("settings.json", { enableGoogleLogin: true, firebaseApiKey: "the owner's", panelName: "Mill" });
  const save = async (as: object, body: object) => (await panel.request("PUT", "/api/system/settings", { as, body })).status;
  // With a project of their own, somebody can say that they are anybody.
  for (const body of [{ firebaseApiKey: "mine" }, { firebaseProjectId: "mine" }, { enableGoogleLogin: false }]) assert.equal(await save(admin, body), 403);
  assert.equal(readJson("settings.json").firebaseApiKey, "the owner's");
  assert.equal(await save(admin, { panelName: "Mine", enableGoogleLogin: true, firebaseApiKey: "the owner's" }), 200, "nothing of it changes");
  assert.equal(await save(owner, { firebaseApiKey: "a new one" }), 200);
  assert.deepEqual([readJson("settings.json").firebaseApiKey, readJson("settings.json").panelName], ["a new one", "Mine"]);
});

test("two-step sign-in that is on cannot be moved to another phone without a code", async () => {
  const { generateTotpCode, generateBase32Secret } = await loadPanelModule("src/server/accounts/totp.ts");
  const [old, other] = [generateBase32Secret(), generateBase32Secret()];
  change(bob.id, { twoFactorEnabled: true, twoFactorSecret: old, twoFactorTempSecret: other });
  const setup = await panel.request("POST", "/api/auth/2fa/setup", { as: bob });
  assert.deepEqual([setup.status, setup.body.secret], [400, undefined]);
  assert.match(setup.body.error, /turn it off first/i);
  assert.equal((await panel.request("POST", "/api/auth/2fa/enable", { as: bob, body: { code: generateTotpCode(other) } })).status, 400);
  assert.equal(person(bob.id).twoFactorSecret, old);
});

test("a deleted person is gone from other people's servers, and their own servers stay", async () => {
  await panel.request("POST", "/api/servers/two/subusers", { as: bob, body: { userId: alice.id, permissions: ["start"] } });
  await panel.request("DELETE", `/api/system/users/${alice.id}`, { as: owner });
  assert.deepEqual(readJson("servers.json")[1].subUsers, []);
  await panel.request("DELETE", `/api/system/users/${bob.id}`, { as: owner });
  assert.equal(readJson("servers.json").length, 2);
});

test("signing in: capitals in the name do not matter, and only wrong tries count", async () => {
  const bcrypt = (await import("bcryptjs")).default;
  change(bob.id, { password: await bcrypt.hash("right one", 4) });
  const signIn = async (from: string, username: string, password: string) =>
    (await panel.request("POST", "/api/auth/login", { body: { username, password }, headers: { "x-forwarded-for": from } })).status;

  for (let i = 0; i < 14; i++) assert.equal(await signIn("203.0.113.1", i % 2 ? "Bob" : "bob", "right one"), 200, `try ${i + 1}`);
  const wrong = [];
  for (let i = 0; i < 13; i++) wrong.push(await signIn("203.0.113.2", "bob", "wrong"));
  assert.deepEqual(wrong, [...Array(12).fill(401), 429]);
  assert.equal(await signIn("203.0.113.2", "bob", "right one"), 429);
  assert.deepEqual((await Promise.all(Array.from({ length: 30 }, () => signIn("203.0.113.3", "bob", "wrong")))).filter((s) => s === 401).length, 12);

  write("users.json", [...readJson("users.json"), { ...person(bob.id), id: "other", username: "BOB" }]);
  assert.equal(await signIn("203.0.113.4", "Bob", "right one"), 401, "it could be either of the two");
  assert.equal(await signIn("203.0.113.4", "bob", "right one"), 200);
});

test("everybody needs a password of 8 letters, whoever makes the account", async () => {
  const signUp = async (password: string) =>
    (await panel.request("POST", "/api/auth/register", { body: { username: "dora", password, confirmPassword: password }, headers: { "x-forwarded-for": "203.0.113.9" } })).status;
  assert.equal(await signUp("7-chars"), 400);
  assert.equal(await signUp("8-chars!"), 201);
});

test("a code of the authenticator app works once", async () => {
  const bcrypt = (await import("bcryptjs")).default;
  const { generateTotpCode, generateBase32Secret } = await loadPanelModule("src/server/accounts/totp.ts");
  const secret = generateBase32Secret();
  // The codes of the step before, of now and of the next one are all accepted, so this does not depend on the second it runs in.
  const [before, now, next] = [-1, 0, 1].map((offset) => generateTotpCode(secret, offset));
  const withCode = async (code: string) => {
    const from = { "x-forwarded-for": `198.51.100.${++address}` };
    const { body } = await panel.request("POST", "/api/auth/login", { body: { username: "bob", password: "right one" }, headers: from });
    return (await panel.request("POST", "/api/auth/2fa/verify-login", { body: { pendingToken: body.pendingToken, code }, headers: from })).status;
  };
  let address = 0;
  change(bob.id, { password: await bcrypt.hash("right one", 4), twoFactorTempSecret: secret });

  assert.equal((await panel.request("POST", "/api/auth/2fa/enable", { as: bob, body: { code: before } })).status, 200);
  assert.equal(await withCode(before), 401, "it was used to turn this on");
  assert.deepEqual((await Promise.all([withCode(now), withCode(now), withCode(now)])).sort(), [200, 401, 401], "three at the same moment");
  assert.equal(await withCode(before), 401, "older than the last one");
  assert.equal((await panel.request("POST", "/api/auth/2fa/disable", { as: bob, body: { code: now } })).status, 401, "whoever saw it could turn this off");
  assert.equal((await panel.request("POST", "/api/auth/2fa/disable", { as: bob, body: { code: next } })).status, 200);
});

test("nobody can go on trying codes for an account, however many addresses they have", async () => {
  const bcrypt = (await import("bcryptjs")).default;
  const { generateTotpCode, generateBase32Secret } = await loadPanelModule("src/server/accounts/totp.ts");
  const secret = generateBase32Secret();
  const eve = { id: "eve", username: "eve", role: "user" };
  write("users.json", [...readJson("users.json"), { ...eve, password: await bcrypt.hash("right one", 4), twoFactorEnabled: true, twoFactorSecret: secret }]);
  let address = 0;
  const signIn = async (code: string) => {
    const headers = { "x-forwarded-for": `2001:db8:1:1::${(++address).toString(16)}` };
    const { body } = await panel.request("POST", "/api/auth/login", { body: { username: "eve", password: "right one" }, headers });
    return await panel.request("POST", "/api/auth/2fa/verify-login", { body: { pendingToken: body.pendingToken, code }, headers });
  };

  for (let i = 0; i < 5; i++) assert.equal((await signIn(`abc${i}`)).status, 401);
  assert.equal((await signIn(generateTotpCode(secret, -1))).status, 200, "a few wrong ones do no harm");

  await Promise.all(Array.from({ length: 40 }, (_, i) => signIn(`abc${i}`)));
  const { status, body } = await signIn(generateTotpCode(secret));
  assert.equal(status, 401, "one of so many tries would hit sooner or later");
  assert.match(body.error, /wait/i, "and whoever has the right code is told why it does not work now");
  assert.equal((await panel.request("POST", "/api/auth/2fa/disable", { as: eve, body: { code: generateTotpCode(secret) } })).status, 401);

  const newPhone = generateBase32Secret();
  change(eve.id, { twoFactorSecret: newPhone, twoFactorUsedStep: undefined });
  assert.equal((await signIn(generateTotpCode(newPhone, -1))).status, 200, "nobody has guessed at the codes of a new phone");
  await Promise.all(Array.from({ length: 10 }, (_, i) => signIn(`abc${i}`)));
  assert.equal((await signIn(generateTotpCode(newPhone))).status, 401);
  change(eve.id, { passwordVersion: 1 });
  assert.equal((await signIn(generateTotpCode(newPhone))).status, 200, "whoever guessed does not know the new password");
});

test("whoever typed too many wrong codes waits ten minutes, also when the machine's clock is put right meanwhile", async (t) => {
  const { generateTotpCode, generateBase32Secret } = await loadPanelModule("src/server/accounts/totp.ts");
  const secret = generateBase32Secret();
  change(bob.id, { twoFactorEnabled: true, twoFactorSecret: secret, twoFactorUsedStep: 0 });
  const turnOff = (code: string) => panel.request("POST", "/api/auth/2fa/disable", { as: bob, body: { code } });
  const [now, passed] = [Date.now, performance.now.bind(performance)];
  let ahead = 60 * 60_000, later = 0;
  t.mock.method(Date, "now", () => now() + ahead + later);
  t.mock.method(performance, "now", () => passed() + later);

  for (let i = 0; i < 10; i++) await turnOff(`abc${i}`);
  ahead = 0;
  later = 9 * 60_000;
  assert.match((await turnOff(generateTotpCode(secret))).body.error, /wait/i, "only nine minutes have passed");
  later = 10 * 60_000 + 1000;
  const { status, body } = await turnOff(generateTotpCode(secret));
  assert.equal(status, 200, body.error);
});

test("a clock that was wrong for a while does not lock anybody out", async () => {
  const { generateTotpCode, generateBase32Secret } = await loadPanelModule("src/server/accounts/totp.ts");
  const secret = generateBase32Secret();
  const nextYear = Math.floor(Date.now() / 30_000) + 1_000_000;
  change(bob.id, { twoFactorEnabled: true, twoFactorSecret: secret, twoFactorUsedStep: nextYear });
  assert.equal((await panel.request("POST", "/api/auth/2fa/disable", { as: bob, body: { code: generateTotpCode(secret) } })).status, 200);
});

test("an owner who lost the phone gets back in from the machine itself", () => {
  const createUser = (username: string, password: string) => spawnSync(process.execPath,
    ["--import", import.meta.resolve("tsx"), path.join(PROJECT_ROOT, "scripts/createuser.ts")],
    { cwd: SANDBOX, encoding: "utf8", env: { ...process.env, EMBERHELM_OWNER_USER: username, EMBERHELM_OWNER_PASS: password } });

  change(owner.id, { twoFactorEnabled: true, twoFactorSecret: "ABC", twoFactorUsedStep: 1 });
  assert.equal(createUser("boss", "7-chars").status, 1);
  assert.equal(person(owner.id).twoFactorEnabled, true);

  const { status, stdout } = createUser("boss", "a new password");
  assert.equal(status, 0, stdout);
  assert.match(stdout, /two-step sign-in .* off/i);
  const { twoFactorEnabled, twoFactorSecret, twoFactorUsedStep, passwordVersion } = person(owner.id);
  assert.deepEqual([twoFactorEnabled, twoFactorSecret, twoFactorUsedStep, passwordVersion], [false, undefined, undefined, 1]);
  assert.doesNotMatch(createUser("boss", "another password").stdout, /two-step/i, "there was nothing to turn off");
});

test("what is done about people and keys is in the activity list", async () => {
  write("audit.json", []);
  const { body } = await panel.request("POST", "/api/system/users", { as: owner, body: { username: "carol", password: "long enough", role: "user" } });
  const on = `/api/system/users/${body.id}`;
  await panel.request("PUT", `${on}/quota`, { as: owner, body: { maxServers: 2 } });
  await panel.request("PUT", `${on}/role`, { as: owner, body: { newRole: "admin" } });
  await panel.request("PUT", `${on}/password`, { as: owner, body: { newPassword: "another one" } });
  await panel.request("POST", "/api/servers/one/subusers", { as: bob, body: { userId: body.id, permissions: ["start"] } });
  await panel.request("DELETE", `/api/servers/one/subusers/${body.id}`, { as: bob });
  await panel.request("DELETE", on, { as: owner });
  await panel.request("DELETE", `/api/system/api-keys/${(await makeKey(owner)).id}`, { as: owner });
  for (let i = 0; i < 2; i++) await panel.request("PUT", "/api/system/settings", { as: owner, body: { panelName: "Mill" } });
  await panel.request("POST", "/api/servers/one/sftp", { as: bob });
  const { body: list } = await panel.request("GET", "/api/system/activity", { as: owner });
  const actions = (list.events ?? list.entries ?? list.logs).map((e: any) => e.action).reverse();
  assert.deepEqual(actions, ["user_created", "user_limits_changed", "user_role_changed", "user_password_set", "access_given",
    "access_removed", "user_deleted", "api_key_created", "api_key_deleted", "settings_changed", "sftp_password_created"]);
});

test("what a panel left unfinished is deleted at its next start, and nothing else", async () => {
  const { clearUnfinishedWork } = await loadPanelModule("src/server/files/backups.ts");
  write("temp/unpack-old/level.dat", "x");
  write("backups/one/half.zip.part", "x");
  write("backups/one/whole.zip", "x");
  const lastWeek = new Date(Date.now() - 7 * 86400_000);
  for (const f of ["temp/unpack-old", "backups/one/half.zip.part", "backups/one/whole.zip"]) fs.utimesSync(path.join(SANDBOX, ".data", f), lastWeek, lastWeek);
  write("temp/upload-of-now", "x");
  write("backups/one/being-made.zip.part", "x");
  write("audit.json", []);
  await clearUnfinishedWork(Date.now() - 60_000);
  assert.deepEqual(readJson("audit.json").map((e: any) => [e.action, e.targetId, e.details]), [["backup_cut_off", "one",
    'The backup "half.zip" was not finished, because the panel stopped while making it. It was deleted, so this backup does not exist.']]);
  assert.equal(exists("temp/unpack-old"), false);
  assert.equal(exists("backups/one/half.zip.part"), false);
  assert.deepEqual([exists("backups/one/whole.zip"), exists("temp/upload-of-now"), exists("backups/one/being-made.zip.part")], [true, true, true]);
});

test("limits: an admin sets those of ordinary people, never their own or another admin's", async () => {
  const ben = { id: "admin-ben", username: "ben", role: "admin", passwordVersion: 0 };
  write("users.json", [...readJson("users.json"), ben]);
  const limit = (as: object, id: string, maxServers: number) => panel.request("PUT", `/api/system/users/${id}/quota`, { as, body: { maxServers, maxRamGb: 0, maxDiskGb: 0 } });
  assert.equal((await limit(owner, admin.id, 1)).status, 200);
  for (const id of [admin.id, ben.id]) {
    const { status, body } = await limit(admin, id, 0);
    assert.equal(status, 403, id);
    assert.match(body.error, /Only the panel's owner/);
  }
  assert.equal(person(admin.id).quota.maxServers, 1);
  assert.equal((await limit(admin, bob.id, 3)).status, 200);
  assert.equal(person(bob.id).quota.maxServers, 3);
});
