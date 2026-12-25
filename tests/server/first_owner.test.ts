// The owner's name and password that the installer hands over are for the very first start only.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import bcrypt from "bcryptjs";
import { bob, loadPanelModule, owner, readJson, write } from "../helpers/panel.ts";

const { ensureFirstOwner } = await loadPanelModule("src/server/accounts/firstOwner.ts");
const start = (env: Record<string, string>) => ensureFirstOwner(env);
const HANDED_OVER = { EMBERHELM_OWNER_USER: "admin", EMBERHELM_OWNER_PASS: "typed at installation" };
beforeEach(() => write("users.json", []));

test("the first start creates the owner, who can sign in with that password", async () => {
  await start(HANDED_OVER);
  const [created, ...others] = readJson("users.json");
  assert.deepEqual([created.username, created.role, others.length], ["admin", "owner", 0]);
  assert.ok(await bcrypt.compare(HANDED_OVER.EMBERHELM_OWNER_PASS, created.password));
});

test("a password that the owner has changed since stays changed, and nobody is signed out", async () => {
  const people = [{ ...owner, username: "Admin", password: await bcrypt.hash("my own", 4), passwordVersion: 3 }, { ...bob, password: "x" }];
  write("users.json", people);
  await start(HANDED_OVER);
  assert.deepEqual(readJson("users.json"), people);
});

test("an owner who has taken another name is not replaced", async () => {
  const people = [{ ...owner, password: "x" }];
  write("users.json", people);
  await start(HANDED_OVER);
  assert.deepEqual(readJson("users.json"), people);
});

test("a panel that has accounts but no owner gets one, and keeps the others", async () => {
  write("users.json", [{ ...bob, password: "x" }, { id: "a", username: "ADMIN", role: "user", password: "old", passwordVersion: 1 }]);
  await start(HANDED_OVER);
  const [first, second, ...others] = readJson("users.json");
  assert.deepEqual(first, { ...bob, password: "x" });
  assert.deepEqual([second.id, second.role, second.passwordVersion, others.length], ["a", "owner", 2, 0]);
  assert.ok(await bcrypt.compare(HANDED_OVER.EMBERHELM_OWNER_PASS, second.password));
});

test("without a name or a password nothing happens", async () => {
  for (const env of [{}, { EMBERHELM_OWNER_USER: "admin" }, { EMBERHELM_OWNER_PASS: "secret words" }]) await start(env as Record<string, string>);
  assert.deepEqual(readJson("users.json"), []);
});

test("an account file that cannot be read is left as it is", async () => {
  const fs = await import("node:fs");
  await new Promise((next) => setTimeout(next, 100)); // the last copy is made
  fs.rmSync(".data/users.json.last", { force: true }); // what can take its place is told in records.test.ts
  write("users.json", "{ half a fi");
  await start(HANDED_OVER);
  assert.equal(fs.readFileSync(".data/users.json", "utf8"), "{ half a fi");
});
