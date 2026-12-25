import { randomUUID } from "crypto";
import fs from "fs-extra";
import path from "path";
import { panelEvents } from "../panel/events.js";
import { whileLocked } from "./fileLock.js";

const DATA_DIR = path.join(process.cwd(), ".data");
const fileQueues = new Map<string, Promise<unknown>>();

function enqueueFileOp<T>(filename: string, fn: () => Promise<T>): Promise<T> {
  const key = path.resolve(DATA_DIR, filename);
  const prev = fileQueues.get(key) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  const settled = next.then(
    () => {
      if (fileQueues.get(key) === settled) fileQueues.delete(key);
    },
    () => {
      if (fileQueues.get(key) === settled) fileQueues.delete(key);
    }
  );
  fileQueues.set(key, settled);
  return next;
}

/** What people call the records of the panel. */
export const RECORDS: Record<string, string> = {
  "users.json": "list of accounts",
  "servers.json": "list of servers",
  "settings.json": "file with the panel's settings",
  "schedules.json": "list of schedules",
  "api_keys.json": "list of API keys",
  "sftp_users.json": "list of SFTP passwords",
  "audit.json": "activity list",
  "running_servers.json": "list of servers that were running",
};
export const inWords = (filename: string) => `The ${RECORDS[filename] ?? "record"} (.data/${filename})`;

/** A record that was gone or damaged when it was needed. `from` says when the copy was made that took its place. */
export interface Rescue { filename: string; was: "gone" | "damaged"; from?: Date; aside?: string }

const copyOf = (filePath: string) => `${filePath}.last`;
const pause = (ms: number) => new Promise((next) => setTimeout(next, ms));

/**
 * What a record holds. Its last good copy takes its place when it is gone or damaged. Null when there never was one,
 * and an error when it cannot be read and nothing can take its place.
 */
async function load(filename: string): Promise<{ data: any; rescue?: Rescue }> {
  const filePath = path.join(DATA_DIR, filename);
  for (let looks = 1; ; looks++) {
    try {
      return { data: await fs.readJson(filePath) };
    } catch (error: any) {
      // A file that only cannot be read now, with too many files open, is not an empty one: saving would lose all of it.
      if (error.code && error.code !== "ENOENT") throw error;
      const was = error.code ? "gone" : "damaged";
      const copy = await fs.readFile(copyOf(filePath), "utf8").then(JSON.parse).catch(() => null);
      if (!copy && was === "gone") return { data: null };
      if (looks < 4) await pause(50); // somebody may be saving it with an editor right now
      else if (copy) return { data: copy, rescue: { filename, was, from: (await fs.stat(copyOf(filePath))).mtime } };
      else throw new Error(`${inWords(filename)} is damaged, and there is no good copy of it. Nothing was saved. Put this file right, or bring back an older one.`);
    }
  }
}

const beingRescued = new Set<string>();

export const readJSON = async (filename: string) => {
  const pending = fileQueues.get(path.resolve(DATA_DIR, filename));
  if (pending) {
    await pending.catch(() => {});
  }
  try {
    const { data, rescue } = await load(filename);
    if (rescue && !beingRescued.has(filename)) {
      beingRescued.add(filename);
      void updateJSON(filename, (all) => all).catch(() => {}).then(() => beingRescued.delete(filename));
    }
    return data;
  } catch {
    return null;
  }
};

const toCopy = new Map<string, string>();

/**
 * Keeps a second copy of a record as it was last saved. It only replaces the one before when it is safely on the
 * disk, which can take a while on a busy machine, so nobody waits for it.
 */
async function keepCopy(filePath: string, text: string): Promise<void> {
  const isBusy = toCopy.has(filePath);
  toCopy.set(filePath, text);
  if (isBusy) return;
  for (let content = text, isLast = false; !isLast; ) {
    const unfinished = `${copyOf(filePath)}.${randomUUID()}.tmp`;
    try {
      const file = await fs.promises.open(unfinished, "wx");
      try {
        await file.writeFile(content);
        await file.sync();
      } finally {
        await file.close();
      }
      await fs.rename(unfinished, copyOf(filePath));
    } catch {
      await fs.remove(unfinished).catch(() => {}); // a full disk: the copy before this one stays
    }
    isLast = toCopy.get(filePath) === content;
    content = toCopy.get(filePath)!;
  }
  toCopy.delete(filePath);
}

/** Makes the copy of a record that somebody has changed by hand, or that never had one. */
export async function renewCopy(filename: string): Promise<void> {
  const filePath = path.join(DATA_DIR, filename);
  const [text, copy] = await Promise.all([filePath, copyOf(filePath)].map((file) => fs.readFile(file, "utf8").catch(() => "")));
  if (text !== copy) await keepCopy(filePath, text);
}

/** Puts a file in place only when it is complete, and leaves nothing behind when the disk is full. */
async function save(filename: string, data: any, check: () => void, rescue?: Rescue): Promise<void> {
  const filePath = path.join(DATA_DIR, filename);
  const tmpPath = `${filePath}.${randomUUID()}.tmp`;
  if (data === undefined) throw new Error(`${inWords(filename)} was not saved: there is nothing to save.`);
  const text = `${JSON.stringify(data, null, 2)}\n`;
  try {
    await fs.writeFile(tmpPath, text);
    if (rescue?.was === "damaged") {
      rescue.aside = `${filename}.damaged-${new Date().toISOString().replace(/[:.]/g, "-")}`;
      await fs.copyFile(filePath, path.join(DATA_DIR, rescue.aside));
    }
    check();
    await fs.rename(tmpPath, filePath); // in one step: nobody ever finds the file gone or half written
  } catch (error) {
    await fs.remove(tmpPath).catch(() => {});
    throw error;
  }
  void keepCopy(filePath, text);
  panelEvents.emit("saved", filename);
  if (rescue) panelEvents.emit("rescued", rescue);
}

/** One change of a record at a time, over all panels that share this folder. */
const change = <T>(filename: string, work: (check: () => void) => Promise<T>): Promise<T> =>
  enqueueFileOp(filename, async () => {
    const filePath = path.join(DATA_DIR, filename);
    await fs.ensureDir(path.dirname(filePath));
    return whileLocked(filePath, work);
  });

export const writeJSON = (filename: string, data: any): Promise<void> =>
  change(filename, async (check) => {
    const isDamaged = await load(filename).then(({ rescue }) => rescue?.was === "damaged", (error) => { if (error.code) throw error; return true; });
    await save(filename, data, check, isDamaged ? { filename, was: "damaged" } : undefined);
  });

export const updateJSON = async <T = any>(
  filename: string,
  updater: (current: T | null) => T | Promise<T>
): Promise<T> =>
  change(filename, async (check) => {
    const { data, rescue } = await load(filename);
    const updated = await updater(data);
    await save(filename, updated, check, rescue);
    return updated;
  });
