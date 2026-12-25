import crypto from "crypto";
import jwt from "jsonwebtoken";
import { getJwtSecret } from "./jwt.js";
import { stepOfCode } from "./totp.js";
import { Refused } from "../panel/refused.js";
import { readJSON, updateJSON } from "../store/db.js";

/** Somebody who is signed in or uses an API key, with the role that they have now. */
export interface Person {
  id: string;
  username?: string;
  role: string;
  isApiKey?: boolean;
  [more: string]: unknown;
}

/** Why a token is not accepted. The message is shown to whoever sent it. */
export class NotLetIn extends Error {}

/** What every API key begins with. */
export const API_KEY_START = "emb_";
export const hashOfKey = (key: string): string => crypto.createHash("sha256").update(key).digest("hex");

export const allPeople = async (): Promise<any[]> => (await readJSON("users.json")) || [];

/** Who an API key speaks for: the person who made it, for as long as they are an admin. */
async function makerOf(token: string): Promise<Person> {
  const hash = hashOfKey(token);
  const key = ((await readJSON("api_keys.json")) || []).find((k: any) => k.key_hash === hash);
  if (!key) throw new NotLetIn("Invalid or revoked API key");
  // A date that can not be read counts as over, otherwise such a key would work for ever.
  if (key.expires_at && !(new Date(key.expires_at) > new Date())) throw new NotLetIn("API key expired");

  const maker = (await allPeople()).find((u) => u.id === key.created_by);
  if (maker?.role !== "admin" && maker?.role !== "owner") throw new NotLetIn("Whoever made this API key is no longer an admin");

  // Once a minute is enough to see that a key is in use. A key deleted in the meantime stays deleted.
  if (!(Date.now() - Date.parse(key.last_used_at) < 60_000)) {
    await updateJSON<any[]>("api_keys.json", (keys) =>
      (keys ?? []).map((k) => (k.id === key.id ? { ...k, last_used_at: new Date().toISOString() } : k)));
  }
  return { id: maker.id, username: maker.username, role: maker.role, isApiKey: true };
}

/** Whose token this is. Name and role come from the list of people: they can have changed since the token was made. */
export async function personOf(token: string): Promise<Person> {
  if (token.startsWith(API_KEY_START)) return makerOf(token);

  let signedIn: any;
  try {
    signedIn = jwt.verify(token, getJwtSecret());
  } catch {
    throw new NotLetIn("Invalid token");
  }
  if (signedIn.purpose) throw new NotLetIn("Verification token cannot access protected routes");

  const user = (await allPeople()).find((u) => u.id === signedIn.id);
  if (!user) throw new NotLetIn("User not found");
  if ((user.passwordVersion || 0) !== (signedIn.passwordVersion || 0)) throw new NotLetIn("Session expired");
  return { ...signedIn, username: user.username, role: user.role || "user" };
}

/** Changes the list of people, one change after the other. Throwing in `change` leaves it as it was. */
export async function changePeople(change: (people: any[]) => any[] | void): Promise<void> {
  await updateJSON<any[]>("users.json", (people) => {
    const now = people ?? []; // there is nobody yet
    if (!Array.isArray(now)) throw new Error("The list of people can not be read.");
    return change(now) ?? now;
  });
}

/** After this many wrong codes for an account none is looked at for a while. Addresses do not count: anybody can have many. */
const WRONG_CODES = 10;
const WAIT_MS = 10 * 60_000;
const wrongCodes = new Map<string, number[]>();
/** The last code that was used, by secret. It is saved with the account as well, which is not possible on a full disk. */
const usedSteps = new Map<string, number>();

/**
 * Why this code of somebody's authenticator app is not accepted, in words for whoever typed it, or null when it is right.
 * It is used up by that: nobody who saw it can use it again.
 */
export async function troubleWithCode(userId: string, code: unknown): Promise<string | null> {
  const { passwordVersion, twoFactorSecret } = (await allPeople()).find((u) => u.id === userId) ?? {};
  const account = `${userId} ${passwordVersion || 0} ${twoFactorSecret}`; // a new password or a new phone starts afresh
  const now = performance.now(); // not the time of day: somebody may put the clock right meanwhile
  const wrong = (wrongCodes.get(account) ?? []).filter((at) => at > now - WAIT_MS);
  if (wrong.length >= WRONG_CODES) return "Too many wrong codes were typed for this account. Wait ten minutes, then try again.";
  wrongCodes.set(account, [...wrong, now]); // before the answer is known, or many at once would all get through

  let step: number | null = null;
  const useUp = (people: any[]): boolean => {
    const person = people.find((u) => u.id === userId);
    const secret = person?.twoFactorEnabled ? person.twoFactorSecret : "";
    step ??= stepOfCode(secret, String(code), Math.max(person?.twoFactorUsedStep ?? 0, usedSteps.get(secret) ?? 0));
    if (step === null) return false;
    usedSteps.set(secret, step);
    person.twoFactorUsedStep = step;
    return true;
  };
  try {
    await changePeople((people) => {
      if (!useUp(people)) throw new Error("A wrong code changes nothing.");
    });
  } catch {
    // Nobody could sign in to make room on a full disk if the code had to be saved as used. This panel remembers it.
    if (step === null) useUp(await allPeople());
  }
  if (step === null) return "This code is wrong or was used already. Wait for the next one and try again.";
  wrongCodes.delete(account);
  return null;
}

const sameName = (a: unknown, b: unknown) => String(a ?? "").trim().toLowerCase() === String(b ?? "").trim().toLowerCase();

/** The account that somebody means who types this name. Capitals do not matter, unless two accounts differ in nothing else. */
export function accountNamed(people: any[], name: string): any | undefined {
  const alike = people.filter((u) => sameName(u.username, name));
  return alike.find((u) => u.username === name) ?? (alike.length === 1 ? alike[0] : undefined);
}

/** The name of a new account, or of one that gets a new name (`id`). Refused when it can not be used. */
export function usableName(name: unknown, people: any[], id?: string): string {
  const clean = typeof name === "string" ? name.trim() : "";
  if (clean.length < 3) throw new Refused(400, "A name needs at least 3 characters.");
  if (clean.length > 32) throw new Refused(400, "A name can have 32 characters at most.");
  // They would make an account look exactly like somebody else's.
  if (/\p{C}/u.test(clean)) throw new Refused(400, "This name has characters in it that nobody can see.");
  if (people.some((u) => u.id !== id && sameName(u.username, clean))) throw new Refused(400, "Somebody else has this name already.");
  return clean;
}
