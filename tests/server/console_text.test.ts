import test from "node:test";
import assert from "node:assert/strict";
import { consoleLines, plainConsoleText } from "../../src/server/game/consoleText.ts";

// Copied from a Paper 26.3 server.
const STARTED = '\x1B[?1h\x1B=\x1B[?2004h>....\r\x1B[K[21:55:11 INFO]: Paper: Using OpenSSL\r\n>....\r\x1B[K[21:55:37 INFO]: Done (58.474s)! For help, type "help"\r\n>....';
const ANSWER = '\x1B[?1h\x1B=\x1B[?2004h>....\r\x1B[K[21:58:05 INFO]: There are 0 of a max of 20 players online: \r\n>....';

test("the waiting prompt and terminal codes are not part of the log", () => {
  assert.equal(plainConsoleText(STARTED + ANSWER),
    '[21:55:11 INFO]: Paper: Using OpenSSL\n[21:55:37 INFO]: Done (58.474s)! For help, type "help"\n[21:58:05 INFO]: There are 0 of a max of 20 players online: \n');
  assert.equal(plainConsoleText("\x1B[?u\x1B[?2026$p\x1B[?2048$p\x1B[c[21:54:42 INFO]: Running Java 25\r\n"), "[21:54:42 INFO]: Running Java 25\n");
});

test("colours, empty lines and ordinary text stay as they are", () => {
  const text = "\x1B[33;1m[22:01:59 WARN]: careful\x1B[m\n\n> 1. a list\n\tat java.base/Thread.run\n";
  assert.equal(plainConsoleText(text), text);
});

test("of a line that is written over, only the last state is kept", () => {
  assert.equal(plainConsoleText("Loading 10%\rLoading 100%\r\n"), "Loading 100%\n");
});

test("a line that ends in more than one carriage return is still a line", () => {
  // A program that writes \r\n itself, to a terminal that adds a \r of its own.
  assert.equal(plainConsoleText("Server is up\r\r\nReady\r\n"), "Server is up\nReady\n");
});

test("a turning stroke that was erased again leaves nothing behind", () => {
  // Copied from npm in a Node.js server.
  const text = "\x1B[1G\x1B[0K\\\x1B[1G\x1B[0K|\x1B[1G\x1B[0K\nup to date, audited 1 package in 772ms\n\n\x1B[1G\x1B[0K|\x1B[1G\x1B[0Kfound 0 vulnerabilities\n";
  assert.equal(plainConsoleText(text), "up to date, audited 1 package in 772ms\n\nfound 0 vulnerabilities\n");
});

test("lines cut in two on the way arrive whole", async () => {
  const got: string[] = [];
  const lines = consoleLines((text) => got.push(text));
  const bytes = Buffer.from("[1] Grüße 你好\r\n[2] next\r\n");
  for (let i = 0; i < bytes.length; i += 3) lines.write(bytes.subarray(i, i + 3));
  assert.deepEqual(got, ["[1] Grüße 你好\n", "[2] next\n"]);
});

test("a question without a line end is shown after a moment, a bare prompt never", async () => {
  const got: string[] = [];
  const lines = consoleLines((text) => got.push(text));
  lines.write(Buffer.from("Your name: "));
  await new Promise((resolve) => setTimeout(resolve, 400));
  lines.write(Buffer.from(">...."));
  await new Promise((resolve) => setTimeout(resolve, 400));
  assert.deepEqual(got, ["Your name: \n"]);
});

test("a line that is drawn anew all the time is shown now and then", async () => {
  const got: string[] = [];
  const lines = consoleLines((text) => got.push(text));
  for (let i = 1; i <= 25; i++) {
    lines.write(Buffer.from(`\rDownloading ${i} %`));
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  assert.ok(got.length >= 1 && got.length <= 3, JSON.stringify(got));
  assert.match(got[0], /^Downloading \d+ %\n$/);
});
