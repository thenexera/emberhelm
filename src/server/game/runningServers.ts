// Brings back the servers that were running when the machine or the panel went down.
//
// Which ones those are is kept in runningRecord.ts. A server that somebody stops through the panel is forgotten at
// once. One that goes down by itself is forgotten only after two checks, because a machine that shuts down looks the
// same for a moment, and its servers are exactly the ones to start again.
import { recordAuditEvent } from "../panel/audit.js";
import { allServers, findServer } from "../store/servers.js";
import { dockerAnswers, isDockerEnabled } from "./docker/engine.js";
import { startServer } from "./power.js";
import { forgetRunning, rememberRunning, rememberedRunning, stoppedOnPurposeRecently } from "./runningRecord.js";
import { getServerRuntimeStatus } from "./runtime.js";
import { holding, isHeld } from "./serverLock.js";

const CHECK_EVERY_MS = 30_000;
const CHECKS_BEFORE_FORGETTING = 2;

/** How long the start waits for Docker. After that, its servers wait for the first check that finds it there. */
interface Patience { waitMs: number; pollMs: number }
const PATIENCE: Patience = { waitMs: isDockerEnabled ? 120_000 : 0, pollMs: 3000 };

const failedChecks = new Map<string, number>();
let isWaitingForDocker = false;
let isFrozen = false;
let timer: NodeJS.Timeout | undefined;

const usesDocker = (server: { runtimeType?: string }) => server.runtimeType !== "local";

async function waitForDocker({ waitMs, pollMs }: Patience): Promise<boolean> {
  for (const start = Date.now(); !(await dockerAnswers()); await new Promise((next) => setTimeout(next, pollMs))) {
    if (Date.now() - start + pollMs > waitMs) return false;
  }
  return true;
}

/** Starts a server that ran before. False when that is not needed, or not wanted any more. */
async function resume(id: string): Promise<boolean> {
  // The servers before this one took their time. Somebody may have stopped or changed it since.
  const server = (await rememberedRunning()).includes(id) && await findServer(id);
  if (!server || (await startServer(server)).ranAlready) return false;
  await recordAuditEvent({
    actorName: "Panel", action: "server_start", category: "server", targetId: id, targetName: server.name,
    details: `"${server.name}" was running before the restart, so the panel started it again.`,
  });
  return true;
}

/** Starts every server on the record that does not run. Those in containers wait until Docker answers. */
export async function resumeRunningServers(patience = PATIENCE) {
  const result = { started: [] as string[], failed: [] as string[], waiting: [] as string[] };
  let isDockerUp: boolean | undefined;
  for (const id of await rememberedRunning()) {
    const server = await findServer(id);
    if (!server) {
      await forgetRunning(id, false);
      continue;
    }
    if (usesDocker(server) && !(isDockerUp ??= await waitForDocker(patience))) {
      result.waiting.push(id);
      continue;
    }
    if (isHeld(id)) continue; // somebody is starting or changing it already
    try {
      if (await holding(id, () => resume(id))) result.started.push(id);
    } catch (error: any) {
      result.failed.push(id);
      console.error(`"${server.name}" could not be started again:`, error);
      await recordAuditEvent({
        actorName: "Panel", action: "server_start_failed", category: "server", targetId: id, targetName: server.name, severity: "warning",
        details: `"${server.name}" was running before the restart, but could not be started again: ${error.message}`,
      });
    }
  }
  isWaitingForDocker = result.waiting.length > 0;
  return result;
}

/** One check: brings the record in line with what really runs. */
export async function observeRunningServers(): Promise<void> {
  if (isFrozen) return;
  const servers = await allServers();
  const isDockerUp = servers.some(usesDocker) && await dockerAnswers();
  if (isDockerUp && isWaitingForDocker) await resumeRunningServers();

  const remembered = new Set(await rememberedRunning());
  for (const server of servers) {
    if (usesDocker(server) && !isDockerUp) continue; // nobody can tell, which is not the same as stopped
    const { id } = server;
    const isRunning = Boolean((await getServerRuntimeStatus(server).catch(() => null))?.State?.Running);
    if (isFrozen) return;

    const failed = isRunning || !remembered.has(id) ? 0 : (failedChecks.get(id) ?? 0) + 1;
    failedChecks.set(id, failed);
    if (isRunning && !remembered.has(id) && !stoppedOnPurposeRecently(id)) await rememberRunning(id);
    if (failed === CHECKS_BEFORE_FORGETTING) await forgetRunning(id, false);
  }
}

export async function initRunningServers(): Promise<void> {
  // Servers come back first, so that a slow start is not taken for a server that has gone down.
  const result = await resumeRunningServers().catch((error) => void console.error("The servers could not be started again:", error));
  if (result?.started.length) console.log(`Started again: ${result.started.join(", ")}`);
  if (result?.waiting.length) console.log(`Waiting for Docker: ${result.waiting.join(", ")}`);
  if (isFrozen) return;
  const check = () => void observeRunningServers().catch((error) => console.error("Could not check which servers run:", error));
  check();
  timer = setInterval(check, CHECK_EVERY_MS).unref();
}

/** For the end of the panel: servers that go down from here on do so because of that, and are to come back. */
export function freezeRunningServers(): void {
  isFrozen = true;
  clearInterval(timer);
}
