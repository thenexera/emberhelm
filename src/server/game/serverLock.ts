import { Refused } from "../panel/refused.js";

/** Servers that are being started, stopped, made or changed: nothing else may be done to them until that is over. */
const held = new Set<string>();

export const isHeld = (id: string): boolean => held.has(id);

/** Does something to a server that nothing else may get in the way of. */
export async function holding<T>(id: string, work: () => Promise<T>): Promise<T> {
  if (held.has(id)) throw new Refused(409, "Something else is being done to this server right now. Wait until that is over.");
  held.add(id);
  try {
    return await work();
  } finally {
    held.delete(id);
  }
}
