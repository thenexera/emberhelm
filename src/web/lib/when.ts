// Times in the words people use for them.

const UNITS: [Intl.RelativeTimeFormatUnit, number][] = [
  ["year", 365 * 864e5], ["month", 30 * 864e5], ["week", 7 * 864e5], ["day", 864e5], ["hour", 36e5], ["minute", 6e4],
];
const words = new Intl.RelativeTimeFormat("en");

/** How long ago something was, or how long until it comes: "3 hours ago", "in 5 minutes". */
export function fromNow(when: string | number | Date, now = Date.now()): string {
  const gap = new Date(when).getTime() - now;
  for (const [unit, length] of UNITS) if (Math.abs(gap) >= length) return words.format(Math.trunc(gap / length), unit);
  return gap > 0 ? "in less than a minute" : "just now";
}

const midnight = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();

/** "4:05 PM", the way the reader's own clock shows it. */
export const timeOf = (when: string | number | Date): string => new Date(when).toLocaleTimeString(undefined, { timeStyle: "short" });

/** "Today at 1:17 AM", "Tomorrow at 4:05 PM", "Monday, December 21 at 4:05 PM". */
export function dayAndTime(when: string | number | Date, now = new Date()): string {
  const date = new Date(when);
  const daysAgo = Math.round((midnight(now) - midnight(date)) / 864e5);
  const day =
    daysAgo === 0 ? "Today" :
    daysAgo === 1 ? "Yesterday" :
    daysAgo === -1 ? "Tomorrow" :
    date.toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long", year: date.getFullYear() === now.getFullYear() ? undefined : "numeric" });
  return `${day} at ${timeOf(date)}`;
}

/** The same inside a sentence, where only a real name of a day keeps its capital. */
export const onDay = (when: string | number | Date, now = new Date()): string =>
  dayAndTime(when, now).replace(/^(Today|Tomorrow|Yesterday)/, (word) => word.toLowerCase());
