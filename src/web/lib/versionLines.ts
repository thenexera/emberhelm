export interface VersionLine {
  label: string;
  java: string;
  versions: string[];
}

/** The Java that servers of each release line run on. What is older shares one group; what is newer needs the newest Java. */
const JAVA: Record<string, string> = {
  "1.21": "Java 21",
  "1.20": "Java 17 or 21",
  "1.19": "Java 17",
  "1.18": "Java 17",
  "1.17": "Java 16",
  "1.16": "Java 8 or 11",
  "1.15": "Java 8",
  "1.14": "Java 8",
  "1.13": "Java 8",
  "1.12": "Java 8",
};

/** These count their versions in their own way, not in Minecraft's. */
const NOT_MINECRAFT = ["velocity", "bungeecord", "waterfall", "nodejs", "node", "python", "python3"];

const compare = (a: string, b: string) => a.localeCompare(b, undefined, { numeric: true });

/** Minecraft versions by release line, newest first. Software with versions of its own has no lines. */
export function versionLines(software: string, versions: string[]): VersionLine[] {
  if (NOT_MINECRAFT.includes(software.toLowerCase())) return [];
  const newestFirst = versions
    .filter((version) => version !== "latest")
    .sort((a, b) => compare(b, a));
  const lines: VersionLine[] = [];
  for (const version of newestFirst) {
    const [first, second] = version.split(".");
    const java = first === "1" ? JAVA[`1.${second}`] : "Java 25+";
    const label = !java ? "1.7 to 1.11" : first === "1" ? `1.${second}.x` : `${first}.x`;
    let line = lines[lines.length - 1];
    if (line?.label !== label) lines.push(line = { label, java: java ?? "Java 8", versions: [] });
    line.versions.push(version);
  }
  return lines;
}

/** Whether a server would go back to an older version of Minecraft. Proxies and apps count their versions in another way. */
export const isStepDown = (from: { type?: string; version?: string }, to: { type?: string; version?: string }): boolean =>
  [from, to].every(({ type, version }) => version && version !== "latest" && !NOT_MINECRAFT.includes((type ?? "").toLowerCase())) &&
  compare(to.version!, from.version!) < 0;

/** The panel lists the newest finished version first. What is newer than that is still being tried out by its makers. */
export const isBeta = (versions: string[], version: string): boolean =>
  versions.length > 0 && versions[0] !== "latest" && compare(version, versions[0]) > 0;
