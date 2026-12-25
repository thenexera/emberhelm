import fs from "fs-extra";
import path from "path";

export const NOTHING_TO_RUN = 'There is nothing to run yet: package.json has no start script, and there is no index.js, server.js or app.js. Upload your app in Files, then start it again.';

/** The file of a Node.js app to run: the one that its package.json names as its main file, or else one with a usual name. */
export const nodeEntry = async (dir: string): Promise<string | null> => {
  const main = await fs.readJson(path.join(dir, "package.json")).then((app) => app?.main, () => null);
  const named = typeof main === "string" ? [main, `${main}.js`, path.join(main, "index.js")] : [];
  for (const file of [...named, "index.js", "app.js", "server.js", "main.js", "bot.js"]) {
    if ((await fs.stat(path.join(dir, file)).catch(() => null))?.isFile()) return file;
  }
  return null;
};
