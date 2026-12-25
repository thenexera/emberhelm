// Two things happening to the servers at the same moment: neither may undo the other.
import test, { afterEach, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { exists, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { containers, skip } = engine;
const panel = await startPanel();

beforeEach(() => {
  engine.before = undefined;
  containers.clear();
  write("users.json", [owner]);
  write("servers.json", [server("a"), server("b")]);
});

const server = (id: string) => ({ id, name: id, owner: owner.id, type: "NODEJS", version: "20", ram: 1, cpu: 100, disk: 10, port: id === "a" ? 30101 : 30102, runtimeType: "docker", containerId: null, status: "offline" });
const ask = (method: string, route: string, body?: object) => panel.request(method, `/api/servers${route}`, { as: owner, body });
const create = (port = 30200) => ask("POST", "", { name: `on ${port}`, ram: 1, port, type: "NODEJS", version: "20" });
const saved = (id: string) => readJson("servers.json").find((s: any) => s.id === id);
const running = () => [...containers.values()].filter((c) => c.running).length;

let letAllGo = () => {};
afterEach(() => letAllGo());

/** Makes a call to Docker wait until the test lets go of it. */
function hold(which: RegExp) {
  let reached!: () => void;
  let letGo!: () => void;
  const waiting = new Promise<void>((resolve) => (reached = resolve));
  const going = new Promise<void>((resolve) => (letAllGo = letGo = resolve));
  engine.before = async (call) => {
    if (!which.test(call)) return;
    reached();
    await going;
  };
  return { waiting, letGo };
}

test("what is saved while another server is being created stays saved", { skip }, async () => {
  const docker = hold(/POST \/containers\/create/);
  const creating = create();
  await docker.waiting;
  assert.equal((await ask("PUT", "/a/ipalias", { ipAlias: "play.example.org" })).status, 200);
  docker.letGo();
  const { status, body } = await creating;
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(saved("a").ipAlias, "play.example.org");
  assert.equal(saved(body.id).status, "offline");
  assert.ok(containers.has(saved(body.id).containerId));
});

test("a second server can be created while the first is still being made", { skip }, async () => {
  const docker = hold(/POST \/containers\/create/);
  const first = create(30200);
  await docker.waiting;
  engine.before = undefined;
  const second = await create(30201);
  docker.letGo();
  assert.equal(second.status, 200, JSON.stringify(second.body));
  assert.equal((await first).status, 200);
  assert.equal(readJson("servers.json").length, 4);
});

test("a server can not be started before it is made", { skip }, async () => {
  const docker = hold(/POST \/containers\/create/);
  const creating = create();
  await docker.waiting;
  engine.before = undefined;
  const { id } = readJson("servers.json")[2];
  assert.equal((await ask("POST", `/${id}/start`)).status, 409);
  docker.letGo();
  assert.equal((await creating).status, 200);
  assert.equal((await ask("POST", `/${id}/start`)).status, 200);
});

test("a server deleted while it is being made does not come back", { skip }, async () => {
  const docker = hold(/POST \/containers\/create/);
  const creating = create();
  await docker.waiting;
  const { id } = readJson("servers.json")[2];
  assert.equal((await ask("DELETE", `/${id}`)).status, 200);
  docker.letGo();
  assert.notEqual((await creating).status, 200);
  assert.equal(saved(id), undefined);
  assert.equal(containers.size, 0);
  assert.equal(exists(`servers/${id}`), false);
});

test("a server that could not be made leaves nothing behind, not even its port", { skip }, async () => {
  engine.before = (call) => (call === "POST /containers/create" ? 500 : undefined);
  assert.equal((await create()).status, 500);
  assert.deepEqual(readJson("servers.json").map((s: any) => s.id), ["a", "b"]);
  engine.before = undefined;
  assert.equal((await create()).status, 200);
});

test("two servers deleted at once are both gone", { skip }, async () => {
  await Promise.all([ask("DELETE", "/a"), ask("DELETE", "/b")]);
  assert.deepEqual(readJson("servers.json"), []);
});

test("a server is not deleted while it is being started", { skip }, async () => {
  const docker = hold(/POST .*\/start/);
  const starting = ask("POST", "/a/start");
  await docker.waiting;
  assert.equal((await ask("DELETE", "/a")).status, 409);
  docker.letGo();
  assert.equal((await starting).status, 200);
  assert.equal((await ask("DELETE", "/a")).status, 200);
  assert.equal(containers.size, 0, "its container is still there, and nobody knows it");
});

test("starting one server does not undo a change to another", { skip }, async () => {
  const docker = hold(/POST .*\/start/);
  const starting = ask("POST", "/a/start");
  await docker.waiting;
  await ask("PUT", "/b/ipalias", { ipAlias: "play.example.org" });
  docker.letGo();
  assert.equal((await starting).status, 200);
  assert.equal(saved("b").ipAlias, "play.example.org");
  assert.equal(saved("a").status, "online");
});

test("force stop gets through while an ordinary stop is still waiting", { skip }, async () => {
  await ask("POST", "/a/start");
  assert.equal(running(), 1);
  const docker = hold(/POST .*\/stop/);
  const stopping = ask("POST", "/a/stop");
  await docker.waiting;
  assert.equal((await ask("POST", "/a/start")).status, 409, "nothing else gets through");
  const { status, body } = await ask("POST", "/a/kill");
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(running(), 0);
  docker.letGo();
  assert.equal((await stopping).status, 200);
  assert.equal(saved("a").status, "offline");
});
