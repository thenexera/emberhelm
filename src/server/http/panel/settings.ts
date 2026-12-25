// What the panel's owner has chosen for everybody: its name and looks, who may come in, and where alerts go.
import { Router } from "express";
import { DEFAULT_ACCENT, displayPanelName } from "../../../shared/brand.js";
import { quotaFrom } from "../../accounts/quota.js";
import { isPictureSetting, pictureAddress, readUploaded } from "../../files/uploadedPicture.js";
import { isDockerEnabled } from "../../game/docker/engine.js";
import { secretKeyFrom, stopEveryPlayit } from "../../game/playit.js";
import { defaultRuntimeOf } from "../../game/runtimeFields.js";
import { alertsOf, sendTestMessage, webhookAddress } from "../../panel/discord.js";
import { panelEvents } from "../../panel/events.js";
import { isDeveloperPanel } from "../../panel/instance.js";
import { Refused } from "../../panel/refused.js";
import { readJSON, updateJSON } from "../../store/db.js";
import { answer, forAdmin, note } from "../ask.js";
import { NOT_WITH_A_KEY, requireAuth } from "../middleware/auth.js";

/** Open to everybody: the sign-in page shows them. */
export const publicSettings = Router();
export const settings = Router();

const GOOGLE = ["firebaseApiKey", "firebaseAuthDomain", "firebaseProjectId", "firebaseStorageBucket", "firebaseMessagingSenderId", "firebaseAppId"] as const;
const saved = async (): Promise<Record<string, any>> => (await readJSON("settings.json")) ?? {};

publicSettings.get("/", answer(async () => {
  const now = await saved();
  return {
    panelName: displayPanelName(now.panelName),
    panelLogo: pictureAddress("logo", now.panelLogo),
    panelBackgroundImage: pictureAddress("background", now.panelBackgroundImage),
    panelBackgroundBlur: now.panelBackgroundBlur ?? 10,
    theme: now.theme || DEFAULT_ACCENT,
    enablePlayit: now.enablePlayit ?? false,
    enableTutorial: now.enableTutorial ?? true,
    enableLoginAnimation: now.enableLoginAnimation ?? true,
    enableRegistration: now.enableRegistration ?? true,
    enableGoogleLogin: now.enableGoogleLogin ?? false,
    ...Object.fromEntries(GOOGLE.map((key) => [key, now[key] || ""])),
    defaultRuntime: defaultRuntimeOf(now),
    defaultUserQuota: quotaFrom(now.defaultUserQuota),
    isDevPanel: isDeveloperPanel(),
  };
}));

publicSettings.get("/picture/:kind", answer(async ({ req, res }) => {
  const now = await saved();
  const picture = readUploaded(req.params.kind === "logo" ? now.panelLogo : req.params.kind === "background" ? now.panelBackgroundImage : null);
  if (!picture) return void res.status(404).end();
  res.set({ "Content-Type": picture.type, "Cache-Control": "public, max-age=31536000, immutable", "X-Content-Type-Options": "nosniff" });
  res.send(picture.bytes);
}));

settings.use(requireAuth);

const asSent = (value: unknown) => value;
const switched = (value: unknown) => Boolean(value);
const words = (value: unknown) => String(value ?? "").trim();
function pictureFrom(value: unknown) {
  if (!isPictureSetting(value)) throw new Refused(400, "This is not a picture. Upload one, or use an address that starts with https://.");
  return value;
}
function runtimeFrom(value: unknown) {
  if (!isDeveloperPanel()) throw new Refused(403, "How servers run was decided when this panel was installed. Only the developer panel can change it.");
  if (value !== "docker" && value !== "local") throw new Refused(400, "Servers run in Docker or without it.");
  if (value === "docker" && !isDockerEnabled) throw new Refused(400, "Docker is switched off in this panel (ENABLE_DOCKER=false), so servers cannot run in it.");
  return value;
}

/** Everything that can be set, and how what somebody sends becomes what is saved. Anything else is passed over. */
const SETTINGS: Record<string, (sent: any) => unknown> = {
  panelName: words, theme: words, panelLogo: pictureFrom, panelBackgroundImage: pictureFrom, panelBackgroundBlur: asSent,
  enablePlayit: switched, enableTutorial: switched, enableLoginAnimation: switched, enableRegistration: switched, enableGoogleLogin: switched,
  ...Object.fromEntries(GOOGLE.map((key) => [key, words])),
  playitSecretKey: secretKeyFrom, discordWebhookUrl: webhookAddress, defaultUserQuota: quotaFrom,
  discordAlerts: (sent) => alertsOf({ discordAlerts: sent }), defaultRuntime: runtimeFrom,
};

settings.put("/", forAdmin(async (ask) => {
  const { req, user } = ask;
  const before = await saved();
  // Only what this request changes: another switch may have been pressed at the same moment.
  const change = Object.fromEntries(Object.entries(SETTINGS).filter(([key]) => req.body[key] !== undefined).map(([key, read]) => [key, read(req.body[key])]));
  // The page may send back the address it was given for an uploaded picture. That must not replace the picture.
  if (change.panelLogo === pictureAddress("logo", before.panelLogo)) delete change.panelLogo;
  if (change.panelBackgroundImage === pictureAddress("background", before.panelBackgroundImage)) delete change.panelBackgroundImage;

  const changed = Object.keys(change).filter((key) => JSON.stringify(change[key] || "") !== JSON.stringify(before[key] || ""));
  // Who sets the Google project can sign in as anybody: it is the project that says who somebody is.
  if (changed.some((key) => key === "enableGoogleLogin" || key.startsWith("firebase"))) {
    if (user.isApiKey) throw new Refused(403, NOT_WITH_A_KEY);
    if (user.role !== "owner") throw new Refused(403, "Only the owner of the panel can change how people sign in with Google.");
  }

  await updateJSON("settings.json", (now: any) => ({ ...now, ...change }));
  if (changed.length) {
    // Only the names: some of the values are secrets.
    const names = changed.map((key) => key.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`));
    await note(ask, "settings_changed", `Changed: ${names.join(", ")}.`, { category: "system" });
  }
  if (before.enablePlayit && change.enablePlayit === false) void stopEveryPlayit();
  panelEvents.emit("settings_updated");
  return { success: true, defaultRuntime: change.defaultRuntime ?? before.defaultRuntime };
}));

/** The address of the webhook is a secret, so it is not among what everybody sees. */
settings.get("/notifications", forAdmin(async () => {
  const now = await saved();
  return { discordWebhookUrl: now.discordWebhookUrl || "", discordAlerts: alertsOf(now) };
}));

settings.post("/notifications/test", forAdmin(async ({ req, user }) => {
  const address = webhookAddress(req.body.webhookUrl ?? (await saved()).discordWebhookUrl);
  if (!address) throw new Refused(400, "Enter the address of a Discord webhook first.");
  await sendTestMessage(address, user.username || user.role);
}));
