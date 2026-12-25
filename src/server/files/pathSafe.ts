import path from "path";
import { staysWithin } from "./serverFolder.js";

/**
 * Resolve a client-supplied path strictly within baseDir, neutralizing leading slashes and rejecting what leads
 * outside baseDir, by its name or through a link on the way. With `itself`, the path may be a link that leads
 * outside: it is renamed or deleted then, and nobody follows it.
 */
export function resolveWithin(baseDir: string, relPath = "", itself = false): string | null {
  const base = path.resolve(baseDir);
  const cleaned = String(relPath || "").replace(/^[/\\]+/, "");
  const target = path.resolve(base, cleaned);
  if (target !== base && !target.startsWith(base + path.sep)) {
    return null;
  }
  return staysWithin(base, itself && target !== base ? path.dirname(target) : target) ? target : null;
}

/**
 * Strip path separators, quotes, and newlines for Content-Disposition headers.
 */
export function sanitizeHeaderFilename(name: string): string {
  return path.basename(String(name || "download")).replace(/["\r\n/\\]/g, "_");
}
