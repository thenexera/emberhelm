/** A page offers only what its reader may do and what the server is for, and asks the panel for nothing that is refused. */
import test from "node:test";
import assert from "node:assert/strict";
import { alice, bob, localServer, owner, startPanel, write } from "../../helpers/panel.ts";
import { answers, button, draw, errors, nameOf, nodes, openAt, page, text, until } from "../../helpers/page.ts";

const panel = await startPanel();
const refused: string[] = [];
await answers(async ({ method, url, data, config }) => {
  const address = new URL(url, "http://panel.test");
  for (const [name, value] of Object.entries(config.params ?? {})) if (value !== undefined) address.searchParams.set(name, String(value));
  if (address.origin !== "http://panel.test") return undefined;
  const { status, body, raw } = await panel.request(method, address.pathname + address.search, { body: data, headers: { authorization: String(config.headers.get("Authorization")) } });
  if (status === 403) refused.push(`${method} ${address.pathname}`);
  return { status, data: body ?? raw.toString("utf8") };
});
const ann = { ...alice, id: "user-ann", username: "ann", role: "admin", quota: { maxServers: 1, maxRamGb: 0, maxDiskGb: 0 } };
write("users.json", [owner, ann, bob]);
write("settings.json", { defaultRuntime: "local", enableTutorial: false });
write("servers.json", [localServer("game", { type: "PAPER", version: "1.21.4" }), localServer("app", { type: "NODEJS", version: "20", port: 3000 }),
  localServer("boxed", { type: "PAPER", version: "1.21.4", port: 25570, runtimeType: "docker" }), localServer("older", { type: "forge", version: "1.21.4", port: 25571 })]);
write("servers/game/server.properties", "motd=Hello\n");
write("servers/app/index.js", "");

const { default: App } = await page("App.tsx");
for (const name of ["Dashboard", "ServerView", "PanelSettings", "AdminServers", "CreateServer"]) await page(`pages/${name}.tsx`);
const open = async (person: any, route: string) => {
  localStorage.setItem("emberhelm_token", panel.tokenOf(person));
  refused.length = 0;
  openAt(route);
  return draw(<App />);
};

test("an administrator is not offered to change their own limits, the owner of the panel is", async () => {
  const limits = () => nodes("button").map(nameOf).filter((name) => /^Change limits/.test(name));
  for (const [person, offered] of [[ann, ["Change limits for bob"]], [owner, ["Change limits for ann", "Change limits for bob"]]] as const) {
    const drawn = await open(person, "/admin/settings?section=users");
    await until("the people are listed", () => limits().length);
    assert.deepEqual(limits().sort(), offered, person.username);
    await drawn.leave();
  }
});

test("the list of all servers says whom it is for, instead of asking and being refused", async () => {
  const drawn = await open(bob, "/admin/servers");
  await until("it says so", () => /Only administrators can see all servers/.test(text()));
  assert.ok(button("Open Servers"));
  assert.deepEqual(refused, []);
  await drawn.leave();
});

test("the page that makes servers says whom it is for, before somebody fills it in for nothing", async () => {
  const drawn = await open(bob, "/servers/create");
  await until("it says so", () => /Only administrators can create servers/.test(text()));
  assert.ok(button("Open Servers"));
  assert.ok(!button("Continue"));
  assert.deepEqual(refused, []);
  await drawn.leave();
  const wizard = await open(ann, "/servers/create");
  await until("an administrator can begin", () => button("Continue"));
  await wizard.leave();
});

test("a server without a container is not offered the software that only a container can install", async () => {
  const offered = () => nodes("#software-type option").map(nameOf).filter((name) => /^(Fabric|Quilt|NeoForge|Forge)$/.test(name));
  for (const [id, software] of [["boxed", ["Fabric", "Quilt", "NeoForge", "Forge"]], ["game", ["Fabric"]], ["older", ["Fabric", "Forge"]]] as const) {
    const drawn = await open(owner, `/servers/${id}/settings`);
    await until("the software", () => offered().length);
    assert.deepEqual(offered(), software, id);
    assert.equal(/only run in a Docker container/.test(text()), id !== "boxed", id);
    await drawn.leave();
  }
});

test("an app has no properties of a game", async () => {
  for (const [id, has] of [["game", true], ["app", false]] as const) {
    const drawn = await open(bob, `/servers/${id}`);
    await until("its sections", () => button("Files"));
    assert.equal(Boolean(button("Properties")), has, id);
    await drawn.leave();
  }
});

test("nothing was thrown while doing so", () => assert.deepEqual(errors.map(String), []));
