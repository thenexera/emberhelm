// Sends what happens on the panel to a Discord channel, when its owner has set one up.
import axios from "axios";
import { MAKER, PRODUCT_NAME } from "../../shared/brand.js";
import { readJSON } from "../store/db.js";
import type { AuditEntry } from "./audit.js";
import { Refused } from "./refused.js";

const ADDRESS = /^https:\/\/((canary|ptb)\.)?discord(app)?\.com\/api\/webhooks\/\d+\/[\w.-]+$/i;

/** The address of a webhook as it is saved, or "" for none. Only Discord's own are taken: the panel sends there by itself. */
export function webhookAddress(value: unknown): string {
  const address = String(value ?? "").trim();
  if (address && !ADDRESS.test(address)) {
    throw new Refused(400, "This is not the address of a Discord webhook. It looks like https://discord.com/api/webhooks/…");
  }
  return address;
}

interface Alerts { security: boolean; crash: boolean; backups: boolean; serverLifecycle: boolean }

/** What is sent when nobody has chosen otherwise: everything but ordinary starts and stops. */
export const alertsOf = (settings: any): Alerts => ({
  security: settings?.discordAlerts?.security !== false,
  crash: settings?.discordAlerts?.crash !== false,
  backups: settings?.discordAlerts?.backups !== false,
  serverLifecycle: Boolean(settings?.discordAlerts?.serverLifecycle),
});

function isWanted({ action, category, severity }: AuditEntry, alerts: Alerts): boolean {
  if (action === "server_crash") return alerts.crash;
  if (category === "security" || ["auth_login_failed", "auth_2fa_failed"].includes(action)) return alerts.security;
  if (category === "backup") return alerts.backups;
  if (["server_start", "server_stop", "server_restart"].includes(action)) return alerts.serverLifecycle;
  return severity === "critical";
}

const COLORS = { info: 0x6ea8d8, warning: 0xf0a53c, critical: 0xe5533d };

const send = (address: string, embed: object) => axios.post(address, {
  username: PRODUCT_NAME,
  embeds: [{ ...embed, footer: { text: `${PRODUCT_NAME}, made by ${MAKER}` } }],
}, { timeout: 8000 });

/** Sends an entry of the list of activity. Nothing waits for it, and nothing fails when Discord does. */
export async function tellDiscord(entry: AuditEntry): Promise<void> {
  try {
    const settings = await readJSON("settings.json");
    const address = webhookAddress(settings?.discordWebhookUrl);
    if (!address || !isWanted(entry, alertsOf(settings))) return;
    const field = (name: string, value?: string) => (value ? [{ name, value, inline: true }] : []);
    await send(address, {
      title: entry.action.replace(/_/g, " ").replace(/^./, (first) => first.toUpperCase()),
      description: entry.details,
      color: COLORS[entry.severity],
      fields: [...field("By", entry.actorName), ...field("About", entry.targetName), ...field("Address", entry.ip)],
      timestamp: entry.timestamp,
    });
  } catch (error: any) {
    console.warn("Discord did not take a message:", error.message);
  }
}

export const sendTestMessage = (address: string, by: string) => send(address, {
  title: "The webhook works",
  description: `${by} tried it out. Messages of the panel arrive here from now on.`,
  color: COLORS.info,
  timestamp: new Date().toISOString(),
});
