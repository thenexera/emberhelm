// Whether players can join a server. A Minecraft server runs for a minute or more before it lets
// anybody in: it still downloads its software, unpacks it and prepares its world.
import { isApp } from "../../shared/software.js";
import { pingMinecraftServer } from "./ping.js";

/** A server that has been silent for this long is taken for one that never answers, such as one with its status switched off. */
const GIVE_UP_MS = 15 * 60_000;
/** The pages do not wait longer than this for an answer; it counts for the next time they ask. */
const WAIT_MS = 250;

const answered = new Map<string, string>(); // server id -> the start for which it has answered
const asking = new Map<string, Promise<boolean>>();

/** An app, or an image of its own that may hold any other game: these never answer the way a Minecraft server does. */
const isMinecraft = ({ type, dockerImage }: any) =>
  !isApp(type) && (!dockerImage || /minecraft/i.test(dockerImage));

/** For a running server: true when players can join it, false while it is starting, undefined when that can not be told. */
export async function isReady(server: any, startedAt: string): Promise<boolean | undefined> {
  if (!isMinecraft(server)) return undefined;
  if (answered.get(server.id) === startedAt) return true;
  if (Date.now() - Date.parse(startedAt) > GIVE_UP_MS) return undefined;

  let question = asking.get(server.id);
  if (!question) {
    question = pingMinecraftServer(Number(server.port))
      .then((answer) => {
        if (answer) answered.set(server.id, startedAt);
        return Boolean(answer);
      })
      .finally(() => asking.delete(server.id));
    asking.set(server.id, question);
  }
  let timeout: NodeJS.Timeout | undefined;
  const tooSlow = new Promise<boolean>((resolve) => { timeout = setTimeout(() => resolve(false), WAIT_MS); });
  return Promise.race([question, tooSlow]).finally(() => clearTimeout(timeout));
}
