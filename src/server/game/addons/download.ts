// Fetches the files of add-ons, and only from where the catalogue keeps them.
import axios from "axios";
import { randomUUID } from "crypto";
import fs from "fs-extra";
import path from "path";
import { saveDownload } from "../../files/download.js";
import { TEMP } from "../../files/folders.js";
import { makeFolderWithin, putWithin } from "../../files/serverFolder.js";
import { Refused } from "../../panel/refused.js";
import { USER_AGENT } from "../../panel/userAgent.js";

/** The catalogue itself, and the other places its packs may name. GitHub hands its files out from the last two. */
const KNOWN_HOSTS = ["cdn.modrinth.com", "github.com", "raw.githubusercontent.com", "gitlab.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"];

/** The panel reaches services of this machine and its network that nobody outside can. So it does not open just any address for somebody. */
function onlyKnown(address: unknown): string {
  const url = URL.canParse(String(address)) ? new URL(String(address)) : null;
  if (url?.protocol === "https:" && !url.port && KNOWN_HOSTS.includes(url.hostname)) return url.href;
  throw new Refused(400, "The panel only fetches add-ons from the catalogue. Download this file yourself and upload it on the Files page.");
}

/** Whether a file begins like a zip, which a jar is as well. */
async function isZip(file: string): Promise<boolean> {
  const fd = await fs.open(file, "r");
  try {
    const start = Buffer.alloc(2);
    await fs.read(fd, start, 0, 2, 0);
    return start.toString() === "PK";
  } finally {
    await fs.close(fd);
  }
}

/** Downloads a jar or zip into a folder that lies in `base`, and gives the name it has there. */
export async function fetchInto(base: string, folder: string, address: string, filename: string, ending: ".jar" | ".zip" | ".mrpack"): Promise<string> {
  const url = onlyKnown(address);
  const plain = path.basename(filename).replace(/[^a-zA-Z0-9._-]/g, "_");
  const name = plain.toLowerCase().endsWith(ending) ? plain : plain + ending;
  const arriving = path.join(TEMP, `download-${randomUUID()}`);
  await fs.ensureDir(TEMP);
  try {
    const { data } = await axios.get(url, {
      responseType: "stream", timeout: 90_000, maxRedirects: 8, headers: { "User-Agent": USER_AGENT },
      beforeRedirect: (to) => void onlyKnown(to.href),
    });
    await saveDownload(data, arriving);
    if (!(await isZip(arriving))) throw new Error(`${name} did not arrive as it should. Try again in a moment.`);
    await makeFolderWithin(base, folder);
    await putWithin(base, arriving, path.join(folder, name));
    return name;
  } finally {
    await fs.remove(arriving).catch(() => {});
  }
}
