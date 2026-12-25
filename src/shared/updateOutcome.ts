import { onDay } from "../web/lib/when";

/** How the last run of update.sh ended, as the script wrote it down. Only admins get more than the first two. */
export interface UpdateOutcome {
  at: string;
  result: "updated" | "unchanged" | "refused" | "failed" | "unfinished";
  /** Version and commit, as in "3.0.0 (705287e)". */
  from: string;
  to: string;
  reason: string;
  /** What a program said about it, line by line. */
  details: string;
  /** Files with somebody's own changes, which are not in the new version. */
  aside: string[];
}
export type KnownOutcome = Pick<UpdateOutcome, "at" | "result"> & Partial<UpdateOutcome>;

export interface UpdateNotice {
  tone: "ok" | "info" | "warn" | "bad";
  title: string;
  text: string;
  /** Whether the page has to be loaded again to get the new version. */
  reload: boolean;
}

/** What somebody who has the panel open is told when an update has ended. Null if it does not concern them. */
export function endOfUpdate(last: KnownOutcome | null): UpdateNotice | null {
  if (last?.result === "updated") {
    return { tone: "ok", title: "The panel has been updated.", text: "Reload this page to use the new version.", reload: true };
  }
  if (last?.reason === undefined) return null;
  if (last.result === "unchanged") return { tone: "info", title: "This is already the newest version.", text: "Nothing was changed.", reload: false };
  return { tone: last.result === "refused" ? "warn" : "bad", title: "The panel was not updated.", text: last.reason, reload: false };
}

/** The same for the settings, where it stays to be read later. */
export function updateFacts(last: UpdateOutcome, now = new Date()): { tone: "ok" | "off" | "warn" | "bad"; title: string; text: string } {
  const when = onDay(last.at, now);
  switch (last.result) {
    case "updated": return { tone: "ok", title: `Updated ${when}`, text: last.from === last.to ? `Version ${last.to} was built again.` : `From version ${last.from} to ${last.to}.` };
    case "unchanged": return { tone: "off", title: `Checked ${when}`, text: `Version ${last.from} is the newest one.` };
    case "unfinished": return { tone: "bad", title: `Cut off ${when}`, text: last.reason };
    default: return { tone: last.result === "refused" ? "warn" : "bad", title: `Not updated ${when}`, text: last.reason };
  }
}
