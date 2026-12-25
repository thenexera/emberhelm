// While a server is made, which can take minutes, the wizard says what the panel is doing.
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { bob, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
const { skip } = engine;
const panel = await startPanel();
const step = async (port: number) => (await panel.request("GET", `/api/servers/making?port=${port}`, { as: owner })).body;
const create = (port: number) => panel.request("POST", "/api/servers", { as: owner, body: { name: "app", ram: 1, port, type: "NODEJS", version: "22" } });

beforeEach(() => {
  engine.images = ["node:20-alpine"];
  engine.before = engine.pull = undefined;
  write("users.json", [owner, bob]);
  write("servers.json", []);
});

test("the steps follow the download of the image", { skip, timeout: 20_000 }, async () => {
  const seen: unknown[] = [];
  const look = async () => { await new Promise((resolve) => setTimeout(resolve, 60)); seen.push(await step(30300)); };
  engine.pull = async (_image, say) => {
    say({ status: "Pulling from library/node", id: "22-alpine" });
    for (const id of ["a", "b", "c", "d"]) say({ status: "Pulling fs layer", progressDetail: {}, id });
    await look();
    say({ status: "Already exists", progressDetail: {}, id: "a" });
    say({ status: "Downloading", progressDetail: { current: 30, total: 40 }, id: "b" });
    await look();
    say({ status: "Download complete", progressDetail: {}, id: "b" });
    say({ status: "Downloading", progressDetail: { current: 100, total: 1000 }, id: "c" }); // by far the biggest part
    await look();
    say({ status: "Download complete", progressDetail: {}, id: "d" });
    say({ status: "Downloading", progressDetail: { current: 800, total: 1000 }, id: "c" });
    await look();
    say({ status: "Download complete", progressDetail: {}, id: "c" });
    say({ status: "Extracting", progressDetail: { current: 1, units: "s" }, id: "b" });
    await look();
  };
  engine.before = async (call) => { if (call === "POST /containers/create") await look(); };

  assert.deepEqual(await step(30300), { step: null });
  assert.equal((await create(30300)).status, 200);
  assert.deepEqual(seen, [
    ...[0, 43, 50, 80].map((percent) => ({ step: "Downloading the Node.js image", percent })),
    { step: "Unpacking the Node.js image" }, { step: "Making the server" },
  ]);
  assert.deepEqual(await step(30300), { step: null }, "the server is made");
});

test("a server that cannot be made says why, and leaves nothing behind", { skip }, async () => {
  const { status, body } = await create(30301);
  assert.equal(status, 500);
  assert.match(body.error, /no image called node:22-alpine/);
  assert.deepEqual(readJson("servers.json"), []);
  assert.deepEqual(await step(30301), { step: null });
});

test("only somebody who may make servers can ask", async () => {
  assert.equal((await panel.request("GET", "/api/servers/making?port=30300", { as: bob })).status, 403);
});
