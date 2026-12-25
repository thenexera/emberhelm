/** What somebody has typed, or what is still going on, is not lost because a page changes. */
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { answers, asked, button, draw, errors, key, nameOf, nodes, openAt, page, press, quiet, reloads, text, type, until, wait } from "../../helpers/page.ts";

const part = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
const boss = { id: "owner-1", username: "boss", role: "owner" };
let me: object = boss;
localStorage.setItem("emberhelm_token", `${part({ alg: "HS256" })}.${part({ ...boss, exp: 4e9 })}.x`);

const survival = { id: "s", name: "Survival", owner: boss.id, type: "PAPER", version: "1.21.4", ram: 2, cpu: 100, disk: 10, port: 25565, status: "offline", runtimeType: "docker", subUsers: [] };
const machine = { cpuUsage: 3, cores: 1, ramUsage: 40, totalMemory: 16 * 1024 ** 3, freeMemory: 9 * 1024 ** 3, diskUsage: 5, diskTotal: 100 * 1024 ** 3, diskUsed: 5 * 1024 ** 3, uptime: 600 };
let defaultRuntime = "docker";
let isDevPanel = false;
let made: (answer: object) => void = () => {};
await answers(async ({ method, url }) => {
  const { pathname } = new URL(url, "http://panel.test");
  if (method === "POST" && pathname === "/api/servers") return new Promise((done) => { made = done; });
  if (method !== "GET") return { success: true };
  switch (pathname) {
    case "/api/auth/me": return { user: me };
    case "/api/settings": return { panelName: "", enableTutorial: false, defaultRuntime, isDevPanel, enablePlayit: true, enableGoogleLogin: true, firebaseApiKey: "key" };
    case "/api/servers": return [survival];
    case "/api/servers/s": return survival;
    case "/api/servers/making": return { step: "Downloading Paper" };
    case "/api/servers/check-port": return { inUse: false };
    case "/api/servers/s/schedules": return { schedules: [] };
    case "/api/system/stats": return machine;
    case "/api/system/users": return [boss];
    case "/api/system/versions": return ["1.21.4", "1.21.3"];
    case "/api/system/tunnel": return { status: "running", claimed: true, hasSecretKey: true, binaryInstalled: true, tunnels: [{ name: "mc", publicAddress: "ours.joinmc.link" }] };
    default: return {};
  }
});
const { default: App } = await page("App.tsx");
for (const name of ["Dashboard", "Machine", "ServerList", "ServerView", "CreateServer", "PanelSettings"]) await page(`pages/${name}.tsx`);
const { feedbackState, resetFeedback } = await page("components/ui/feedback.ts");

let drawn: any;
const open = async (address: string) => { openAt(address); drawn = await draw(<App />); };
const ready = (name: string) => until(name, () => { const b = button(name); return b && !b.disabled && b; });
const menu = (address: string) => nodes("a").find((a) => a.getAttribute("href") === address);
const inDialog = (name: string) => nodes("[role=dialog] button, [role=alertdialog] button").filter((b) => nameOf(b) === name).pop();
const sent = (method: string, end: string) => asked.filter((call) => call.method === method && call.url.endsWith(end));
afterEach(async () => { await drawn?.leave(); resetFeedback(); me = boss; defaultRuntime = "docker"; isDevPanel = false; openAt("http://panel.test/"); asked.length = 0; });

const typeAName = async () => {
  await until("the settings", () => nodes("#panel-name")[0]);
  await quiet();
  type(nodes("#panel-name")[0], "Our panel");
  await wait(30);
};
/** Goes through the wizard up to one of its steps. */
const wizardAt = async (step: string, address = "/servers/create") => {
  await open(address);
  type(await until("the name", () => nodes("#server-name")[0]), "Friends");
  while (!nodes("h2").some((h) => nameOf(h) === step) && !button(step)?.closest("footer")) {
    if (step === "Create server" && button("Create server")?.tagName === "BUTTON") break;
    press(await ready("Continue"));
    await wait(30);
  }
};

