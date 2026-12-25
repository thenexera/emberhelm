/** The file manager, when the panel answers slowly. */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MemoryRouter } from "react-router-dom";
import { answers, button, draw, errors, nameOf, nodes, page, press, type, until, wait } from "../../helpers/page.ts";

let disk: Record<string, string> = {};
/** How long the panel takes over a path, in milliseconds. */
let slow: Record<string, number> = {};
const listing = (folder: string) => {
  const base = folder === "/" ? "/" : `${folder}/`;
  const names = new Map<string, object>();
  for (const [file, text] of Object.entries(disk)) {
    if (!file.startsWith(base)) continue;
    const [name, ...inside] = file.slice(base.length).split("/");
    names.set(name, { name, isDirectory: inside.length > 0, size: text.length });
  }
  return [...names.values()];
};
await answers(async ({ method, url, data }) => {
  const { pathname, searchParams } = new URL(url, "http://panel.test");
  if (method === "POST" && pathname.endsWith("/files/save")) return (disk[data.filePath] = data.content), { success: true };
  if (!pathname.endsWith("/files")) return [];
  const at = searchParams.get("path")!;
  await wait(slow[at] ?? 1);
  return at in disk ? { isFile: true, content: disk[at] } : listing(at);
});
const { default: FileManager } = await page("components/server/FileManager.tsx");
const { UploadProvider } = await page("context/UploadContext.tsx");
const { AuthContext } = await page("context/AuthContext.tsx");
const { Feedback } = await page("components/ui/index.tsx");
const { feedbackState } = await page("components/ui/feedback.ts");
/** What somebody typed waits for them, so each test has a person of its own. */
const show = (user = "ann") => draw(
  <MemoryRouter><AuthContext.Provider value={{ user: { id: user } } as any}><UploadProvider><FileManager serverId="s" /><Feedback /></UploadProvider></AuthContext.Provider></MemoryRouter>);
const row = (name: string) => nodes("table button").find((b) => b.textContent === name);
const editor = () => nodes("textarea")[0];

beforeEach(() => { slow = {}; });

test("a file that arrives after its folder was left is not opened, so it cannot be saved over another one", async () => {
  disk = { "/server.properties": "motd=The real one\n", "/old/server.properties": "motd=Last year\n" };
  slow = { "/old/server.properties": 80 };
  const drawn = await show();
  press(await until("the folder is listed", () => row("old")));
  press(await until("the file is listed", () => !row("old") && row("server.properties")));
  press(button("Up one folder"));
  await until("the first folder is back", () => row("old"));
  await wait(120);
  assert.ok(!editor(), "no editor is open");
  await drawn.leave();
});

test("of two files pressed one after the other, the last one is opened and stays", async () => {
  disk = { "/latest.log": "lots of lines", "/ops.json": "[]" };
  slow = { "/latest.log": 80 };
  const drawn = await show();
  press(await until("the log is listed", () => row("latest.log")));
  press(row("ops.json"));
  await until("the editor is open", editor);
  type(editor(), "[ what I have just typed ]");
  await wait(120);
  assert.equal(editor().value, "[ what I have just typed ]");
  await drawn.leave();
});

test("text that waited in the editor does not silently take the place of a newer file", async () => {
  disk = { "/server.properties": "motd=Hello\ndifficulty=easy\n" };
  let drawn = await show("carol");
  press(await until("the file is listed", () => row("server.properties")));
  type(await until("the editor is open", editor), "motd=Welcome\ndifficulty=easy\n");
  await wait(30);
  await drawn.leave();
  disk["/server.properties"] = "motd=Hello\ndifficulty=hard\n"; // saved under Properties, by somebody else or by the game

  drawn = await show("carol");
  await until("the text is still there", () => editor()?.value.startsWith("motd=Welcome"));
  press(button("Save changes"));
  await until("the question", () => feedbackState().confirm);
  assert.equal(disk["/server.properties"], "motd=Hello\ndifficulty=hard\n");
  const answer = (name: string) => press(nodes("[role=dialog] button, [role=alertdialog] button").filter((b) => nameOf(b) === name).pop());
  answer("Keep editing");
  await wait(30);
  assert.equal(editor().value, "motd=Welcome\ndifficulty=easy\n");
  press(button("Save changes"));
  await until("the question", () => feedbackState().confirm);
  answer("Save my text");
  await until("it is saved", () => disk["/server.properties"].startsWith("motd=Welcome"));
  type(editor(), "motd=Once more\n");
  await wait(30);
  press(button("Save changes"));
  await until("saved without a question", () => disk["/server.properties"] === "motd=Once more\n");
  await drawn.leave();
});

test("the next person who signs in does not find the text of the one before", async () => {
  disk = { "/plan.txt": "old words" };
  let drawn = await show("bob");
  press(await until("the file is listed", () => row("plan.txt")));
  type(await until("the editor is open", editor), "half a sentence");
  await wait(30);
  await drawn.leave();
  drawn = await show("eve");
  await until("the list", () => row("plan.txt"));
  assert.ok(!editor(), "it is open for somebody else");
  await drawn.leave();
  drawn = await show("bob");
  await until("it is still there for bob", () => editor()?.value === "half a sentence");
  await drawn.leave();
});

test("nothing was thrown while doing so", () => assert.deepEqual(errors.map(String), []));
