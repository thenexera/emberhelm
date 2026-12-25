// Who else may do something on a server. Only who owns it, or runs the panel, has a say in that.
import { Router } from "express";
import { ownsServer } from "../../../shared/serverRights.js";
import { giveAccess, takeAccess } from "../../accounts/serverAccess.js";
import { readJSON } from "../../store/db.js";
import { note, onServer } from "../ask.js";

export const sharing = Router();

const people = async (): Promise<{ id: string; username: string }[]> => (await readJSON("users.json")) ?? [];
const SFTP_ENDED = " The server's SFTP password was removed, because they knew it.";

sharing.get("/:id/subusers", onServer(ownsServer, async ({ server }) => ({
  subUsers: server.subUsers ?? [],
  availableUsers: (await people()).map(({ id, username }) => ({ id, username })),
})));

sharing.post("/:id/subusers", onServer(ownsServer, async (ask) => {
  const { userId, permissions } = ask.req.body;
  const { name, subUsers, sftpEnded } = await giveAccess(ask.id, userId, permissions);
  await note(ask, "access_given", `"${name}" may now: ${permissions.join(", ") || "only look"}.${sftpEnded ? SFTP_ENDED : ""}`, { category: "security" });
  return { success: true, subUsers, sftpEnded };
}));

sharing.delete("/:id/subusers/:userId", onServer(ownsServer, async (ask) => {
  const { userId } = ask.req.params;
  const { subUsers, sftpEnded } = await takeAccess(ask.id, userId);
  const name = (await people()).find((person) => person.id === userId)?.username ?? userId;
  await note(ask, "access_removed", `"${name}" has no more access.${sftpEnded ? SFTP_ENDED : ""}`, { category: "security" });
  return { success: true, subUsers, sftpEnded };
}));
