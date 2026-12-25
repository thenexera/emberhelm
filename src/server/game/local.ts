// Runs servers directly on this machine, without a container.
import { type ChildProcess, execFile, spawn } from "child_process";
import fs from "fs-extra";
import path from "path";
import { promisify } from "util";
import { O_CREAT, O_EXCL, readTextWithin, writeWithin } from "../files/serverFolder.js";
import { CONSOLE_LOG, folderOf } from "../files/folders.js";
import { panelEvents } from "../panel/events.js";
import { getJavaVersionForMinecraft } from "../../shared/minecraftJava.js";
import { isApp, isGame, isNode, isProxy, isVelocity } from "../../shared/software.js";
import { firstProperties } from "./firstSettings.js";
import { downloadJar, isJar } from "./jarDownloader.js";
import { findJava } from "./java.js";
import { markOf, programsOf } from "./leftOver.js";
import { nowMaking } from "./making.js";
import { NOTHING_TO_RUN, nodeEntry } from "./nodeApp.js";
import { writeStarterFiles } from "./starterFiles.js";

interface Program {
  child: ChildProcess;
  startedAt: string;
  /** How long it may take to save before it is cut off. */
  patience: number;
}
const programs = new Map<string, Program>();

/** As long as a server in a container has. */
const patienceWith = (type: string) => (isApp(type) ? 10_000 : 60_000);
const pause = (ms: number) => new Promise((next) => setTimeout(next, ms));
const say = (id: string, text: string) => void panelEvents.emit("log", id, `[Panel] ${text}\n`);
const runningBeside = (id: string, lookAgain = false) => programsOf(id, programs.get(id)?.child.pid, lookAgain);

/** Waits until nothing runs for a server any more. What this panel does not know is told to stop after a while, and what does not end in time is cut off. */
async function untilNothingRuns(id: string, ms: number, tellAfter = 0): Promise<void> {
  const told = new Set<number>();
  for (const start = Date.now(); Date.now() - start < ms + tellAfter; await pause(100)) {
    if (programs.has(id)) continue;
    const { pids } = runningBeside(id);
    if (!pids.length) return;
    if (Date.now() - start < tellAfter) continue;
    for (const pid of pids) if (!told.has(pid)) signal(pid, "SIGTERM");
    pids.forEach((pid) => told.add(pid));
  }
  await killLocalServer(id);
}

function signal(pid: number, what: NodeJS.Signals): void {
  try {
    process.kill(pid, what);
  } catch {
    // it has ended
  }
}

/** The settings that a new server begins with, so that it listens on the port that the panel gave it. */
function firstSettings({ type, port }: any): Record<string, string> {
  if (isVelocity(type)) return { "velocity.toml": `bind = "0.0.0.0:${port}"\nmotd = "&#09add3A Velocity Server"\n` };
  if (isProxy(type)) return { "config.yml": `listeners:\n- query_port: ${port}\n  host: 0.0.0.0:${port}\n  max_players: 1000\n` };
  return isGame(type) ? { "eula.txt": "eula=true\n", "server.properties": firstProperties(port) } : {};
}

/** Puts what a new server needs into its folder. */
export async function createLocalServer(server: any): Promise<string> {
  const folder = folderOf(server.id);
  await fs.ensureDir(folder);
  await writeStarterFiles(server, folder);
  for (const [name, content] of Object.entries(firstSettings(server))) {
    await writeWithin(folder, path.join(folder, name), content, O_CREAT | O_EXCL).catch((error) => { if (error.code !== "EEXIST") throw error; });
  }
  const jar = path.join(folder, "server.jar");
  if (!isApp(server.type) && !(await isJar(jar))) {
    nowMaking(server.port, `Downloading ${server.type} ${server.version}`);
    // Without it the server is made all the same: every start tries again, and says why it cannot be had.
    await downloadJar(server.type, server.version, jar).catch((error) => console.warn(`${server.id} has no program yet:`, error.message));
  }
  return `local-${server.id}`;
}

