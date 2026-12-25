// How the panel answers a request: who may ask, what is sent back, and what is written down about it.
import type { Request, RequestHandler, Response } from "express";
import type { Person } from "../accounts/people.js";
import { hasServerAccess, isAdmin } from "../../shared/serverRights.js";
import { folderOf } from "../files/folders.js";
import { sanitizeHeaderFilename } from "../files/pathSafe.js";
import { holding } from "../game/serverLock.js";
import { type AuditEvent, recordAuditEvent } from "../panel/audit.js";
import { Refused } from "../panel/refused.js";
import { type SavedServer, theServer } from "../store/servers.js";

export interface Ask {
  req: Request;
  res: Response;
  /** Who asks. Only the pages before the sign-in are open to nobody in particular. */
  user: Person;
}

export interface ServerAsk extends Ask {
  server: SavedServer;
  id: string;
  /** The folder with the server's files. */
  folder: string;
}

/**
 * Answers with what the work gives back, or that it worked when it gives nothing. Work that sends something else than
 * JSON does so itself. Whatever goes wrong ends up in answerFailure.
 */
export const answer = (work: (ask: Ask) => unknown): RequestHandler => async (req, res, next) => {
  try {
    const result = await work({ req, res, user: (req as any).user });
    if (!res.headersSent) res.json(result ?? { success: true });
  } catch (error) {
    next(error ?? "without a reason");
  }
};

export const forAdmin = (work: (ask: Ask) => unknown): RequestHandler => answer((ask) => {
  if (!isAdmin(ask.user)) throw new Refused(403, "Only an administrator can do this.");
  return work(ask);
});

/** What somebody has to be allowed on a server: one of its rights, "" for just seeing it, or a rule of its own. */
type Right = string | ((server: SavedServer, user: Person) => boolean);

const may = (server: SavedServer, user: Person, right: Right): boolean =>
  typeof right === "string" ? hasServerAccess(server, user, right) : right(server, user);

/** Refuses whoever does not have a right on a server. */
export function need(server: SavedServer, user: Person, right: Right): void {
  if (!may(server, user, right)) throw new Refused(403, "You may not do this on this server. Its owner can allow it.");
}

/** For the addresses below /servers/:id. */
export const onServer = (right: Right, work: (ask: ServerAsk) => unknown): RequestHandler => answer(async (ask) => {
  const { id } = ask.req.params;
  const server = await theServer(id);
  need(server, ask.user, right);
  return work({ ...ask, server, id, folder: folderOf(id) });
});

/** The same question alone, for what comes before the work, such as taking in an upload. */
export const allowed = (right: Right): RequestHandler => async (req, _res, next) => {
  try {
    need(await theServer(req.params.id), (req as any).user, right);
    next();
  } catch (error) {
    next(error);
  }
};

/** Work that nothing else may get in the way of. It sees the server as it is once its turn has come. */
export const alone = (work: (ask: ServerAsk) => Promise<unknown>) => (ask: ServerAsk) =>
  holding(ask.id, async () => work({ ...ask, server: await theServer(ask.id) }));

/** Writes down in the list of activity what somebody has done. */
export const note = ({ req, user, server }: Ask & { server?: SavedServer }, action: string, details: string, more: Partial<AuditEvent> = {}) =>
  recordAuditEvent({
    actorId: user.id, actorName: user.username || user.role, action, category: "server",
    targetId: server?.id, targetName: server?.name, details, ip: req.ip, severity: "info", ...more,
  });

/** Sends a file as a download, and waits until it is on its way or whoever wanted it has hung up. */
export const sendDownload = (res: Response, file: string, name: string): Promise<void> => new Promise((resolve, reject) => {
  res.attachment(sanitizeHeaderFilename(name));
  res.sendFile(file, { dotfiles: "allow" }, (error) => (error && !res.headersSent ? reject(error) : resolve()));
});
