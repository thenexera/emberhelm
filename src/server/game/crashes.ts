// Notices servers that went down without anybody asking for it, and writes that down.
import { recordAuditEvent } from "../panel/audit.js";
import { type SavedServer, allServers } from "../store/servers.js";
import { sayRunning } from "./power.js";
import { stoppedOnPurposeRecently } from "./runningRecord.js";
import { getServerRuntimeStatus } from "./runtime.js";
import { isHeld } from "./serverLock.js";

/** The last start of each server when we last looked, and how often Docker had started it again by itself. It counts from 0 after every start that somebody asked for. */
const lastSeen = new Map<string, { startedAt: string; restarts: number }>();
const panelStarted = Date.now() - process.uptime() * 1000;

/** How many crashes Docker has answered with a new start since we last looked. */
function crashesSince(server: SavedServer, startedAt: string, restarts: number): number {
  const before = lastSeen.get(server.id);
  lastSeen.set(server.id, { startedAt, restarts });
  if (!before) return Date.parse(server.startedAt ?? "") < panelStarted ? 0 : restarts;
  if (before.startedAt === startedAt) return 0;
  return restarts > before.restarts ? restarts - before.restarts : restarts;
}

export async function lookForCrashes(): Promise<void> {
  for (const server of await allServers()) {
    if (server.status !== "online") {
      lastSeen.delete(server.id);
      continue;
    }
    const status = await getServerRuntimeStatus(server);
    if (!status) continue; // Docker does not say
    const crashed = (details: string) => recordAuditEvent({
      actorName: "Panel", action: "server_crash", category: "server", targetId: server.id, targetName: server.name, severity: "critical", details,
    });
    for (let left = crashesSince(server, status.State.StartedAt, status.RestartCount || 0); left > 0; left--) {
      await crashed(`Server "${server.name}" crashed and was started again.`);
    }
    if (status.State.Running || stoppedOnPurposeRecently(server.id) || isHeld(server.id)) continue;

    await sayRunning(server.id, null);
    const { ExitCode = -1, OOMKilled } = status.State;
    if (ExitCode !== 0 || OOMKilled) {
      await crashed(`Server "${server.name}" stopped unexpectedly (${OOMKilled ? "it ran out of memory" : `exit code ${ExitCode}`}).`);
    }
  }
}

export function watchForCrashes(): void {
  setInterval(() => void lookForCrashes().catch((error) => console.error("Could not look for crashes:", error)), 25_000).unref();
}
