// Which image a server runs in, and how that image gets here.
import type Docker from "dockerode";
import { execFile } from "child_process";
import { promisify } from "util";
import { getJavaVersionForMinecraft } from "../../../shared/minecraftJava.js";
import { isNode, isProxy, isPython } from "../../../shared/software.js";
import { isValidDockerImage } from "../runtimeFields.js";

const execFileAsync = promisify(execFile);

/** The Java version a server gets, as the owner chose it or as its game version needs it. */
export const javaOf = (server: any): string => server.javaVersion || getJavaVersionForMinecraft(server.version, server.type);

/** Asked for an image without a tag, Docker downloads every one that there is. */
const withTag = (image: string): string => (/[:@][^/]*$/.test(image) ? image : `${image}:latest`);

/** The image of a server, by its short name and by the name to download it with. */
export function imageOf(server: any): { shortImage: string; fullImage: string } {
  const { type } = server;
  const java = javaOf(server);
  const [shortImage, library] = server.dockerImage ? [server.dockerImage, null]
    : isNode(type) ? [`node:${server.version || "20"}-alpine`, "library/"]
    : isPython(type) ? [`python:${server.version || "3.11"}-slim`, "library/"]
    : isProxy(type) ? ["itzg/bungeecord:latest", ""]
    : [`itzg/minecraft-server:${java ? `java${java === "26" ? "25" : java}` : "latest"}`, ""]; // there is no image with Java 26 yet
  // Stored settings can also arrive through a restored backup, so check at the point of use.
  if (!isValidDockerImage(shortImage)) throw new Error("Invalid Docker image, version or Java version in this server's settings.");
  return { shortImage, fullImage: library === null ? withTag(shortImage) : `docker.io/${library}${shortImage}` };
}

/** Whether a program with this image writes everything into the server's folder. With another one, the game may keep its worlds inside the container. */
export const savesInFolder = (image?: string) =>
  !image || /pterodactyl|^(docker\.io\/)?(itzg\/(minecraft-server|bungeecord)|(library\/)?(node|python))([:@]|$)/.test(image);

export const diskTrouble = (error: any): string | null =>
  /no space left/i.test(String(error?.message || error)) ? "The disk of this machine is full. Free some space, then try again." : null;

/** Why an image could not be had, said so that somebody can act on it. */
export const imageTrouble = (image: string, error: any): string => {
  const text = String(error?.message || error).replace(/^\(HTTP code \d+\) [\w ]+ - /, "").trim();
  if (/manifest unknown|not found|does not exist|access denied/i.test(text)) {
    return `There is no image called ${image}, or it is not public. Check the version and the image in this server's settings.`;
  }
  if (/toomanyrequests|rate limit/i.test(text)) {
    return `Docker Hub only lets a machine download so much in a few hours, and this one has reached that. Try again later.`;
  }
  return diskTrouble(error) ?? `The image ${image} could not be downloaded. Check that this machine reaches the internet, then try again. Docker says: ${text}`;
};

/** Downloads an image and says how much of it has arrived, in percent. After 100 it is still being unpacked. */
export const pullImage = async (docker: Docker, image: string, arrived: (percent: number) => void): Promise<void> => {
  try {
    const stream = await docker.pull(image);
    const parts = new Map<string, { here: number; size: number }>();
    let shown = 0;
    await new Promise<void>((resolve, reject) => {
      docker.modem.followProgress(stream, (err: any) => (err ? reject(err) : resolve()), ({ id, status, progressDetail, error }: any) => {
        if (error) return reject(new Error(error)); // a download that breaks off ends like any other
        if (!id || /^Pulling from/.test(status)) return;
        const part = parts.get(id) ?? { here: 0, size: 0 };
        if (status === "Downloading") {
          part.here = progressDetail?.current ?? 0;
          part.size = progressDetail?.total || part.size;
        } else if (!/^(Pulling fs layer|Waiting)/.test(status)) {
          part.size ||= 1;
          part.here = part.size;
        }
        parts.set(id, part);
        // The size of a part is only told when its turn comes, and one part can hold half of everything. So the
        // smaller of two shares counts, that of the parts and that of the bytes, and it never goes back.
        const sum = (of: (part: { here: number; size: number }) => number) => [...parts.values()].reduce((total, part) => total + of(part), 0);
        const share = Math.min(sum((p) => p.here / (p.size || 1)) / parts.size, sum((p) => p.here) / (sum((p) => p.size) || 1));
        shown = Math.max(shown, Math.floor(100 * share));
        arrived(shown);
      });
    });
  } catch (err) {
    // The docker command knows the accounts this machine is signed in with, so it may be let in where the panel is not.
    await execFileAsync("docker", ["pull", image]).catch(() => { throw err; });
  }
};
