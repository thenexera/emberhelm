import fs from "fs-extra";
import path from "path";
import { panelEvents } from "../panel/events.js";
import { recordAuditEvent } from "../panel/audit.js";
import { RECORDS, type Rescue, inWords, renewCopy, updateJSON } from "./db.js";

const DATA_DIR = path.join(process.cwd(), ".data");

/** What a panel begins with that starts for the first time. */
const AT_FIRST: Record<string, unknown> = { "users.json": [], "servers.json": [], "settings.json": {} };

async function tell(action: string, details: string): Promise<void> {
  console.error(details);
  await recordAuditEvent({ action, category: "system", details, severity: "critical" });
}

/** Says in the log and in the activity list when a record was gone or damaged, and what took its place. */
export function tellOfRescues(): void {
  panelEvents.on("rescued", ({ filename, was, from, aside }: Rescue) => {
    const when = from?.toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" });
    void tell("record_restored", [
      `${inWords(filename)} was ${was}.`,
      from ? `The panel put back its last good copy, from ${when}.` : "The panel saved a new one.",
      aside && `The damaged file is now called ${aside}.`,
    ].filter(Boolean).join(" "));
  });
}

const isGood = (file: string) => fs.readJson(file).then((content) => content !== null, () => false);

/**
 * Looks after the records when the panel starts, for the first of the panels that share them. A record that is gone or
 * damaged is taken from its copy, or from what a panel that was killed had written but not yet put in place.
 */
export async function prepareRecords(startedAt = Date.now()): Promise<void> {
  const names = await fs.readdir(DATA_DIR);
  const hasRunBefore = names.some((name) => /^(servers|settings)\.json/.test(name)) || (await fs.readdir(path.join(DATA_DIR, "servers")).catch(() => [])).length > 0;

  for (const filename of Object.keys(RECORDS)) {
    const file = path.join(DATA_DIR, filename);
    const unfinished = names.filter((name) => name.startsWith(`${filename}.`) && name.endsWith(".tmp")).map((name) => path.join(DATA_DIR, name));
    if (await isGood(file)) {
      await renewCopy(filename);
    } else {
      if (!(await isGood(`${file}.last`))) {
        const madeAt = new Map<string, number>();
        for (const left of unfinished) if (await isGood(left)) madeAt.set(left, (await fs.stat(left)).mtimeMs);
        const newest = [...madeAt.keys()].sort((a, b) => madeAt.get(b)! - madeAt.get(a)!)[0];
        if (newest) await fs.rename(newest, `${file}.last`);
      }
      if (await isGood(`${file}.last`)) {
        await updateJSON(filename, (all) => all);
      } else if (await fs.pathExists(file)) {
        await tell("record_damaged", `${inWords(filename)} is damaged, and there is no good copy of it. Put this file right, or bring back an older one. Until then the panel cannot save anything in it.`);
      } else if (filename in AT_FIRST) {
        await fs.writeFile(file, JSON.stringify(AT_FIRST[filename]), { flag: "wx" }).catch((error) => { if (error.code !== "EEXIST") throw error; });
        if (hasRunBefore) await tell("record_lost", `${inWords(filename)} was gone, and there is no copy of it. The panel goes on with an empty one. What the servers saved is still in .data/servers.`);
      }
    }
    for (const left of unfinished) {
      const stat = await fs.stat(left).catch(() => null);
      if (stat && stat.mtimeMs < startedAt) await fs.remove(left);
    }
  }
}
