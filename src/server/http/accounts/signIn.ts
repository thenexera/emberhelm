// Signing up and signing in, with a password or with Google, and what people change about their own account.
import axios from "axios";
import { randomUUID } from "crypto";
import { type Request, Router } from "express";
import { hashOf, isPassword } from "../../accounts/passwords.js";
import { accountNamed, allPeople, changePeople, troubleWithCode, usableName } from "../../accounts/people.js";
import { endSftpMadeBy } from "../../accounts/serverAccess.js";
import { halfwayTokenFor, roleOf, tokenFor, whoIsHalfway } from "../../accounts/tokens.js";
import { type AuditEvent, recordAuditEvent } from "../../panel/audit.js";
import { isDeveloperPanel } from "../../panel/instance.js";
import { isLocalRequest } from "../../panel/localRequest.js";
import { Refused } from "../../panel/refused.js";
import { readJSON } from "../../store/db.js";
import { answer } from "../ask.js";
import { requireAuth, requirePerson } from "../middleware/auth.js";
import { guessLimit, signInLimit, signUpLimit } from "./limits.js";

export const signIn = Router();

const note = (req: Request, user: any, action: string, details: string, more: Partial<AuditEvent> = {}) =>
  recordAuditEvent({ actorId: user.id, actorName: user.username, action, category: "security", severity: "info", details, ip: req.ip, ...more });

const forPages = (user: any) => ({
  id: user.id, username: user.username, role: roleOf(user), email: user.email, avatar: user.avatar,
  googleId: user.googleId ?? null, isGoogleUser: Boolean(user.googleId || !user.password), twoFactorEnabled: Boolean(user.twoFactorEnabled),
});

/** Lets somebody in whose password or Google account was right. With two-step sign-in, a code has to follow. */
async function letIn(req: Request, user: any, how: string) {
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    return { requiresTwoFactor: true, pendingToken: halfwayTokenFor(user), user: { id: user.id, username: user.username } };
  }
  await note(req, user, "auth_login", `"${user.username}" signed in ${how}.`, { category: "auth" });
  return { token: tokenFor(user), user: forPages(user) };
}

signIn.post("/register", signUpLimit, answer(async ({ req, res }) => {
  if ((await readJSON("settings.json"))?.enableRegistration === false) throw new Refused(403, "This panel takes no new accounts. Ask its administrator.");
  const { username, password, confirmPassword } = req.body;
  if (password !== confirmPassword) throw new Refused(400, "The two passwords are not the same.");
  const user = { id: randomUUID(), username: "", password: await hashOf(password), role: "user", passwordVersion: 0, createdAt: new Date().toISOString() };
  await changePeople((people) => {
    user.username = usableName(username, people);
    people.push(user);
  });
  await note(req, user, "user_registered", `"${user.username}" made an account on the sign-up page.`, { category: "auth" });
  res.status(201);
  return { user: { id: user.id, username: user.username, role: user.role } };
}));

/** On a panel without an owner, whoever develops it and sits at this machine becomes the owner by signing in. */
async function claim(req: Request, username: string, password: string): Promise<any> {
  if (process.env.NODE_ENV === "production" && !isDeveloperPanel()) return null;
  if (!isLocalRequest(req)) {
    throw new Refused(403, "This panel has no owner yet. On the server, run 'npm run createuser' in the panel folder, then sign in.");
  }
  const owner = { id: randomUUID(), username: "", password: await hashOf(password), role: "owner", passwordVersion: 0, createdAt: new Date().toISOString() };
  await changePeople((people) => {
    if (people.length) throw new Refused(409, "Somebody else has just made the first account.");
    owner.username = usableName(username, people);
    people.push(owner);
  });
  return owner;
}

signIn.post("/login", signInLimit, answer(async ({ req }) => {
  const { username, password } = req.body;
  if (typeof username !== "string" || typeof password !== "string" || !username || !password) throw new Refused(400, "Type your name and your password.");
  const people = await allPeople();
  const user = people.length ? accountNamed(people, username) : await claim(req, username, password);
  if (user && !user.password) throw new Refused(401, "This account signs in with Google.");
  if (!user || !(await isPassword(password, user.password))) {
    await note(req, user ?? { username }, "auth_login_failed", user ? `A wrong password was typed for "${user.username}".` : `Nobody has an account called "${username}".`, { severity: "warning" });
    throw new Refused(401, "The name or the password is wrong.");
  }
  return letIn(req, user, "with a password");
}));

