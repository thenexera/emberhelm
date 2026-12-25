// "Connect server" on a Velocity proxy: the proxy has to reach the server, whatever the two run in, and send players there.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, rmSync } from "node:fs";
import { bob, emptyData, exists, owner, read, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { containers, networks, skip } = engine;
const panel = await startPanel();
const NETWORK = "emberhelm-servers";
const TOML = `config-version = "2.7"
bind = "0.0.0.0:25577"
motd = "<#09add3>A Velocity Server"
player-info-forwarding-mode = "NONE"
forwarding-secret-file = "forwarding.secret"

[servers]
# Configure your servers here. Each key represents the server's name.
lobby = "127.0.0.1:30066"
factions = "127.0.0.1:30067"
minigames = "127.0.0.1:30068"

# In what order we should try servers when a player logs in or is kicked from a server.
try = [
    "lobby"
]

[forced-hosts]
"lobby.example.com" = [
    "lobby"
]

[query]
enabled = false
port = 25577
`;

const settle = (changes: Record<string, object> = {}) => write("servers.json", ["p", "b", "c"].map((id, i) => ({
  id, name: id, owner: bob.id, type: id === "p" ? "VELOCITY" : "PAPER", version: id === "p" ? "3.4.0" : "1.21.4", ram: 1,
  port: 25577 + i, runtimeType: "docker", containerId: null, status: "offline", ...changes[id],
})));
beforeEach(() => {
  emptyData();
  containers.clear();
  networks.delete(NETWORK);
  engine.calls.length = 0;
  write("users.json", [owner, bob]);
  settle();
  write("servers/p/velocity.toml", TOML);
  write("servers/p/forwarding.secret", "a secret of the proxy");
  for (const id of ["p", "b", "c"]) write(`servers/${id}/server.jar`, "present, so nothing is downloaded");
  write("servers/b/server.properties", "server-port=25578\nmotd=mine\nonline-mode=true\n");
});

const ask = (method: string, route: string, body?: object) => panel.request(method, `/api/servers/${route}`, { as: owner, body });
const link = (backendServerId = "b", aliasName = "Survival") => ask("POST", "p/network/link", { backendServerId, aliasName });
const record = (id: string) => readJson("servers.json").find((server: any) => server.id === id);
const start = async (id: string) => {
  const { status, body } = await ask("POST", `${id}/start`);
  assert.equal(status, 200, JSON.stringify(body));
  return containers.get(record(id).containerId)!;
};
const toml = () => read("servers/p/velocity.toml");
const tried = () => [.../^try = \[([^\]]*)\]/m.exec(toml())![1].matchAll(/"([^"]+)"/g)].map(([, name]) => name);

test("in containers they find each other by name, also after both were made anew", { skip }, async () => {
  const { status, body } = await link();
  assert.equal(status, 200, JSON.stringify(body));
  assert.match(toml(), /^survival = "emberhelm-server-b:25578"$/m);
  const before = [await start("p"), await start("b")];
  for (const container of before) assert.equal(container.joined?.[NETWORK], networks.get(NETWORK));
  assert.equal((await start("c")).joined, undefined, "a server that is not behind the proxy stays as it is");

  for (const id of ["p", "b"]) await ask("POST", `${id}/stop`);
  write("servers.json", readJson("servers.json").map((server: any) => ({ ...server, ram: 2 })));
  const after = [await start("p"), await start("b")];
  for (const [i, container] of after.entries()) {
    assert.notEqual(container.id, before[i].id, "more memory, so another container");
    assert.equal(container.joined?.[NETWORK], networks.get(NETWORK));
  }
});

test("a network that somebody cleaned away is made again", { skip }, async () => {
  await link();
  const { id } = await start("p");
  await ask("POST", "p/stop");
  networks.delete(NETWORK);
  const again = await start("p");
  assert.equal(again.id, id);
  assert.ok(networks.has(NETWORK));
  assert.equal(again.joined?.[NETWORK], networks.get(NETWORK));
});

