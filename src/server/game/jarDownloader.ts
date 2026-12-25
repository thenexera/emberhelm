import fs from "fs-extra";
import path from "path";
import axios from "axios";
import { isApp } from "../../shared/software.js";
import { softwareLabel } from "../../shared/serverStatus.js";
import { onlyInContainer } from "../../shared/softwareChoice.js";
import { saveDownload } from "../files/download.js";
import { USER_AGENT } from "../panel/userAgent.js";

/** Whether a server is started from the file server.jar in its folder. The usual images fetch the software by themselves, under names of their own. */
export const usesServerJar = ({ type, runtimeType, dockerImage }: any): boolean =>
  !isApp(type) && (runtimeType === "local" || Boolean(dockerImage?.includes("pterodactyl")));

/** Whether a file is a program: a .jar is an archive, and those begin with "PK". Its size says little, because Fabric's starter is small. */
export async function isJar(file: string): Promise<boolean> {
  const handle = await fs.open(file, "r").catch(() => null);
  if (handle === null) return false;
  const { buffer } = await fs.read(handle, Buffer.alloc(2), 0, 2, 0).finally(() => fs.close(handle));
  return buffer.toString() === "PK";
}

/** Fetches a program. False when that place does not have it, or only sends a page that says so. */
async function fetchTo(file: string, url: string): Promise<boolean> {
  try {
    const { data } = await axios.get(url, { responseType: "stream", headers: { "User-Agent": USER_AGENT }, timeout: 45_000 });
    // "wx": when something has this name already, it may be a link that leads out of the server's folder.
    await saveDownload(data, file, { flags: "wx" });
    if (await isJar(file)) return true;
  } catch (error: any) {
    console.warn(`${url} does not send its file:`, error.message);
  }
  await fs.remove(file).catch(() => {});
  return false;
}

/** What a maker's website says, or nothing after five seconds, also when it lets its answer drip. */
export const get = async (url: string) =>
  (await axios.get(url, { headers: { "User-Agent": USER_AGENT }, timeout: 5000, signal: AbortSignal.timeout(5000) })).data;

/** Paper, Folia and Velocity are made by the same people. */
const PAPER_MC = "https://fill.papermc.io/v3/projects";
const newestBuild = (project: string, version: string) => get(`${PAPER_MC}/${project}/versions/${version}/builds/latest`);

/** The versions they have, the newest first, without the ones on the way to it such as 26.4-rc-2. */
export const versionsOfPaperMC = async (project: string): Promise<string[]> =>
  (Object.values((await get(`${PAPER_MC}/${project}`)).versions).flat() as string[]).filter((version) => !version.includes("-"));

/** The newest of these versions that its makers call finished. The newest of all may still be a beta, and some in the list have no builds. */
export async function newestFinished(project: string, versions: string[]): Promise<string | undefined> {
  for (let i = 0; i < versions.length; i += 6) {
    const some = versions.slice(i, i + 6);
    const builds = await Promise.allSettled(some.map((version) =>
      newestBuild(project, version).catch((err) => { if (err.response?.status === 404) throw err; return newestBuild(project, version); })));
    if (builds.every(({ status }) => status === "rejected")) throw new Error(`${PAPER_MC} does not answer.`);
    const at = builds.findIndex((build) => build.status === "fulfilled" && ["STABLE", "RECOMMENDED"].includes(build.value.channel));
    if (at !== -1) return some[at];
  }
}

const fromPaperMC = async (project: string, version: string): Promise<string[]> => {
  const chosen = version === "latest" ? await newestFinished(project, await versionsOfPaperMC(project)) : version;
  return chosen ? [(await newestBuild(project, chosen)).downloads["server:default"].url] : [];
};

/** Where the chosen software lies, the best place first. Another software is never put in its place. */
const placesOf = async (type: string, version: string): Promise<string[]> => {
  // Paper, Folia and Purpur have nothing for 26.1 itself.
  const release = version === "26.1" || version === "26.1.0" ? "26.1.2" : version;
  switch (type) {
    case "waterfall":
      return fromPaperMC("waterfall", "latest");
    case "bungeecord":
      return [
        "https://ci.md-5.net/job/BungeeCord/lastSuccessfulBuild/artifact/bootstrap/target/BungeeCord.jar",
        "https://hub.spigotmc.org/jenkins/job/BungeeCord/lastSuccessfulBuild/artifact/bootstrap/target/BungeeCord.jar",
      ];
    case "velocity":
      return fromPaperMC("velocity", /^[34]\./.test(version) ? version : "latest");
    case "fabric": {
      const [{ loader }] = await get(`https://meta.fabricmc.net/v2/versions/loader/${version}`);
      return [`https://meta.fabricmc.net/v2/versions/loader/${version}/${loader.version}/1.0.1/server/jar`];
    }
    case "vanilla": {
      const { versions, latest } = await get("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json");
      const { downloads } = await get(versions.find(({ id }: any) => id === (version === "latest" ? latest.release : version)).url);
      return [downloads.server.url];
    }
    case "spigot":
      return [`https://download.getbukkit.org/spigot/spigot-${version}.jar`];
    case "purpur":
      return [`https://api.purpurmc.org/v2/purpur/${release}/latest/download`];
    case "folia":
      return fromPaperMC("folia", release);
    default:
      return fromPaperMC("paper", release);
  }
};

/** Puts a server's program into its folder, over the one that is there. */
export async function downloadJar(type: string, version: string, file: string): Promise<void> {
  const software = type.toLowerCase();
  if (onlyInContainer(software)) throw new Error(onlyInContainer(software));

  // What is left of a download when the panel was stopped in the middle of it.
  const unfinished = `${file}.tmp.`;
  for (const name of await fs.readdir(path.dirname(file)).catch(() => [])) {
    const other = path.join(path.dirname(file), name);
    if (other.startsWith(unfinished)) await fs.remove(other).catch(() => {});
  }

  const urls = await placesOf(software, version).catch((error) => {
    console.warn(`Nobody says where ${software} ${version} is:`, error.message);
    return [];
  });
  const arriving = `${unfinished}${Date.now()}`;
  for (const url of urls) {
    if (await fetchTo(arriving, url)) return await fs.move(arriving, file, { overwrite: true });
  }
  throw new Error(`${softwareLabel(software, version)} could not be downloaded. Check that this version exists, and try again in a moment.`);
}
