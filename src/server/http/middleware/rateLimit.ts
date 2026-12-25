import { Request, Response, NextFunction } from "express";

interface RateLimitOptions {
  windowMs: number;
  maxAttempts: number;
  /** Count only requests that were refused, so that people who get it right are never locked out. */
  onlyFailures?: boolean;
  message?: string;
  onLimitReached?: (req: Request, clientIp: string, retryAfterSec: number) => void;
}

interface Bucket {
  timestamps: number[];
  alertedUntil?: number;
}

export function createRateLimiter(options: RateLimitOptions) {
  const { windowMs, maxAttempts, onlyFailures, message, onLimitReached } = options;
  const buckets = new Map<string, Bucket>();

  const cleanup = setInterval(() => {
    const cutoff = performance.now() - windowMs;
    for (const [key, bucket] of buckets.entries()) {
      bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);
      if (bucket.timestamps.length === 0) {
        buckets.delete(key);
      }
    }
  }, Math.max(windowMs, 60000));
  cleanup.unref();

  return (req: Request, res: Response, next: NextFunction) => {
    const now = performance.now(); // not the time of day: somebody may put the clock right meanwhile
    const cutoff = now - windowMs;
    const clientIp = req.ip || req.socket.remoteAddress || "unknown";

    // By the route and not by the address as it was typed: that has many spellings, and each would get new tries.
    const key = `${req.route?.path ?? ""}:${clientIp}`;
    const bucket = buckets.get(key) || { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((ts) => ts > cutoff);

    res.setHeader("X-RateLimit-Limit", String(maxAttempts));
    res.setHeader("X-RateLimit-Remaining", String(Math.max(0, maxAttempts - bucket.timestamps.length)));

    if (bucket.timestamps.length >= maxAttempts) {
      const oldest = bucket.timestamps[0] || now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      if (onLimitReached && (!bucket.alertedUntil || now > bucket.alertedUntil)) {
        bucket.alertedUntil = now + windowMs;
        buckets.set(key, bucket);
        onLimitReached(req, clientIp, retryAfterSec);
      }
      res.status(429).json({
        error: message || `Too many attempts. Please wait ${retryAfterSec}s before trying again.`,
      });
      return;
    }

    bucket.timestamps.push(now);
    buckets.set(key, bucket);
    // Counted until the answer is known, otherwise many tries at once would all get through.
    if (onlyFailures) {
      res.once("finish", () => {
        const at = res.statusCode < 400 ? bucket.timestamps.indexOf(now) : -1;
        if (at !== -1) bucket.timestamps.splice(at, 1);
      });
    }
    next();
  };
}