test("a server that is a program on the machine is reached there, and the firewall is named", { skip }, async () => {
  settle({ b: { runtimeType: "local", containerId: "local-b" } });
  const { status, body } = await link();
  assert.equal(status, 200, JSON.stringify(body));
  assert.match(toml(), /^survival = "172\.17\.0\.1:25578"$/m);
  assert.match(body.message, /ufw allow from 172\.17\.0\.0\/16 to any port 25578 proto tcp/);
});

test("a proxy that is a program finds every server on the machine itself", { skip }, async () => {
  for (const runtimeType of ["local", "docker"]) {
    write("servers/p/velocity.toml", TOML);
    settle({ p: { runtimeType: "local", containerId: "local-p" }, b: { runtimeType } });
    const { status, body } = await link();
    assert.equal(status, 200, JSON.stringify(body));
    assert.match(toml(), /^survival = "127\.0\.0\.1:25578"$/m, runtimeType);
    assert.doesNotMatch(body.message, /firewall/);
  }
});

test("a proxy without settings has to be started once first, and nothing is changed", { skip }, async () => {
  const { unlinkSync } = await import("node:fs");
  unlinkSync(".data/servers/p/velocity.toml");
  const { status, body } = await link();
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.error, /Start this proxy once/);
  assert.equal(read("servers/b/server.properties"), "server-port=25578\nmotd=mine\nonline-mode=true\n");
  assert.equal(exists("servers/b/config/paper-global.yml"), false);
});

test("players are sent to the connected servers, not to Velocity's examples", { skip }, async () => {
  await link();
  assert.deepEqual(tried(), ["survival"]);
  await link("c", "creative");
  assert.deepEqual(tried(), ["survival", "creative"]);
  await link();
  assert.deepEqual(tried(), ["survival", "creative"], "connected again");
  assert.equal(toml().match(/^survival =/gm)!.length, 1);
  assert.match(toml(), /^lobby = "127\.0\.0\.1:30066"$/m, "the other lists still name it");

  write("servers/p/velocity.toml", TOML.replace("127.0.0.1:30066", "10.0.0.5:25565"));
  await link();
  assert.deepEqual(tried(), ["lobby", "survival"], "a lobby of the owner's comes first");
  write("servers/p/velocity.toml", TOML.replace(/try = \[[^\]]*\]\n/, ""));
  await link();
  assert.deepEqual(tried(), ["survival"]);
});

test("settings that the panel itself began get what Velocity would fill in with its examples", { skip }, async () => {
  write("servers/p/velocity.toml", 'bind = "0.0.0.0:25577"\nmotd = "mine"\n');
  for (const _ of [1, 2]) {
    assert.equal((await link()).status, 200);
    assert.match(toml(), /^bind = "0\.0\.0\.0:25577"$/m);
    assert.match(toml(), /^\[servers\]\nsurvival = "emberhelm-server-b:25578"$/m);
    assert.deepEqual(tried(), ["survival"]);
    assert.equal(toml().match(/^\[forced-hosts\]$/gm)?.length, 1, "without it, Velocity sends lobby.example.com to a lobby that does not exist, and does not start");
  }
});

test("a name that is also a setting changes nothing but the list of servers", { skip }, async () => {
  for (const name of ["motd", "port", "try"]) {
    write("servers/p/velocity.toml", TOML);
    assert.equal((await link("b", name)).status, 200);
    for (const line of ['motd = "<#09add3>A Velocity Server"', "port = 25577", 'try = [']) assert.ok(toml().split("\n").includes(line), `${name}: ${line}`);
    assert.match(toml().split("[servers]")[1].split("[forced-hosts]")[0], /"emberhelm-server-b:25578"/);
  }
});

