import test from "node:test";
import assert from "node:assert/strict";
import { bob, loadPanelModule, owner, read, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { containers, skip } = engine;
const panel = await startPanel();
write("users.json", [owner, bob]);

const server = (id: string, extra: object = {}) => {
  write(`servers/${id}/server.jar`, "present, so nothing is downloaded");
  return { id, name: id, owner: bob.id, type: "PAPER", version: "26.3", ram: 2, cpu: 100, disk: 10, port: 25565, runtimeType: "docker", containerId: null, status: "offline", ...extra };
};
const ask = async (method: string, route: string, body?: object) => {
  const answer = await panel.request(method, `/api/servers/${route}`, { as: owner, body });
  assert.equal(answer.status, 200, JSON.stringify(answer.body));
  return answer.body;
};
const containerOf = (id: string) => containers.get(readJson("servers.json").find((s: any) => s.id === id).containerId)!;
const made = async (serverData: any) => {
  const { createServerContainer } = await loadPanelModule("src/server/game/docker/containers.ts");
  return containers.get(await createServerContainer(serverData))!.made;
};

test("new memory reaches the server when it is started again, not only its container's limit", { skip }, async () => {
  write("servers.json", [server("m")]);
  await ask("POST", "m/start");
  const first = containerOf("m");
  assert.ok(first.made.Env.includes("MEMORY=2G"));

  await ask("PUT", "m/resources", { ram: 3, cpu: 100, disk: 10 });
  await ask("POST", "m/start");

  const second = containerOf("m");
  assert.ok(second.made.Env.includes("MEMORY=3G"), "Java still gets the old amount");
  assert.equal(second.running, true);
  assert.equal(containers.has(first.id), false, "the old container is gone");
});

test("a server whose settings have not changed keeps its container", { skip }, async () => {
  write("servers.json", [server("k")]);
  await ask("POST", "k/start");
  const { id } = containerOf("k");
  await ask("POST", "k/stop");
  await ask("POST", "k/start");
  await ask("POST", "k/restart");
  assert.equal(containerOf("k").id, id);
});

test("no server knows the password of another one's remote console", { skip }, async () => {
  const password = async (id: string) => (await made(server(id))).Env.find((line: string) => line.startsWith("RCON_PASSWORD="));
  const [one, two, again] = [await password("r1"), await password("r2"), await password("r1")];
  assert.match(one, /^RCON_PASSWORD=\w{32}$/);
  assert.notEqual(one, two);
  assert.equal(again, one, "a new one at every start would replace the container every time");
});

test("settings saved by an old editor on Windows do not keep a server from starting", { skip }, async () => {
  // The image reads this file as UTF-8 and gives up on anything else, here the sign for colours.
  write("servers.json", [server("old")]);
  write("servers/old/server.properties", Buffer.from("motd=\u00a7aCaf\u00e9\nmax-players=5\n", "latin1"));
  await ask("POST", "old/start");
  assert.equal(read("servers/old/server.properties"), "motd=\u00a7aCaf\u00e9\nmax-players=5\n");
  await ask("POST", "old/restart");
  assert.equal(read("servers/old/server.properties"), "motd=\u00a7aCaf\u00e9\nmax-players=5\n", "a file that can be read stays as it is");
});

test("a server whose container was removed gets a new one when it is started", { skip }, async () => {
  write("servers.json", [server("gone", { containerId: "container-that-was-removed" })]);
  await ask("POST", "gone/start");
  assert.equal(containerOf("gone").running, true);
});

test("the old container goes only when the new one is there", { skip }, async () => {
  write("servers.json", [server("full")]);
  await ask("POST", "full/start");
  await ask("POST", "full/stop");
  const { id } = containerOf("full");
  await ask("PUT", "full/resources", { ram: 3, cpu: 100, disk: 10 });

  engine.before = (call) => (call === "POST /containers/create" ? { status: 500, message: "failed to create shim: mkdir /var/lib/docker/x: no space left on device" } : undefined);
  const { status, body } = await panel.request("POST", "/api/servers/full/start", { as: owner });
  engine.before = undefined;
  assert.equal(status, 500);
  assert.match(body.error, /The disk of this machine is full/);
  assert.equal(containerOf("full")?.id, id, "the server has lost its container");
  assert.equal(containerOf("full").made.name, "emberhelm-server-full");

  await ask("POST", "full/start");
  assert.notEqual(containerOf("full").id, id);
  assert.deepEqual([...containers.values()].map((c) => c.made.name).filter((name) => name.includes("full")), ["emberhelm-server-full"]);
});

test("an image that cannot be had is named, and the server keeps its container", { skip }, async () => {
  write("servers.json", [server("img")]);
  await ask("POST", "img/start");
  await ask("POST", "img/stop");
  const { id } = containerOf("img");
  write("servers.json", [{ ...readJson("servers.json")[0], javaVersion: "19" }]);
  const refused = async () => (await panel.request("POST", "/api/servers/img/start", { as: owner })).body.error;

  assert.match(await refused(), /no image called itzg\/minecraft-server:java19/);
  engine.pull = () => { throw new Error("failed to register layer: write /usr/lib/jvm: no space left on device"); };
  assert.match(await refused(), /The disk of this machine is full/);
  engine.pull = () => { throw new Error("Get https://registry-1.docker.io/v2/: dial tcp: lookup registry-1.docker.io: no such host"); };
  assert.match(await refused(), /itzg\/minecraft-server:java19 could not be downloaded.*reaches the internet/);
  assert.equal(containerOf("img")?.id, id, "the server has lost its container");
  engine.pull = undefined;
});

test("a server gets exactly the image that it needs, not one with a similar name", { skip }, async () => {
  const before = engine.images;
  engine.images = ["somebody/node:20-alpine", "node:20-alpine", "factoriotools/factorio:0.17", "factoriotools/factorio:latest"];
  try {
    assert.equal((await made(server("node", { type: "NODEJS", version: "20" }))).Image, "sha256:node:20-alpine");
    assert.equal((await made(server("own", { dockerImage: "factoriotools/factorio:latest" }))).Image, "sha256:factoriotools/factorio:latest");
    engine.images = ["somebody/node:20-alpine"];
    await assert.rejects(made(server("none", { type: "NODEJS", version: "20" })), /node:20-alpine/);
  } finally {
    engine.images = before;
  }
});

test("what a panel left behind when it was stopped halfway is cleared away", { skip }, async () => {
  write("servers.json", [server("half")]);
  containers.set("left", { id: "left", made: { name: "emberhelm-server-half-new" }, running: false });
  await ask("POST", "half/start");
  assert.equal(containers.has("left"), false);
  assert.equal(containerOf("half").made.name, "emberhelm-server-half");
});

test("the console log of a container cannot fill the disk", { skip }, async () => {
  assert.deepEqual((await made(server("log"))).HostConfig.LogConfig, { Type: "json-file", Config: { "max-size": "10m", "max-file": "3" } });
});

test("a new Minecraft server lets people in, whatever its version starts with", { skip }, async () => {
  // Since 26.3 the game itself writes white-list=true when nothing else is said.
  await made(server("open"));
  assert.match(read("servers/open/server.properties"), /^white-list=false$/m);
  assert.doesNotMatch(read("servers/open/server.properties"), /rcon/, "without Docker everybody could reach it");

  write("servers/mine/server.properties", "motd=Mine\n");
  await made(server("mine"));
  assert.equal(read("servers/mine/server.properties"), "motd=Mine\n", "a server that exists is left as it is");
});

test("a proxy is reached through the port it listens on", { skip }, async () => {
  const proxy = (id: string, extra: object) => server(id, { type: "velocity", version: "latest", port: 25568, ...extra });
  assert.deepEqual((await made(proxy("v1", {}))).HostConfig.PortBindings["25577/tcp"], [{ HostPort: "25568" }], "before its first start");

  write("servers/v2/velocity.toml", 'config-version = "2.7"\nbind = "0.0.0.0:25600"\n[servers]\nlobby = "127.0.0.1:30066"\n');
  assert.deepEqual((await made(proxy("v2", {}))).HostConfig.PortBindings["25600/tcp"], [{ HostPort: "25568" }]);

  write("servers/b1/config.yml", "servers:\n  lobby:\n    address: localhost:25565\nlisteners:\n- query_port: 25577\n  host: 0.0.0.0:25601\n");
  assert.deepEqual((await made(proxy("b1", { type: "BUNGEECORD" }))).HostConfig.PortBindings["25601/tcp"], [{ HostPort: "25568" }]);
});

test("a game server has a minute to save its world before it is cut off", { skip }, async () => {
  assert.equal((await made(server("t"))).StopTimeout, 60);
  assert.equal((await made(server("n", { type: "NODEJS", version: "20" }))).StopTimeout, 10);
});

test("online-mode in server.properties is not overruled", { skip }, async () => {
  write("servers/o/server.properties", "online-mode=false\n");
  assert.deepEqual((await made(server("o", { onlineMode: true }))).Env.filter((e: string) => e.startsWith("ONLINE_MODE")), []);
});

test("the readings hold what came in and went out over the network", { skip }, async () => {
  write("servers.json", [server("net")]);
  await ask("POST", "net/start");
  const { netIn, netOut } = await ask("GET", "net/stats");
  assert.deepEqual({ netIn, netOut }, { netIn: 1030, netOut: 204 });
});

const until = async (what: () => unknown, ms = 5000) => {
  for (const started = Date.now(); !what(); ) {
    if (Date.now() - started > ms) return false;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return true;
};

test("an open console goes on when Docker starts a crashed server again, and ends when it was stopped", { skip }, async () => {
  const { panelEvents } = await loadPanelModule("src/server/panel/events.ts");
  let shown = "";
  panelEvents.on("log", (id: string, text: string) => { if (id === "c") shown += text; });
  write("servers.json", [server("c")]);
  await ask("POST", "c/start");
  const container = containerOf("c");
  const crash = () => { const console = container.console!; container.console = undefined; console.end(); };

  assert.ok(await until(() => container.console));
  container.console!.write("before the crash\n");
  assert.ok(await until(() => shown.includes("before the crash")));
  container.restarting = true;
  crash();
  await new Promise((resolve) => setTimeout(resolve, 700));
  container.restarting = false;
  assert.ok(await until(() => container.console), "nobody listens to the restarted server");
  container.console!.write("starting again\n");
  assert.ok(await until(() => shown.includes("starting again")), shown);

  await ask("POST", "c/stop");
  if (container.console) crash();
  assert.equal(await until(() => container.console, 1500), false, "a stopped server has no console");
});
