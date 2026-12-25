import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { SANDBOX, bob, posixShell, readJson, startPanel, write } from "../helpers/panel.ts";
import { startEngine } from "../helpers/engine.ts";

const engine = await startEngine();
engine.images = []; // each one is downloaded
engine.pull = () => {};
const shell = posixShell("sh");
const skip = !shell ? "needs a POSIX shell" : engine.skip;
if (shell && process.platform === "win32") process.env.comspec = shell; // what exec() uses on Linux
process.env.PATH = SANDBOX; // hide any real docker command line tool

const panel = await startPanel();
write("users.json", [bob]);

const dockerServer = (extra: object = {}) => ({
  id: "d1", name: "d1", owner: bob.id, type: "NODEJS", version: "20", ram: 1, port: 25565,
  runtimeType: "docker", containerId: null, status: "offline", ...extra,
});
const injected = path.join(SANDBOX, "INJECTED");
const command = "$(echo x>INJECTED)";

for (const [field, body] of Object.entries({
  dockerImage: { version: "20", dockerImage: `${command}:::` },
  version: { version: command },
  javaVersion: { version: "1.21.4", type: "PAPER", javaVersion: command },
})) {
  test(`a command in ${field} is refused`, { skip }, async () => {
    fs.rmSync(injected, { force: true });
    write("servers.json", [dockerServer()]);

    const res = await panel.request("PUT", "/api/servers/d1/version", { as: bob, body });

    assert.equal(fs.existsSync(injected), false, `${field} was executed by a shell`);
    assert.equal(res.status, 400);
    assert.deepEqual(readJson("servers.json"), [dockerServer()], "a refused change must not be saved");
  });
}

test("a command already stored as the image, for example by a restored backup, is not run", { skip }, async () => {
  fs.rmSync(injected, { force: true });
  write("servers.json", [dockerServer({ dockerImage: `${command}:::` })]);

  const res = await panel.request("PUT", "/api/servers/d1/version", { as: bob, body: { version: "20", startupCommand: "node ." } });

  assert.equal(fs.existsSync(injected), false, "the stored image name was executed by a shell");
  assert.notEqual(res.status, 200);
});

for (const image of ["ghcr.io/parkervcp/yolks:java_21", "localhost:5000/team/app", "itzg/minecraft-server:java21-alpine"]) {
  test(`a normal image name still reaches Docker: ${image}`, { skip }, async () => {
    engine.images = [];
    write("servers.json", [dockerServer()]);

    const res = await panel.request("PUT", "/api/servers/d1/version", { as: bob, body: { version: "20", dockerImage: image } });

    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(readJson("servers.json")[0].dockerImage, image);
    assert.deepEqual(engine.images, [/:[^/]+$/.test(image) ? image : `${image}:latest`], "this one was downloaded, and nothing else");
  });
}

test("clearing the custom image is still allowed", { skip }, async () => {
  write("servers.json", [dockerServer({ dockerImage: "node:20" })]);
  const res = await panel.request("PUT", "/api/servers/d1/version", { as: bob, body: { version: "20", dockerImage: "" } });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(readJson("servers.json")[0].dockerImage, "");
});
