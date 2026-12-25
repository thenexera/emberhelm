// Everybody's accounts, for who runs the panel. An administrator manages users, and only the owner manages administrators.
import { randomUUID } from "crypto";
import { Router } from "express";
import { hashOf } from "../../accounts/passwords.js";
import { type Person, allPeople, changePeople, usableName } from "../../accounts/people.js";
import { quotaFrom } from "../../accounts/quota.js";
import { endSftpMadeBy, endSftpOfFormerAdmin, forget } from "../../accounts/serverAccess.js";
import { roleOf } from "../../accounts/tokens.js";
import { Refused } from "../../panel/refused.js";
import { type Ask, forAdmin, note as noteAny } from "../ask.js";
import { NOT_WITH_A_KEY } from "../middleware/auth.js";

export const people = Router();

const note = (ask: Ask, action: string, details: string) => noteAny(ask, action, details, { category: "security" });
const endedToo = (sftpPasswords: number) => (sftpPasswords ? ` SFTP passwords ended with it: ${sftpPasswords}.` : "");

/** An API key in the wrong hands must not get to the accounts that run the panel. */
function inPerson(user: Person): void {
  if (user.isApiKey) throw new Refused(403, NOT_WITH_A_KEY);
}

/** The account that a request is about, when whoever asks may change it. */
function manageable(all: any[], { req, user }: Ask): any {
  const person = all.find(({ id }) => id === req.params.id);
  if (!person) throw new Refused(404, "There is nobody with this account.");
  if (person.role === "owner") throw new Refused(403, "The account of the panel's owner cannot be changed here.");
  if (person.role === "admin") {
    if (user.role !== "owner") throw new Refused(403, "Only the panel's owner can change an administrator.");
    inPerson(user);
  }
  return person;
}

people.get("/", forAdmin(async () => (await allPeople()).map((person) => ({
  id: person.id, username: person.username, role: roleOf(person), isGoogleUser: Boolean(person.googleId), quota: person.quota ?? null, createdAt: person.createdAt,
}))));

function checkRole(role: unknown, user: Person): asserts role is "user" | "admin" {
  if (role !== "user" && role !== "admin") throw new Refused(400, "Somebody is a user or an administrator.");
  if (role === "user") return;
  if (user.role !== "owner") throw new Refused(403, "Only the panel's owner can make somebody an administrator.");
  inPerson(user);
}

people.post("/", forAdmin(async (ask) => {
  const { username, password, role } = ask.req.body;
  checkRole(role, ask.user);
  const account = { id: randomUUID(), username: "", password: await hashOf(password), role, passwordVersion: 0, createdAt: new Date().toISOString() };
  await changePeople((all) => {
    account.username = usableName(username, all);
    all.push(account);
  });
  await note(ask, "user_created", `The account "${account.username}" was made, for ${role === "admin" ? "an administrator" : "a user"}.`);
  return { success: true, id: account.id, username: account.username, role };
}));

people.delete("/:id", forAdmin(async (ask) => {
  let deleted: any;
  await changePeople((all) => {
    deleted = manageable(all, ask);
    return all.filter((person) => person !== deleted);
  });
  await forget(deleted);
  await note(ask, "user_deleted", `The account "${deleted.username}" was deleted.`);
}));

people.put("/:id/quota", forAdmin(async (ask) => {
  const quota = quotaFrom(ask.req.body);
  let name = "";
  await changePeople((all) => {
    const person = manageable(all, ask);
    person.quota = quota;
    name = person.username;
  });
  await note(ask, "user_limits_changed", `The limits of "${name}" are ${quota.maxServers} servers, ${quota.maxRamGb} GB of memory and ${quota.maxDiskGb} GB of disk space (0 is no limit).`);
  return { success: true, quota };
}));

people.put("/:id/role", forAdmin(async (ask) => {
  const { req, user } = ask;
  const { newRole } = req.body;
  if (user.role !== "owner") throw new Refused(403, "Only the panel's owner can change what somebody is.");
  inPerson(user);
  checkRole(newRole, user);
  let name = "";
  await changePeople((all) => {
    const person = manageable(all, ask);
    person.role = newRole;
    name = person.username;
  });
  const sftpEnded = newRole === "user" ? await endSftpOfFormerAdmin({ id: req.params.id, role: newRole }) : 0;
  await note(ask, "user_role_changed", `"${name}" is now ${newRole === "admin" ? "an administrator" : "a user"}.${endedToo(sftpEnded)}`);
  return { success: true, role: newRole, sftpEnded };
}));

people.put("/:id/password", forAdmin(async (ask) => {
  const password = await hashOf(ask.req.body.newPassword);
  let name = "";
  await changePeople((all) => {
    const person = manageable(all, ask);
    if (!person.password) throw new Refused(400, "This account signs in with Google and has no password here.");
    Object.assign(person, { password, passwordVersion: (person.passwordVersion || 0) + 1 });
    name = person.username;
  });
  const sftpEnded = await endSftpMadeBy(ask.req.params.id);
  await note(ask, "user_password_set", `"${name}" has a new password and was signed out everywhere.${endedToo(sftpEnded)}`);
  return { success: true, sftpEnded };
}));
