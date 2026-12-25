/** What the panel is doing for a server that is being made, and how far it is in percent where that is known. */
interface Step { step: string; percent?: number }

/** By port: the wizard does not know the server's id until it is made, and no two servers have the same port. */
const steps = new Map<string, Step>();

export const beginMaking = (port: unknown) => void steps.set(String(port), { step: "Making the server" });
export const endMaking = (port: unknown) => void steps.delete(String(port));
export const stepOf = (port: unknown): Step | { step: null } => steps.get(String(port)) ?? { step: null };

/** Says what is being done now. When an existing server gets a new container, nobody waits in the wizard. */
export const nowMaking = (port: unknown, step: string, percent?: number) => {
  if (steps.has(String(port))) steps.set(String(port), { step, percent });
};
