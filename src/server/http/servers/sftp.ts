import { Router } from "express";
import { SFTP_PORT, createSftpUser, deleteSftpUser, getSftpUser, resetSftpPassword } from "../../files/sftp.js";
import { Refused } from "../../panel/refused.js";
import { type ServerAsk, note, onServer } from "../ask.js";

export const sftp = Router();

const place = ({ req }: ServerAsk) => ({ host: req.hostname, port: SFTP_PORT });

/** The password is not among this: the panel only knows how to check it. */
sftp.get("/:id/sftp", onServer("sftp", async (ask) => {
  const account = await getSftpUser(ask.id);
  if (!account) throw new Refused(404, "This server has no SFTP account.");
  return { ...place(ask), username: account.username };
}));

/** Makes a new password, and the account as well when there is none. */
sftp.post("/:id/sftp", onServer("sftp", async (ask) => {
  const isThere = Boolean(await getSftpUser(ask.id));
  const { username, password } = await (isThere ? resetSftpPassword : createSftpUser)(ask.id, ask.user.id);
  await note(ask, "sftp_password_created", `A new SFTP password was made.${isThere ? " The one before no longer works." : ""}`, { category: "security" });
  return { ...place(ask), username, password };
}));

sftp.delete("/:id/sftp", onServer("sftp", ({ id }) => deleteSftpUser(id)));
