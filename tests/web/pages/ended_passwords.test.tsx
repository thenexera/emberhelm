/** Who changes something that ends an SFTP password reads so, for somebody's program may be using it. */
import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import { answers, button, choose, draw, nameOf, nodes, openAt, page, press, type, until, wait } from "../../helpers/page.ts";

const part = (x: object) => Buffer.from(JSON.stringify(x)).toString("base64url");
const boss = { id: "owner-1", username: "boss", role: "owner" }, bob = { id: "bob-1", username: "bob", role: "admin" };
const signIn = () => localStorage.setItem("emberhelm_token", `${part({ alg: "HS256" })}.${part({ ...boss, exp: 4e9 })}.x`);
const survival = { id: "s", name: "Survival", owner: boss.id, type: "PAPER", version: "1.21.4", ram: 2, port: 25565, status: "offline", runtimeType: "docker", subUsers: [] };
let ended: number | boolean = 0;
await answers(async ({ method, url }) => {
  const { pathname } = new URL(url, "http://panel.test");
  if (method === "PUT") return { success: true, sftpEnded: ended };
  switch (pathname) {
    case "/api/auth/me": return { user: boss };
    case "/api/settings": return { panelName: "", enableTutorial: false, defaultRuntime: "docker" };
    case "/api/servers": return [survival];
    case "/api/servers/s": return survival;
    case "/api/servers/s/schedules": return { schedules: [] };
    case "/api/system/users": return [boss, bob];
    case "/api/system/versions": return ["1.21.4"];
    default: return {};
  }
});
const { default: App } = await page("App.tsx");
for (const name of ["Dashboard", "ServerView", "AccountPage", "PanelSettings"]) await page(`pages/${name}.tsx`);
const { feedbackState, resetFeedback } = await page("components/ui/feedback.ts");
const said = () => feedbackState().toasts.map((t: any) => t.message).join(" ");

let drawn: any;
const open = async (address: string) => { signIn(); openAt(address); drawn = await draw(<App />); };
afterEach(async () => { await drawn?.leave(); resetFeedback(); });
const ready = (name: string) => until(name, () => { const b = nodes("button").filter((x) => nameOf(x) === name).pop(); return b && !b.disabled && b; });

test("a person who is no administrator any more", async () => {
  await open("/admin/settings?section=users");
  const role = () => nodes("select").find((s) => s.getAttribute("aria-label") === "Role of bob");
  await until("the list", role);
  ended = 1;
  choose(role(), "user");
  await until("the message", () => /One SFTP password ended with it, because this person knew it\. Make a new one/.test(said()));
});

test("a person who gets another password from the owner, with and without an SFTP password", async () => {
  await open("/admin/settings?section=users");
  for (ended of [3, 0]) {
    resetFeedback();
    press(await until("the list", () => button("Change password for bob")));
    type(await until("the box", () => nodes("[role=dialog] input")[0]), "a-new-password-1");
    press(nodes("[role=dialog] button").pop());
    await until("the message", () => /Password changed/.test(said()));
    await wait(30);
    if (ended) assert.match(said(), /3 SFTP passwords ended with it, because this person knew them/);
    else assert.doesNotMatch(said(), /SFTP/);
  }
});

test("somebody's own password", async () => {
  await open("/account");
  ended = 2;
  type(await until("the box", () => nodes("#account-current-password")[0]), "an-old-password-1");
  type(nodes("input").find((n) => n.type === "password" && n.id !== "account-current-password"), "a-new-password-1");
  press(await ready("Change password"));
  await until("the message", () => /The SFTP passwords you had made have ended too/.test(said()));
});

test("a server with another owner", async () => {
  await open("/servers/s/settings");
  ended = true;
  press(await until("the owner", () => { const b = nodes("button").find((x) => /boss \(owner\)|^Owner/.test(nameOf(x))); return b && !b.disabled && b; }));
  press(await until("the list", () => nodes("[role=option]").find((o) => /bob/.test(nameOf(o)))));
  press(await ready("Change owner"));
  await until("the message", () => /The SFTP password of this server no longer works, because its owner before knew it/.test(said()));
});
