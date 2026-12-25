import { execFile } from "child_process";
import fs from "fs-extra";
import path from "path";
import { promisify } from "util";

/** Where Linux puts Java. Every version has a folder of its own there, named like java-21-openjdk-amd64. */
const PLACES = ["/usr/lib/jvm", "/opt/java", "/opt"];
const versionOf = (folder: string) => /^\D*(?:1\.)?(\d+)/.exec(folder)?.[1];

/** The program for this version of Java, or another one when the machine does not have it. Null without any Java. */
export async function findJava(version: string): Promise<string | null> {
  if (process.env.JAVA_BIN) return process.env.JAVA_BIN;
  const installed: { version?: string; program: string }[] = [];
  for (const place of PLACES) {
    for (const folder of await fs.readdir(place).catch(() => [])) {
      const program = path.join(place, folder, "bin", "java");
      if (await fs.pathExists(program)) installed.push({ version: versionOf(folder), program });
    }
  }
  const fitting = installed.find((java) => java.version === version)?.program;
  if (fitting) return fitting;
  const isOnPath = await promisify(execFile)("java", ["-version"]).then(() => true, () => false);
  return isOnPath ? "java" : installed[0]?.program ?? null;
}
