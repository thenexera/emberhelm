import test from "node:test";
import assert from "node:assert/strict";
import { alice, bob, localServer, owner, readJson, startPanel, write } from "../helpers/panel.ts";
import { hasServerAccess, mayOpenSection, ownsServer, scheduleNeeds } from "../../src/shared/serverRights.ts";

const panel = await startPanel();
write("users.json", [owner, bob, alice]);

/** What each section asks the panel for when it opens. */
const ASKS: Record<string, string[]> = {
  "": ["/logs"],
  files: ["/files?path=/"],
  players: ["/players"],
  world: ["/world/info", "/addons/installed?kind=datapack"],
  properties: ["/files?path=/server.properties"],
  plugins: ["/addons/installed?kind=plugin"],
  mods: ["/addons/installed?kind=mod"],
  shaders: ["/addons/installed?kind=shader"],
  resourcepacks: ["/addons/installed?kind=resourcepack", "/resourcepack/active"],
  sftp: ["/sftp"],
  subusers: ["/subusers"],
  playit: ["/playit"],
};
const RIGHTS = ["start", "stop", "restart", "plugins", "mods", "files", "backup", "properties", "settings"];

/** Bob's server, with these rights for Alice. */
function sharedWith(permissions: string[]) {
  const server = localServer("one", { type: "PAPER", version: "1.21.4", subUsers: [{ userId: alice.id, permissions }] });
  write("servers.json", [server]);
  write("servers/one/server.properties", "motd=hello");
  return server;
}
const refused = async (route: string) => (await panel.request("GET", `/api/servers/one${route}`, { as: alice })).status === 403;

test("a section opens for somebody exactly when the panel answers what it asks for", async () => {
  for (const right of [...RIGHTS, "nothing"]) {
    const server = sharedWith(right === "nothing" ? [] : [right]);
    for (const [section, routes] of Object.entries(ASKS)) {
      for (const route of routes) {
        assert.equal(mayOpenSection(server, alice, section), !(await refused(route)), `with "${right}": ${section || "console"} asks for ${route}`);
      }
    }
    const [backups, schedules] = [await refused("/backups"), await refused("/schedules")];
    assert.equal(mayOpenSection(server, alice, "backup"), !(backups && schedules), `with "${right}": backups and schedules`);
  }
});

test("the owner of a server and who runs the panel may open everything, a stranger nothing", () => {
  const server = localServer("one");
  for (const section of [...Object.keys(ASKS), "backup", "settings", "modpacks"]) {
    assert.equal(mayOpenSection(server, bob, section), true, section);
    assert.equal(mayOpenSection(server, owner, section), true, section);
    assert.equal(mayOpenSection(server, alice, section), false, section);
    assert.equal(mayOpenSection(server, null, section), false, section);
  }
  assert.equal(mayOpenSection(server, bob, "no-such-section"), false);
});

test("rights that come with another one", () => {
  const may = (right: string, given: string[]) => hasServerAccess(sharedWith(given), alice, right);
  assert.equal(may("kill", ["stop"]), true);
  assert.equal(may("kill", ["start"]), false);
  assert.equal(may("console", ["restart"]), true);
  assert.equal(may("console", ["files"]), false);
  assert.equal(may("sftp", ["files"]), true);
  assert.equal(may("start", ["stop"]), false);
  assert.equal(hasServerAccess(sharedWith([]), alice), true, "may look, and nothing more");
  assert.equal(ownsServer({}, {}), false, "nobody owns a server without an owner");
});

test("a schedule can be made, run and deleted by whoever may do what it does", async () => {
  for (const right of RIGHTS) {
    const server = sharedWith([right]);
    for (const type of ["backup", "restart", "command"]) {
      write("schedules.json", []);
      const allowed = hasServerAccess(server, alice, scheduleNeeds(type));
      const plan = { type, name: "Mine", intervalMinutes: 1440, command: "list" };
      const made = await panel.request("POST", "/api/servers/one/schedules", { as: alice, body: plan });
      assert.equal(made.status === 201, allowed, `with "${right}": make a ${type}`);

      const { body } = allowed ? made : await panel.request("POST", "/api/servers/one/schedules", { as: bob, body: plan });
      const route = `/api/servers/one/schedules/${body.schedule.id}`;
      assert.equal((await panel.request("PUT", route, { as: alice, body: { enabled: false } })).status === 200, allowed, `with "${right}": switch a ${type} off`);
      assert.equal((await panel.request("DELETE", route, { as: alice })).status === 200, allowed, `with "${right}": delete a ${type}`);
    }
  }
});

test("a schedule is not turned into something else by somebody who may not touch it", async () => {
  sharedWith(["restart"]);
  write("schedules.json", []);
  const { body } = await panel.request("POST", "/api/servers/one/schedules", { as: bob, body: { type: "backup", name: "Nightly", intervalMinutes: 1440 } });
  const { status } = await panel.request("PUT", `/api/servers/one/schedules/${body.schedule.id}`, { as: alice, body: { type: "restart" } });
  assert.equal(status, 403);
  assert.equal(readJson("schedules.json")[0].type, "backup");
});

test("people see their own rights on a server, and only who gives rights sees those of the others", async () => {
  const carol = { id: "user-carol", username: "carol", role: "user", passwordVersion: 0 };
  const ann = { id: "admin-ann", username: "ann", role: "admin", passwordVersion: 0 };
  write("users.json", [owner, bob, alice, carol, ann]);
  const hers = { userId: alice.id, permissions: ["files"] };
  const carols = { userId: carol.id, permissions: ["settings"] };
  const server = localServer("one", { subUsers: [hers, carols] });
  write("servers.json", [server]);
  const seen = async (as: object) => [
    (await panel.request("GET", "/api/servers", { as })).body[0].subUsers,
    (await panel.request("GET", "/api/servers/one", { as })).body.subUsers,
  ];
  assert.deepEqual(await seen(alice), [[hers], [hers]]);
  assert.deepEqual(await seen(carol), [[carols], [carols]]);
  for (const who of [bob, owner, ann]) assert.deepEqual(await seen(who), [[hers, carols], [hers, carols]], who.username);
  const changed = await panel.request("PUT", "/api/servers/one/auto-restart", { as: carol, body: { autoRestart: true } });
  assert.deepEqual([changed.status, changed.body.server.subUsers], [200, [carols]]);
  assert.deepEqual(readJson("servers.json")[0].subUsers, [hers, carols]);
  write("users.json", [owner, bob, alice]);
});

test("only who runs the panel lets a server run on the machine itself, without a container", async (t) => {
  process.env.PANEL_TYPE = "dev";
  t.after(() => delete process.env.PANEL_TYPE);
  const move = (as: object) => panel.request("PUT", "/api/servers/one/migrate-runtime", { as, body: { targetRuntime: "local" } });
  write("servers.json", [localServer("one", { runtimeType: "docker", containerId: null, subUsers: [{ userId: alice.id, permissions: ["settings"] }] })]);
  for (const who of [alice, bob]) {
    const { status, body } = await move(who);
    assert.equal(status, 403, who.username);
    assert.match(body.error, /Only the panel's owner or an administrator/);
  }
  assert.equal(readJson("servers.json")[0].runtimeType, "docker");
  assert.equal((await move(owner)).status, 200);
  assert.equal(readJson("servers.json")[0].runtimeType, "local");
});
