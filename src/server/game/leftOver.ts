// Finds the programs that run for a server although this panel did not start them: a server without a container can live
// on when the panel is restarted, or still be saving its world. Only Linux tells which programs run in a folder.
import fs from "fs";
import { folderOf } from "../files/folders.js";

/** What the panel gives to every program that it starts for a server. It says which server, and which panel. */
const MARK = "EMBERHELM_SERVER";
export const markOf = (id: string) => ({ [MARK]: `${id} ${process.pid}` });

/** Which programs run in which folder. A look through all of them takes a while, so one is good for a second. */
let look = { at: -Infinity, programsIn: new Map<string, number[]>() };

function lookAround(): void {
  look = { at: performance.now(), programsIn: new Map() };
  for (const name of fs.readdirSync("/proc")) {
    if (!/^\d+$/.test(name)) continue;
    try {
      const folder = fs.readlinkSync(`/proc/${name}/cwd`);
      look.programsIn.set(folder, [...(look.programsIn.get(folder) ?? []), Number(name)]);
    } catch {
      // it has just ended, or belongs to somebody else
    }
  }
}

/** The programs of a server besides its own `known` one. They are left over when the panel that started them is gone. */
export function programsOf(id: string, known: number | undefined, lookAgain = false): { pids: number[]; isLeftOver: boolean } {
  const found = { pids: [] as number[], isLeftOver: true };
  let folder: string;
  try {
    folder = fs.realpathSync(folderOf(id));
    if (lookAgain || performance.now() - look.at > 1000) lookAround();
  } catch {
    return found;
  }
  for (const pid of look.programsIn.get(folder) ?? []) {
    if (pid === known) continue;
    try {
      const mark = fs.readFileSync(`/proc/${pid}/environ`, "utf8").split("\0").find((word) => word.startsWith(`${MARK}=${id} `));
      if (!mark) continue; // whoever else is in this folder only looks around
      found.pids.push(pid);
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8");
      const parent = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[1];
      if (mark.endsWith(` ${parent}`)) found.isLeftOver = false; // the panel that started it is still there
    } catch {
      // it has ended
    }
  }
  return found;
}
