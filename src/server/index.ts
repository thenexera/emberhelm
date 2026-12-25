import "dotenv/config";
import cors from "cors";
import express from "express";
import fs from "fs-extra";
import { createServer } from "http";
import path from "path";
import { Server as SocketServer } from "socket.io";
import { MAKER, PRODUCT_NAME } from "../shared/brand.js";
import { ensureFirstOwner } from "./accounts/firstOwner.js";
import { clearUnfinishedWork } from "./files/backups.js";
import { DATA, TEMP, UPDATES, closeToOthers, makeDataFolder } from "./files/folders.js";
import { initSFTPServer } from "./files/sftp.js";
import { serveConsoles } from "./game/consoleFeed.js";
import { watchForCrashes } from "./game/crashes.js";
import { saveMissingIslands } from "./game/islands.js";
import { tellLocalServersToStop } from "./game/local.js";
import { freezeRunningServers, initRunningServers } from "./game/runningServers.js";
import { initScheduler } from "./game/scheduler.js";
import { watchSuspensions } from "./game/suspensions.js";
import { api } from "./http/api.js";
import { createBuiltPanel, createDeveloperPanel } from "./http/frontend.js";
import { readBody } from "./http/middleware/body.js";
import { onlyHttps } from "./http/middleware/onlyHttps.js";
import { panelEvents } from "./panel/events.js";
import { PORT, isDeveloperPanel } from "./panel/instance.js";
import { takeLead } from "./panel/leader.js";
import { releaseInterruptedServers } from "./store/interrupted.js";
import { prepareRecords, tellOfRescues } from "./store/records.js";

for (const [folder, isClosed] of [[DATA, makeDataFolder()], [UPDATES, closeToOthers(UPDATES)]]) {
  if (!isClosed) console.warn(`Other people on this machine can read the passwords in ${folder}. Close it with: sudo chmod 700 "${folder}"`);
}
fs.ensureDirSync(path.join(DATA, "servers"));
fs.ensureDirSync(TEMP);

const app = express();
app.set("trust proxy", "loopback, linklocal, uniquelocal");
const httpServer = createServer(app);
const io = new SocketServer(httpServer, { cors: { origin: "*" } });
serveConsoles(io);
for (const event of ["settings_updated", "system_update_started"]) panelEvents.on(event, () => void io.emit(event));

app.use(readBody, cors(), onlyHttps());
app.use("/api", api);

/** Writes an error down. That fails on a full disk, which must not end a panel that runs. */
const writeDown = (error: any) => {
  try {
    fs.appendFileSync("crash.log", `[${new Date().toISOString()}] ${String(error?.stack || error)}\n`);
  } catch {}
};
const complain = (what: string) => (error: unknown) => console.error(`${what}:`, error);

/**
 * The main panel and the developer panel may share one folder. Only one of them runs schedules, watches the servers and
 * takes SFTP connections, so that nothing happens twice. The main panel goes first when both start together.
 */
async function isInCharge(): Promise<boolean> {
  if (process.env.DISABLE_BACKGROUND_WORKERS === "true") return false;
  if (isDeveloperPanel()) await new Promise((resolve) => setTimeout(resolve, 200));
  return takeLead(path.join(DATA, ".bg_leader.json"), { port: PORT, panelType: isDeveloperPanel() ? "dev" : "main" }).catch(() => !isDeveloperPanel());
}

let isOpen = false;

async function start() {
  const startedAt = Date.now();
  tellOfRescues();
  const inCharge = await isInCharge();
  // Only the first of the panels that share this folder: by the time the second one starts, all this is done.
  if (inCharge) {
    await prepareRecords(startedAt);
    await ensureFirstOwner();
    await saveMissingIslands().catch(complain("Could not save the servers' islands"));
  }

  const showsLiveSource = process.env.NODE_ENV === "development" && PORT === 3000;
  app.use(showsLiveSource ? (await createDeveloperPanel(process.cwd())).handler : createBuiltPanel(process.cwd()));

  httpServer.on("error", (error) => {
    console.error("The panel could not open its port:", error);
    writeDown(error);
    process.exit(1);
  });
  httpServer.listen(PORT, "0.0.0.0", () => {
    isOpen = true;
    console.log(`${PRODUCT_NAME}, made by ${MAKER}, is open on port ${PORT}${isDeveloperPanel() ? " (developer panel)" : ""}.`);
    if (!inCharge) return void console.log("Another panel in this folder runs the schedules and SFTP.");
    void clearUnfinishedWork(startedAt);
    watchSuspensions();
    initSFTPServer().catch(complain("SFTP could not start"));
    initScheduler();
    watchForCrashes();
    releaseInterruptedServers().catch(complain("Could not release interrupted servers"));
    void initRunningServers();
  });

  const shutdown = () => {
    freezeRunningServers();
    // PM2 says whether it tells all that the panel has started as well. Told twice, a program may end before it has saved.
    if (process.env.treekill === "false") tellLocalServersToStop();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}

// A panel that runs goes on after an error that nobody expected. One that cannot even start ends at once, so that
// whoever starts or updates it sees that.
start().catch((error) => {
  console.error("The panel could not start:", error);
  writeDown(error);
  process.exit(1);
});
process.on("uncaughtException", (error) => {
  console.error("Nobody expected this error:", error);
  writeDown(error);
  if (!isOpen) process.exit(1);
});
process.on("unhandledRejection", (reason) => {
  console.error("Nobody expected this error:", reason);
  writeDown(reason);
});
