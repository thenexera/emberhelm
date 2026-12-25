/** Uploads that break off, from the page to the file on the disk. */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { MemoryRouter } from "react-router-dom";
import { SANDBOX, emptyData, localServer, owner, startPanel, write } from "../../helpers/panel.ts";
import { Ev, answers, button, dispatch, draw, errors, nameOf, nodes, page, press, until } from "../../helpers/page.ts";
import { CHUNK_SIZE } from "../../../src/shared/uploads.ts";

const panel = await startPanel();
let breaksAt = -1; // the piece at which the connection breaks, once
let hangsAt = -1; // the piece whose answer does not come
let sent: number[] = [];
await answers(async ({ method, url, data }) => {
  const form = data instanceof FormData ? data : undefined;
  if (form) {
    const piece = Number(form.get("chunkIndex"));
    if (piece === breaksAt) { breaksAt = -1; return undefined; }
    sent.push(piece);
    if (piece === hangsAt) return new Promise(() => {});
  }
  const { status, body } = await panel.request(method, url, { as: owner, form, body: form ? undefined : data });
  return { status, data: body };
});
const { UploadProvider, useUpload } = await page("context/UploadContext.tsx");
const { AuthContext } = await page("context/AuthContext.tsx");
const { default: FileManager } = await page("components/server/FileManager.tsx");
let startUpload: (file: File, serverId: string, folder: string) => void;
function Chooser() {
  ({ startUpload } = useUpload());
  return null;
}
const show = () => draw(<UploadProvider><Chooser /></UploadProvider>);
const says = () => nodes("section[aria-label=Uploads]")[0]?.textContent ?? "";
const made = (letter: string, pieces: number, lastModified: number) => new File([Buffer.alloc((pieces - 1) * CHUNK_SIZE + 1000, letter)], "mod.jar", { lastModified });
const inFolder = () => fs.readdirSync(path.join(SANDBOX, ".data/servers/s")).sort();
const arrived = () => fs.readFileSync(path.join(SANDBOX, ".data/servers/s/mod.jar"));

beforeEach(() => {
  emptyData();
  write("users.json", [owner]);
  write("servers.json", [localServer("s", { owner: owner.id })]);
  write("servers/s/index.js", "");
  fs.mkdirSync(path.join(SANDBOX, ".data/temp"), { recursive: true });
  sent = [];
});

const breakOff = async () => {
  const drawn = await show();
  breaksAt = 1;
  startUpload(made("A", 2, 1000), "s", "/");
  await until("the upload breaks off", () => /Upload failed/.test(says()));
  return drawn;
};

test("the same file chosen again carries on where it stopped", async () => {
  const drawn = await breakOff();
  startUpload(made("A", 2, 1000), "s", "/");
  await until("it arrives", () => /Uploaded/.test(says()));
  assert.deepEqual(sent, [0, 1]);
  assert.ok(arrived().equals(Buffer.alloc(CHUNK_SIZE + 1000, "A")));
  await drawn.leave();
});

for (const [what, pieces] of [["as long", 2], ["longer", 3]] as const) {
  test(`another file of that name (${what}) is sent from its beginning, not glued to the first one`, async () => {
    const drawn = await breakOff();
    startUpload(made("B", pieces, 2000), "s", "/");
    await until("it arrives", () => /Uploaded|gone/.test(says()), 10_000);
    assert.ok(arrived().equals(Buffer.alloc((pieces - 1) * CHUNK_SIZE + 1000, "B")));
    assert.deepEqual(inFolder(), ["index.js", "mod.jar"], "nothing of the first one is left");
    await drawn.leave();
  });
}

test("an upload that somebody cancels leaves nothing behind", async () => {
  hangsAt = 1;
  const drawn = await show();
  startUpload(made("A", 2, 1000), "s", "/");
  await until("half of it is there", () => sent.includes(1) && inFolder().length === 2);
  press(button("Cancel the upload of mod.jar"));
  await until("the half is gone", () => inFolder().length === 1);
  assert.equal(says(), "");
  hangsAt = -1;
  await drawn.leave();
});

test("an upload from an earlier visit that is finished from the list of files leaves nothing behind", async () => {
  write("servers/s/mod.jar.0123abcd.part", "the beginning of it");
  const drawn = await draw(<MemoryRouter><AuthContext.Provider value={{ user: owner } as any}><UploadProvider><FileManager serverId="s" /></UploadProvider></AuthContext.Provider></MemoryRouter>);
  press(await until("its menu", () => button("More actions for mod.jar.0123abcd.part")));
  press(await until("the offer", () => nodes("[role=menuitem]").find((item) => nameOf(item) === "Finish this upload")));
  const input = nodes("input[type=file]").find((field) => !field.multiple)!;
  input.files = [made("A", 1, 1000)];
  dispatch(input, new Ev("change"));
  await until("it arrives", () => /Uploaded/.test(says()));
  assert.ok(arrived().equals(Buffer.alloc(1000, "A")));
  assert.deepEqual(inFolder(), ["index.js", "mod.jar"]);
  await drawn.leave();
});

test("nothing was thrown while doing so", () => assert.deepEqual(errors.map(String), []));