test("the server lets the proxy in, and its container does not undo that", { skip }, async () => {
  settle({ b: { onlineMode: true } });
  write("servers/b/server.properties", "server-port=25578\nmotd=mine\n"); // never started: the game has not written its own settings yet
  await link();
  assert.match(read("servers/b/server.properties"), /^motd=mine\nonline-mode=false$/m);
  assert.match(read("servers/b/config/paper-global.yml"), /velocity:\n {4}enabled: true\n {4}online-mode: true\n {4}secret: 'a secret of the proxy'/);
  assert.equal((await start("b")).made.Env.some((line: string) => line.startsWith("ONLINE_MODE")), false);
});

test("another version keeps the connection, also when that version has it in another file", { skip }, async () => {
  const trusts = (file: string, block: string) => assert.match(read(`servers/b/${file}`), new RegExp(`${block}:\\n +enabled: true\\n +online-mode: true\\n +secret: 'a secret of the proxy'`), file);
  await link();
  assert.equal((await ask("PUT", "b/version", { version: "1.21.3", type: "PAPER" })).status, 200);
  trusts("config/paper-global.yml", "velocity");
  assert.equal((await ask("PUT", "b/version", { version: "1.18.2", type: "PURPUR" })).status, 200);
  trusts("paper.yml", "velocity-support");
  assert.equal((await ask("PUT", "b/version", { version: "1.21.4", type: "PAPER" })).status, 200);
  trusts("config/paper-global.yml", "velocity");
  assert.match(read("servers/b/server.properties"), /^online-mode=false$/m);

  // A server that is behind no proxy gets no such settings.
  write("servers/c/config/paper-global.yml", "proxies:\n  velocity:\n    enabled: false\n    online-mode: true\n    secret: ''\n");
  assert.equal((await ask("PUT", "c/version", { version: "1.21.3", type: "PAPER" })).status, 200);
  assert.equal(exists("servers/c/config/paper-global.yml"), false);
});

test("Paper before 1.19 keeps this in another file", { skip }, async () => {
  settle({ b: { version: "1.16.5" } });
  write("servers/b/paper.yml", "settings:\n  velocity-support:\n    enabled: false\n    online-mode: false\n    secret: ''\n  load-permissions-yml-before-plugins: true\n");
  assert.equal((await link()).status, 200);
  assert.equal(read("servers/b/paper.yml"), "settings:\n  velocity-support:\n    enabled: true\n    online-mode: true\n    secret: 'a secret of the proxy'\n  load-permissions-yml-before-plugins: true\n");
  assert.equal(exists("servers/b/config/paper-global.yml"), false);
});

test("what cannot stand behind this proxy is refused, and nothing is changed", { skip }, async () => {
  const cases: [object, RegExp][] = [
    [{ type: "FABRIC" }, /Paper, Purpur and Folia/],
    [{ version: "1.8.8" }, /1\.13/],
  ];
  for (const [change, words] of cases) {
    settle({ b: change });
    const { status, body } = await link();
    assert.equal(status, 400, JSON.stringify(body));
    assert.match(body.error, words);
    assert.equal(toml(), TOML);
    assert.match(read("servers/b/server.properties"), /^online-mode=true$/m);
  }
});

test("the answer says which server is connected under which name, and what to do now", { skip }, async () => {
  settle({ b: { name: "My World" } });
  const { body } = await link("b", "");
  assert.match(body.message, /My World is connected to this proxy under the name my-world\./);
  assert.match(body.message, /Restart both servers/);
  assert.equal(body.secretPreview, undefined);
});

