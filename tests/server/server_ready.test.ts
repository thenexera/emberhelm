// A Minecraft server runs for a minute or more before anybody can join it.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import net from "node:net";
import { alice, bob, loadPanelModule, onClose, owner, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { skip } = engine;
engine.images.push("factoriotools/factorio:stable", "itzg/minecraft-server:java21-alpine");
const panel = await startPanel();

/** What stands at a server's port: nothing yet, a container that closes every connection, or a game that answers. */
let game: "closes" | "silent" | "starting" | "answers" = "closes";
const listener = net.createServer((socket) => {
  socket.on("error", () => {});
  if (game === "closes") return void socket.end();
  if (game === "silent") return;
  // Forge and NeoForge send everybody away with this while they start, also whoever only asks for the status.
  const text = Buffer.from(JSON.stringify(game === "starting" ? { text: "Server is still starting! Please wait before reconnecting." } : { version: { name: "Paper 26.3" }, players: { online: 3, max: 20 } }));
  const varint = (n: number) => (n < 128 ? Buffer.from([n]) : Buffer.from([(n & 127) | 128, n >> 7]));
  const body = Buffer.concat([Buffer.from([0]), varint(text.length), text]);
  socket.once("data", () => socket.write(Buffer.concat([varint(body.length), body])));
});
await new Promise<void>((resolve) => listener.listen(0, "127.0.0.1", resolve));
onClose(() => listener.close());
const { port } = listener.address() as net.AddressInfo;

const server = (id: string, extra: object = {}) => {
  write(`servers/${id}/server.jar`, "present, so nothing is downloaded");
  return { id, name: id, owner: bob.id, type: "PAPER", version: "26.3", ram: 2, cpu: 100, disk: 10, port, runtimeType: "docker", containerId: null, status: "offline", ...extra };
};
const get = async (route: string) => (await panel.request("GET", `/api/servers${route}`, { as: owner })).body;
const start = async (id: string) => assert.equal((await panel.request("POST", `/api/servers/${id}/start`, { as: owner })).status, 200);

beforeEach(() => write("users.json", [owner, bob, alice]));

test("a question to a port that hangs up is answered with no", { timeout: 5000 }, async () => {
  const { pingMinecraftServer } = await loadPanelModule("src/server/game/ping.ts");
  game = "closes";
  assert.equal(await pingMinecraftServer(port), null);
});

test("a panel in a container of its own also asks at the address of the machine", { timeout: 5000 }, async () => {
  const { gatewayIn, pingMinecraftServer } = await loadPanelModule("src/server/game/ping.ts");
  game = "answers";
  assert.equal((await pingMinecraftServer(port, ["127.0.0.2", "127.0.0.1"])).onlinePlayers, 3);

  // As Linux writes it, in a container of docker-compose, on a machine with one card, and without any network.
  const heading = "Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT\n";
  const own = "eth0\t000012AC\t00000000\t0001\t0\t0\t0\t0000FFFF\t0\t0\t0\n";
  assert.equal(gatewayIn(`${heading}eth0\t00000000\t010012AC\t0003\t0\t0\t0\t00000000\t0\t0\t0\n${own}`), "172.18.0.1");
  assert.equal(gatewayIn(heading + own), undefined);
  assert.equal(gatewayIn(""), undefined);
});

test("a running server is only ready when a player could join", { skip }, async () => {
  write("servers.json", [server("m")]);
  await start("m");
  for (game of ["closes", "starting", "silent"] as const) {
    const now = await get("/m");
    assert.deepEqual({ status: now.status, ready: now.ready }, { status: "online", ready: false }, game);
    assert.equal((await get("/m/stats")).ready, false, game);
  }

  await new Promise((resolve) => setTimeout(resolve, 1000)); // the question to the silent game has to end
  game = "answers";
  assert.equal((await get("/m")).ready, true);
  assert.equal((await get(""))[0].ready, true);

  game = "silent"; // too busy to answer for a moment, which is not the same as starting
  assert.equal((await get("/m")).ready, true);
});

test("after a new start it has to answer again", { skip }, async () => {
  write("servers.json", [server("again")]);
  game = "answers";
  await start("again");
  assert.equal((await get("/again")).ready, true);
  game = "closes";
  await panel.request("POST", "/api/servers/again/restart", { as: owner });
  assert.equal((await get("/again")).ready, false);
});

test("where it can not be told, nothing is claimed", { skip }, async () => {
  game = "closes";
  write("servers.json", [server("off"), server("app", { type: "NODEJS", version: "20" }), server("factory", { dockerImage: "factoriotools/factorio:stable" }), server("light", { dockerImage: "itzg/minecraft-server:java21-alpine" })]);
  for (const id of ["app", "factory", "light"]) await start(id);
  assert.equal((await get("/off")).ready, undefined, "a stopped server");
  assert.equal((await get("/app")).ready, undefined, "an app that is not a Minecraft server");
  assert.equal((await get("/factory")).ready, undefined, "an image of another game, which never answers this question");
  assert.equal((await get("/light")).ready, false, "a Minecraft server with an image of its own");
});

test("the key of a server's tunnel is not handed out with the server", async () => {
  write("servers.json", [server("t", { playitSecretKey: "secret-key" })]);
  for (const route of ["", "/t"]) assert.doesNotMatch(JSON.stringify(await get(route)), /secret-key/);
  const { raw } = await panel.request("PUT", "/api/servers/t/auto-restart", { as: owner, body: { autoRestart: true } });
  assert.doesNotMatch(raw.toString(), /secret-key/);
});

test("how many are playing is told on its own, so a question before a stop does not wait for anything else", async () => {
  write("servers.json", [server("n"), server("app", { type: "NODEJS" })]);
  game = "answers";
  assert.deepEqual(await get("/n/online"), { online: 3 });
  assert.deepEqual(await get("/app/online"), { online: null }, "an app has no players");
  assert.equal((await panel.request("GET", "/api/servers/n/online", { as: alice })).status, 403);
  game = "closes";
  assert.deepEqual(await get("/n/online"), { online: null }, "nobody can tell");
});
