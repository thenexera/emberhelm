import crypto from "crypto";
import fs from "fs-extra";
import path from "path";

let cachedSecret: string | null = null;

/** Everybody knows these: they stand in the example files of this version and of older ones. */
const EXAMPLES = ["change-me-to-a-strong-random-secret", "your-secure-random-jwt-secret"];

/**
 * Resolve JWT signing secret from environment, falling back to a persistent
 * per-installation random secret in .data/.jwt_secret rather than a static string.
 */
export function getJwtSecret(): string {
  const own = process.env.JWT_SECRET?.trim();
  if (own && !EXAMPLES.includes(own)) return own;
  if (cachedSecret) return cachedSecret;

  const dataDir = path.join(process.cwd(), ".data");
  const secretFile = path.join(dataDir, ".jwt_secret");
  try {
    fs.ensureDirSync(dataDir);
    if (fs.existsSync(secretFile)) {
      const stored = fs.readFileSync(secretFile, "utf8").trim();
      if (stored.length >= 32) {
        cachedSecret = stored;
        return cachedSecret;
      }
    }
    const generated = crypto.randomBytes(48).toString("hex");
    fs.writeFileSync(secretFile, generated, { mode: 0o600 });
    cachedSecret = generated;
    return cachedSecret;
  } catch {
    cachedSecret = crypto.randomBytes(48).toString("hex");
    return cachedSecret;
  }
}