/** The words of a command, with those in quotes kept together. */
const wordsOf = (command: string) => (command.match(/"[^"]*"|'[^']*'|\S+/g) ?? []).map((word) => word.replace(/^(["'])(.*)\1$/, "$2"));

/** What runs a server: a program, what it is told, and what its surroundings say. */
async function commandOf(server: any, folder: string): Promise<{ words: string[]; env?: Record<string, string> }> {
  const { type, version, ram, port } = server;
  if (isNode(type)) {
    const file = await nodeEntry(folder);
    if (!file) throw new Error(NOTHING_TO_RUN);
    return { words: ["node", file], env: { PORT: String(port), SERVER_PORT: String(port), NODE_ENV: "production" } };
  }
  if (isApp(type)) {
    const files = ["main.py", "app.py", "bot.py", "index.py", "server.py"];
    const file = files.find((name) => fs.existsSync(path.join(folder, name))) ?? "main.py";
    return { words: ["python3", "-u", file], env: { PORT: String(port), SERVER_PORT: String(port) } };
  }

  const jar = path.join(folder, "server.jar");
  if (!(await isJar(jar))) {
    say(server.id, `Downloading ${type} ${version}.`);
    await downloadJar(type, version, jar);
  }
  if (isGame(type)) await writeWithin(folder, path.join(folder, "eula.txt"), "eula=true\n");

  const wanted = server.javaVersion || getJavaVersionForMinecraft(version, type);
  const java = await findJava(wanted);
  if (!java) throw new Error(`There is no Java on this machine. Install version ${wanted}, for example with "sudo apt install openjdk-${wanted}-jre-headless".`);
  if (server.startupCommand?.trim()) return { words: wordsOf(server.startupCommand) };
  // Most software gives up on an option it does not know. Only Bukkit and what is made from it know --nojline.
  const isBukkit = ["PAPER", "PURPUR", "FOLIA", "SPIGOT", "BUKKIT"].includes(String(type).toUpperCase());
  const options = [...(isGame(type) ? ["nogui"] : []), ...(isBukkit ? ["--nojline"] : [])];
  return { words: [java, `-Xms${ram}G`, `-Xmx${ram}G`, "-Djline.terminal=jline.UnsupportedTerminal", "-jar", "server.jar", ...options] };
}

export async function startLocalServer(server: any): Promise<void> {
  const { id, type } = server;
  const folder = folderOf(id);
  await fs.ensureDir(folder);

  // Two of a server would damage its world. One that is left over has mostly been told to stop together with the panel.
  if (programs.has(id) || !runningBeside(id, true).isLeftOver) throw new Error("This server is already running.");
  await untilNothingRuns(id, patienceWith(type), 10_000);

  const { words: [program, ...args], env } = await commandOf(server, folder).catch((error) => {
    say(id, error.message);
    throw error;
  });
  // Until here a download may have taken minutes, and meanwhile somebody may have started it in the other panel.
  if (runningBeside(id, true).pids.length) throw new Error("This server is already running.");
  const child = spawn(program, args, { cwd: folder, env: { ...process.env, ...env, ...markOf(id) } });
  programs.set(id, { child, startedAt: new Date().toISOString(), patience: patienceWith(type) });

  await writeWithin(folder, path.join(folder, CONSOLE_LOG), "");
  const log = fs.createWriteStream(path.join(folder, CONSOLE_LOG), { flags: "a" }).on("error", () => {}); // a full disk does not end a server
  const pass = (text: string) => {
    log.write(text);
    panelEvents.emit("log", id, text);
  };
  for (const output of [child.stdout, child.stderr]) output.setEncoding("utf8").on("data", pass);
  child.stdin.on("error", () => {}); // it has closed its ears, or has just ended

  /** What ended it, when it does so before it has really begun. */
  const failure = new Promise<string>((resolve) => {
    child.on("error", (error: NodeJS.ErrnoException) => {
      const why = error.code === "ENOENT" ? `There is no program called ${program} on this machine.` : error.message;
      pass(`[Panel] The server could not be started: ${why}\n`);
      if (programs.get(id)?.child === child) programs.delete(id);
      resolve(why);
    });
    child.on("close", (code) => {
      pass(`[Panel] The server's program has exited with code ${code}.\n`);
      log.end();
      if (programs.get(id)?.child === child) programs.delete(id); // and it has not been started again since
      if (code) resolve(`The server's program ended at once, with code ${code}. Its console says why.`);
    });
  });
  const why = await Promise.race([failure, pause(450)]);
  if (typeof why === "string") throw new Error(why);
}

/** Tells a program to end in every way that it may understand. */
function tellToStop({ child }: Program): void {
  if (child.stdin?.writable) child.stdin.write("stop\nend\nexit\n");
  child.kill("SIGTERM");
}

/** For the end of the panel. It does not wait for them: the next panel does, before it starts them again. */
export const tellLocalServersToStop = (): void => programs.forEach(tellToStop);

/** Stops a server and waits for it. Its files stay. */
export async function stopLocalServer(id: string): Promise<void> {
  const program = programs.get(id);
  if (program) tellToStop(program);
  await untilNothingRuns(id, program?.patience ?? 60_000);
}

export async function killLocalServer(id: string): Promise<void> {
  const child = programs.get(id)?.child;
  const { pids } = runningBeside(id, true); // also what the server has started itself
  if (!child && !pids.length) return;
  child?.kill("SIGKILL");
  for (const pid of pids) signal(pid, "SIGKILL");
  // Until the machine has really ended it, a new one would share the world with it.
  const isThere = () => (child && child.exitCode === null && child.signalCode === null) || runningBeside(id).pids.length > 0;
  for (const start = Date.now(); isThere() && Date.now() - start < 5000; ) await pause(20);
  if (programs.get(id)?.child === child) programs.delete(id);
  say(id, "The server was cut off.");
}

/** The same words as Docker uses for a container. LeftOver: a panel that is gone now has started it. */
export function getLocalServerStatus(id: string) {
  const program = programs.get(id);
  const beside = program ? null : runningBeside(id);
  const isRunning = !beside || beside.pids.length > 0;
  return {
    State: {
      Running: isRunning, Status: isRunning ? "running" : "exited", StartedAt: program?.startedAt ?? null,
      LeftOver: Boolean(beside?.pids.length && beside.isLeftOver),
    },
  };
}

/** The processor time in percent and the memory in MB that a server uses. */
export async function getLocalServerStats(id: string): Promise<{ cpu: number; ram: number }> {
  const pid = programs.get(id)?.child.pid;
  const said = pid && await promisify(execFile)("ps", ["-p", String(pid), "-o", "%cpu=,rss="]).then(({ stdout }) => stdout, () => "");
  const [cpu = 0, kilobytes = 0] = String(said || "").trim().split(/\s+/).map((number) => parseFloat(number) || 0);
  return { cpu, ram: Math.round((kilobytes / 1024) * 10) / 10 };
}

export async function getLocalServerLogs(id: string): Promise<string> {
  const log = await readTextWithin(folderOf(id), path.join(folderOf(id), CONSOLE_LOG)) ?? "";
  return log.split("\n").slice(-100).join("\n");
}

export function sendLocalServerCommand(id: string, command: string): void {
  const child = programs.get(id)?.child;
  if (!child) throw new Error("The panel that started this server is gone, so its console cannot be reached. Restart the server.");
  child.stdin?.write(`${command}\n`);
}
