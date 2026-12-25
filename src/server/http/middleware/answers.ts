import type { NextFunction, Request, Response } from "express";
import { inPlainWords } from "../../panel/plainWords.js";
import { Refused } from "../../panel/refused.js";

/** The answer to a request that was refused, or that failed. */
export function answerFailure(error: any, req: Request, res: Response, _next: NextFunction) {
  if (error instanceof Refused) return void res.status(error.status).json({ ...error.more, error: error.message });
  if (error?.status >= 400 && error.status < 500) return void res.status(error.status).json({ error: "The panel could not read this request." });

  console.error(`${req.method} ${req.baseUrl}${req.path} failed:`, error?.isAxiosError ? error.message : error);
  if (res.writableEnded) return; // the answer is on its way already
  if (res.headersSent) return void res.destroy(); // half an answer must not look like a whole one
  res.status(500).json({ error: inWords(error) });
}

function inWords(error: any): string {
  if (error?.isAxiosError) return `Another service that this needs did not answer as it should: ${error.message}. Try again in a moment.`;
  // The panel's own errors are sentences for people. What a mistake in its code says helps nobody but whoever repairs it.
  if (error?.name === "Error" && error.message) return inPlainWords(error.message);
  return "This did not work, because of a mistake in the panel. Its log says more.";
}
