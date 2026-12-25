// The containers that servers run in: how one is made from a server's settings, and how it is started, stopped and measured.
import type Docker from "dockerode";
import crypto from "crypto";
import fs from "fs-extra";
import path from "path";
import { isUtf8 } from "buffer";
import { execFile } from "child_process";
import { promisify } from "util";
import { isApp, isGame, isNode, isProxy, isVelocity } from "../../../shared/software.js";
import { getJwtSecret } from "../../accounts/jwt.js";
import { folderOf } from "../../files/folders.js";
import { panelEvents } from "../../panel/events.js";
import { readTextWithin, readWithin, writeWithin } from "../../files/serverFolder.js";
import { firstProperties } from "../firstSettings.js";
import { downloadJar, usesServerJar } from "../jarDownloader.js";
import { nowMaking } from "../making.js";
import { NOTHING_TO_RUN } from "../nodeApp.js";
import { leaveNote } from "../notes.js";
import { writeStarterFiles } from "../starterFiles.js";
import { closeConsole } from "./console.js";
import { dataFolderOnHost, dockerTrouble, getDocker, isDockerEnabled, isDockerTrouble, needDocker, processorsOf, wakeDocker } from "./engine.js";
import { diskTrouble, imageOf, imageTrouble, javaOf, pullImage, savesInFolder } from "./images.js";

const execFileAsync = promisify(execFile);

const SETTINGS_LABEL = "emberhelm.settings";
export const containerNameOf = (id: string) => `emberhelm-server-${id}`;