/** Who a Google account belongs to, as Google says it. */
async function askGoogle(idToken: unknown, firebaseApiKey: string): Promise<{ email: string; googleId: string; photo: string }> {
  const { data } = await axios.post(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`, { idToken }, { timeout: 10_000 })
    .catch(() => { throw new Refused(401, "Google does not know this sign-in. Try again."); });
  const [person] = data?.users ?? [];
  if (!person?.email || !person.localId || person.emailVerified !== true) throw new Refused(401, "Google has not checked the address of this account.");
  return { email: String(person.email), googleId: String(person.localId), photo: String(person.photoUrl ?? "") };
}

signIn.post("/google", signInLimit, answer(async ({ req }) => {
  const settings = await readJSON("settings.json");
  if (!settings?.enableGoogleLogin || !settings.firebaseApiKey) throw new Refused(403, "Nobody can sign in with Google on this panel.");
  const { email, googleId, photo } = await askGoogle(req.body.idToken, settings.firebaseApiKey);

  const isThem = (user: any) => user.googleId === googleId || user.email?.toLowerCase() === email.toLowerCase();
  const known = (await allPeople()).find(isThem);
  let user = known;
  let isNew = false;
  try {
    await changePeople((people) => {
      user = people.find(isThem);
      if (user) {
        user.email ||= email;
        user.googleId ||= googleId;
        user.avatar ||= photo;
        return;
      }
      if (settings.enableRegistration === false) {
        throw new Refused(403, "Nobody has an account with this Google address, and this panel takes no new accounts. Ask its administrator.");
      }
      const name = email.split("@")[0].replace(/[^\w.]/g, "").slice(0, 24).padEnd(3, "_");
      const isTaken = people.some((other) => other.username?.toLowerCase() === name.toLowerCase());
      user = {
        id: randomUUID(), username: isTaken ? `${name}_${randomUUID().slice(0, 4)}` : name, email, googleId, avatar: photo,
        role: people.length === 0 && isLocalRequest(req) ? "owner" : "user", passwordVersion: 0, createdAt: new Date().toISOString(),
      };
      people.push(user);
      isNew = true;
    });
  } catch (error) {
    if (error instanceof Refused || !known) throw error;
    user = known; // on a full disk nothing can be added to an account, but its owner has to get in to make room
  }
  if (isNew) await note(req, user, "user_registered", `"${user.username}" made an account with Google.`, { category: "auth" });
  return letIn(req, user, "with Google");
}));

/** The second step: a code from somebody's authenticator app. */
signIn.post("/2fa/verify-login", signInLimit, answer(async ({ req }) => {
  const halfway = whoIsHalfway(req.body.pendingToken);
  const user = (await allPeople()).find(({ id }) => id === halfway.id);
  if (!user?.twoFactorEnabled || (user.passwordVersion || 0) !== halfway.passwordVersion) throw new Refused(401, "This account has changed meanwhile. Sign in again.");
  const trouble = await troubleWithCode(user.id, req.body.code);
  if (trouble) {
    await note(req, user, "auth_2fa_failed", `A wrong code was typed for "${user.username}".`, { severity: "warning" });
    throw new Refused(401, trouble);
  }
  await note(req, user, "auth_login", `"${user.username}" signed in with a code.`, { category: "auth" });
  return { token: tokenFor(user), user: forPages(user) };
}));

signIn.get("/me", requireAuth, answer(async ({ user }) => {
  const account = (await allPeople()).find(({ id }) => id === user.id);
  return { user: { ...user, ...forPages(account) } };
}));

signIn.put("/password", requireAuth, requirePerson, guessLimit, answer(async ({ req, user }) => {
  const account = (await allPeople()).find(({ id }) => id === user.id);
  if (!account.password) throw new Refused(400, "This account signs in with Google and has no password here.");
  const password = await hashOf(req.body.newPassword);
  if (!(await isPassword(req.body.oldPassword, account.password))) throw new Refused(401, "The old password is wrong.");
  await changePeople((people) => {
    const now = people.find(({ id }) => id === user.id);
    if (now?.password !== account.password) throw new Refused(409, "The password was changed by somebody else meanwhile.");
    Object.assign(now, { password, passwordVersion: (now.passwordVersion || 0) + 1 });
  });
  const sftpEnded = await endSftpMadeBy(user.id);
  await note(req, user, "auth_password_changed", `"${user.username}" has a new password.${sftpEnded ? ` SFTP passwords ended with it: ${sftpEnded}.` : ""}`);
  return { success: true, sftpEnded };
}));

/** Google gives people a name that they did not choose. */
signIn.put("/username", requireAuth, requirePerson, answer(async ({ req, user }) => {
  let username = "";
  await changePeople((people) => {
    const account = people.find(({ id }) => id === user.id);
    if (!account.googleId) throw new Refused(400, "Only who signs in with Google can choose another name.");
    username = account.username = usableName(req.body.newUsername, people, account.id);
  });
  return { success: true, username };
}));
