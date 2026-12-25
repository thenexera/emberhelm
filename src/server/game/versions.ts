// The versions of a game or program that somebody can choose from.
import { isNode, isProxy, isPython, isVelocity } from "../../shared/software.js";
import { get as askMaker, newestFinished, versionsOfPaperMC } from "./jarDownloader.js";

/** The versions that a maker has, as last heard. After ten minutes they are asked again, and while they do not answer, this still counts. */
const heard = new Map<string, { at: number; versions: string[] }>();

/** What is offered for software whose makers are not asked, or do not answer. */
const KNOWN = [
  "26.3", "26.2", "26.1.2", "26.1.1", "26.1",
  "1.21.11", "1.21.10", "1.21.9", "1.21.8", "1.21.7", "1.21.6", "1.21.5", "1.21.4", "1.21.3", "1.21.1", "1.21",
  "1.20.6", "1.20.5", "1.20.4", "1.20.2", "1.20.1", "1.20", "1.19.4", "1.19.3", "1.19.2", "1.19.1", "1.19",
  "1.18.2", "1.18.1", "1.18", "1.17.1", "1.17", "1.16.5", "1.16.4", "1.16.3", "1.16.2", "1.16.1", "1.15.2", "1.15.1", "1.15",
  "1.14.4", "1.14.3", "1.14.2", "1.14.1", "1.14", "1.13.2", "1.13.1", "1.13", "1.12.2", "1.12.1", "1.12", "1.11.2", "1.10.2",
  "1.9.4", "1.8.8", "1.7.10",
];

/** What the makers have, the newest finished one first, and whether that is worth keeping for a while. */
async function askMakers(software: string): Promise<{ versions: string[]; isSure: boolean }> {
  if (software === "PURPUR") {
    const { versions } = await askMaker("https://api.purpurmc.org/v2/purpur");
    return { versions: [...versions].reverse(), isSure: true };
  }
  const versions = await versionsOfPaperMC(software.toLowerCase());
  const finished = await newestFinished(software.toLowerCase(), versions).catch(() => undefined);
  return finished ? { versions: [finished, ...versions.filter((version) => version !== finished)], isSure: true } : { versions, isSure: false };
}

/** The versions to choose from. The first one is what a new server gets when nobody chooses, so it is no beta where that is known. */
export async function getVersions(type = "PAPER"): Promise<string[]> {
  const software = type.toUpperCase();
  if (isNode(software)) return ["22", "20", "18"];
  if (isPython(software)) return ["3.12", "3.11", "3.10", "3.9"];
  if (isVelocity(software)) return ["latest", "3.3.0-SNAPSHOT"];
  if (isProxy(software)) return ["latest"];
  if (!["PAPER", "FOLIA", "PURPUR"].includes(software)) return KNOWN;

  const last = heard.get(software);
  if (last && performance.now() - last.at < 600_000) return last.versions;
  try {
    const { versions, isSure } = await askMakers(software);
    if (isSure && versions.length) heard.set(software, { at: performance.now(), versions });
    if (versions.length && (isSure || !last)) return versions;
  } catch (error: any) {
    console.warn(`The makers of ${software} do not say which versions there are:`, error.message);
  }
  return last?.versions ?? KNOWN;
}
