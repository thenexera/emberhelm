/** "Update all" does what the list says at that moment, not what it said when the updates were looked for. */
import test from "node:test";
import assert from "node:assert/strict";
import { MemoryRouter } from "react-router-dom";
import { answers, button, draw, errors, page, press, text, until } from "../../helpers/page.ts";

const item = (name: string) => ({ filename: `${name}.jar`, enabled: true, size: 1000, modified: 0, projectId: name, title: name, versionNumber: "1.0" });
let installed = [item("maps"), item("shop")];
let sent: string[] = [];
await answers(async ({ method, url, data }) => {
  if (url.endsWith("/addons/installed")) return { items: installed };
  if (url.endsWith("/addons/updates")) return { updates: installed.map((i) => ({ currentFilename: i.filename, projectId: i.projectId, title: i.title, currentVersion: "1.0", latestVersion: "2.0", newFilename: `${i.title}-2.jar` })) };
  if (method === "DELETE") { installed = installed.filter((i) => !url.endsWith(i.filename)); return { success: true }; }
  if (url.endsWith("/addons/toggle")) { installed = installed.map((i) => (i.filename === data.filename ? { ...i, filename: `${i.filename}.disabled`, enabled: false } : i)); return { filename: `${data.filename}.disabled`, enabled: false }; }
  if (url.endsWith("/addons/update")) { sent = data.updates.map((u: any) => u.title); return { updated: sent, failed: [] }; }
  return { results: [], gameVersion: "1.21.4" };
});
const { AuthProvider } = await page("context/AuthContext.tsx");
const { Feedback } = await page("components/ui/index.tsx");
const { default: Addons } = await page("components/server/Addons.tsx");
const server = { id: "one", name: "one", owner: "me", type: "PAPER", version: "1.21.4", status: "offline" };

test("what was removed after the updates were looked for is not in the list any more, what was switched off still is", async () => {
  const drawn = await draw(<MemoryRouter><AuthProvider><Addons serverId="one" server={server} kind="plugin" /></AuthProvider><Feedback /></MemoryRouter>);
  press(await until("the installed ones", () => button(/^Installed/)));
  press(await until("updates can be looked for", () => button("Check for updates")));
  await until("two updates", () => button("Update all (2)"));

  const removes = () => [...document.querySelectorAll("button")].filter((b) => b.textContent!.trim() === "Remove");
  press(removes()[1]);
  press(await until("the question", () => button("Remove plugin")));
  await until("one update is left", () => button("Update all (1)"));
  assert.match(text(), /maps: 1\.0 to 2\.0/);
  assert.doesNotMatch(text(), /shop: 1\.0 to 2\.0/);

  press(document.querySelector("[role=switch]"));
  await until("it is switched off", () => /maps\.jar is switched off/.test(text()));
  press(button("Update all (1)"));
  await until("it is updated", () => sent.length);
  assert.deepEqual(sent, ["maps"]);
  await drawn.leave();
  assert.deepEqual(errors.map(String), []);
});
