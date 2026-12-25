// The list of what has been done on the panel, and by whom.
import crypto from "crypto";
import { readJSON, updateJSON, writeJSON } from "../store/db.js";
import { tellDiscord } from "./discord.js";

export interface AuditEntry {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  action: string;
  category: "auth" | "server" | "backup" | "schedule" | "security" | "system";
  targetId?: string;
  targetName?: string;
  details: string;
  ip?: string;
  severity: "info" | "warning" | "critical";
}
/** What has to be said about something to have it written down. Without an actor, the panel itself did it. */
export type AuditEvent = Pick<AuditEntry, "action" | "category" | "details"> & Partial<AuditEntry>;

const FILE = "audit.json";
const MOST = 500;

/** Some of it is typed by strangers, who must not fill the disk with it. */
const short = <T extends string | undefined>(text: T, most: number) =>
  (text && text.length > most ? `${text.slice(0, most)}…` : text) as T;

export async function recordAuditEvent(event: AuditEvent): Promise<void> {
  const entry: AuditEntry = {
    actorId: "system",
    severity: "info",
    ...event,
    id: crypto.randomUUID(),
    timestamp: new Date().toISOString(),
    actorName: short(event.actorName, 100) || "Panel",
    targetName: short(event.targetName, 200),
    details: short(event.details, 1000),
  };
  await updateJSON<AuditEntry[]>(FILE, (saved) => [entry, ...(Array.isArray(saved) ? saved : [])].slice(0, MOST))
    .catch((error) => console.error("Could not write down what happened:", error)); // what was done is done all the same
  void tellDiscord(entry);
}

export async function listAuditEvents(limit = 150, category = "all"): Promise<AuditEntry[]> {
  const saved = await readJSON(FILE);
  const entries: AuditEntry[] = Array.isArray(saved) ? saved : [];
  return entries.filter((entry) => category === "all" || entry.category === category).slice(0, Math.max(1, Math.min(MOST, limit)));
}

export const clearAuditEvents = () => writeJSON(FILE, []);
