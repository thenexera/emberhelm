import crypto from "crypto";
import fs from "fs-extra";
import path from "path";
import { softwareLabel } from "../../shared/serverStatus.js";
import { makeFolderWithin, readTextWithin, writeWithin } from "../files/serverFolder.js";
import { folderOf } from "../files/folders.js";
import { Refused } from "../panel/refused.js";
import { type SavedServer, allServers, saveServer } from "../store/servers.js";
import { containerNameOf, machineSeenFromContainers } from "./docker/containers.js";

/** The servers that Velocity's own settings begin with. They are examples, and nothing runs there. */
const isExample = (name: string, address = "") => /^(lobby 127\.0\.0\.1:30066|factions 127\.0\.0\.1:30067|minigames 127\.0\.0\.1:30068)$/.test(`${name} ${address}`);

/** Where the list of servers in velocity.toml begins and ends, or null when it has none. */
function placeOfList(toml: string): [number, number] | null {
  const header = /^[ \t]*\[[ \t]*servers[ \t]*\].*$/m.exec(toml);
  if (!header) return null;
  const from = header.index + header[0].length;
  const next = toml.slice(from).search(/^[ \t]*\[/m);
  return [from, next < 0 ? toml.length : from + next];
}

/** The servers in that list, by the names they have there. */
const addressesIn = (list: string) =>
  new Map([...list.matchAll(/^[ \t]*["']?([\w.-]+)["']?[ \t]*=[ \t]*["']([^"']*)["']/gm)].map(([, name, address]): [string, string] => [name, address]));

/** velocity.toml with this server in its list, and with a place for it among those that players are sent to. */
function withServer(toml: string, name: string, address: string): string {
  // Without this part, Velocity uses its examples there, and does not start because the servers in them do not exist.
  if (!/^[ \t]*\[[ \t]*forced-hosts[ \t]*\]/m.test(toml)) toml = `${toml.trimEnd()}\n\n[forced-hosts]\n`;
  const line = `${/^[\w-]+$/.test(name) ? name : `"${name}"`} = "${address}"`;
  const place = placeOfList(toml);
  if (!place) return `${toml.trimEnd()}\n\n[servers]\n${line}\ntry = [\n    "${name}"\n]\n`;
  const [from, to] = place;

  let list = toml.slice(from, to);
  const known = new RegExp(`^[ \\t]*["']?${name.replace(/\./g, "\\.")}["']?[ \\t]*=.*$`, "m");
  list = known.test(list) ? list.replace(known, line) : `\n${line}${list}`;

  const addresses = addressesIn(list);
  const order = /^[ \t]*try[ \t]*=[ \t]*\[((?:#[^\n]*\n|[^\]#])*)\]/m; // a remark in it may hold a bracket
  const names = [...(order.exec(list)?.[1] ?? "").replace(/#.*$/gm, "").matchAll(/["']([^"']+)["']/g)].map(([, tried]) => tried)
    .filter((tried) => !isExample(tried, addresses.get(tried)));
  if (!names.includes(name)) names.push(name);
  const tries = `try = [\n${names.map((tried) => `    "${tried}"`).join(",\n")}\n]`;
  list = order.test(list) ? list.replace(order, tries) : `${list.trimEnd()}\n\n${tries}\n\n`;
  return toml.slice(0, from) + list + toml.slice(to);
}

/**
 * The name for a server in the proxy's list: the one it has there already, or the wanted one, or else a free one. Null when
 * another server has the wanted one. To Velocity, a name is the same in capitals.
 */
async function nameFor(list: Map<string, string>, server: any, wantedName: unknown): Promise<string | null> {
  const servers = await allServers();
  const isIts = (address = "") => new RegExp(`^(127\\.0\\.0\\.1|localhost|172\\.\\d+\\.\\d+\\.\\d+|${containerNameOf(server.id)}):${server.port}$`).test(address);
  const isOfNobody = (address = "") => {
    const id = /^emberhelm-server-(.+):\d+$/.exec(address)?.[1];
    return Boolean(id) && !servers.some((one) => one.id === id); // it was deleted
  };
  const names = [...list.keys()];
  if (!wantedName) {
    const own = names.find((name) => isIts(list.get(name)));
    if (own) return own;
  }
  let wanted = String(wantedName || server.name).toLowerCase().replace(/[^a-z0-9_-]/g, "-").replace(/^-+|-+$/g, "") || "server";
  if (wanted === "try") wanted = "try-server"; // "try" is a setting in that list
  for (let n = 1; ; n++) {
    const name = n === 1 ? wanted : `${wanted}-${n}`;
    const known = names.find((one) => one.toLowerCase() === name);
    if (!known || [isIts, isOfNobody].some((is) => is(list.get(known))) || isExample(known, list.get(known))) return known ?? name;
    if (wantedName) return null;
  }
}

/** Why this software does not understand what Velocity tells a server about a player, or null when it does. */
function whyNotBehind({ type, version }: any): string | null {
  if (!["PAPER", "PURPUR", "FOLIA"].includes(String(type || "PAPER").toUpperCase())) {
    return `${softwareLabel(type)} cannot stand behind a Velocity proxy. Only Paper, Purpur and Folia understand what Velocity tells them about a player.`;
  }
  if (/^1\.(\d|1[0-2])(\.|$)/.test(String(version))) return `${softwareLabel(type, version)} is too old for a Velocity proxy. A server behind one needs version 1.13 or newer.`;
  return null;
}

/** Where a Paper server keeps what it knows about its proxy. Before 1.19, that was in another file. */
const placeIn = (version: unknown) => /^1\.1[3-8](\.|$)/.test(String(version)) ? ["paper.yml", "settings", "velocity-support"] : ["config/paper-global.yml", "proxies", "velocity"];

interface Proxy { secret: string; isOnline: boolean }

/** Finds one of the settings about the proxy: what stands before its value, and the value itself with what comes after it. */
const settingOf = (block: string, key: string) =>
  new RegExp(`(^[ \\t]+${block}:[ \\t]*(?:#.*)?\\r?\\n(?:[ \\t]+[^\\n]*\\n)*?[ \\t]+${key}:[ \\t]*)(.*)`, "m");

/** What a server knows about its proxy, or null when it is behind none. A change of version throws the file away that says so. */
export async function proxyOf(dir: string, version: unknown): Promise<Proxy | null> {
  const [file, , block] = placeIn(version);
  const yml = await readTextWithin(dir, path.join(dir, file)) ?? "";
  const valueOf = (key: string) => {
    const [, single, double, bare = ""] = /^(?:'((?:[^']|'')*)'|"([^"]*)"|([^#]*))/.exec(settingOf(block, key).exec(yml)?.[2] ?? "") ?? [];
    return single?.replace(/''/g, "'") ?? double ?? bare.trim();
  };
  if (valueOf("enabled") !== "true") return null;
  return { secret: valueOf("secret"), isOnline: valueOf("online-mode") !== "false" };
}

/** Tells a server about its proxy, so that it believes what Velocity says about a player. */
async function trustProxy(dir: string, version: unknown, { secret, isOnline }: Proxy): Promise<void> {
  const [file, above, block] = placeIn(version);
  const settings = { enabled: "true", "online-mode": String(isOnline), secret: `'${secret.replace(/'/g, "''")}'` };
  await makeFolderWithin(dir, path.dirname(path.join(dir, file)));
  let yml = await readTextWithin(dir, path.join(dir, file)) ?? "";
  if (new RegExp(`^[ \\t]+${block}:`, "m").test(yml)) {
    for (const [key, value] of Object.entries(settings)) yml = yml.replace(settingOf(block, key), (_, before) => before + value);
  } else {
    const part = [`  ${block}:`, ...Object.entries(settings).map(([key, value]) => `    ${key}: ${value}`)].join("\n");
    const known = new RegExp(`^${above}:[ \\t]*(?:#.*)?$`, "m");
    yml = known.test(yml) ? yml.replace(known, (line) => `${line}\n${part}`) : `${yml && `${yml.trimEnd()}\n`}${above}:\n${part}\n`;
  }
  await writeWithin(dir, path.join(dir, file), yml);
  const known = await proxyOf(dir, version);
  if (known?.secret !== secret || known.isOnline !== isOnline) {
    throw new Error(`The panel does not understand what ${file} of this server says about ${above}.${block}, so it could not enter the proxy there. Take that part out of the file, then try again.`);
  }
}

/** Whether a server lets the proxy vouch for its players, or checks their accounts itself. */
async function setOnlineMode(dir: string, port: unknown, isOnline: boolean): Promise<void> {
  const file = path.join(dir, "server.properties");
  const settings = await readTextWithin(dir, file) ?? `server-port=${port}\n`;
  const known = /^[ \t]*online-mode[ \t]*[=:].*$/gm, line = `online-mode=${isOnline}`; // when it is there twice, the last one counts
  await writeWithin(dir, file, settings.search(known) >= 0 ? settings.replace(known, line) : `${settings.trimEnd()}\n${line}\n`);
}

/**
 * Keeps a server behind its proxy when its version changes. Software that does not understand the proxy would let everybody in
 * under any name, because it relies on somebody who has checked the accounts already. Gives the words about that.
 */
export async function keepProxy(dir: string, next: any, proxy: Proxy): Promise<string> {
  const reason = whyNotBehind(next);
  if (!reason) return trustProxy(dir, next.version, proxy).then(() => "", (error) => `Players cannot join it through the proxy until it is connected there again. ${error.message}`);
  const words = `${reason} Players cannot join this server through the proxy any more, only directly.`;
  if (!proxy.isOnline) return words;
  return setOnlineMode(dir, next.port, true).then(() => `${words} It checks their accounts itself again.`,
    (error) => `${words} Before you start it, set online-mode to true in its properties, or anybody can join under any name. The panel could not do that: ${error.message}`);
}

/** Puts a server behind a Velocity proxy, and gives what to tell about it. When it is refused, nothing was changed. */
export async function connectToVelocity(proxy: SavedServer, server: SavedServer, wantedName: unknown): Promise<{ name: string; address: string; message: string }> {
  const [proxyDir, dir] = [folderOf(proxy.id), folderOf(server.id)];
  const problem = whyNotBehind(server);
  if (problem) throw new Refused(400, problem);
  const tomlFile = path.join(proxyDir, "velocity.toml");
  let toml = await readTextWithin(proxyDir, tomlFile);
  if (toml === null) throw new Refused(400, "Start this proxy once first, so that it writes its settings. Then connect the server.");

  const list = addressesIn(toml.slice(...placeOfList(toml) ?? [0, 0]));
  const name = await nameFor(list, server, wantedName);
  if (!name) throw new Refused(400, `The name ${wantedName} belongs to another server of this proxy already. Choose another name.`);
  if (fs.existsSync(path.join(dir, "server.properties")) && (await readTextWithin(dir, path.join(dir, "server.properties"))) === null) {
    throw new Refused(400, `The panel may not read the file server.properties of ${server.name}.`);
  }

  // A container finds another one by its name, whatever address it has today. To a container, 127.0.0.1 is only itself.
  const inContainer = (one: any) => one.runtimeType !== "local";
  let address = `127.0.0.1:${server.port}`, firewall = "";
  if (inContainer(proxy) && inContainer(server)) {
    address = `${containerNameOf(server.id)}:${server.port}`;
  } else if (inContainer(proxy)) {
    const machine = await machineSeenFromContainers();
    address = `${machine.address}:${server.port}`;
    firewall = ` This server runs without a container, so a firewall on the machine has to let the proxy through to it. With ufw, that is: ufw allow from ${machine.containers} to any port ${server.port} proto tcp`;
  }

  const secretFile = /^[ \t]*forwarding-secret-file[ \t]*=[ \t]*["']([^"'\n]+)["']/m.exec(toml)?.[1] ?? "forwarding.secret";
  let secret = (await readTextWithin(proxyDir, path.join(proxyDir, secretFile)) ?? "").trim();
  if (!secret) {
    if (secretFile !== "forwarding.secret") throw new Refused(400, `The settings of this proxy say that its secret is in ${secretFile}, but the panel finds nothing there.`);
    secret = crypto.randomBytes(16).toString("hex");
    await writeWithin(proxyDir, path.join(proxyDir, secretFile), secret + "\n");
  }
  const forwarding = /^[ \t]*player-info-forwarding-mode[ \t]*=.*$/m;
  if (!forwarding.test(toml)) toml = `player-info-forwarding-mode = "modern"\n${toml}`;
  toml = withServer(toml.replace(forwarding, 'player-info-forwarding-mode = "modern"'), name, address);

  // The server stops checking accounts itself only when everything else is done. If this breaks off, it is closed to strangers.
  await fs.ensureDir(dir);
  await trustProxy(dir, server.version, { secret, isOnline: !/^[ \t]*online-mode[ \t]*=[ \t]*false/m.test(toml) })
    .catch((error) => { throw new Error(`${server.name} was not connected. Its file ${placeIn(server.version)[0]} could not be changed: ${error.message}`); });
  await writeWithin(proxyDir, tomlFile, toml);
  await setOnlineMode(dir, server.port, false);
  if (inContainer(proxy) && inContainer(server)) for (const { id } of [proxy, server]) await saveServer(id, { proxyNetwork: true });

  return { name, address, message: `${server.name} is connected to this proxy under the name ${name}. Restart both servers for it to take effect. After that, players can only join ${server.name} through the proxy.${firewall}` };
}
