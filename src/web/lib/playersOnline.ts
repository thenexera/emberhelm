import { readLines } from "./consoleLog";

export interface OnlinePlayer { name: string; joinedAt?: string }

/**
 * Who is online after these lines of the log: the answer to "list" says it outright, and after it people come and go.
 * null while the log has not said anything about it. What people write in the chat is not believed.
 */
export function whoIsOnline(before: OnlinePlayer[] | null, log: string): OnlinePlayer[] | null {
  return readLines(log.split(/\r?\n/)).reduce((players, { text, time, said: byPerson }) => {
    if (byPerson) return players;
    const said = text.trimEnd().replace(/^System chat: /, ""); // since 26.3
    const list = /^There are (\d+) .*players online(?:: *(.*)|\.)$/.exec(said);
    if (list) {
      const listed = (list[2] ?? "").split(",").map((name) => name.trim()).filter(Boolean);
      // Some plugins put the names on lines of their own. Then only an empty server is certain.
      if (listed.length === 0 && list[1] !== "0") return players;
      return listed.map((name) => players?.find((player) => player.name === name) ?? { name });
    }
    const [, name, went] = /^(\S{1,17}) (joined|left) the game$/.exec(said) ?? [];
    if (!name || (went === "left" && !players)) return players;
    const others = (players ?? []).filter((player) => player.name !== name);
    return went === "joined" ? [...others, { name, joinedAt: time || undefined }] : others;
  }, before);
}
