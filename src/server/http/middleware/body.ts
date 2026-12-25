import express, { Request, Response, NextFunction } from "express";
import { bearerOf } from "./auth.js";
import { NotLetIn, personOf } from "../../accounts/people.js";

const read = (limit: string) => {
  const json = express.json({ limit });
  return (req: Request, res: Response, next: NextFunction) => json(req, res, (err?: any) => {
    if (!err) return next();
    const error = err.status === 413 ? "This is too much to send at once. Upload a large file instead." : "The panel could not read this request.";
    res.status(err.status || 400).json({ error });
  });
};
const LITTLE = 100_000;
const little = read(`${LITTLE}b`);
const much = read("50mb");

/** Reads what comes with a request. Only somebody who is signed in may send much, such as a picture or a whole file. */
export const readBody = async (req: Request, res: Response, next: NextFunction) => {
  const isLittle = !req.is("json") || Number(req.headers["content-length"] ?? Infinity) <= LITTLE;
  if (isLittle) return little(req, res, next);
  const token = bearerOf(req);
  const trouble = await personOf(token).then(() => null, (err) => err);
  if (!trouble) return much(req, res, next);
  // Whoever has a token that is no longer good has to sign in again, not to send less.
  if (token && trouble instanceof NotLetIn) return void res.status(401).json({ error: trouble.message });
  little(req, res, next);
};
