// The way to the Docker engine of this machine: where it listens, whether it answers, and what to say when it does not.
import Docker from "dockerode";
import fs from "fs-extra";
import os from "os";
import path from "path";
import { exec, execFile } from "child_process";
import { promisify } from "util";

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

/** ENABLE_DOCKER=false is for a panel that runs its servers directly on the machine. */
export const isDockerEnabled = process.env.ENABLE_DOCKER !== "false";

const socketPath = (): string => {
  if (process.platform === "win32") return "//./pipe/docker_engine";
  const asPath = (address = "") => address.replace(/^unix:\/\//, "").trim();
  const places = [
    asPath(process.env.DOCKER_SOCKET_PATH),
    process.env.DOCKER_HOST?.startsWith("unix://") ? asPath(process.env.DOCKER_HOST) : "",
    "/var/run/docker.sock",
    process.env.XDG_RUNTIME_DIR ? path.join(process.env.XDG_RUNTIME_DIR, "docker.sock") : "",
  ].filter(Boolean);
  return places.find((place) => fs.existsSync(place)) ?? places[0];
};

export const getDocker = (): Docker => new Docker({ socketPath: socketPath() });

let lastTrouble: unknown;

/** Asks Docker once, without trying to repair anything. */
export async function dockerAnswers(): Promise<boolean> {
  if (!isDockerEnabled) return false;
  let timer: NodeJS.Timeout | undefined;
  const tooSlow = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("No answer in time")), 3000); });
  try {
    await Promise.race([getDocker().ping(), tooSlow]);
    return true;
  } catch (error) {
    lastTrouble = error;
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * What gives the panel access to a Docker socket that refuses it. Whoever may use this socket is as good as the
 * machine's administrator, so it is never opened for everybody: only for the panel's own user. Root needs nothing.
 */
export const socketAccess = (uid: number, socket: string) =>
  uid === 0 ? null : { command: ["sudo", "-n", "chown", String(uid), socket], mode: 0o660 };

/** What is wrong with Docker, and what the person who runs the panel can do about it. */
export const dockerTrouble = (error: unknown): string =>
  /EACCES|permission denied/i.test(String((error as any)?.message || error))
    ? `The panel is not allowed to use Docker on this machine. Add its user to the group docker (sudo usermod -aG docker ${os.userInfo().username}), then restart the panel.`
    : "Docker does not answer on this machine. Start it (sudo systemctl start docker), then try again.";

export const isDockerTrouble = (error: any): boolean => /ECONNREFUSED|EACCES|docker\.sock/.test(String(error?.message || error));

/** Starts Docker in case it is not running, and lets the panel's user in if the socket refuses it. Tells whether it answers now. */
export async function wakeDocker(): Promise<boolean> {
  if (process.platform !== "linux") return false;
  await execAsync("sudo -n systemctl start docker 2>/dev/null || systemctl start docker 2>/dev/null || sudo -n service docker start 2>/dev/null || service docker start 2>/dev/null || true").catch(() => {});
  const socket = socketPath();
  const isRefused = await fs.access(socket, fs.constants.R_OK | fs.constants.W_OK).then(() => false, (error) => error.code === "EACCES");
  const access = socketAccess(process.getuid?.() ?? 0, socket);
  if (isRefused && access) {
    const [command, ...args] = access.command;
    await execFileAsync(command, args).then(() => fs.chmod(socket, access.mode)).catch(() => {});
  }
  await new Promise((resolve) => setTimeout(resolve, 600));
  return await dockerAnswers();
}

/** Makes sure that Docker can be used, or says what somebody has to do about it. */
export async function needDocker(): Promise<void> {
  if (!isDockerEnabled) throw new Error(DOCKER_IS_OFF);
  if (!(await dockerAnswers()) && !(await wakeDocker())) throw new Error(dockerTrouble(lastTrouble));
}

const DOCKER_IS_OFF = "Docker is switched off in this panel (ENABLE_DOCKER=false), so it cannot make or change containers.";

/** The panel's data folder as Docker on the machine knows it, which is another path when the panel itself runs in a container. */
export async function dataFolderOnHost(docker: Docker): Promise<string> {
  const told = process.env.EMBERHELM_HOST_DATA_PATH;
  if (told && path.isAbsolute(told)) return told;
  if (fs.existsSync("/.dockerenv")) {
    const panel = await docker.getContainer(os.hostname()).inspect().catch(() => null);
    const mount = panel?.Mounts?.find(({ Destination }) => Destination === "/app/.data" || Destination === "/app");
    if (mount?.Source) return mount.Destination === "/app" ? path.join(mount.Source, ".data") : mount.Source;
  }
  return path.join(process.cwd(), ".data");
}

/** How many processors a server can get at most: Docker refuses to give it more than the machine has. */
export const processorsOf = (docker: Docker): Promise<number> =>
  docker.info().then(({ NCPU }: any) => NCPU || os.cpus().length, () => os.cpus().length);
