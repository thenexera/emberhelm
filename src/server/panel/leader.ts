import os from "node:os";
import fs from "fs-extra";

/** Whether a program with this number runs on this machine now. */
function runs(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/**
 * Two panels, the main one and the developer panel, can share one data folder. Only one of them may run
 * the schedules, SFTP and the watch over the servers: the one whose number is in this file.
 * True when that is this one now. It gives the place up when it ends.
 */
export async function takeLead(file: string, about: object = {}): Promise<boolean> {
  const inOffice = await fs.readJson(file).catch(() => null);
  // After a restart of the machine, the number in the file can belong to any other program.
  const sinceBoot = Number(inOffice?.startedAt) > Date.now() - os.uptime() * 1000;
  if (sinceBoot && inOffice.pid !== process.pid && runs(Number(inOffice.pid))) return false;

  const token = `${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  await fs.writeJson(file, { pid: process.pid, token, ...about, startedAt: Date.now() });
  await new Promise((r) => setTimeout(r, 50)); // the other one may be writing at this very moment: the last to write wins
  if ((await fs.readJson(file).catch(() => null))?.token !== token) return false;

  process.once("exit", () => {
    try {
      if (fs.readJsonSync(file).token === token) fs.removeSync(file);
    } catch {}
  });
  return true;
}