test("the browser's Back button asks as well before what is typed gets lost", async () => {
  await open("/servers");
  press(await until("the menu", () => menu("/admin/settings")));
  await typeAName();
  history.back();
  await until("the question", () => inDialog("Stay here"));
  history.back(); // impatient
  await wait(40);
  assert.equal(location.pathname, "/admin/settings");
  press(inDialog("Stay here"));
  await wait(40);
  assert.deepEqual([location.pathname, nodes("#panel-name")[0].value, inDialog("Stay here")], ["/admin/settings", "Our panel", undefined]);

  history.back();
  press(await until("the question again", () => inDialog("Leave without saving")));
  await until("the servers", () => location.pathname === "/servers" && !nodes("#panel-name").length);
  history.forward();
  await until("the settings", () => nodes("#panel-name")[0]);
  assert.equal(inDialog("Stay here"), undefined, "nothing is unsaved any more");
});

test("Back while a link or signing out already asks does not ask a second time", async () => {
  await open("/servers");
  press(await until("the menu", () => menu("/admin/settings")));
  await typeAName();
  press(button("Sign out"));
  await until("the question", () => inDialog("Stay here"));
  history.back();
  await wait(60);
  press(inDialog("Stay here"));
  await wait(60);
  assert.deepEqual([location.pathname, nodes("#panel-name")[0].value, inDialog("Stay here")], ["/admin/settings", "Our panel", undefined]);

  press(menu("/servers"));
  await until("the question of the link", () => inDialog("Stay here"));
  history.back();
  await wait(60);
  press(inDialog("Leave without saving"));
  await until("the servers", () => location.pathname === "/servers" && !nodes("#panel-name").length);
  await wait(60);
  assert.equal(feedbackState().confirm, null);
});

test("the Back button goes from one section of the settings to the one before without a question", async () => {
  await open("/admin/settings");
  await typeAName();
  press(nodes("nav button").find((b) => nameOf(b) === "Features"));
  await until("the features", () => /section=features/.test(location.search));
  history.back();
  await until("the section before", () => !location.search && nodes("#panel-name")[0]);
  assert.deepEqual([nodes("#panel-name")[0].value, inDialog("Stay here")], ["Our panel", undefined]);
});

test("a server that is finished does not take anybody away from the page they went on to", async () => {
  await wizardAt("Create server");
  press(await ready("Create server"));
  await wait(30);
  press(menu("/admin/settings"));
  await typeAName();
  made({ status: 201, data: { id: "new" } });
  await until("it is said", () => feedbackState().toasts.some((t: any) => /Friends created/.test(t.message)));
  await wait(60);
  assert.equal(location.pathname, "/admin/settings");
  assert.equal(nodes("#panel-name")[0].value, "Our panel");
});

test("somebody who waits for their server is taken to the list", async () => {
  await wizardAt("Create server");
  press(await ready("Create server"));
  await wait(30);
  made({ status: 201, data: { id: "new" } });
  await until("the list", () => location.pathname === "/servers");
});

test("the search and signing out ask before they throw away what is not saved", async () => {
  await open("/admin/settings");
  await typeAName();
  press(button("Search"));
  type(await until("the search", () => nodes("input").find((n) => n.getAttribute("aria-label") === "Search servers and pages")), "Machine");
  await wait(30);
  key("Enter");
  await until("the question", () => feedbackState().confirm);
  assert.equal(location.pathname, "/admin/settings");
  press(inDialog("Stay here"));
  await wait(30);

  press(button("Sign out"));
  await until("the question", () => feedbackState().confirm);
  press(inDialog("Stay here"));
  await wait(30);
  assert.equal(nodes("#panel-name")[0].value, "Our panel");

  press(button("Sign out"));
  await until("the question", () => feedbackState().confirm);
  press(inDialog("Leave without saving"));
  await until("the sign-in page", () => location.pathname === "/login");
  localStorage.setItem("emberhelm_token", `${part({ alg: "HS256" })}.${part({ ...boss, exp: 4e9 })}.x`);
});

