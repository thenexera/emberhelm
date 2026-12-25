// The panel's folder holds passwords and keys. Other people with an account on the same machine must not get into it.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import fsExtra from "fs-extra";
import { SANDBOX, loadPanelModule, readJson } from "../helpers/panel.ts";

const DATA = path.join(SANDBOX, ".data");
const skip = process.platform === "win32" && "Windows has rights of another kind";
const { makeDataFolder } = await loadPanelModule("src/server/files/folders.ts");
const { updateJSON } = await loadPanelModule("src/server/store/db.ts");

process.umask(0o022); // as on almost every machine: what is new can be read by everybody
const rights = () => (fs.statSync(DATA).mode & 0o777).toString(8);
const begin = (mode?: number) => {
  fs.rmSync(DATA, { recursive: true, force: true });
  if (mode !== undefined) { fs.mkdirSync(DATA); fs.chmodSync(DATA, mode); }
};

test("the installer saves the owner before the panel runs, in a folder that is closed already", { skip }, async () => {
  begin();
  await updateJSON("users.json", () => [{ username: "boss" }]);
  assert.equal(rights(), "700");
});

test("a folder that an earlier version left open is closed", { skip }, () => {
  for (const open of [0o755, 0o775, 0o777, 0o751]) {
    begin(open);
    assert.equal(makeDataFolder(), true);
    assert.equal(rights(), "700", `it was ${open.toString(8)}`);
  }
});

test("a folder that somebody shares with a group on purpose stays as it is", { skip }, () => {
  begin(0o750);
  assert.equal(makeDataFolder(), true);
  assert.equal(rights(), "750");
});

test("where the rights cannot be changed, the panel still saves", { skip }, async (t) => {
  begin(0o755);
  t.mock.method(fsExtra, "chmodSync", () => { throw Object.assign(new Error("not permitted"), { code: "EPERM" }); });
  assert.equal(makeDataFolder(), false);
  await updateJSON("users.json", () => [{ username: "boss" }]);
  assert.deepEqual(readJson("users.json"), [{ username: "boss" }]);
});
