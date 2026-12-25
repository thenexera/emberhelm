// A panel that was installed to run servers without Docker. The installer says so in the environment, not in the settings.
import test from "node:test";
import assert from "node:assert/strict";
import { loadPanelModule, owner, read, startPanel, write } from "../helpers/panel.ts";

Object.assign(process.env, { ENABLE_DOCKER: "false", DEFAULT_RUNTIME: "local", PANEL_TYPE: "main" });
const panel = await startPanel();
const ask = async (method: string, route: string, body?: object) => (await panel.request(method, `/api${route}`, { as: owner, body })).body;
/** What answers at the port of a server that has just been started. */
const answerAt = async (port: number) => {
  let answer: unknown;
  for (let i = 0; i < 100 && answer !== 200; i++) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    answer = await fetch(`http://127.0.0.1:${port}/`).then((res) => res.status, (err) => err.cause?.code);
  }
  return answer;
};

test("a new server really runs there, and is not only said to be online", { timeout: 20_000 }, async () => {
  write("users.json", [owner]);
  const { defaultRuntime } = await ask("GET", "/settings");
  const made = await ask("POST", "/servers", { name: "App", ram: 1, cpu: 100, disk: 10, port: 30177, type: "nodejs", version: "20", runtimeType: defaultRuntime });
  assert.deepEqual([defaultRuntime, made.runtimeType], ["local", "local"]);
  await ask("POST", `/servers/${made.id}/start`);
  const answer = await answerAt(30177);
  await ask("POST", `/servers/${made.id}/stop`);
  assert.equal(answer, 200);
});

test("a new proxy listens on its own port, and settings that somebody wrote stay", async () => {
  const { createLocalServer } = await loadPanelModule("src/server/game/local.ts");
  for (const [type, file] of [["VELOCITY", "velocity.toml"], ["WATERFALL", "config.yml"]]) {
    const id = type.toLowerCase();
    write(`servers/${id}/server.jar`, "PK");
    await createLocalServer({ id, type, version: "latest", port: 30180 });
    assert.match(read(`servers/${id}/${file}`), /0\.0\.0\.0:30180/, type);

    write(`servers/${id}/${file}`, "# ours\nmotd = 1\n");
    await createLocalServer({ id, type, version: "latest", port: 30180 });
    assert.equal(read(`servers/${id}/${file}`), "# ours\nmotd = 1\n");
  }
});

test("Docker cannot be chosen for new servers while it is switched off", async () => {
  process.env.PANEL_TYPE = "dev";
  const choose = async (defaultRuntime: string) => (await panel.request("PUT", "/api/system/settings", { as: owner, body: { defaultRuntime } })).status;
  assert.deepEqual([await choose("docker"), await choose("local"), await choose("moon")], [400, 200, 400]);
  process.env.PANEL_TYPE = "main";
});
