import test from "node:test";
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import ssh2 from "ssh2";
import { SANDBOX, loadPanelModule, onClose, read, readJson, startPanel, write } from "../helpers/panel.ts";

await startPanel(); // the folder that it works in
const { createSftpServer, createSftpUser, resetSftpPassword } = await loadPanelModule("src/server/files/sftp.ts");

const { privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048, publicKeyEncoding: { type: "spki", format: "pem" }, privateKeyEncoding: { type: "pkcs1", format: "pem" },
});
const server = createSftpServer(Buffer.from(privateKey));
await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
onClose(() => server.close());

const at = (relative: string) => path.join(SANDBOX, ".data", relative);
const { username, password } = await createSftpUser("one");

/** Signs in and gives the client and every file command as a promise. */
async function open(secret = password) {
  const client = new ssh2.Client();
  onClose(() => client.destroy());
  await new Promise((resolve, reject) => {
    client.on("ready", () => resolve(client)).on("error", reject);
    client.connect({ host: "127.0.0.1", port: server.address().port, username, password: secret });
  });
  const sftp: any = await new Promise((resolve, reject) => client.sftp((error, stream) => (error ? reject(error) : resolve(stream))));
  const run = (command: string, ...args: unknown[]) =>
    new Promise<any>((resolve, reject) => sftp[command](...args, (error: any, result: any) => (error ? reject(error) : resolve(result))));
  return { client, sftp, run };
}

test.beforeEach(() => {
  for (const folder of ["servers/one", "outside"]) fs.rmSync(at(folder), { recursive: true, force: true });
  write("outside/secret.txt", "secret");
  write("servers/one/real.txt", "real");
  fs.symlinkSync(at("outside/secret.txt"), at("servers/one/leak.txt"));
  fs.symlinkSync("../../outside", at("servers/one/leakdir"));
  fs.symlinkSync("real.txt", at("servers/one/alias.txt"));
});

test("a client reads, writes, renames and deletes, and its files keep their dates and rights", async () => {
  const { run, client } = await open();
  await run("mkdir", "/new");
  await run("writeFile", "/new/a.txt", "hello");
  await run("setstat", "/new/a.txt", { mode: 0o600, atime: 1_700_000_000, mtime: 1_700_000_000 });
  await run("rename", "/new/a.txt", "/new/b.txt");
  assert.equal(String(await run("readFile", "/new/b.txt")), "hello");
  const { mtime, mode } = await run("stat", "/new/b.txt");
  assert.deepEqual([mtime, mode & 0o777], [1_700_000_000, 0o600]);
  await run("unlink", "/new/b.txt");
  await run("rmdir", "/new");
  assert.equal(String(await run("readFile", "/alias.txt")), "real", "a link inside the folder works");
  client.end();
});

test("a folder with more files than fit into one answer is listed completely", async () => {
  for (let i = 0; i < 1234; i++) write(`servers/one/region/r.${i}.0.mca`, "");
  const { run, client } = await open();
  assert.equal((await run("readdir", "/region")).length, 1234);
  client.end();
});

test("nobody gets out of the server's folder through a link", async () => {
  const { run, client } = await open();
  const tries: [string, ...unknown[]][] = [
    ["readFile", "/leak.txt"], ["readFile", "/leakdir/secret.txt"], ["stat", "/leakdir"], ["readdir", "/leakdir"], ["realpath", "/leakdir"],
    ["writeFile", "/leak.txt", "x"], ["writeFile", "/leakdir/new.txt", "x"], ["mkdir", "/leakdir/new"], ["chmod", "/leak.txt", 0o666],
    ["unlink", "/leakdir/secret.txt"], ["rename", "/leakdir/secret.txt", "/mine.txt"], ["rename", "/real.txt", "/leakdir/new.txt"],
  ];
  for (const [command, ...args] of tries) await assert.rejects(run(command, ...args), /permission denied/i, `${command} ${args[0]}`);
  assert.deepEqual(fs.readdirSync(at("outside")), ["secret.txt"]);
  assert.equal(read("outside/secret.txt"), "secret");

  await run("unlink", "/leak.txt");
  await run("rename", "/leakdir", "/other-name");
  assert.deepEqual(fs.readdirSync(at("servers/one")).sort(), ["alias.txt", "other-name", "real.txt"]);
  client.end();
});

test("a client that is done gets its goodbye answered, or it would wait forever", { timeout: 10_000 }, async () => {
  const { sftp, client } = await open();
  const closed = new Promise((resolve) => sftp.on("close", resolve));
  sftp.end();
  await closed;
  client.end();
});

test("a new password ends the sessions that the old one opened", { timeout: 10_000 }, async () => {
  const { client } = await open();
  const ended = new Promise((resolve) => client.on("close", () => resolve(client)));
  const { password: next } = await resetSftpPassword("one");
  await ended;
  await assert.rejects(open(password));
  (await open(next)).client.end();
});

test("after ten wrong passwords an address has to wait, and the activity list says so once", { timeout: 30_000 }, async () => {
  for (let i = 0; i < 12; i++) await assert.rejects(open("wrong"));
  const { password: right } = await resetSftpPassword("one");
  await assert.rejects(open(right), "not even with the right one");
  const noted = readJson("audit.json").filter((entry: any) => entry.action === "sftp_login_failed");
  assert.equal(noted.length, 1);
  assert.match(noted[0].details, /10 wrong passwords for SFTP from 127\.0\.0\.1/);
});
