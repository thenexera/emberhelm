// The consoles of containers: what they have printed, what they print now, and what is typed into them.
import { panelEvents } from "../../panel/events.js";
import { consoleLines, plainConsoleText } from "../consoleText.js";
import { getDocker } from "./engine.js";

/** The last lines a container has printed; with `since`, only those of its last start. */
export async function getContainerLogs(containerId: string, since?: string): Promise<string> {
  if (!containerId) return "";
  const part = since ? { tail: 200, since: Math.floor(Date.parse(since) / 1000) } : { tail: 100 };
  const printed = await getDocker().getContainer(containerId).logs({ stdout: true, stderr: true, ...part }).catch(() => "");
  return plainConsoleText(printed.toString("utf8"));
}

const open = new Map<string, NodeJS.ReadWriteStream>();
const opening = new Map<string, Promise<NodeJS.ReadWriteStream>>();

/** The connection to a container's console. There is one for everybody: with two, every line would arrive twice. */
async function consoleOf(containerId: string, serverId: string): Promise<NodeJS.ReadWriteStream> {
  const connect = async () => {
    const stream = await getDocker().getContainer(containerId).attach({ stream: true, stdout: true, stderr: true, stdin: true });
    open.set(containerId, stream);
    const lines = consoleLines((text) => panelEvents.emit("log", serverId, text));
    stream.on("data", lines.write);
    stream.on("end", () => {
      lines.end();
      open.delete(containerId);
      void followRestart(containerId, serverId);
    });
    stream.on("error", (error: any) => {
      console.warn(`The connection to the console of ${serverId} broke:`, error?.message);
      open.delete(containerId);
    });
    return stream;
  };
  const known = open.get(containerId) ?? opening.get(containerId);
  if (known) return await known;
  opening.set(containerId, connect().finally(() => opening.delete(containerId)));
  return await opening.get(containerId)!;
}

/** Docker starts a crashed server again in the same container. Whoever has its console open wants to see that. */
async function followRestart(containerId: string, serverId: string): Promise<void> {
  for (let i = 0; i < 60; i++) {
    await new Promise((resolve) => setTimeout(resolve, 500).unref());
    if (open.has(containerId)) return;
    const state = (await getDocker().getContainer(containerId).inspect().catch(() => null))?.State;
    if (state?.Running && !state.Restarting) return await attachContainerSocket(containerId, serverId);
    if (!state?.Restarting) return;
  }
}

export async function attachContainerSocket(containerId: string, serverId: string): Promise<void> {
  if (!containerId) return;
  await consoleOf(containerId, serverId).catch((error) => console.error(`The console of ${serverId} cannot be read:`, error?.message));
}

export async function sendContainerCommand(containerId: string, command: string, serverId: string): Promise<void> {
  const stream = await consoleOf(containerId, serverId).catch((error) => {
    throw new Error(`The console of this server cannot be reached: ${error?.message || error}`);
  });
  stream.write(`${command}\n`);
}

export function closeConsole(containerId: string): void {
  const stream = open.get(containerId);
  open.delete(containerId);
  try { stream?.end(); } catch {} // it may have ended on its own
}
