// Makes a server from what somebody has filled in, or says why it cannot be made.
import crypto from "crypto";
import fs from "fs-extra";
import { isApp } from "../../shared/software.js";
import { onlyInContainer } from "../../shared/softwareChoice.js";
import { pickIsland, withIslands } from "../../shared/islands.js";
import type { Person } from "../accounts/people.js";
import { folderOf } from "../files/folders.js";
import { createSftpUser } from "../files/sftp.js";
import { isDeveloperPanel } from "../panel/instance.js";
import { Refused } from "../panel/refused.js";
import { readJSON } from "../store/db.js";
import { type SavedServer, allServers, changeServers, removeServer, saveServer } from "../store/servers.js";
import { beginMaking, endMaking } from "./making.js";
import { isPort, isPortOfServer, isPortTaken } from "./ports.js";
import { createServerRuntime, deleteServerRuntime } from "./runtime.js";
import { defaultRuntimeOf, findInvalidRuntimeField } from "./runtimeFields.js";
import { holding } from "./serverLock.js";
import { getVersions } from "./versions.js";

/** An amount that somebody has typed: the usual one when left out, and refused when it is not a number above zero. */
function amountFrom(value: unknown, what: string, usual: number, least: number): number {
  if (value === undefined || value === null || value === "") return usual;
  const amount = typeof value === "number" || typeof value === "string" ? Number(value) : NaN;
  if (!Number.isFinite(amount) || amount <= 0) throw new Refused(400, `The ${what} must be a number above 0.`);
  return Math.max(least, amount);
}
export const limitsFrom = (sent: any, usual: { ram: number; cpu: number; disk: number }) => ({
  ram: amountFrom(sent.ram, "memory", usual.ram, 0.5),
  cpu: amountFrom(sent.cpu, "CPU limit", usual.cpu, 25), // the least that Docker is asked to enforce
  disk: amountFrom(sent.disk, "disk limit", usual.disk, 1),
});

/** Refuses a server that would give somebody more than they may have. */
function checkQuota(person: any, settings: any, servers: SavedServer[], { ram, disk }: { ram: number; disk: number }): void {
  const quota = person.quota ?? (person.role === "user" ? settings?.defaultUserQuota : null);
  if (!quota || person.role === "owner") return;
  const [most, mostRam, mostDisk] = [quota.maxServers, quota.maxRamGb, quota.maxDiskGb].map((value) => Number(value) || Infinity); // 0 means no limit
  const own = servers.filter((server) => server.owner === person.id);
  const together = (key: string) => own.reduce((sum, server) => sum + (Number(server[key]) || 0), 0);
  if (own.length >= most) throw new Refused(403, `${person.username} may have ${most === 1 ? "1 server" : `${most} servers`} and has that many already.`);
  const [nextRam, nextDisk] = [together("ram") + ram, together("disk") + disk];
  if (nextRam > mostRam) throw new Refused(403, `${person.username} may use ${mostRam} GB of memory for all servers together. With this one it would be ${nextRam} GB.`);
  if (nextDisk > mostDisk) throw new Refused(403, `${person.username} may use ${mostDisk} GB of disk space for all servers together. With this one it would be ${nextDisk} GB.`);
}

/** Checks what somebody has filled in, and turns it into a server that can be saved. */
async function describe(sent: any, user: Person): Promise<SavedServer> {
  const name = String(sent.name ?? "").trim().slice(0, 80);
  if (!name) throw new Refused(400, "Give the server a name.");
  if (!isPort(sent.port)) throw new Refused(400, "The port must be a number from 1 to 65535.");
  const invalid = findInvalidRuntimeField(sent);
  if (invalid) throw new Refused(400, invalid);

  const type = String(sent.type || "PAPER").toUpperCase();
  const port = Number(sent.port);
  const settings = await readJSON("settings.json");
  // How servers run was decided when the panel was installed. Only the developer panel lets somebody choose.
  const runtimeType = isDeveloperPanel() && ["docker", "local"].includes(sent.runtimeType) ? sent.runtimeType : defaultRuntimeOf(settings);
  if (runtimeType === "local" && onlyInContainer(type)) {
    throw new Refused(400, `${onlyInContainer(type)} This panel runs servers without one, so choose other software.`);
  }

  const limits = limitsFrom(sent, { ram: isApp(type) ? 1 : 2, cpu: 100, disk: 10 });
  const owner = ((await readJSON("users.json")) ?? []).find((person: any) => person.id === (sent.owner || user.id));
  if (!owner) throw new Refused(400, "There is nobody with this account.");
  const servers = withIslands(await allServers());
  checkQuota(owner, settings, servers, limits);

  if (await isPortOfServer(port)) throw new Refused(400, `Port ${port} is already used by another server.`);
  if (await isPortTaken(port)) throw new Refused(400, `Port ${port} is already used by another program on this machine. Choose another one.`);

  const id = crypto.randomUUID();
  return {
    id, name, type, port, runtimeType, ...limits,
    description: String(sent.description ?? "").trim().slice(0, 300),
    owner: owner.id,
    ipAlias: String(sent.ipAlias ?? "").trim(),
    version: String(sent.version || (await getVersions(type))[0]),
    javaVersion: String(sent.javaVersion ?? ""),
    island: pickIsland({ id, type }, servers.map((server) => server.island)),
    status: "installing",
    containerId: null,
    createdAt: new Date().toISOString(),
  };
}

let isChecking = false;

/** Only until the new server is saved: making it can take minutes, and others may be made meanwhile. */
async function saveNew(sent: any, user: Person): Promise<SavedServer> {
  if (isChecking) throw new Refused(409, "Somebody else is making a server at this moment. Try again in a few seconds.");
  isChecking = true;
  try {
    const server = await describe(sent, user);
    await changeServers((servers) => [...servers, server]);
    return server;
  } finally {
    isChecking = false;
  }
}

export async function makeServer(sent: any, user: Person): Promise<SavedServer> {
  const server = await saveNew(sent, user);
  const { id, port } = server;
  beginMaking(port);
  try {
    await holding(id, async () => {
      server.containerId = await createServerRuntime(server);
      server.status = "offline";
      if (await saveServer(id, { containerId: server.containerId, status: server.status })) return;
      await deleteServerRuntime(server);
      throw new Refused(410, "This server was deleted while it was being made.");
    });
  } catch (error) {
    // Half a server would keep its port and could not be used.
    await removeServer(id);
    await fs.remove(folderOf(id)).catch((again) => console.error(`The files of ${id} could not be deleted:`, again));
    throw error;
  } finally {
    endMaking(port);
  }
  await createSftpUser(id).catch((error) => console.error(`The SFTP account of ${id} could not be made:`, error));
  return server;
}
