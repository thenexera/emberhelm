/** A new server starts with the newest version that its makers call finished, and whoever changes a version later is told what that does. */
import test from "node:test";
import assert from "node:assert/strict";
import { localServer, owner, startPanel, write } from "../../helpers/panel.ts";
import { answers, button, draw, errors, nameOf, nodes, openAt, page, press, text, type, until } from "../../helpers/page.ts";

const panel = await startPanel();
let isDeleting = false;
let deleting: Promise<unknown> | undefined;
await answers(async ({ method, url, data, config }) => {
  const address = new URL(url, "http://panel.test");
  if (address.pathname === "/api/system/versions") return ["26.3", "26.4.1", "26.4", "26.1.2", "1.21.4", "1.20.4"];
  if (address.origin !== "http://panel.test") return undefined;
  const { status, body, raw } = await panel.request(method, address.pathname + address.search, { body: data, headers: { authorization: String(config.headers.get("Authorization")) } });
  if (method === "DELETE") { isDeleting = true; await deleting; } // the server is out of the list, and its files take their time
  return { status, data: body ?? raw.toString("utf8") };
});
write("users.json", [owner]);
write("settings.json", { enableTutorial: false });
write("servers.json", [localServer("game", { type: "PAPER", version: "26.1.2" }), localServer("old", { type: "PAPER", version: "1.21.4", port: 25570, javaVersion: "26" })]);
const { default: App } = await page("App.tsx");
for (const name of ["CreateServer", "ServerView"]) await page(`pages/${name}.tsx`);
const open = (...routes: string[]) => {
  localStorage.setItem("emberhelm_token", panel.tokenOf(owner));
  openAt(routes[0]);
  routes.slice(1).forEach((route, i) => history.pushState({ idx: i + 1, key: route }, "", route));
  return draw(<App />);
};
const choose = async (version: string) => {
  press(await until("the version menu", () => button(/^Version: [\d.]+$/)));
  type(await until("its search box", () => nodes("[aria-label='Find a version']")[0]), version);
  press(await until(version, () => nodes("[role=option]").find((option) => nameOf(option).replace(/Latest|Beta/, "") === version)));
};

test("the wizard suggests the newest finished version, and says which newer ones are betas", async () => {
  const drawn = await open("/servers/create");
  const next = async (step: string) => {
    press(await until(`going on to ${step}`, () => button("Continue")));
    await until(step, () => nodes("h2").some((heading) => nameOf(heading) === step));
  };
  type(await until("the first step", () => nodes("input").find((field) => field.getAttribute("id") === "server-name" || /name/i.test(field.getAttribute("placeholder") ?? ""))), "Home");
  await next("Resources");
  await next("Address");
  await next("Software");
  const menu = await until("a version is chosen", () => button(/^Version: [\d.]+$/));
  assert.equal(nameOf(menu), "Version: 26.3");

  press(menu);
  const offered = await until("the menu is open", () => {
    const names = nodes("[role=option]").map(nameOf).filter((name) => /^26\.\d/.test(name));
    return names.length > 0 && names;
  });
  assert.deepEqual(offered, ["26.4.1Beta", "26.4Beta", "26.3Latest", "26.1.2"]);
  await drawn.leave();
});

/** Deletes the server, and gives back what lets that come to its end. */
const beginDeleting = async () => {
  press(await until("the button", () => button("Delete server")));
  type(await until("the question", () => nodes("#delete-name")[0]), "game");
  isDeleting = false;
  let end = (_: unknown) => {};
  deleting = new Promise((done) => { end = done; });
  press(await until("it can be deleted", () => nodes("[role=dialog] button, [role=alertdialog] button").find((one) => /^Delete/.test(nameOf(one)) && !one.disabled)));
  await until("it is being deleted", () => isDeleting);
  return () => end(0);
};

test("whoever waits for a server to be deleted comes to the list, also when its page has noticed that it is gone", async () => {
  write("servers.json", [localServer("game", { type: "PAPER", version: "1.21.4" })]);
  const drawn = await open("/machine", "/servers/game/settings");
  const end = await beginDeleting();
  await until("its page notices", () => !nodes("#delete-name")[0] && !/When it restarts/.test(text()), 9000);
  end();
  await until("the list", () => location.pathname === "/servers");
  await drawn.leave();
});

test("whoever has gone on to another page while a server is deleted stays there", async () => {
  write("servers.json", [localServer("game", { type: "PAPER", version: "1.21.4" })]);
  const drawn = await open("/machine", "/servers/game/settings");
  const end = await beginDeleting();
  history.back();
  await until("another page", () => location.pathname === "/machine");
  end();
  await until("the server is gone", () => /game deleted/.test(text()));
  assert.equal(location.pathname, "/machine");
  await drawn.leave();
});

test("whoever chooses an older version is told what becomes of the world", async () => {
  write("servers.json", [localServer("game", { type: "PAPER", version: "1.21.4" })]);
  const drawn = await open("/servers/game/settings");
  await choose("26.3");
  await until("the choice is taken", () => /You chose Paper 26\.3/.test(text()));
  assert.doesNotMatch(text(), /step down/);
  await choose("1.20.4");
  assert.match(await until("the warning", () => /step down from 1\.21\.4 to 1\.20\.4/.test(text()) && text()), /full backup/);
  assert.doesNotMatch(text(), /starts with a new world/, "the older version opens this one");
  press(await until("the button", () => button("Change to Paper 1.20.4")));
  await until("the question names it as well", () => nodes("[role=dialog], [role=alertdialog]").some((asked) => /disappear from the world/.test(asked.textContent)));
  press(button("Cancel"));
  await drawn.leave();

  write("servers.json", [localServer("game", { type: "PAPER", version: "26.3" })]);
  const newer = await open("/servers/game/settings");
  await choose("26.1.2");
  await until("the warning", () => /step down from 26\.3 to 26\.1\.2/.test(text()));
  assert.doesNotMatch(text(), /starts with a new world/);
  await choose("1.21.4");
  await until("the other warning", () => /starts with a new world/.test(text()));
  await newer.leave();
});

test("a Java that no container has is not offered, but a server that has it chosen shows that", async () => {
  const offered = async (id: string) => {
    const drawn = await open(`/servers/${id}/settings`);
    if (!nodes("#java-version").length) press(await until("more settings", () => button(/^Java, container/)));
    const names = (await until("the menu", () => nodes("#java-version option").length && nodes("#java-version option"))).map(nameOf);
    await drawn.leave();
    return names.filter((name: string) => /26/.test(name) && !/Paper/.test(name));
  };
  write("servers.json", [localServer("game", { type: "PAPER", version: "1.21.4" }), localServer("odd", { type: "PAPER", version: "1.21.4", javaVersion: "26", port: 25570 })]);
  assert.deepEqual(await offered("game"), []);
  assert.deepEqual(await offered("odd"), ["Java 26 (its container has Java 25)"]);
  assert.deepEqual(errors.map(String), []);
});
