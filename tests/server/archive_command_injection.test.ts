import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import AdmZip from "adm-zip";
import { SANDBOX, bob, exists, localServer, posixShell, read, startPanel, write } from "../helpers/panel.ts";

const shell = posixShell("sh");
const skip = shell ? false : "needs a POSIX shell";
if (shell && process.platform === "win32") process.env.comspec = shell; // what exec() uses on Linux

const panel = await startPanel();
const injected = path.join(SANDBOX, "INJECTED");
write("users.json", [bob]);
write("servers.json", [localServer("s1")]);

const zip = new AdmZip();
zip.addFile("hello.txt", Buffer.from("from the archive"));

test("extracting a zip does not run commands written in its filename", { skip }, async () => {
  const name = "map$(mkdir INJECTED).zip";
  write(`servers/s1/${name}`, zip.toBuffer());

  const res = await panel.request("POST", "/api/servers/s1/files/unzip", { as: bob, body: { path: `/${name}` } });

  assert.equal(fs.existsSync(injected), false, "the filename was executed by a shell");
  assert.equal(res.status, 200);
  assert.equal(read("servers/s1/hello.txt"), "from the archive");
});

test("extracting a tarball does not run commands written in its filename", { skip }, async () => {
  const name = "map$(mkdir INJECTED).tar.gz";
  write("tar-src/inside.txt", "from the tarball");
  write(`servers/s1/${name}`, "replaced below");
  const packed = spawnSync("tar", ["-czf", name, "-C", "../../tar-src", "inside.txt"], {
    cwd: path.join(SANDBOX, ".data/servers/s1"),
  });
  assert.equal(packed.status, 0, "could not build the test tarball");

  const res = await panel.request("POST", "/api/servers/s1/files/unzip", { as: bob, body: { path: `/${name}` } });

  assert.equal(fs.existsSync(injected), false, "the filename was executed by a shell");
  if (process.platform !== "win32") { // GNU tar reads "C:" in a Windows path as a remote host
    assert.equal(res.status, 200);
    assert.equal(exists("servers/s1/inside.txt"), true);
  }
});
