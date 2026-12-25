import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { Server } from "socket.io";
import { io as connect } from "socket.io-client";
import { alice, bob, loadPanelModule, localServer, onClose, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

write("users.json", [owner, bob, alice].map((u) => ({ ...u, password: "$2b$10$not-a-real-hash" })));
write("servers.json", [localServer("one", { runtimeType: "docker", containerId: "container-one" })]);
const engine = await startEngine();
engine.containers.set("container-one", { id: "container-one", made: { name: "emberhelm-server-one" }, running: true, log: "[12:00:01] first line\n[12:00:02] second line\n" });

const panel = await startPanel();
const { serveConsoles } = await loadPanelModule("src/server/game/consoleFeed.ts");
const { panelEvents } = await loadPanelModule("src/server/panel/events.ts");

const web = http.createServer();
const io = new Server(web);
serveConsoles(io);
await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
onClose(() => io.close());

/** Opens a server's page as someone, and records everything the panel sends them. */
async function open(user: object) {
  const received: [string, string?][] = [];
  const socket = connect(`http://127.0.0.1:${(web.address() as any).port}`, { auth: { token: panel.tokenOf(user) }, transports: ["websocket"], reconnection: false });
  onClose(() => socket.disconnect());
  socket.onAny((event, text) => received.push([event, text]));
  socket.on("disconnect", () => received.push(["disconnect"]));
  const first = new Promise((resolve) => socket.onAny(resolve));
  socket.on("connect", () => socket.emit("joinServer", "one"));
  await first;
  await new Promise((resolve) => setTimeout(resolve, 150)); // anything sent right after the first message
  return received;
}

test("opening a console sends what was written before, once, marked as history", async () => {
  const { status, body } = await panel.request("GET", "/api/servers/one/logs", { as: bob });
  assert.equal(status, 200);
  assert.match(body.logs, /first line\n.*second line\n$/);
  assert.deepEqual(await open(bob), [["log_history", body.logs]]);
});

test("what the server writes afterwards arrives as new output", async () => {
  const received = await open(bob);
  received.length = 0;
  panelEvents.emit("log", "one", "[12:00:03] third line\n");
  await new Promise((resolve) => setTimeout(resolve, 100));
  assert.deepEqual(received, [["log", "[12:00:03] third line\n"]]);
});

test("someone without access to the server is told so and sees none of its log", async () => {
  const received = await open(alice);
  assert.equal(received.length, 1);
  assert.match(received[0][1]!, /do not have permission/);
});

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

test("an open console closes when its reader may no longer read it", async () => {
  await panel.request("POST", "/api/servers/one/subusers", { as: bob, body: { userId: alice.id, permissions: ["start"] } });
  const [hers, his] = [await open(alice), await open(bob)];
  assert.equal(hers[0][0], "log_history");
  await panel.request("DELETE", `/api/servers/one/subusers/${alice.id}`, { as: bob });
  await wait(200);
  hers.length = his.length = 0;
  panelEvents.emit("log", "one", "[12:00:04] a secret\n");
  await wait(100);
  assert.deepEqual(hers, [], "the console went on for somebody who was removed");
  assert.deepEqual(his, [["log", "[12:00:04] a secret\n"]]);
});

test("a live connection ends with the password, and an old token opens no new one", async () => {
  const received = await open(bob);
  received.length = 0;
  await panel.request("PUT", `/api/system/users/${bob.id}/password`, { as: owner, body: { newPassword: "something new" } });
  for (let i = 0; i < 50 && !received.length; i++) await wait(50);
  assert.deepEqual(received, [["disconnect"]]);
  await assert.rejects(new Promise((resolve, reject) => {
    const socket = connect(`http://127.0.0.1:${(web.address() as any).port}`, { auth: { token: panel.tokenOf(bob) }, transports: ["websocket"], reconnection: false });
    onClose(() => socket.disconnect());
    socket.on("connect", () => resolve("connected"));
    socket.on("connect_error", reject);
  }), /Authentication error/);
  assert.equal(readJson("users.json")[1].passwordVersion, 1);
});
