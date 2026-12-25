// Reads what a server says about its troubles, and tells its owner what to do about them.
import fs from "fs-extra";
import path from "path";
import { folderOf } from "../files/folders.js";
import { readTextWithin } from "../files/serverFolder.js";
import { getServerRuntimeLogs, getServerRuntimeStatus } from "./runtime.js";

export interface DiagnosticIssue {
  id: string;
  severity: "error" | "warn" | "info";
  title: string;
  detail: string;
  fixAction?: "accept_eula" | "clear_session_lock" | "switch_java" | "open_plugins" | "open_mods" | "open_properties" | `note-${string}`;
  fixLabel?: string;
  suggestedJava?: string;
  searchQuery?: string;
}

/**
 * What a server has said since its last start. What it printed comes first: a server that fails early never opens
 * its own log file, and the one that is there is left over from an earlier run.
 */
export async function logsOfLastStart(server: any): Promise<string> {
  const serverDir = folderOf(server.id);
  const startedAt = (await getServerRuntimeStatus(server))?.State?.StartedAt;
  const printed = await getServerRuntimeLogs(server, startedAt || undefined);
  if (printed.trim()) return printed;

  const file = path.join(serverDir, "logs", "latest.log");
  const written = (await fs.lstat(file).catch(() => null))?.mtimeMs ?? 0;
  if (startedAt && written < Date.parse(startedAt)) return "";
  return await readTextWithin(serverDir, file) ?? "";
}

/** What the last lines that a server wrote say about why it does not run as it should. */
export function analyzeServerLogs(rawLogs: string, server?: any): DiagnosticIssue[] {
  const issues: DiagnosticIssue[] = [];
  const recent = rawLogs.split(/\r?\n/).slice(-200).join("\n");

  const javaPrompt = recent.match(/at least Java (\d+)/i);
  const classVersion = Number(recent.match(/class file version (\d+)/i)?.[1]); // Java 8 writes 52, and every newer one 1 more
  if (javaPrompt || classVersion || /UnsupportedClassVersionError/i.test(recent)) {
    const reqJava = javaPrompt ? javaPrompt[1] : classVersion ? String(classVersion - 44) : "21";
    issues.push({
      id: "java_mismatch",
      severity: "error",
      title: `This server needs Java ${reqJava}`,
      detail: `It runs on ${server?.javaVersion ? `Java ${server.javaVersion}` : "the version the panel chose"}. Choose Java ${reqJava} in its settings, then start it again.`,
      fixAction: "switch_java",
      fixLabel: `Choose Java ${reqJava}`,
      suggestedJava: reqJava,
    });
  }

  const missingPlugin = recent.match(/Unknown\/missing dependency plugins?:\s*\[([^\]]+)\]/i);
  if (missingPlugin) {
    const depName = missingPlugin[1].split(",")[0].trim();
    issues.push({
      id: "missing_plugin_dep",
      severity: "error",
      title: `A plugin needs ${missingPlugin[1]}`,
      detail: `${depName} is not installed, so at least one plugin did not load.`,
      fixAction: "open_plugins",
      fixLabel: `Find ${depName}`,
      searchQuery: depName,
    });
  }

  const missingMod = recent.match(/Missing or unsupported mandatory dependencies?:\s*Mod ID:\s*'([^']+)'/i);
  if (missingMod) {
    issues.push({
      id: "missing_mod_dep",
      severity: "error",
      title: `A mod needs ${missingMod[1]}`,
      detail: `${missingMod[1]} is not installed, so the server cannot load all of its mods.`,
      fixAction: "open_mods",
      fixLabel: `Find ${missingMod[1]}`,
      searchQuery: missingMod[1],
    });
  }

  if (/You need to agree to the EULA/i.test(recent)) {
    issues.push({
      id: "eula_required",
      severity: "error",
      title: "Minecraft's licence is not accepted yet",
      detail: "The server only starts once Mojang's EULA is accepted. The panel can write that into eula.txt.",
      fixAction: "accept_eula",
      fixLabel: "Accept the EULA",
    });
  }

  if (/Failed to check session lock|already locked/i.test(recent)) {
    issues.push({
      id: "session_lock",
      severity: "error",
      title: "The world is still locked",
      detail: "The server did not shut down cleanly and left the file session.lock behind, which keeps it from starting.",
      fixAction: "clear_session_lock",
      fixLabel: "Remove the lock",
    });
  }

  if (/FAILED TO BIND TO PORT|Address already in use/i.test(recent)) {
    issues.push({
      id: "port_conflict",
      severity: "error",
      title: server?.port ? `Port ${server.port} is already taken` : "The port is already taken",
      detail: "Another program on this machine uses it. Stop that program, then start this server again.",
    });
  }

  if (/OutOfMemoryError|There is insufficient memory/i.test(recent)) {
    issues.push({
      id: "oom_memory",
      severity: "warn",
      title: "The server ran out of memory",
      detail: `It may use ${server?.ram || 1} GB. Give it more, or remove heavy plugins and mods.`,
    });
  }

  return issues;
}
