// Making a server, and deleting one.
import { Router } from "express";
import fs from "fs-extra";
import { isAdmin } from "../../../shared/serverRights.js";
import { folderOf } from "../../files/folders.js";
import { deleteSftpUser } from "../../files/sftp.js";
import { stepOf } from "../../game/making.js";
import { makeServer } from "../../game/newServer.js";
import { isPort, isPortOfServer, isPortTaken } from "../../game/ports.js";
import { deleteServerRuntime } from "../../game/runtime.js";
import { deleteAllSchedulesForServer } from "../../game/scheduler.js";
import { Refused } from "../../panel/refused.js";
import { removeServer } from "../../store/servers.js";
import { type ServerAsk, alone, answer, forAdmin, note, onServer } from "../ask.js";

export const create = Router();

create.get("/check-port", answer(async ({ req }) => {
  if (!isPort(req.query.port)) throw new Refused(400, "The port must be a number from 1 to 65535.");
  const port = Number(req.query.port);
  return { inUse: (await isPortOfServer(port)) || (await isPortTaken(port)) };
}));

/** What the panel is doing for the server that is being made on a port. */
create.get("/making", forAdmin(({ req }) => stepOf(req.query.port)));

create.post("/", forAdmin(async (ask) => {
  const server = await makeServer(ask.req.body, ask.user);
  await note({ ...ask, server }, "server_created", `The server "${server.name}" was made.`);
  return server;
}));

async function remove(ask: ServerAsk): Promise<void> {
  const { id, server } = ask;
  if (server.containerId) {
    await deleteServerRuntime(server).catch((error) => {
      throw new Error(`The server was not deleted, because its container could not be removed. ${error.message}`);
    });
  }
  await removeServer(id);
  // The server is gone from here on. What is left of it only takes up room.
  for (const clear of [() => fs.remove(folderOf(id)), () => deleteSftpUser(id), () => deleteAllSchedulesForServer(id)]) {
    await clear().catch((error: unknown) => console.error(`Something of the deleted server ${id} is left:`, error));
  }
  await note(ask, "server_delete", `The server "${server.name}" was deleted.`, { severity: "warning" });
}

/** A server that is still being made can be deleted at any moment: whoever makes it sees that it is gone. Any other has to be left alone first. */
create.delete("/:id", onServer((_server, user) => isAdmin(user), (ask) =>
  (ask.server.status === "installing" ? remove(ask) : alone(remove)(ask))));
