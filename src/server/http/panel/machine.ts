// How the machine is doing that the panel and its servers run on.
import { Router } from "express";
import { readFile, statfs } from "fs/promises";
import os from "os";
import { getDocker, isDockerEnabled } from "../../game/docker/engine.js";
import { getVersions } from "../../game/versions.js";
import { answer } from "../ask.js";

export const machine = Router();

machine.get("/versions", answer(({ req }) => getVersions(String(req.query.type || "PAPER"))));

const spent = () => os.cpus().map(({ times }) => ({ idle: times.idle, all: Object.values(times).reduce((sum, time) => sum + time, 0) }));

/** How busy the processor is, in percent, over a tenth of a second. */
async function processorUse(): Promise<number> {
  const before = spent();
  await new Promise((resolve) => setTimeout(resolve, 100));
  const [idle, all] = spent().reduce(([idle, all], core, i) => [idle + core.idle - before[i].idle, all + core.all - before[i].all], [0, 0]);
  return all > 0 ? Math.round(100 * (1 - idle / all)) : 0;
}

/** The disk with the panel's data. Like df: the space in use, out of what there is without the system's reserve. */
async function disk() {
  const { blocks, bsize, bfree, bavail } = await statfs(process.cwd());
  const diskUsed = (blocks - bfree) * bsize;
  const usable = diskUsed + bavail * bsize;
  return { diskTotal: blocks * bsize, diskUsed, diskUsage: usable > 0 ? Math.ceil((diskUsed / usable) * 100) : 0 };
}

/** What has gone through the network cards since the machine was started. Only Linux says so. */
async function traffic() {
  const cards = (await readFile("/proc/net/dev", "utf8").catch(() => "")).split("\n").slice(2)
    .map((line) => line.split(":")).filter(([name, numbers]) => numbers && name.trim() !== "lo")
    .map(([, numbers]) => numbers.trim().split(/\s+/).map(Number));
  const sum = (column: number) => cards.reduce((all, card) => all + (card[column] || 0), 0);
  return { netIn: sum(0), netOut: sum(8) };
}

async function containers() {
  const all = isDockerEnabled ? await getDocker().listContainers({ all: true }).catch(() => []) : [];
  return { totalContainers: all.length, activeContainers: all.filter((container) => container.State === "running").length };
}

machine.get("/stats", answer(async () => {
  const [cpuUsage, onDisk, network, inDocker] = await Promise.all([processorUse(), disk(), traffic(), containers()]);
  const [totalMemory, freeMemory] = [os.totalmem(), os.freemem()];
  return {
    cpuUsage, cores: os.cpus().length, uptime: os.uptime(), totalMemory, freeMemory,
    ramUsage: Math.round(((totalMemory - freeMemory) / totalMemory) * 100), ...onDisk, ...network, ...inDocker,
  };
}));