/** The port a proxy listens on inside its container: what its settings file says, or the default those files start with. */
async function proxyPort(serverDir: string, serverData: any): Promise<number> {
  const isToml = isVelocity(serverData.type);
  const settings = await readTextWithin(serverDir, path.join(serverDir, isToml ? "velocity.toml" : "config.yml")) ?? "";
  const found = (isToml ? /^\s*bind\s*=\s*["'].*:(\d+)["']/m : /^\s*(?:-\s*)?host:\s*["']?[^\s"']*:(\d+)/m).exec(settings);
  return found ? Number(found[1]) : serverData.dockerImage ? serverData.port : 25577;
}

/** The password of a server's remote console. The containers of other servers can reach that console, so no two servers share one. */
const consolePassword = (id: string) => crypto.createHmac("sha256", getJwtSecret()).update(`remote console of ${id}`).digest("hex").slice(0, 32);

/** Runs a Node.js app the way its package.json says. Without a start script that is server.js, as npm itself has it, then its main file, or else one with a usual name. */
const NODE_START = `if [ -f package.json ]; then npm install --omit=dev || exit 1; fi
if node -e 'process.exit(require("./package.json").scripts.start ? 0 : 1)' 2>/dev/null; then exec npm start; fi
if [ -f package.json ] && [ -f server.js ]; then exec node server.js; fi
if node -e 'require.resolve("./")' 2>/dev/null; then exec node .; fi
for file in app.js server.js main.js bot.js; do if [ -f $file ]; then exec node $file; fi; done
echo '${NOTHING_TO_RUN}'
exit 1`;

/** Runs a Python app: its requirements first, then the file with a usual name. */
const PYTHON_START = `if [ -f requirements.txt ]; then pip install -r requirements.txt; fi
for file in main.py app.py bot.py index.py server.py; do if [ -f $file ]; then exec python3 -u $file; fi; done
exec python3 -u main.py`;

/** Whether a server goes on in the container it has after its settings were changed, because a new one would not have what the game saved inside. */
export const staysInContainer = (server: any, changed: any): boolean =>
  Boolean(server.containerId) && !savesInFolder(server.dockerImage) &&
  (["dockerImage", "startupCommand"] as const).every((key) => (server[key] || "") === (changed[key] || ""));

/** Everything about a server's container that follows from the server's settings: its image and how it is run. */
async function describeContainer(server: any, docker: Docker) {
  const { type } = server;
  const { shortImage, fullImage } = imageOf(server);
  const isPterodactyl = Boolean(server.dockerImage?.includes("pterodactyl"));

  const folder = folderOf(server.id);
  const folderOnHost = path.join(await dataFolderOnHost(docker), "servers", server.id);

  // Without administrator rights, the panel can only read what the server writes when both are the same user.
  const [uid, gid] = [process.getuid?.() ?? 0, process.getgid?.() ?? 0];
  const asPanel = uid === 0 ? undefined : `${uid}:${gid}`;

  const env = isApp(type)
    ? [`PORT=${server.port}`, `SERVER_PORT=${server.port}`, `MEMORY=${server.ram}G`, "HOME=/tmp",
      ...(isNode(type) ? ["NODE_ENV=production", "npm_config_cache=/tmp/.npm"] : ["PYTHONUNBUFFERED=1", "PIP_CACHE_DIR=/tmp/.cache/pip"])]
    : [`TYPE=${String(type).toUpperCase()}`, `VERSION=${server.version}`, `MEMORY=${server.ram}G`, "INIT_MEMORY=128M",
      `SERVER_PORT=${server.port}`, "SERVER_JARFILE=server.jar", `JAVA_VERSION=${javaOf(server)}`,
      ...(asPanel ? [`UID=${uid}`, `GID=${gid}`] : [])];

  if (isGame(type)) {
    env.push("EULA=TRUE", "ENABLE_RCON=true", `RCON_PASSWORD=${consolePassword(server.id)}`,
      "JVM_OPTS=-DPaper.IgnoreWorldDataVersion=true -Dpaper.ignoreWorldDataVersion=true",
      "JVM_DD_OPTS=Paper.IgnoreWorldDataVersion=true,paper.ignoreWorldDataVersion=true");
    // A value given here is written over the one in server.properties at every start, so it is only given while the file has none.
    const properties = await readTextWithin(folder, path.join(folder, "server.properties")) ?? "";
    if (server.onlineMode !== undefined && !/^online-mode\s*=/im.test(properties)) env.push(`ONLINE_MODE=${String(server.onlineMode).toUpperCase()}`);
  }

  // A game server has the port the panel gives it. A proxy keeps to the one in its own settings file.
  const port = isProxy(type) ? await proxyPort(folder, server) : server.port;
  const home = isPterodactyl ? "/home/container" : isApp(type) ? "/app" : isProxy(type) ? "/server" : "/data";
  const command = isApp(type) || isPterodactyl ? server.startupCommand || (isNode(type) ? NODE_START : isApp(type) ? PYTHON_START : "") : "";
  const limits = limitsOf(server, await processorsOf(docker));

  const options = (image: string) => ({
    Image: image,
    name: containerNameOf(server.id),
    User: isApp(type) || isPterodactyl ? asPanel : undefined,
    Tty: true,
    OpenStdin: true,
    StdinOnce: false,
    Env: env,
    WorkingDir: isApp(type) || isPterodactyl ? home : undefined,
    Cmd: command ? ["/bin/sh", "-c", command] : undefined,
    // Docker cuts a server off after 10 seconds, which is too short to save a world.
    StopTimeout: isApp(type) ? 10 : 60,
    ExposedPorts: { [`${port}/tcp`]: {}, [`${port}/udp`]: {} },
    HostConfig: {
      ...limits,
      PortBindings: Object.fromEntries(["tcp", "udp"].map((kind) => [`${port}/${kind}`, [{ HostPort: String(server.port) }]])),
      Binds: [`${folderOnHost}:${home}`],
      // Without a limit, the console of a busy server fills the disk over time.
      LogConfig: { Type: "json-file", Config: { "max-size": "10m", "max-file": "3" } },
    },
  });

  // Written on the container, to tell later whether it still fits the server's settings.
  const { Image: _image, HostConfig, ...rest } = options(shortImage);
  const settings = JSON.stringify([shortImage, savesInFolder(server.dockerImage) ? rest : rest.Cmd, HostConfig.PortBindings, HostConfig.Binds]);
  const label = { [SETTINGS_LABEL]: crypto.createHash("sha1").update(settings).digest("hex") };
  return { shortImage, fullImage, label, options: (image: string) => ({ ...options(image), Labels: label }) };
}

/** The image reads server.properties as UTF-8 and gives up on anything else. Old editors on Windows save letters like é, and the § of colours, another way. */
const keepSettingsReadable = async (serverDir: string): Promise<void> => {
  const file = path.join(serverDir, "server.properties");
  const saved = await readWithin(serverDir, file);
  if (saved && !isUtf8(saved)) await writeWithin(serverDir, file, saved.toString("latin1"));
};

/**
 * Gets a server ready to start and returns the id of its container. A container keeps the memory, version, port and
 * software it was made with, so when the server's settings have changed since, or when the container is gone, a new
 * one is made.
 */
export async function prepareContainer(server: any): Promise<string> {
  const id = String(server.containerId || "");
  if (!isDockerEnabled) return id;

  const docker = getDocker();
  let info: Docker.ContainerInspectInfo | null = null;
  try {
    if (id) info = await docker.getContainer(id).inspect();
  } catch (error: any) {
    if (error?.statusCode !== 404) return id; // Docker does not answer: starting it will say so
  }
  if (info?.State?.Running) return id;

  await keepSettingsReadable(folderOf(server.id));
  // Files put there through the panel belong to the panel's user. The server runs as another one and must be able to write them.
  await giveFolderToServer(folderOf(server.id));

  const { label } = await describeContainer(server, docker);
  return info?.Config?.Labels?.[SETTINGS_LABEL] === label[SETTINGS_LABEL] ? id : await createServerContainer(server);
}

/**
 * The network on which a proxy finds its servers by the names of their containers, because their addresses change with
 * every start. Its own name comes after "bridge", so that a container keeps its way to the outside there.
 */
const PROXY_NETWORK = "emberhelm-servers";

/** Puts a server's container on that network. A new container does not come with it, so this happens before every start. */
export async function joinProxyNetwork(server: any): Promise<void> {
  if (!isDockerEnabled || !server.containerId) return;
  try {
    const docker = getDocker();
    const network = docker.getNetwork(PROXY_NETWORK);
    const { Id } = await network.inspect().catch(async () => {
      // A proxy and its server may start at the same moment, and then one of them finds it made.
      await docker.createNetwork({ Name: PROXY_NETWORK, CheckDuplicate: true }).catch((err) => { if (err?.statusCode !== 409) throw err; });
      return await network.inspect();
    });
    const { Networks } = (await docker.getContainer(server.containerId).inspect()).NetworkSettings;
    const joined = Networks[PROXY_NETWORK];
    if (joined && (!joined.NetworkID || joined.NetworkID === Id)) return;
    if (joined) await network.disconnect({ Container: server.containerId, Force: true }); // that was one which somebody deleted since
    await network.connect({ Container: server.containerId });
  } catch (err: any) {
    panelEvents.emit("log", server.id, `[Panel] A proxy cannot reach this server through Docker, because Docker did not put it on their network: ${err?.message || err}\r\n`);
  }
}

/** This machine as its containers see it: its address on Docker's own network, and the addresses that they have there. */
export async function machineSeenFromContainers(): Promise<{ address: string; containers: string }> {
  const { IPAM } = await getDocker().getNetwork("bridge").inspect();
  const { Subnet: containers = "172.17.0.0/16", Gateway } = (IPAM?.Config ?? []).find(({ Subnet }: any) => Subnet?.includes(".")) ?? {};
  return { address: Gateway ?? containers.replace(/\d+\/\d+$/, "1"), containers };
}

/** Makes room for a server's new container. The old one goes, unless the game may have saved something inside it. */
const putAway = async (docker: Docker, name: string, server: any): Promise<void> => {
  const container = docker.getContainer(name); // or its id
  const info = await container.inspect().catch(() => null);
  if (!info) return;
  const image = await docker.getImage(info.Image).inspect().catch(() => null);
  if ([...(image?.RepoTags ?? []), ...(image?.RepoDigests ?? [])].some(savesInFolder)) return void (await container.remove({ force: true }).catch(() => {}));

  const kept = `${info.Name.replace(/^\//, "")}-until-${new Date().toISOString().slice(0, 23).replace(/[T:.]/g, "-")}`;
  await container.stop().catch(() => {});
  await container.rename({ name: kept });
  await leaveNote(server, "This server has a new container.",
    `What the game had saved inside the old one, and not in the server's folder, is not in the new one. The old one is still on the machine, under the name ${kept}. There, "docker cp" copies files out of it, and "docker rm" deletes it when nobody needs it any more.`);
};

/** For a server that runs without a container from now on. */
export const putContainerAway = async (containerId: string, server: any): Promise<void> => {
  if (isDockerEnabled && containerId) await putAway(getDocker(), containerId, server);
};

/** Puts what a Minecraft server needs for its first start into its folder. */
async function prepareGameFolder(server: any, folder: string): Promise<void> {
  const [eula, properties, jar] = ["eula.txt", "server.properties", "server.jar"].map((name) => path.join(folder, name));
  if (!fs.existsSync(eula)) await writeWithin(folder, eula, "eula=true\n");
  if (!fs.existsSync(properties)) await writeWithin(folder, properties, firstProperties(server.port));
  if (usesServerJar(server) && !fs.existsSync(jar)) await downloadJar(server.type, server.version, jar);
}

/** Makes a server's container and returns its id. One that it already has is replaced. */
export async function createServerContainer(server: any): Promise<string> {
  await needDocker();
  const docker = getDocker();
  const { type } = server;
  const { shortImage, fullImage, options } = await describeContainer(server, docker);

  // Docker itself knows which image a name stands for. Names that only look alike belong to something else.
  const findImage = async (): Promise<string | null> => (await docker.getImage(shortImage).inspect().catch(() => null))?.Id ?? null;
  let image = await findImage();
  if (!image) {
    const what = `the ${isProxy(type) ? "proxy" : isGame(type) ? "Java" : isNode(type) ? "Node.js" : "Python"} image`;
    nowMaking(server.port, `Downloading ${what}`);
    try {
      await pullImage(docker, fullImage, (percent) =>
        percent < 100 ? nowMaking(server.port, `Downloading ${what}`, percent) : nowMaking(server.port, `Unpacking ${what}`));
    } catch (error) {
      throw new Error(imageTrouble(shortImage, error));
    }
    image = await findImage() ?? shortImage;
  }

  await fs.ensureDir(folderOf(server.id));
  if (isGame(type)) await prepareGameFolder(server, folderOf(server.id));
  else await writeStarterFiles(server, folderOf(server.id));

  // The old container goes only when the new one is there. Until then the new one has a name of its own.
  nowMaking(server.port, "Making the server");
  const name = containerNameOf(server.id);
  const make = async () => {
    const engine = getDocker();
    await engine.getContainer(`${name}-new`).remove({ force: true }).catch(() => {}); // the panel was stopped halfway
    return await engine.createContainer({ ...options(image!), name: `${name}-new` });
  };
  const container = await make().catch(async (error: any) => {
    if (!isDockerTrouble(error) || process.platform !== "linux") throw new Error(diskTrouble(error) ?? error?.message ?? String(error));
    await wakeDocker();
    return await make().catch((again) => { throw isDockerTrouble(again) ? new Error(dockerTrouble(again)) : again; });
  });
  await putAway(docker, name, server);
  await container.rename({ name }).catch((error: any) => console.warn(`The container of ${server.id} keeps its first name:`, error?.message));
  return container.id;
}

/** Docker's words for a port that is taken, said so that somebody can act on them. */
const portTrouble = (error: any): string | null => {
  const text = String(error?.message || error);
  if (!/address already in use|port is already allocated/i.test(text)) return null;
  const port = /:(\d+)(?:\/(?:tcp|udp)| failed)/.exec(text)?.[1];
  return `${port ? `Port ${port}` : "The port of this server"} is already used by another program on this machine, so the server was not started. Stop that program, then start the server again.`;
};

export async function startContainer(containerId: string): Promise<void> {
  if (!containerId) throw new Error("This server has no container yet.");
  const container = getDocker().getContainer(containerId);
  try {
    await container.start();
  } catch (error: any) {
    const taken = portTrouble(error);
    if (taken) {
      // Docker has taken this container off its network and would start it without one the next time.
      await getDocker().getNetwork("bridge").connect({ Container: containerId }).catch(() => {});
      throw new Error(taken);
    }
    if (!isDockerTrouble(error)) throw error;
    if (!(await wakeDocker())) throw new Error(dockerTrouble(error));
    await container.start();
  }
}

/** Whether a program with this in its command line runs in a container. */
const runsIn = (container: Docker.Container, what: RegExp): Promise<boolean> =>
  container.top().then(({ Processes }) => Processes.some((program: string[]) => what.test(program.join(" "))), () => false);

/** Ends a container for good. With auto-restart, Docker would start one that did not end well again after a reboot. The next start gives the rule back. */
const endContainer = async (container: Docker.Container, end: () => Promise<unknown>): Promise<void> => {
  await end();
  await container.update({ RestartPolicy: { Name: "no" } }).catch(() => {});
};

/** Whether Docker says with this error that there is nothing left to stop. */
const isStopped = (error: any): boolean =>
  [304, 404].includes(error?.statusCode) || /not running|no such container/i.test(String(error?.message || error));

/** Ends a container in one of two ways, and the connection to its console with it. */
async function bringDown(containerId: string, end: (container: Docker.Container) => Promise<unknown>): Promise<void> {
  if (!containerId) return;
  try {
    await end(getDocker().getContainer(containerId));
  } catch (error: any) {
    if (!isStopped(error)) throw isDockerTrouble(error) ? new Error(dockerTrouble(error)) : error;
  } finally {
    closeConsole(containerId);
  }
}

export const stopContainer = (containerId: string) => bringDown(containerId, async (container) => {
  // For some 20 seconds after a start, only the scripts of the images run. They do not hear a stop, and
  // no world is open yet, but one would be before the wait is over.
  if (await runsIn(container, /\/image\/scripts\/start|run-bungeecord\.sh/)) return await endContainer(container, () => container.kill());

  // A game that is still loading does not hear a stop either, so it is asked again.
  const asking = await runsIn(container, /mc-server-runner/) && setInterval(() => void container.kill({ signal: "SIGTERM" }).catch(() => {}), 10_000);
  try {
    const { StopTimeout = 60 } = (await container.inspect()).Config as { StopTimeout?: number };
    await endContainer(container, () => container.stop({ t: StopTimeout }));
  } finally {
    if (asking) clearInterval(asking);
  }
});

export const killContainer = (containerId: string, serverId: string) => bringDown(containerId, async (container) => {
  await endContainer(container, () => container.kill());
  panelEvents.emit("log", serverId, "[Panel] The server was stopped at once, without saving.\n");
});

/** What a container may use of the machine, and whether Docker starts it again after a crash. */
function limitsOf(server: any, processors: number) {
  const memory = Math.round((Math.max(0.5, Number(server?.ram) || 1) * 1024 + 512) * 1024 * 1024); // 512 MB more than the game may take, for Java itself
  const cpu = Math.max(25, Number(server?.cpu) || 100);
  return {
    Memory: memory,
    MemorySwap: memory + 256 * 1024 * 1024,
    NanoCpus: Math.min(processors * 1e9, Math.round((cpu / 100) * 1e9)),
    RestartPolicy: server?.autoRestart ? { Name: "on-failure", MaximumRetryCount: 3 } : { Name: "no" },
  };
}

/** The images run their server as user 1000. A panel with administrator rights gives that user what it has put there. */
export async function giveFolderToServer(folder: string): Promise<void> {
  if (process.getuid?.() !== 0 || !fs.existsSync(folder)) return;
  // -h: a link is given away itself. Without it, some systems give away what the link leads to.
  await execFileAsync("chown", ["-hR", "1000:1000", folder]).catch(() => {});
}

/** Gives a server's container its limits. Only one that runs, or is about to, is started again by Docker after a crash: a stopped one would come back after a reboot. */
export async function updateContainerResources(server: any, isStarting = false): Promise<boolean> {
  if (!server?.containerId) return false;
  try {
    const docker = getDocker();
    const container = docker.getContainer(server.containerId);
    const limits = limitsOf(server, await processorsOf(docker));
    if (!isStarting && !(await container.inspect()).State.Running) limits.RestartPolicy = { Name: "no" };
    await container.update(limits);
    return true;
  } catch (error: any) {
    console.warn(`The new limits of ${server.id} do not count yet:`, error?.message || error);
    return false;
  }
}

export async function deleteContainer(containerId: string): Promise<void> {
  if (!containerId) return;
  closeConsole(containerId);
  try {
    const container = getDocker().getContainer(containerId);
    if ((await container.inspect().catch(() => null))?.State?.Running) await container.stop().catch(() => {});
    await container.remove({ force: true });
  } catch (error: any) {
    // Without the socket's file, Docker was removed or is switched off, and none of its containers run.
    if (error?.statusCode === 404 || error?.code === "ENOENT" || /already in progress/.test(error?.message)) return;
    // Without its record, nobody could stop it any more. When the panel does without Docker, there is nobody to ask.
    if (isDockerEnabled) throw new Error(isDockerTrouble(error) ? dockerTrouble(error) : error.message);
  }
}

/** What Docker says about a container, or null when it does not answer or has no such container. */
export const getContainerStatus = async (containerId: string): Promise<Docker.ContainerInspectInfo | null> =>
  containerId ? await getDocker().getContainer(containerId).inspect().catch(() => null) : null;

/** What a container uses right now: processor in percent of one core, memory in MB, and its network traffic since it was started. */
export async function getContainerStats(containerId: string) {
  const nothing = { cpu: 0, ram: 0 };
  if (!containerId) return nothing;
  try {
    const container = getDocker().getContainer(containerId);
    if (!(await container.inspect()).State.Running) return nothing;
    const { cpu_stats: now, precpu_stats: before, memory_stats: memory, networks } = await container.stats({ stream: false });
    const used = now.cpu_usage.total_usage - before.cpu_usage.total_usage;
    const passed = now.system_cpu_usage - before.system_cpu_usage;
    const cache = (memory.stats as any)?.cache || memory.stats?.inactive_file || (memory.stats as any)?.total_inactive_file || 0;
    const cards = Object.values(networks ?? {}) as any[];
    return {
      cpu: used > 0 && passed > 0 ? (used / passed) * (now.online_cpus || 1) * 100 : 0,
      ram: Math.max(0, (memory.usage || 0) - cache) / 1024 / 1024,
      netIn: cards.reduce((sum, card) => sum + (card.rx_bytes || 0), 0),
      netOut: cards.reduce((sum, card) => sum + (card.tx_bytes || 0), 0),
    };
  } catch {
    return nothing;
  }
}
