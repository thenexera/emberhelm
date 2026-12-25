// Two-step sign-in: besides the password, a code from an app on somebody's phone.
import { Router } from "express";
import QRCode from "qrcode";
import { PRODUCT_NAME } from "../../../shared/brand.js";
import { allPeople, changePeople, troubleWithCode } from "../../accounts/people.js";
import { buildOtpAuthUri, generateBase32Secret, stepOfCode } from "../../accounts/totp.js";
import { Refused } from "../../panel/refused.js";
import { answer, note } from "../ask.js";
import { requireAuth, requirePerson } from "../middleware/auth.js";
import { guessLimit } from "./limits.js";

export const twoFactor = Router();

/** Otherwise somebody at a screen that was left open could put their own phone in the place of the right one. */
const checkOff = (account: any) => {
  if (account.twoFactorEnabled) throw new Refused(400, "Two-step sign-in is on already. Turn it off first, with a code from your app.");
};
const accountOf = (people: any[], id: string) => people.find((one) => one.id === id);

twoFactor.get("/status", requireAuth, answer(async ({ user }) => ({
  enabled: Boolean(accountOf(await allPeople(), user.id).twoFactorEnabled),
  recommended: user.role === "owner" || user.role === "admin",
})));

twoFactor.post("/setup", requireAuth, requirePerson, answer(async ({ user }) => {
  const secret = generateBase32Secret(20);
  await changePeople((people) => {
    const account = accountOf(people, user.id);
    checkOff(account);
    account.twoFactorTempSecret = secret;
  });
  const qrDataUrl = await QRCode.toDataURL(buildOtpAuthUri(user.username!, secret, PRODUCT_NAME), { width: 220, margin: 2, color: { dark: "#111827", light: "#ffffff" } });
  return { secret, qrDataUrl };
}));

twoFactor.post("/enable", requireAuth, requirePerson, answer(async (ask) => {
  const { req, user } = ask;
  await changePeople((people) => {
    const account = accountOf(people, user.id);
    checkOff(account);
    if (!account.twoFactorTempSecret) throw new Refused(400, "Scan the picture with your app first.");
    const step = stepOfCode(account.twoFactorTempSecret, String(req.body.code));
    if (step === null) throw new Refused(400, "This code is wrong. Check that the clock of your phone is right, then try the next one.");
    Object.assign(account, { twoFactorUsedStep: step, twoFactorSecret: account.twoFactorTempSecret, twoFactorEnabled: true });
    delete account.twoFactorTempSecret;
  });
  await note(ask, "auth_2fa_enabled", `"${user.username}" turned two-step sign-in on.`, { category: "security" });
  return { success: true, enabled: true };
}));

twoFactor.post("/disable", requireAuth, requirePerson, guessLimit, answer(async (ask) => {
  const { req, user } = ask;
  if (!accountOf(await allPeople(), user.id).twoFactorEnabled) throw new Refused(400, "Two-step sign-in is off already.");
  const trouble = await troubleWithCode(user.id, req.body.code);
  if (trouble) throw new Refused(401, trouble);
  await changePeople((people) => people.map((one) => {
    if (one.id !== user.id) return one;
    const { twoFactorSecret, twoFactorTempSecret, twoFactorUsedStep, ...rest } = one;
    return { ...rest, twoFactorEnabled: false };
  }));
  await note(ask, "auth_2fa_disabled", `"${user.username}" turned two-step sign-in off.`, { category: "security", severity: "warning" });
  return { success: true, enabled: false };
}));
