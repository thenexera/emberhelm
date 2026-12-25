import type { IncomingMessage } from "http";

const PROXY_HEADERS = ["forwarded", "x-forwarded-for", "x-forwarded-host", "x-real-ip", "cf-connecting-ip"];

/**
 * True only for a direct connection from this machine. Deliberately ignores
 * req.ip: behind a trusted proxy a visitor can influence that value.
 */
export function isLocalRequest(req: Pick<IncomingMessage, "headers"> & { socket: { remoteAddress?: string } }): boolean {
  const address = (req.socket.remoteAddress || "").replace(/^::ffff:/i, "");
  const isLoopback = address === "::1" || /^127\.\d+\.\d+\.\d+$/.test(address);
  return isLoopback && !PROXY_HEADERS.some((name) => req.headers[name] !== undefined);
}