test("nobody is asked when everything is saved, or for another section of the same page", async () => {
  await open("/admin/settings");
  await typeAName();
  press(button("Search"));
  type(await until("the search", () => nodes("input").find((n) => n.getAttribute("aria-label") === "Search servers and pages")), "Google sign-in");
  await wait(30);
  key("Enter");
  await until("the section", () => location.search === "?section=auth");
  assert.equal(feedbackState().confirm, null);
});

test("the tunnel agent is reset only after a question: it gives players a new address", async () => {
  await open("/admin/settings?section=playit");
  press(await ready("Reset agent"));
  await until("the question", () => feedbackState().confirm);
  assert.equal(sent("POST", "/tunnel/reset").length, 0);
  press(inDialog("Reset agent"));
  await until("it is reset", () => sent("POST", "/tunnel/reset").length === 1);
});

test("after a change of software the page goes on, so an upload and typed text stay", async () => {
  await open("/servers/s/settings");
  press(await ready("Install again"));
  await until("the question", () => feedbackState().confirm);
  press(inDialog("Install again"));
  await until("it is sent", () => sent("PUT", "/version").length === 1);
  await until("it is said", () => feedbackState().toasts.some((t: any) => t.kind === "success"));
  await wait(1200);
  assert.equal(reloads.count, 0);
  assert.ok(!button("Install again").disabled);
});

test("the wizard offers what only a container can install where servers run in one, and says so where they do not", async () => {
  const mods = () => nodes("[aria-labelledby=software-mods] button").map((b) => /^(Fabric|Quilt|NeoForge|Forge)/.exec(nameOf(b))![1]);
  const about = () => nameOf(nodes("[aria-labelledby=software-mods]")[0]);
  await wizardAt("Software");
  assert.deepEqual(mods(), ["Fabric", "Quilt", "NeoForge", "Forge"]);
  assert.doesNotMatch(about(), /Docker/);
  await drawn.leave();

  defaultRuntime = "local";
  await wizardAt("Software");
  assert.deepEqual(mods(), ["Fabric"]);
  assert.match(about(), /Quilt, NeoForge and Forge only run in a Docker container/);
});

test("on the developer panel, Forge has to be given up again for a server that is then set to run without a container", async () => {
  isDevPanel = true;
  await wizardAt("Software", "http://panel.test:3000/servers/create");
  press(button(/^Forge/));
  press(await ready("Details"));
  press(await until("the ways to run it", () => button(/^Local process/)));
  while (!nodes("h2").some((h) => nameOf(h) === "Software")) { press(await ready("Continue")); await wait(30); }
  press(await ready("Continue"));
  await until("the reason", () => /Forge only runs in a Docker container\. Choose other software\./.test(text()));
  assert.ok(!button("Create server"), "it goes on with it");
  press(button(/^Fabric/));
  press(await ready("Continue"));
  await until("the last step", () => button("Create server"));
});

test("the wizard does not set or take a CPU limit that the machine does not have", async () => {
  await wizardAt("Resources");
  const limit = () => nodes("#cpu-limit")[0];
  await until("the limit", limit);
  await until("one processor", () => limit().value === "100");
  press(button("16 GB"));
  await wait(20);
  assert.equal(limit().value, "100");
  type(limit(), "250");
  await wait(20);
  press(button("Continue"));
  await wait(20);
  assert.ok(limit(), "it goes on with more than there is");
  assert.match(nodes(".field-error").map(nameOf).join(" "), /This machine has one processor core, so 100% is the most/);
});

test("only the owner can change the Google project, and an admin reads why", async () => {
  me = { ...boss, role: "admin" };
  await open("/admin/settings?section=auth");
  const field = await until("the field", () => nodes("#firebase-api-key")[0]);
  assert.ok(field.closest("fieldset")?.disabled);
  assert.match(nodes("main")[0]?.textContent ?? nodes("body")[0].textContent, /Only the owner of this panel can change this/);
});

test("nothing was thrown while doing so", () => assert.deepEqual(errors.map(String), []));
