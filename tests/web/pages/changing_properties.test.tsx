import test from "node:test";
import assert from "node:assert/strict";
import { MemoryRouter } from "react-router-dom";
import { answers, button, draw, errors, page, press, type, until, wait } from "../../helpers/page.ts";

let file = "motd=Hello\nmax-players=20\ndifficulty=easy\n";
await answers(async ({ method, url, data }) => {
  if (url.endsWith("/files/save")) { await wait(80); file = data.content; return { success: true }; }
  if (method === "GET" && url.includes("/files?")) return { isFile: true, content: file };
  return [{ id: "s", name: "Survival", status: "offline", version: "1.21.4", type: "PAPER" }];
});
const { default: ServerProperties } = await page("components/server/ServerProperties.tsx");
const { AuthContext } = await page("context/AuthContext.tsx");
const chosen = (name: string) => button(name)?.getAttribute("aria-pressed") === "true";

test("a setting changed while another one is being saved is kept, and can be saved too", async () => {
  const drawn = await draw(<MemoryRouter><AuthContext.Provider value={{ user: { id: "ann" } } as any}><ServerProperties serverId="s" /></AuthContext.Provider></MemoryRouter>);
  type(await until("the player limit is there", () => document.getElementById("prop-max-players")), "50");
  press(await until("it can be saved", () => button("Save changes")));
  await wait(20);
  press(button("Hard"));
  await until("the limit is saved", () => /max-players=50/.test(file));
  await wait(20);
  assert.match(file, /difficulty=easy/);
  assert.ok(chosen("Hard"), "the choice is still there");
  press(await until("the rest can be saved", () => button("Save changes")));
  await until("the difficulty is saved", () => /difficulty=hard/.test(file));
  await wait(20);
  assert.match(file, /max-players=50/);
  assert.ok(!button("Save changes"), "nothing is left to save");
  await drawn.leave();
  assert.deepEqual(errors.map(String), []);
});
