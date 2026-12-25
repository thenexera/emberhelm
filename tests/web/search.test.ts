import test from "node:test";
import assert from "node:assert/strict";
import { destinationsFor, matchesDestination, matchesServer, sectionsFor } from "../../src/web/lib/search.ts";

const paths = (role?: string) => destinationsFor(role).map((d) => d.path);
const ADMIN_PAGES = ["/servers/create", "/admin/servers", "/api-keys", "/admin/settings"];

test("everyone can jump to the pages the menu shows everyone", () => {
  for (const role of ["user", "admin", "owner", undefined]) {
    for (const path of ["/", "/servers", "/machine", "/account"]) assert.ok(paths(role).includes(path), `${role} is offered ${path}`);
  }
});

test("someone who is not an administrator is not offered administrator pages", () => {
  for (const path of ADMIN_PAGES) assert.ok(!paths("user").includes(path), `${path} is hidden`);
  for (const path of ADMIN_PAGES) assert.ok(!paths(undefined).includes(path), `${path} is hidden while the role is unknown`);
});

test("administrators and the owner are offered administrator pages", () => {
  for (const role of ["admin", "owner"]) {
    for (const path of ADMIN_PAGES) assert.ok(paths(role).includes(path), `${role} is offered ${path}`);
  }
});

test("a page is found by its name or by what it is for", () => {
  const settings = destinationsFor("owner").find((d) => d.path === "/admin/settings")!;
  assert.ok(matchesDestination(settings, "sett"));
  assert.ok(matchesDestination(settings, "  SETTINGS "));
  assert.ok(matchesDestination(settings, ""));
  assert.ok(!matchesDestination(settings, "backups of mars"));
});

test("a server is found by name, software, version, address or port", () => {
  const server = { id: "4d83d0c1", name: "Survival SMP", type: "PAPER", version: "1.21.10", port: 25565, ipAlias: "play.example.net" };
  for (const query of ["surv", "paper", "Paper 1.21", "1.21.10", "25565", "play.example", "4d83", ""]) {
    assert.ok(matchesServer(server, query), `found by "${query}"`);
  }
  assert.ok(!matchesServer(server, "fabric"));
});

const survival = { id: "a1", name: "Survival SMP", type: "PAPER" };
const lobby = { id: "b2", name: "Lobby proxy", type: "VELOCITY" };
const found = (query: string, servers = [survival], tunnels = false) =>
  sectionsFor(servers, query, tunnels).map((s) => `${s.title}, ${s.server.name}`);

test("a server's sections are found by everyday words", () => {
  const asked = {
    backup: "Backups", schedule: "Backups", difficulty: "Properties", restart: "Console", slow: "Settings", memory: "Settings", ram: "Settings",
    address: "Settings", ban: "Players", world: "Worlds", password: "SFTP", users: "Sub-users", upload: "Files", "resource pack": "Resource packs",
  };
  for (const [query, title] of Object.entries(asked)) assert.ok(found(query).includes(`${title}, Survival SMP`), `"${query}" finds ${title}`);
  assert.deepEqual(found("penguin"), []);
  assert.deepEqual(found("  "), [], "nothing typed offers no sections");
});

test("a section that is called what was typed comes before one that is only about it", () => {
  assert.equal(found("se")[0], "Settings, Survival SMP");
  assert.deepEqual(found("se", [survival, lobby]).slice(0, 2), ["Settings, Survival SMP", "Settings, Lobby proxy"]);
});

test("each server's section leads to that section", () => {
  assert.deepEqual(sectionsFor([survival, lobby], "backup", false).map((s) => s.path), ["/servers/a1/backup", "/servers/b2/backup"]);
  assert.deepEqual(sectionsFor([survival], "console", false).map((s) => s.path), ["/servers/a1"]);
});

test("the name of a server and a word together find the section of that server", () => {
  assert.deepEqual(found("survival backup", [survival, lobby]), ["Backups, Survival SMP"]);
  assert.deepEqual(found("survival", [survival, lobby]), [], "the name alone finds the server, not all of its sections");
});

test("a server is not offered a section it does not have", () => {
  const all = (type: string, tunnels = false) => {
    const words = "console files players worlds properties plugins mods modpacks shaders resource backups sftp sub-users tunnel settings".split(" ");
    return [...new Set(words.flatMap((word) => sectionsFor([{ id: "x", name: "X", type }], word, tunnels).map((s) => s.title)))];
  };
  for (const title of ["Players", "Worlds", "Properties", "Mods", "Shaders"]) assert.ok(!all("VELOCITY").includes(title), `a proxy has no ${title}`);
  assert.ok(all("VELOCITY").includes("Plugins"));
  assert.ok(!all("PAPER").includes("Mods") && all("FABRIC").includes("Mods") && !all("FABRIC").includes("Plugins"));
  assert.ok(!all("NODEJS").includes("Worlds") && all("NODEJS").includes("Files"));
  assert.ok(!all("PAPER").includes("Tunnel") && all("PAPER", true).includes("Tunnel"));
});

test("administrators find the sections of the panel's settings, by everyday words, once something is typed", () => {
  const settings = (query: string, role = "owner") => destinationsFor(role).filter((d) => matchesDestination(d, query)).map((d) => d.path);
  const asked = { users: "users", password: "users", logo: "branding", colour: "appearance", color: "appearance", discord: "alerts", update: "system", docker: "runtime", history: "audit" };
  for (const [query, section] of Object.entries(asked)) assert.ok(settings(query).includes(`/admin/settings?section=${section}`), `"${query}" finds ${section}`);
  assert.ok(!settings("").some((path) => path.includes("section=")));
  assert.deepEqual(settings("discord", "user"), []);
});

test("a word is looked for where words begin", () => {
  const keys = destinationsFor("owner").find((d) => d.path === "/api-keys")!;
  assert.ok(!matchesDestination(keys, "ram"), "programs is not about memory");
  assert.ok(matchesDestination(keys, "keys program"));
});
