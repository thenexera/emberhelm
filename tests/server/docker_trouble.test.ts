// What the panel does when Docker does not let it in, or does not answer.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { SANDBOX, loadPanelModule, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { containers, skip } = engine;
const panel = await startPanel();
const { socketAccess, dockerTrouble } = await loadPanelModule("src/server/game/docker/engine.ts");

beforeEach(() => {
  engine.before = undefined;
  write("users.json", [owner]);
  write("servers.json", [{ id: "s", name: "s", owner: owner.id, type: "NODEJS", version: "20", ram: 1, cpu: 100, disk: 10, port: 30100, runtimeType: "docker", containerId: null, status: "offline" }]);
});
const ask = (method: string, route: string, body?: object) => panel.request(method, `/api/servers${route}`, { as: owner, body });

test("a panel that runs as root leaves the Docker socket as it is", () => {
  assert.equal(socketAccess(0, "/var/run/docker.sock"), null);
});

test("any other panel gets the socket for its own user, never for everybody", () => {
  assert.deepEqual(socketAccess(1001, "/var/run/docker.sock"), { command: ["sudo", "-n", "chown", "1001", "/var/run/docker.sock"], mode: 0o660 });
});

test("it is said what the owner has to do", () => {
  assert.match(dockerTrouble(new Error("connect EACCES /var/run/docker.sock")), /not allowed to use Docker.*usermod -aG docker \S+.*restart the panel/s);
  assert.match(dockerTrouble(new Error("connect ECONNREFUSED /var/run/docker.sock")), /Docker does not answer.*systemctl start docker/s);
});

test("a server is not said to run when Docker does not answer", { skip, timeout: 40000 }, async () => {
  assert.equal((await ask("POST", "/s/start")).status, 200);
  assert.equal((await ask("POST", "/s/stop")).status, 200);
  const { containerId } = readJson("servers.json")[0];

  write("no-socket", "nobody listens here");
  process.env.DOCKER_SOCKET_PATH = path.join(SANDBOX, ".data", "no-socket");
  const started = await ask("POST", "/s/start");
  const now = (await ask("GET", "/s")).body;
  const made = await ask("POST", "", { name: "new", ram: 1, port: 30200, type: "NODEJS", version: "20" });

  assert.equal(started.status, 500, JSON.stringify(started.body));
  assert.match(started.body.error, /Docker/);
  assert.equal(now.status, "offline");
  assert.equal(made.status, 500, JSON.stringify(made.body));
  assert.equal(readJson("servers.json").length, 1);
  assert.equal(readJson("servers.json")[0].containerId, containerId, "its container is still its own");
  assert.equal(containers.size, 1);
});
