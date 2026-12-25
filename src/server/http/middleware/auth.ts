import { Request, Response, NextFunction } from "express";
import { NotLetIn, personOf } from "../../accounts/people.js";

export const bearerOf = (req: Request) => /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1] ?? "";

/**
 * Lets only somebody in who is signed in or has an API key, and says who it is in req.user.
 * A download is opened by its address, where no header can be sent, so the token may be in the address.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = bearerOf(req) || String(req.query.token ?? "");
  if (!token) {
    res.status(401).json({ error: "Sign in first." });
    return;
  }
  try {
    (req as any).user = await personOf(token);
  } catch (err) {
    if (err instanceof NotLetIn) {
      res.status(401).json({ error: err.message });
      return;
    }
    console.error("Could not find out who sent a request:", err);
    res.status(500).json({ error: "Internal Server Error" });
    return;
  }
  next();
}

export const NOT_WITH_A_KEY = "This cannot be done with an API key. Sign in to do it.";

/** For what only a person may do: an API key that got into the wrong hands must not make itself at home. */
export const requirePerson = (req: Request, res: Response, next: NextFunction) => {
  if ((req as any).user?.isApiKey) {
    res.status(403).json({ error: NOT_WITH_A_KEY });
    return;
  }
  next();
};
