/** A world can be many gigabytes. It goes to the server in pieces, like every other file, so that no limit is in its way. */
import test, { beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import AdmZip from "adm-zip";
import { MemoryRouter } from "react-router-dom";
import { SANDBOX, emptyData, localServer, owner, read, startPanel, write } from "../../helpers/panel.ts";
import { Ev, answers, button, dispatch, draw, errors, nodes, page, press, quiet, text, until } from "../../helpers/page.ts";
import { CHUNK_SIZE } from "../../../src/shared/uploads.ts";

const panel = await startPanel();
const calls: string[] = [];
let refusal = "";
let lineIsCut = false;
let breaksAt = ""; // the piece at which the connection breaks, once
await answers(async ({ method, url, data }) => {
  const form = data instanceof FormData ? data : undefined;
  const route = url.split("/one/")[1] ?? url;
  if (method === "POST") {
    calls.push(form ? `${route} ${form.get("chunkIndex")} at ${form.get("offset")} of ${form.get("fileName")}` : `${route} ${data?.fileName ?? data?.zipPath}`);
    if (form && form.get("chunkIndex") === breaksAt) { breaksAt = ""; return undefined; }
    if (refusal && route === "files/upload-chunk") return { status: 500, data: { error: refusal } };
    if (lineIsCut && route === "world/import") return { status: 504, data: "<html>Gateway Time-out</html>" };
  }
  const { status, body } = await panel.request(method, url, { as: owner, form, body: form ? undefined : data });
  return { status, data: body };
});
const { AuthProvider } = await page("context/AuthContext.tsx");
const { Feedback } = await page("components/ui/index.tsx");
const { default: WorldManager } = await page("components/server/WorldManager.tsx");
const server = localServer("one", { owner: owner.id, type: "PAPER", version: "1.21.4" });
const folder = path.join(SANDBOX, ".data/servers/one");
const archives = () => fs.readdirSync(folder).filter((name) => /\.(zip|part)$/.test(name));

/** A world as somebody has it at home. What fills it cannot be packed any smaller, so that it needs two pieces. */
const zipped = (files: object) => {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content));
  return zip.toBuffer();
};
const noise = Buffer.alloc(CHUNK_SIZE + 1000);
for (let i = 0, n = 1; i < noise.length; i++) { n = (n * 48271) % 2147483647; noise[i] = n; }
const castle = zipped({ "castle/level.dat": "the castle", "castle/region/r.0.0.mca": noise });

beforeEach(() => {
  emptyData();
  fs.mkdirSync(path.join(SANDBOX, ".data/temp"), { recursive: true });
  write("users.json", [owner]);
  write("servers.json", [server]);
  write("servers/one/server.properties", "level-name=world\n");
  calls.length = 0;
  refusal = "";
  lineIsCut = false;
});
const importIt = async (archive: Buffer) => {
  const drawn = await draw(<MemoryRouter><AuthProvider><WorldManager serverId="one" server={server} /></AuthProvider><Feedback /></MemoryRouter>);
  const input = await until("the place for the archive", () => nodes("input[type=file]")[0]);
  input.files = [new File([archive], "world.zip")];
  dispatch(input, new Ev("change"));
  press(await until("it can be imported", () => { const b = button("Import world"); return b && !b.disabled && b; }));
  return drawn;
};

test("a world travels in pieces and is put in place after the last one, and no other archive there is touched", async () => {
  write("servers/one/world.zip", "last week's copy");
  const drawn = await importIt(castle);
  await until("it is imported", () => /World imported/.test(text()), 20_000);
  const name = /of (.*)$/.exec(calls[0])![1];
  assert.notEqual(name, "world.zip");
  assert.deepEqual(calls, [`files/upload-chunk 0 at 0 of ${name}`, `files/upload-chunk 1 at ${CHUNK_SIZE} of ${name}`, `files/upload-complete ${name}`, `world/import ${name}`]);
  assert.equal(read("servers/one/world/level.dat"), "the castle");
  assert.equal(read("servers/one/world.zip"), "last week's copy");
  assert.deepEqual(archives(), ["world.zip"]);
  await drawn.leave();
});

test("when a piece does not arrive, nothing is put in place and the reason is said", async () => {
  refusal = "There is no room left on the disk.";
  const drawn = await importIt(castle);
  await until("the reason", () => /no room left on the disk/.test(text()));
  assert.ok(!calls.some((c) => /upload-complete|world\/import/.test(c)), calls.join());
  await drawn.leave();
});

test("an upload that broke off goes on where it stopped, and leaves nothing behind", async () => {
  breaksAt = "1";
  const drawn = await importIt(castle);
  await until("it breaks off", () => archives().length === 1 && button("Import world") && !button("Import world").disabled);
  press(button("Import world"));
  await until("it is imported", () => calls.some((call) => call.startsWith("world/import")) && !archives().length, 20_000);
  const name = /of (.*)$/.exec(calls[0])![1];
  const second = `files/upload-chunk 1 at ${CHUNK_SIZE} of ${name}`;
  assert.deepEqual(calls.filter((call) => /files|import/.test(call)), [`files/upload-chunk 0 at 0 of ${name}`, second, second, `files/upload-complete ${name}`, `world/import ${name}`]);
  assert.equal(read("servers/one/world/level.dat"), "the castle");
  assert.deepEqual(archives(), []);
  await drawn.leave();
});

test("an archive that holds no world does not stay behind", async () => {
  const drawn = await importIt(zipped({ "holiday/photo.txt": "no world" }));
  await until("the reason", () => /no Minecraft world/.test(text()));
  await until("it is gone", () => !archives().length);
  await drawn.leave();
});

test("when only the answer does not come, the archive is left alone: the panel may still be at work with it", async () => {
  lineIsCut = true;
  const drawn = await importIt(castle);
  await until("it says that something went wrong", () => /could not do that/.test(text()));
  await quiet(200);
  assert.equal(archives().length, 1);
  await drawn.leave();
});

test("nothing was thrown while doing so", () => assert.deepEqual(errors.map(String), []));
