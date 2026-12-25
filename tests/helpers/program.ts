// A real program that runs as the server "w" without Docker, and writes down what happens to it.
import assert from "node:assert/strict";
import { type ChildProcess, spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { PROJECT_ROOT, SANDBOX, bob, localServer, owner, read, startPanel, write } from "./panel.ts";

export const panel = await startPanel();
export const linux = { skip: process.platform !== "linux" && "only Linux tells which programs run in a folder" };
export const ask = (action: string, id = "w") => panel.request("POST", `/api/servers/${id}/${action}`, { as: owner });
const entries = (id = "w") => read(`servers/${id}/notes.txt`).trim().split("\n").map((line) => line.split(" "));
export const notes = (id = "w") => entries(id).map(([what]) => what);
export const lastPid = () => Number(entries().at(-1)![1]);
export const status = async () => (await panel.request("GET", "/api/servers/w", { as: owner })).body.status;
/** What another program does is noticed within about a second. */
export async function becomes(wanted: string): Promise<void> {
  for (const start = Date.now(); (await status()) !== wanted; await new Promise((next) => setTimeout(next, 100))) {
    assert.ok(Date.now() - start < 3000, `the server does not become ${wanted}`);
  }
}

/** Writes down when it starts and when it has saved. When it is told to stop, it needs a while for that. */
export const program = (seconds: number) => `
  const fs = require("fs"), note = (what) => fs.appendFileSync("notes.txt", what + " " + process.pid + "\\n");
  let isStopping = false;
  const stop = () => { if (!isStopping) setTimeout(() => { note("saved"); process.exit(0); }, ${seconds * 1000}); isStopping = true; };
  process.on("SIGTERM", stop).on("SIGINT", stop);
  process.stdout.on("error", () => {});
  note("started");
  setInterval(() => {}, 1000);`;
export const needs = (seconds: number, id = "w") => write(`servers/${id}/index.js`, program(seconds));

let another: ChildProcess | undefined;
/** Another panel starts the server: the one before a restart, or the developer panel beside this one. */
export async function startedByAnotherPanel(): Promise<void> {
  const from = (file: string) => JSON.stringify(pathToFileURL(path.join(PROJECT_ROOT, file)).href);
  fs.writeFileSync(path.join(SANDBOX, "another.mts"), `
    const { startServerRuntime } = await import(${from("src/server/game/runtime.ts")});
    const { readJSON } = await import(${from("src/server/store/db.ts")});
    await startServerRuntime((await readJSON("servers.json"))[0]);
    process.send("started");
    setInterval(() => {}, 1000);`);
  another = spawn(process.execPath, ["--import", import.meta.resolve("tsx"), path.join(SANDBOX, "another.mts")], { cwd: SANDBOX, stdio: ["ignore", "ignore", "ignore", "ipc"] });
  await once(another, "message");
}
export const thatPanelDies = async () => { another!.kill("SIGKILL"); await once(another!, "exit"); };

export function begin(): void {
  fs.rmSync(".data/servers/w", { recursive: true, force: true });
  write("users.json", [owner, bob]);
  write("servers.json", [localServer("w", { port: 26100 })]);
}
export async function end(): Promise<void> {
  another?.kill("SIGKILL");
  another = undefined;
  await ask("kill");
}
