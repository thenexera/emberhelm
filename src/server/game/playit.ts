// Tunnels through playit.gg, which give a server a public address without opening a port at home. Each server can have
// an agent of its own, and the panel has one as well. They run beside the panel in PM2, so that a restart of the panel
// does not cut anybody off.
import axios from "axios";
import { execFile } from "child_process";
import fs from "fs-extra";
import path from "path";
import { promisify } from "util";
import { saveDownload } from "../files/download.js";
import { DATA } from "../files/folders.js";
import { Refused } from "../panel/refused.js";
import { USER_AGENT } from "../panel/userAgent.js";

const run = promisify(execFile);

const VERSION = "v0.15.26";
const FOLDER = path.join(DATA, "playit");
const AGENT = path.join(FOLDER, process.platform === "win32" ? "playit-agent.exe" : "playit-agent");
const ASSET = process.platform === "win32" ? "playit-windows-x86_64-signed.exe" : process.arch === "arm64" ? "playit-linux-aarch64" : "playit-linux-amd64";
/** The agent of the panel itself. Any other one is called by the id of its server. */
export const PANEL_AGENT = "global";

interface Tunnel {
  id: string;
  name?: string;
  portType: string;
  portCount: string;
  publicAddress: string;
  directAddress?: string;
  localTarget?: string;
  active?: boolean;
}

function placesOf(owner: string) {
  const name = owner.replace(/[^\w-]/g, "_");
  const folder = name === PANEL_AGENT ? path.join(FOLDER, name) : path.join(FOLDER, "servers", name);
  return { folder, secretFile: path.join(folder, "playit.toml"), log: path.join(folder, "playit.log"), program: `emberhelm_playit_${name}` };
}

