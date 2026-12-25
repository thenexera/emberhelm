import { spawn } from "child_process";
import { once } from "events";
import fs from "fs-extra";
import path from "path";
import type { UpdateOutcome } from "../../shared/updateOutcome.js";
import { Refused } from "./refused.js";

const inPanel = (file: string) => path.join(process.cwd(), file);
const outcomeWritten = () => fs.stat(inPanel(".data/last_update.json")).then((file) => file.mtimeMs, () => 0);

/** Whether update.sh is at work. It keeps its number in the lock, which after a power cut can be any other program's. */
export async function isUpdating(): Promise<boolean> {
  const id = (await fs.readFile(inPanel(".backup/update.lock"), "utf8").catch(() => "")).trim();
  return /^\d+$/.test(id) && (await fs.readFile(`/proc/${id}/cmdline`, "utf8").catch(() => "")).includes("update.sh");
}

export const lastUpdate = (): Promise<UpdateOutcome | null> => fs.readJson(inPanel(".data/last_update.json")).catch(() => null);

let starting = false;

/** Starts update.sh and returns as soon as it is at work. */
export async function startUpdate(): Promise<void> {
  if (starting) throw new Refused(409, "An update is already running.");
  starting = true;
  try {
    if (await isUpdating()) throw new Refused(409, "An update is already running.");
    const before = await outcomeWritten();
    // To stop the panel, PM2 ends every process that descends from it. The shell that starts the update therefore ends
    // at once: what it leaves behind has no parent any more, and goes on while the panel is stopped and started.
    const shell = spawn("bash", ["-c", "mkdir -p .backup; bash update.sh < /dev/null > .backup/update.log 2>&1 &"], {
      cwd: process.cwd(),
      detached: true,
      stdio: "ignore",
      env: { ...process.env, NON_INTERACTIVE: "true" },
    });
    await once(shell, "exit").catch(() => {}); // no bash on this machine: nothing starts, which is noticed below
    for (let i = 0; i < 40; i++) {
      if ((await isUpdating()) || (await outcomeWritten()) !== before) return;
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  } finally {
    starting = false;
  }
  throw new Refused(500, "The update did not start. Run bash update.sh in the panel's folder on the machine itself to see why.");
}
