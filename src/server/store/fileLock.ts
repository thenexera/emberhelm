import { randomUUID } from "node:crypto";
import fs from "node:fs";

/** Whoever holds a lock touches it every second. One that nobody has touched for this long was left behind by a panel that was killed. */
const LEFT_BEHIND = 5000;

/** The panel stood still for a while, and somebody else may have the lock by now. What it wanted to do has to start again. */
class TakenAway extends Error {
  constructor() {
    super("The panel could not save this, because the machine is too slow at the moment. Try again.");
  }
}

const look = (lock: string) => {
  const fd = fs.openSync(lock, "r");
  try {
    return { by: fs.readFileSync(fd, "utf8"), touched: fs.fstatSync(fd).mtimeMs };
  } finally {
    fs.closeSync(fd);
  }
};
const isHeldBy = (lock: string, token: string) => {
  try { return look(lock).by === token; } catch { return false; }
};
const release = (lock: string, token: string) => {
  if (isHeldBy(lock, token)) fs.rmSync(lock, { force: true });
};

const held = new Map<string, string>();
process.on("exit", () => { for (const [token, lock] of held) release(lock, token); });

/** Takes away a lock that was left behind. When two want to do that at once, the second one finds the lock of the first, and gives it back. */
function clearLeftBehind(lock: string): void {
  const aside = `${lock}.${randomUUID()}`;
  try {
    const seen = look(lock);
    if (Math.abs(Date.now() - seen.touched) < LEFT_BEHIND) return;
    fs.renameSync(lock, aside);
    if (look(aside).by !== seen.by) fs.linkSync(aside, lock);
  } catch {
    // somebody else has just taken it away
  }
  fs.rmSync(aside, { force: true });
}

async function take(lock: string): Promise<string> {
  const token = `${process.pid} ${randomUUID()}`;
  for (const giveUp = Date.now() + 60_000; ; ) {
    try {
      const fd = fs.openSync(lock, "wx");
      try {
        fs.writeSync(fd, token);
      } catch (error) {
        fs.rmSync(lock, { force: true });
        throw error;
      } finally {
        fs.closeSync(fd);
      }
      held.set(token, lock);
      return token;
    } catch (error: any) {
      // Windows says this of a file that is just being deleted.
      const isTaken = error.code === "EEXIST" || (process.platform === "win32" && ["EPERM", "EACCES", "EBUSY"].includes(error.code));
      if (!isTaken || Date.now() > giveUp) throw error;
    }
    clearLeftBehind(lock);
    await new Promise((next) => setTimeout(next, 5 + Math.random() * 15));
  }
}

/**
 * Does something with a file that nobody else may do at the same time. The main panel and the developer panel share
 * their files, so this holds for every program that uses it. The work calls `check` right before it puts its result
 * in place: if it took so long that somebody else has the lock now, all of it is done again.
 */
export async function whileLocked<T>(file: string, work: (check: () => void) => Promise<T>): Promise<T> {
  const lock = `${file}.lock`;
  for (let attempt = 1; ; attempt++) {
    const token = await take(lock);
    let touched = Date.now();
    const touching = setInterval(() => {
      touched = Date.now();
      fs.utimes(lock, new Date(), new Date(), () => {});
    }, 1000).unref();
    try {
      return await work(() => {
        if (Date.now() - touched > LEFT_BEHIND - 1000 || !isHeldBy(lock, token)) throw new TakenAway();
      });
    } catch (error) {
      if (!(error instanceof TakenAway) || attempt === 3) throw error;
    } finally {
      clearInterval(touching);
      held.delete(token);
      release(lock, token);
    }
  }
}
