// ENABLE_DOCKER=false is for a panel that runs its servers directly on the machine. One that has a container already goes on in it.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { bob, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const { containers, skip } = await startEngine();
process.env.ENABLE_DOCKER = "false";
const panel = await startPanel();
const ask = (method: string, route: string, body?: object) => panel.request(method, `/api/servers/s/${route}`, { as: owner, body });

beforeEach(() => {
  containers.set("real", { id: "real", running: false, made: { name: "emberhelm-server-s", Image: "sha256:node:20-alpine", Env: [] } });
  write("users.json", [owner, bob]);
  write("servers.json", [{ id: "s", name: "s", owner: bob.id, type: "NODEJS", version: "20", ram: 1, cpu: 100, disk: 5, port: 25565, runtimeType: "docker", containerId: "real", status: "offline" }]);
});

test("a server with a real container goes on in it", { skip }, async () => {
  const { status, body } = await ask("POST", "start");
  assert.equal(status, 200, JSON.stringify(body));
  assert.equal(readJson("servers.json")[0].containerId, "real");
  assert.equal(containers.get("real")!.running, true);
});

test("what needs a new container is refused, and says why", { skip }, async () => {
  for (const body of [{ version: "22" }, { version: "20", startupCommand: "node ." }]) {
    const answer = await ask("PUT", "version", body);
    assert.equal(answer.status, 500, JSON.stringify(body));
    assert.match(answer.body.error, /^Docker is switched off in this panel \(ENABLE_DOCKER=false\), so /);
    const [server] = readJson("servers.json");
    assert.deepEqual([server.containerId, server.version, containers.has("real")], ["real", "20", true]);
  }
});
