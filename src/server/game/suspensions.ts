import { recordAuditEvent } from "../panel/audit.js";
import { type SavedServer, allServers, changeServers } from "../store/servers.js";

const DAY = 24 * 60 * 60 * 1000;
const monthsLater = (from: number, months: number) => {
  const then = new Date(from);
  return then.setMonth(then.getMonth() + months);
};

/** For how long a server can be suspended, and when that is over. Without an end, an administrator has to lift it. */
const LENGTHS: Record<string, { words: string; end?: (from: number) => number }> = {
  "24_hours": { words: "for 24 hours", end: (from) => from + DAY },
  "1_week": { words: "for 1 week", end: (from) => from + 7 * DAY },
  "1_month": { words: "for 1 month", end: (from) => monthsLater(from, 1) },
  "2_months": { words: "for 2 months", end: (from) => monthsLater(from, 2) },
  permanent: { words: "until an administrator lifts it" },
};
export const isSuspension = (length: unknown): length is string => Object.keys(LENGTHS).includes(length as string);
export const suspensionWords = (length: string): string => LENGTHS[length].words;

/** What is saved about a server that is suspended for this long, or about one that is not. */
export function suspension(length: string | null, from = Date.now()) {
  const end = length && LENGTHS[length].end?.(from);
  return { suspended: length !== null, suspendDuration: length, suspendedUntil: end ? new Date(end).toISOString() : null };
}

/** Ends the suspensions whose time is over. The servers stay stopped until somebody starts them. */
export async function liftEndedSuspensions(now = Date.now()): Promise<void> {
  const isOver = (server: SavedServer) => server.suspended && Date.parse(server.suspendedUntil) <= now;
  if (!(await allServers()).some(isOver)) return;

  const ended: SavedServer[] = [];
  await changeServers((servers) => servers.map((server) => {
    if (!isOver(server)) return server;
    ended.push(server);
    return { ...server, ...suspension(null) };
  }));
  for (const server of ended) {
    await recordAuditEvent({
      targetId: server.id, targetName: server.name, action: "suspension_ended", category: "server", severity: "info",
      details: `The suspension of "${server.name}" is over. It can be started again.`,
    });
  }
}

export function watchSuspensions(): void {
  const look = () => liftEndedSuspensions().catch((err) => console.error("Could not end suspensions:", err));
  void look();
  setInterval(look, 30_000).unref();
}
