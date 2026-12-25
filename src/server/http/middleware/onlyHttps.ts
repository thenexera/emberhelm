import type { RequestHandler } from "express";
import { isDeveloperPanel } from "../../panel/instance.js";

const AT_HOME = ["127.0.0.1", "localhost", "host.docker.internal"];

/** Once the panel has an address with https, nobody has to send a password to it in the open. */
export function onlyHttps(): RequestHandler {
  const address = ((isDeveloperPanel() ? process.env.DEV_PUBLIC_HTTPS_URL : process.env.PUBLIC_HTTPS_URL) ?? "").trim().replace(/\/+$/, "");
  return (req, res, next) => {
    if (!address || req.protocol === "https" || AT_HOME.includes(req.hostname)) return next();
    if (req.method === "GET" || req.method === "HEAD") return res.redirect(302, address + req.originalUrl);
    res.status(426).json({ error: `This panel is only open at ${address}.` });
  };
}
