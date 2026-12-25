// Which servers were running, kept on the disk so that the panel can bring them back after the machine has restarted.
// runningServers.ts does that, and looks from time to time whether the record is still right.
import { readJSON, updateJSON } from "../store/db.js";

const FILE = "running_servers.json";
const stoppedOnPurposeAt = new Map<string, number>();
const idsIn = (saved: any): string[] => (Array.isArray(saved?.ids) ? saved.ids : []);

export const rememberedRunning = async (): Promise<string[]> => idsIn(await readJSON(FILE));

export async function rememberRunning(id: string): Promise<void> {
  stoppedOnPurposeAt.delete(id);
  if ((await rememberedRunning()).includes(id)) return;
  await updateJSON(FILE, (saved: any) => ({ ids: [...new Set([...idsIn(saved), id])] }));
}

/** `onPurpose` is for a stop that somebody asked for, as opposed to a server that was found not to run any more. */
export async function forgetRunning(id: string, onPurpose = true): Promise<void> {
  if (onPurpose) stoppedOnPurposeAt.set(id, Date.now());
  if (!(await rememberedRunning()).includes(id)) return;
  await updateJSON(FILE, (saved: any) => ({ ids: idsIn(saved).filter((other) => other !== id) }));
}

/** A server can live on for a while after Stop, until it has saved its world. */
export const stoppedOnPurposeRecently = (id: string): boolean => Date.now() - (stoppedOnPurposeAt.get(id) ?? 0) < 2 * 60_000;
