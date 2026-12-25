import { readJSON, updateJSON } from "../store/db.js";
import { Refused } from "../panel/refused.js";
import { deleteSftpUser } from "../files/sftp.js";
import { hasServerAccess } from "../../shared/serverRights.js";

/** What a person can be allowed on a server that is not theirs. */
const RIGHTS = ["start", "stop", "restart", "plugins", "mods", "files", "backup", "properties", "settings"];

const readsFiles = (subUser: any) => (subUser?.permissions ?? []).includes("files");

/**
 * Changes who may do what on one server.
 *
 * The SFTP password belongs to the server, not to a person: whoever could read the files knows it.
 * So it ends together with the right of anybody to read them. True when that happened.
 */
async function changeSubUsers(serverId: string, change: (subUsers: any[], server: any) => any[]): Promise<{ subUsers: any[]; sftpEnded: boolean }> {
  let before: any[] = [];
  let after: any[] = [];
  await updateJSON<any[]>("servers.json", (servers) => {
    const server = servers?.find((s) => s.id === serverId);
    if (!servers || !server) throw new Refused(404, "Server not found");
    before = server.subUsers ?? [];
    after = change(before, server);
    return servers.map((s) => (s === server ? { ...s, subUsers: after } : s));
  });

  const lostFiles = before.some((was) => readsFiles(was) && !readsFiles(after.find((is) => is.userId === was.userId)));
  const hasSftp = ((await readJSON("sftp_users.json")) || []).some((u: any) => u.serverId === serverId);
  if (lostFiles && hasSftp) await deleteSftpUser(serverId);
  return { subUsers: after, sftpEnded: lostFiles && hasSftp };
}

/** Lets somebody do these things on a server, and nothing else. */
export async function giveAccess(serverId: string, userId: unknown, permissions: unknown) {
  const person = ((await readJSON("users.json")) || []).find((u: any) => u.id === userId);
  if (!person) throw new Refused(400, "There is nobody with this account.");
  if (!Array.isArray(permissions) || !permissions.every((right) => RIGHTS.includes(right))) {
    throw new Refused(400, "There is no such permission.");
  }
  const entry = { userId: person.id, permissions: [...new Set(permissions)] };
  const result = await changeSubUsers(serverId, (subUsers, server) => {
    if (server.owner === person.id) throw new Refused(400, "This is the owner of the server, who can do everything already.");
    return subUsers.some((su) => su.userId === person.id)
      ? subUsers.map((su) => (su.userId === person.id ? entry : su))
      : [...subUsers, entry];
  });
  return { ...result, name: person.username as string };
}

export const takeAccess = (serverId: string, userId: string) =>
  changeSubUsers(serverId, (subUsers) => subUsers.filter((su) => su.userId !== userId));

/** Who made a password: null when nobody ever saw it, undefined when it is older than this note. */
type Maker = string | null | undefined;

/** Ends the SFTP passwords that somebody may know who must not get in with them any more, and says how many. */
async function endSftp(isKnown: (server: any, madeBy: Maker) => boolean): Promise<number> {
  const servers = (await readJSON("servers.json")) || [];
  let ended = 0;
  for (const { serverId, madeBy } of (await readJSON("sftp_users.json")) || []) {
    const server = servers.find((s: any) => s.id === serverId);
    if (!server || !isKnown(server, madeBy)) continue;
    await deleteSftpUser(serverId);
    ended++;
  }
  return ended;
}

/** With a new password for their account, nobody may get in any more by what was made with the old one. */
export const endSftpMadeBy = (userId: string) =>
  endSftp((server, madeBy) => madeBy === userId || (madeBy === undefined && server.owner === userId));

/** Somebody who ran the panel could make a password for every server. `person` is who they are now. */
export const endSftpOfFormerAdmin = (person: { id: string; role: string }) =>
  endSftp((server, madeBy) => (madeBy === person.id || madeBy === undefined) && !hasServerAccess(server, person, "sftp"));

/** Makes somebody the owner of a server. Who owned it before has nothing more to do with it. */
export async function giveServer(serverId: string, userId: unknown) {
  const people: any[] = (await readJSON("users.json")) || [];
  const person = people.find((u) => u.id === userId);
  if (!person) throw new Refused(400, "There is nobody with this account.");
  let server: any;
  let former: any;
  await updateJSON<any[]>("servers.json", (servers) => {
    const before = servers?.find((s) => s.id === serverId);
    if (!servers || !before) throw new Refused(404, "Server not found");
    former = people.find((u) => u.id === before.owner);
    server = { ...before, owner: person.id, subUsers: (before.subUsers ?? []).filter((su: any) => su.userId !== person.id) };
    return servers.map((s) => (s === before ? server : s));
  });
  const mayStillRead = former ? hasServerAccess(server, former, "sftp") : false;
  return { name: person.username as string, former: former?.username as string | undefined, sftpEnded: !mayStillRead && (await endSftp((s) => s.id === serverId)) > 0 };
}

/** Takes away what a deleted person was allowed on other people's servers, and every key and password of theirs. Their own servers stay. */
export async function forget({ id, role }: { id: string; role?: string }): Promise<void> {
  for (const server of (await readJSON("servers.json")) || []) {
    if (server.subUsers?.some((su: any) => su.userId === id)) await takeAccess(server.id, id);
  }
  await endSftp((server, madeBy) => server.owner === id || madeBy === id || (madeBy === undefined && role === "admin"));
  if (((await readJSON("api_keys.json")) || []).some((k: any) => k.created_by === id)) {
    await updateJSON<any[]>("api_keys.json", (keys) => (keys ?? []).filter((k) => k.created_by !== id));
  }
}