test("software that does not understand the proxy checks the players' accounts itself again", { skip }, async () => {
  engine.images.push("itzg/minecraft-server:java8");
  for (const [type, version] of [["VANILLA", "1.21.4"], ["PAPER", "1.12.2"]]) {
    write("servers/p/velocity.toml", TOML);
    settle();
    assert.equal((await link()).status, 200);
    assert.match(read("servers/b/server.properties"), /^online-mode=false$/m);
    assert.equal((await ask("PUT", "b/version", { version, type })).status, 200);
    assert.match(read("servers/b/server.properties"), /^online-mode=true$/m, `anybody could join ${type} ${version} under any name`);
    assert.match(record("b").notes.at(-1).title, /no longer behind its proxy/);
  }

  write("servers/p/velocity.toml", `online-mode = false\n${TOML}`);
  settle();
  await link();
  await ask("PUT", "b/version", { version: "1.21.4", type: "VANILLA" });
  assert.match(read("servers/b/server.properties"), /^online-mode=false$/m, "the proxy did not check them either, so real accounts are not asked for all of a sudden");
});

test("a name that another server has on the proxy is not taken away from it", { skip }, async () => {
  await link();
  const before = toml();
  const { status, body } = await link("c");
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.error, /Survival.*another server/);
  assert.equal(toml(), before);
  assert.equal(exists("servers/c/server.properties"), false, "nothing is changed");

  write("servers.json", readJson("servers.json").filter(({ id }: any) => id !== "b"));
  assert.equal((await link("c")).status, 200, "a server that was deleted does not need its name any more");
  assert.match(toml(), /^survival = "emberhelm-server-c:25579"$/m);
});

test("without a wish, a server gets a free name, and keeps it", { skip }, async () => {
  settle({ b: { name: "Мир" }, c: { name: "Остров" } });
  for (const id of ["b", "c", "b", "c"]) assert.equal((await link(id, "")).status, 200);
  assert.deepEqual(tried(), ["server", "server-2"]);
  assert.match(toml(), /^server = "emberhelm-server-b:25578"$/m);
  assert.match(toml(), /^server-2 = "emberhelm-server-c:25579"$/m);
});

test("to Velocity, a name is the same in capitals", { skip }, async () => {
  const byHand = (address: string) => write("servers/p/velocity.toml", TOML.replace("lobby = ", `Survival = "${address}"\nlobby = `).replace('try = [\n', 'try = [\n    "Survival",\n'));
  byHand("127.0.0.1:25578");
  assert.equal((await link()).status, 200);
  assert.deepEqual(toml().match(/^survival =.*$/gim), ['Survival = "emberhelm-server-b:25578"'], "with the name twice, Velocity does not start");
  assert.deepEqual(tried(), ["Survival"]);

  byHand("10.0.0.5:25565");
  assert.equal((await link()).status, 400, "that is another server");
});

test("the secret stays in the file that the proxy reads it from", { skip }, async () => {
  write("servers/p/velocity.toml", TOML.replace('"forwarding.secret"', '"mine.secret"'));
  write("servers/p/mine.secret", "by hand\n");
  assert.equal((await link()).status, 200);
  assert.match(toml(), /^forwarding-secret-file = "mine\.secret"$/m);
  assert.equal(read("servers/p/mine.secret"), "by hand\n", "servers that were connected by hand know this one");
  assert.match(read("servers/b/config/paper-global.yml"), /secret: 'by hand'/);

  write("servers/p/velocity.toml", TOML.replace('"forwarding.secret"', '"/etc/velocity.secret"'));
  const { status, body } = await link("c", "creative");
  assert.equal(status, 400, JSON.stringify(body));
  assert.match(body.error, /\/etc\/velocity\.secret/);
});

test("settings that were written by hand are read as Velocity reads them", { skip }, async () => {
  write("servers/p/velocity.toml", TOML.replace("[servers]", "[ servers ]").replace("player-info", "  player-info").replace("127.0.0.1:30066", "10.0.0.5:25565")
    .replace('try = [\n    "lobby"\n]', 'try = [ # the lobby [the big one] first\n    "lobby", # [main]\n]'));
  assert.equal((await link()).status, 200);
  assert.deepEqual(toml().match(/^.*player-info-forwarding-mode.*$/gm)?.map((line) => line.trim()), ['player-info-forwarding-mode = "modern"']);
  assert.equal(toml().match(/^\[ ?servers ?\]/gm)?.length, 1);
  assert.deepEqual(tried(), ["lobby", "survival"]);
  assert.match(toml().split("[ servers ]")[1].split("[forced-hosts]")[0], /^\nsurvival = "emberhelm-server-b:25578"\n[^]*\ntry = \[\n {4}"lobby",\n {4}"survival"\n\]\n\n$/, "nothing of the old list is left over");
});

