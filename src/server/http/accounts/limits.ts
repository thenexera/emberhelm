// How often somebody may try to guess a password or a code.
import { recordAuditEvent } from "../../panel/audit.js";
import { createRateLimiter } from "../middleware/rateLimit.js";

const MINUTE = 60_000;

export const signInLimit = createRateLimiter({
  windowMs: 5 * MINUTE, maxAttempts: 12, onlyFailures: true,
  message: "Too many tries to sign in. Wait a few minutes, then try again.",
  onLimitReached: (req, ip, seconds) => void recordAuditEvent({
    actorName: String(req.body?.username || "anonymous"), action: "auth_rate_limited", category: "security", severity: "critical", ip,
    details: `Too many tries to sign in from ${ip}. It has to wait for ${seconds} seconds.`,
  }),
});

/** Somebody at a screen that was left open must not get to the password or the codes by trying. */
export const guessLimit = createRateLimiter({
  windowMs: 5 * MINUTE, maxAttempts: 12, onlyFailures: true,
  message: "Too many wrong tries. Wait a few minutes, then try again.",
});

export const signUpLimit = createRateLimiter({
  windowMs: 15 * MINUTE, maxAttempts: 6,
  message: "Too many new accounts from here. Try again later.",
  onLimitReached: (req, ip, seconds) => void recordAuditEvent({
    actorName: String(req.body?.username || "anonymous"), action: "register_rate_limited", category: "security", severity: "warning", ip,
    details: `Too many new accounts from ${ip}. It has to wait for ${seconds} seconds.`,
  }),
});