/** PM2 is where the installer has put it, or comes with the panel. */
const PM2 = () => ["/usr/bin/pm2", "/usr/local/bin/pm2", path.join(process.cwd(), "node_modules", ".bin", "pm2")].find((file) => fs.existsSync(file)) ?? "pm2";
const pm2 = async (args: string[], timeout = 8000): Promise<string> => (await run(PM2(), args, { timeout })).stdout;
const withoutColors = (text: string) => text.replace(/\x1b\[[0-9;]*[a-zA-Z]|\x1b./g, "");

/** Checks a secret key that somebody has typed. It goes to a program as one of its options. */
export function secretKeyFrom(value: unknown): string {
  const key = String(value ?? "").trim();
  if (key && !/^\w[\w-]{7,255}$/.test(key)) throw new Refused(400, "This is not a secret key of playit.gg. It has only letters and digits.");
  return key;
}

/** A download that broke off leaves a small file. */
const isInstalled = () => fs.stat(AGENT).then((stat) => stat.isFile() && stat.size > 100_000, () => false);

export async function installPlayit(): Promise<void> {
  if (await isInstalled()) return;
  await fs.ensureDir(FOLDER);
  const unfinished = `${AGENT}.${Date.now()}.tmp`;
  try {
    const { data } = await axios.get(`https://github.com/playit-cloud/playit-agent/releases/download/${VERSION}/${ASSET}`, {
      responseType: "stream", timeout: 60_000, headers: { "User-Agent": USER_AGENT },
    });
    await saveDownload(data, unfinished);
    await fs.chmod(unfinished, 0o755);
    await fs.move(unfinished, AGENT, { overwrite: true });
    if (!(await isInstalled())) throw new Error("only a part of it arrived");
  } catch (error: any) {
    await fs.remove(unfinished).catch(() => {});
    throw new Error(`The program of playit.gg could not be downloaded: ${error.message}. Try again in a moment.`);
  }
}

const isOnline = async (program: string): Promise<boolean> => {
  const said = withoutColors(await pm2(["jlist"]).catch(() => ""));
  try {
    const list = JSON.parse(said.slice(said.indexOf("[{"), said.lastIndexOf("]") + 1)); // PM2 may greet us first
    return list.some((one: any) => one.name === program && one.pm2_env?.status === "online");
  } catch {
    return false; // it runs nothing
  }
};

const heard = new Map<string, { at: number; tunnels: Tunnel[] }>();

/** The tunnels that an agent has, as its program lists them. */
async function tunnelsOf(owner: string, secretKey: string): Promise<Tunnel[]> {
  const last = heard.get(owner);
  if (last && Date.now() - last.at < 15_000) return last.tunnels;
  try {
    const { stdout } = await run(AGENT, [...signIn(owner, secretKey), "tunnels", "list"], { timeout: 5000 });
    const tunnels = tunnelsIn(withoutColors(stdout).trim());
    heard.set(owner, { at: Date.now(), tunnels });
    return tunnels;
  } catch {
    return last?.tunnels ?? []; // playit.gg does not answer
  }
}

function tunnelsIn(said: string): Tunnel[] {
  if (!/^[[{]/.test(said)) {
    return said.split(/\r?\n/).map((line) => line.trim().split(/\s+/))
      .filter((parts) => parts.length >= 4 && !/^#|tunnel/i.test(parts[0]))
      .map(([id, portType, portCount, ...address]) => ({ id, portType, portCount, publicAddress: address.join(" ") }));
  }
  const parsed = JSON.parse(said);
  return (parsed.tunnels ?? parsed).map((tunnel: any): Tunnel => {
    const [given = {}, origin = {}] = [tunnel.alloc?.data, tunnel.origin?.data];
    const at = (host?: string) => (host && given.port_start ? `${host}:${given.port_start}` : "");
    const [byName, byNumber] = [at(given.ip_hostname), at(given.static_ip4)];
    return {
      id: String(tunnel.id ?? ""), name: tunnel.name || tunnel.tunnel_type,
      portType: String(tunnel.port_type ?? "tcp"), portCount: String(tunnel.port_count ?? 1),
      publicAddress: given.assigned_domain || given.assigned_srv || byName || byNumber,
      directAddress: byNumber || byName || undefined,
      localTarget: origin.local_ip && origin.local_port ? `${origin.local_ip}:${origin.local_port}` : undefined,
      active: tunnel.active !== false,
    };
  }).filter((tunnel: Tunnel) => tunnel.publicAddress);
}

const signIn = (owner: string, secretKey: string) => (secretKey ? ["--secret", secretKey] : ["--secret_path", placesOf(owner).secretFile]);

/** What the tunnel page shows about an agent. */
export async function playitStatus(owner: string, secretKey = "") {
  const { secretFile, log, program } = placesOf(owner);
  const [binaryInstalled, isRunning, hasSecretFile, said] = await Promise.all([
    isInstalled(), isOnline(program), fs.pathExists(secretFile), fs.readFile(log, "utf8").then(withoutColors, () => ""),
  ]);
  const isConnected = /tunnel running|agent registered/i.test(said);
  const claimed = Boolean(secretKey || hasSecretFile || isConnected);
  const tunnels = binaryInstalled && (secretKey || hasSecretFile) ? await tunnelsOf(owner, secretKey) : [];
  const named = said.match(/[a-z0-9.-]+\.(?:joinmc\.link|ply\.gg|auto\.playit\.gg)(?::\d+)?/gi) ?? [];
  return {
    status: isRunning ? "running" : "stopped", binaryInstalled, claimed, tunnels,
    binaryVersion: binaryInstalled ? VERSION : null,
    hasSecretKey: Boolean(secretKey),
    claimLink: isConnected || tunnels.length ? null : said.match(/https:\/\/playit\.gg\/claim\/[a-zA-Z0-9-]+/g)?.at(-1) ?? null,
    publicAddresses: [...new Set([...named, ...tunnels.map((tunnel) => tunnel.publicAddress)])],
    logs: said.split(/\r?\n/).slice(-80).join("\n").trim(),
  };
}

export async function startPlayit(owner: string, secretKey = "") {
  await installPlayit();
  const { folder, log, program } = placesOf(owner);
  await fs.outputFile(path.join(folder, path.basename(log)), "");
  await pm2(["delete", program]).catch(() => {}); // it may not run yet
  await pm2(["start", AGENT, "--name", program, "--interpreter", "none", "-x", "--", "-l", log, ...signIn(owner, secretKey)], 15_000);
  await pm2(["save"]).catch(() => {});
  heard.delete(owner);
  await new Promise((resolve) => setTimeout(resolve, 2500)); // until it has written down the link to claim it
  return playitStatus(owner, secretKey);
}

export async function stopPlayit(owner: string): Promise<void> {
  await pm2(["delete", placesOf(owner).program]).catch(() => {}); // it may not run
  await pm2(["save"]).catch(() => {});
  heard.delete(owner);
}

/** Closes every tunnel that somebody opened, the panel's own and those of its servers. Their keys stay for the next time. */
export async function stopEveryPlayit(): Promise<void> {
  for (const owner of await fs.readdir(path.join(FOLDER, "servers")).catch(() => [])) await stopPlayit(owner);
  await stopPlayit(PANEL_AGENT);
}

/** Ends an agent and forgets which account at playit.gg it belongs to. */
export async function resetPlayit(owner: string): Promise<void> {
  await stopPlayit(owner);
  await fs.remove(placesOf(owner).folder);
}

/** Has playit.gg make a tunnel for the account that the agent belongs to. */
export async function prepareTunnel(owner: string, secretKey: string, { portType = "tcp", tunnelType, name }: { portType?: string; tunnelType?: unknown; name?: unknown }): Promise<void> {
  if (!["tcp", "udp", "both"].includes(portType)) throw new Refused(400, "A tunnel carries tcp, udp or both.");
  await installPlayit();
  if (!secretKey && !(await fs.pathExists(placesOf(owner).secretFile))) {
    throw new Refused(400, "This tunnel belongs to nobody yet. Start it and open the claim link first, or give it a secret key.");
  }
  // Nothing of these may look like an option of the program.
  const type = String(tunnelType ?? "").replace(/^-+|[^\w-]/g, "");
  const title = String(name ?? "").replace(/^-+|[^\w -]/g, "").slice(0, 48);
  const options = [...(type ? ["--type", type] : []), ...(title ? ["--name", title] : [])];
  await run(AGENT, [...signIn(owner, secretKey), "tunnels", "prepare", ...options, portType, "1"], { timeout: 15_000 }).catch((error) => {
    const why = String(error.stderr || error.message);
    if (why.includes("NotAllowedWithReadOnly")) {
      throw new Refused(400, "This key may only look. Make the tunnel at https://playit.gg/account/tunnels and point it to 127.0.0.1 and the port of the server. It then shows up here by itself.");
    }
    throw new Error(`playit.gg did not make the tunnel: ${why}`);
  });
  heard.delete(owner);
}
