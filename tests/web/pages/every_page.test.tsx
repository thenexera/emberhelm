/** Every page, on the panel's real routes, for the owner and for people with few rights, with records as old versions left them. */
import test from "node:test";
import assert from "node:assert/strict";
import { alice, bob, localServer, owner, startPanel, write } from "../../helpers/panel.ts";
import { answers, draw, errors, nodes, openAt, page, quiet, text } from "../../helpers/page.ts";

const panel = await startPanel();
const failed: string[] = [];
await answers(async ({ method, url, data, config }) => {
  const address = new URL(url, "http://panel.test");
  for (const [name, value] of Object.entries(config.params ?? {})) if (value !== undefined) address.searchParams.set(name, String(value));
  if (address.origin !== "http://panel.test") return undefined; // the add-on catalog: a test has no internet
  const { status, body, raw } = await panel.request(method, address.pathname + address.search, { body: data, headers: { authorization: String(config.headers.get("Authorization") ?? "") } });
  if (status >= 500 && !address.pathname.includes("/addons/")) failed.push(`${status} ${method} ${address.pathname}`);
  return { status, data: body ?? raw.toString("utf8") };
});

const server = (id: string, extra: object) => localServer(id, { cpu: 100, disk: 10, ram: 2, createdAt: "2026-12-01T10:00:00.000Z", ...extra });
const asOldAsItGets = { id: "older", name: "x".repeat(200), owner: "somebody-deleted", type: "paper", version: "", ram: "2", port: "25591", status: null, subUsers: null, containerId: null };
write("users.json", [owner, bob, alice]);
write("settings.json", { defaultRuntime: "local", enableTutorial: false, enablePlayit: true });
write("servers.json", [
  server("paper", { type: "PAPER", version: "1.21.4", name: "Survival", subUsers: [{ userId: alice.id, permissions: ["files"] }] }),
  server("fabric", { type: "FABRIC", version: "1.21.4", port: 25566, subUsers: [{ userId: alice.id, permissions: ["restart"] }] }),
  server("proxy", { type: "VELOCITY", version: "3.4.0", port: 25577, subUsers: [{ userId: alice.id, permissions: ["settings", "mods"] }] }),
  server("app", { type: "NODEJS", version: "20", port: 3000, subUsers: [{ userId: alice.id, permissions: [] }] }),
  server("held", { type: "PAPER", version: "1.21.4", port: 25595, suspended: true, suspendedUntil: null, suspendDuration: "permanent" }),
  { id: "old", name: "Old record", owner: bob.id, port: 25590, subUsers: [{ userId: alice.id }] },
  asOldAsItGets,
]);
write("schedules.json", [{ id: "sch-1", serverId: "paper", name: "World backup", type: "backup", intervalMinutes: 360, retentionCount: 5, enabled: true, lastRunAt: null, nextRunAt: new Date(Date.now() + 3600e3).toISOString(), lastStatus: "idle", lastError: null }]);
write("servers/paper/server.properties", "motd=Hello\nlevel-name=world\nmax-players=20\n");
write("servers/paper/world/level.dat", "x");
write("servers/paper/plugins/One.jar", "x");
write("servers/paper/logs/latest.log", "[10:00:00] [Server thread/INFO]: Done (3.1s)! For help, type \"help\"\n");
write("servers/paper/ops.json", "[]");
write("servers/paper/whitelist.json", "not json");
write("servers/fabric/mods/one.jar", "x");
write("servers/app/index.js", "");
write("servers/old/server.properties", "motd=Old\n");
write("backups/paper/backup-2026-12-20T10-00-00-000Z.zip", "x");

const { default: App } = await page("App.tsx");
// Fetched before, as the browser has them after the first visit.
for (const name of ["Dashboard", "Machine", "ServerList", "CreateServer", "ServerView", "AccountPage", "PanelSettings", "ApiKeysPage", "AdminServers"]) await page(`pages/${name}.tsx`);
const { resetFeedback } = await page("components/ui/feedback.ts");

const PAGES = ["/", "/servers", "/servers/create", "/machine", "/account", "/api-keys", "/admin/servers"];
const SETTINGS = ["branding", "appearance", "features", "auth", "users", "quotas", "runtime", "playit", "alerts", "audit", "system"].map((s) => `/admin/settings?section=${s}`);
const SECTIONS = ["", "/files", "/players", "/world", "/properties", "/plugins", "/mods", "/modpacks", "/shaders", "/resourcepacks", "/backup", "/sftp", "/subusers", "/playit", "/settings", "/nothing"];
const everySectionOf = (...ids: string[]) => ids.flatMap((id) => SECTIONS.map((section) => `/servers/${id}${section}`));

for (const [person, routes] of [
  [owner, [...PAGES, ...SETTINGS, ...everySectionOf("paper", "old", "older"), "/servers/held", "/servers/app/settings"]],
  [bob, [...PAGES, "/admin/settings", ...everySectionOf("fabric", "proxy")]],
  [alice, [...PAGES, "/admin/settings", ...everySectionOf("app", "old"), "/servers/paper/files", "/servers/fabric/settings", "/servers/proxy/plugins"]],
] as const) {
  test(`${person.username} (${person.role}) can open every page`, async () => {
    localStorage.setItem("emberhelm_token", panel.tokenOf(person));
    const broken: string[] = [];
    for (const route of routes) {
      failed.length = 0;
      resetFeedback();
      openAt(route);
      const drawn = await draw(<App />);
      for (const end = Date.now() + 2500; Date.now() < end;) if ((await quiet(30, 1500)) && !nodes(".spinner").length) break;
      const trouble = [...errors.map((e: any) => String(e?.stack ?? e).split("\n").slice(0, 2).join(" ")), ...failed, ...(/This page did not load/.test(text()) ? ["the page did not load"] : []),
        ...nodes("button[aria-haspopup=listbox]").filter((n) => !n.getAttribute("aria-label")).map((n) => `a screen reader does not say what is chosen in "${n.textContent}"`)];
      if (trouble.length) broken.push(`${route}: ${trouble.join("; ")}`);
      await drawn.leave();
    }
    assert.deepEqual(broken, []);
  });
}
