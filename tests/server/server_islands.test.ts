import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { ISLANDS, islandKind, pickIsland, skyOf, withIslands } from "../../src/shared/islands.ts";
import { bob, loadPanelModule, localServer, owner, readJson, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel(); // before the first test: the runner stops as soon as every test it knows of is done
const everyIsland = Object.values(ISLANDS).flat();
const make = (count: number, type = "PAPER", from = 0) =>
  Array.from({ length: count }, (_, i) => ({
    id: `c87ccc00-e218-40be-aab2-${String(from + i).padStart(12, "0")}`, type,
    createdAt: new Date(Date.UTC(2026, 0, 1, 0, from + i)).toISOString(),
  }));
const picked = (servers: { island: string }[]) => servers.map((s) => s.island);

test("each software belongs to one family of islands", () => {
  const kinds = (types: (string | undefined)[]) => types.map((t) => islandKind(t));
  assert.deepEqual(kinds(["PAPER", "purpur", "Folia", "SPIGOT", "BUKKIT", "VANILLA", undefined, "something new"]), Array(8).fill("game"));
  assert.deepEqual(kinds(["FABRIC", "forge", "NEOFORGE", "Quilt"]), Array(4).fill("modded"));
  assert.deepEqual(kinds(["VELOCITY", "bungeecord", "WATERFALL"]), Array(3).fill("proxy"));
  assert.deepEqual(kinds(["NODEJS", "node", "PYTHON", "python3"]), Array(4).fill("app"));
});

test("no island is listed twice", () => {
  assert.equal(new Set(everyIsland).size, everyIsland.length);
});

test("a server gets an island that suits its software", () => {
  for (const [type, kind] of [["PAPER", "game"], ["FABRIC", "modded"], ["VELOCITY", "proxy"], ["PYTHON", "app"]] as const) {
    const [server] = withIslands(make(1, type));
    assert.ok(ISLANDS[kind].includes(server.island), `${type} got ${server.island}`);
  }
});

test("servers created at different times do not all start from the same island", () => {
  const first = new Set(make(200).map((server) => pickIsland(server, [])));
  assert.equal(first.size, ISLANDS.game.length, "every game island is somebody's first choice");
});

test("a server keeps one stretch of the sky, and servers are spread along all of it", () => {
  const skies = make(200).map((server) => skyOf(server.id));
  assert.deepEqual(make(200).map((server) => skyOf(server.id)), skies, "the same server always looks out on the same sky");
  assert.ok(skies.every((at) => Number.isInteger(at) && at >= 0 && at <= 100), "a place along the picture, in percent");
  for (let from = 0; from < 100; from += 20) assert.ok(skies.some((at) => at >= from && at < from + 20), `nobody looks out between ${from} and ${from + 20}`);
});

test("no two servers share an island while there is a free one", () => {
  const servers = withIslands([...make(ISLANDS.proxy.length + 3, "VELOCITY"), ...make(ISLANDS.game.length, "PAPER", 500)]);
  assert.equal(new Set(picked(servers)).size, servers.length);
});

test("once every island is taken they are shared out evenly", () => {
  const counts = new Map<string, number>();
  for (const name of picked(withIslands(make(everyIsland.length * 2 + 5)))) counts.set(name, (counts.get(name) ?? 0) + 1);
  assert.equal(counts.size, everyIsland.length);
  assert.ok(Math.max(...counts.values()) <= 3 && Math.min(...counts.values()) >= 2, "nobody waits for a third while another has one");
});

test("adding servers never changes the island of an older one, whatever order they are listed in", () => {
  const many = make(12);
  const before = withIslands(many.slice(0, 5));
  const after = withIslands([...many].reverse());
  for (const server of before) assert.equal(after.find((s) => s.id === server.id)!.island, server.island);
});

test("a saved island stays when other servers are deleted", () => {
  const saved = withIslands(make(10));
  assert.deepEqual(withIslands(saved.slice(4)), saved.slice(4));
});

test("a saved name that no longer exists is replaced", () => {
  const [server] = withIslands([{ ...make(1)[0], island: "../../etc/passwd" }]);
  assert.ok(everyIsland.includes(server.island));
});

/* ── Through the panel ─────────────────────────────────────────────────── */

beforeEach(() => {
  write("users.json", [owner, bob]);
  write("servers.json", []);
  write("settings.json", { defaultRuntime: "local" });
});

test("a new server's island is saved with it, and the next server gets another", async () => {
  const create = async (port: number) => (await panel.request("POST", "/api/servers", { as: owner, body: { name: `s${port}`, ram: 1, port, type: "NODEJS", version: "20" } })).body;
  const [one, two] = [await create(30201), await create(30202)];
  assert.ok(ISLANDS.app.includes(one.island), `got ${one.island}`);
  assert.notEqual(two.island, one.island);
  assert.deepEqual(readJson("servers.json").map((s: any) => s.island), [one.island, two.island]);
});

test("somebody who sees only some servers sees the same islands as the owner", async () => {
  const mine = localServer("bobs"), others = Array.from({ length: 5 }, (_, i) => localServer(`other-${i}`, { owner: owner.id, port: 30300 + i }));
  write("servers.json", [...others, mine]);
  const all = (await panel.request("GET", "/api/servers", { as: owner })).body;
  const some = (await panel.request("GET", "/api/servers", { as: bob })).body;
  assert.deepEqual(some.map((s: any) => s.id), ["bobs"]);
  assert.ok(some[0].island);
  assert.equal(some[0].island, all.find((s: any) => s.id === "bobs").island);
  const page = (await panel.request("GET", "/api/servers/bobs", { as: bob })).body;
  assert.equal(page.island, some[0].island, "the server's own page shows the same one as the list");
});

test("servers made before islands existed are given one for good when the panel starts", async () => {
  write("servers.json", [localServer("old-a"), localServer("old-b", { port: 30301 })]);
  const shown = (await panel.request("GET", "/api/servers", { as: owner })).body.map((s: any) => s.island);
  const { saveMissingIslands } = await loadPanelModule("src/server/game/islands.ts");
  await saveMissingIslands();
  const saved = readJson("servers.json");
  assert.deepEqual(saved.map((s: any) => s.island), shown, "what people already saw is what is kept");
  assert.equal(saved[0].name, "old-a", "nothing else about a server changes");
});

test("a server that changes to another family of software moves to an island that suits it", async () => {
  write("servers.json", [localServer("bot", { type: "VANILLA", version: "1.21.4", island: "castle" }), localServer("busy", { port: 30302, island: ISLANDS.app[0] })]);
  write("servers/bot/index.js", "");
  const change = (type: string, version: string) => panel.request("PUT", "/api/servers/bot/version", { as: owner, body: { type, version } });
  const { status, body } = await change("NODEJS", "20");
  assert.equal(status, 200, JSON.stringify(body));
  const moved = readJson("servers.json")[0].island;
  assert.ok(ISLANDS.app.includes(moved) && moved !== ISLANDS.app[0], `moved to ${moved}`);
  assert.equal((await change("PYTHON", "3.12")).status, 200);
  assert.equal(readJson("servers.json")[0].island, moved, "another app of the same family stays where it is");
});