test("connecting that fails halfway leaves the server closed to strangers", { skip }, async () => {
  for (const [file, content] of [["config", "a file where the folder would be"], ["config/paper-global.yml", "proxies:\n  velocity: {enabled: false}\n"]]) {
    rmSync(".data/servers/b/config", { recursive: true, force: true });
    write(`servers/b/${file}`, content);
    const { status, body } = await link();
    assert.notEqual(status, 200, file);
    assert.match(body.error, /paper-global\.yml/, file);
    assert.match(read("servers/b/server.properties"), /^online-mode=true$/m, `${file}: anybody could join under any name`);
    assert.equal(toml(), TOML, file);
  }
  settle({ c: {} });
  mkdirSync(".data/servers/c/server.properties"); // stands for a file that the panel may not read
  assert.match((await link("c", "creative")).body.error, /server\.properties/);
  assert.equal(toml(), TOML);
});

test("a remark in the settings does not hide what they say", { skip }, async () => {
  write("servers/b/config/paper-global.yml", "proxies:\n  velocity: # for the network\n    enabled: false # not yet\n    online-mode: false\n    secret: ''\nother: 1\n");
  assert.equal((await link()).status, 200);
  assert.match(read("servers/b/config/paper-global.yml"), /enabled: true\n {4}online-mode: true\n {4}secret: 'a secret of the proxy'\nother: 1/);

  write("servers/b/config/paper-global.yml", "proxies:\n  velocity: # mine\n    enabled: true # yes\n    online-mode: true\n    secret: 'by # hand' # mine\n");
  assert.equal((await ask("PUT", "b/version", { version: "1.21.3", type: "PAPER" })).status, 200);
  assert.match(read("servers/b/config/paper-global.yml"), /secret: 'by # hand'/, "connected by hand");
});

test("what else stands in the settings stays as it is, and nothing is said twice", { skip }, async () => {
  for (const [before, after] of [
    ["proxies:\n  proxy-protocol: true\nlast: 1", /^proxies:\n {2}velocity:\n {4}enabled: true\n {4}online-mode: true\n {4}secret: 'a secret of the proxy'\n {2}proxy-protocol: true\nlast: 1\n?$/],
    ["last: 1", /^last: 1\nproxies:\n {2}velocity:\n {4}enabled: true\n/],
  ] as const) {
    write("servers/b/config/paper-global.yml", before);
    assert.equal((await link()).status, 200);
    assert.match(read("servers/b/config/paper-global.yml"), after);
  }
  write("servers/b/server.properties", "motd=Mine\n online-mode: true\nonline-mode=true\n"); // the last one counts
  assert.equal((await link()).status, 200);
  assert.doesNotMatch(read("servers/b/server.properties"), /online-mode.*true/);
});

test("two servers that are connected at the same moment both get there, or one is told to wait", { skip }, async () => {
  const answers = await Promise.all([link("b", "one"), link("c", "two")]);
  for (const [i, name] of ["one", "two"].entries()) {
    const settings = `servers/${"bc"[i]}/server.properties`, isOpen = exists(settings) && /^online-mode=false$/m.test(read(settings));
    assert.equal(isOpen, answers[i].status === 200, name);
    assert.equal(toml().includes(`${name} = "emberhelm`), answers[i].status === 200, name);
  }
  assert.ok(answers.some(({ status }) => status === 200));
});
