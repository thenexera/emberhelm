import crypto from "crypto";

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";

  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }

  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }

  return output;
}

function decodeBase32(secret: string): Buffer {
  const clean = String(secret || "")
    .toUpperCase()
    .replace(/[^A-Z2-7]/g, "");

  let bits = 0;
  let value = 0;
  const bytes: number[] = [];

  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }

  return Buffer.from(bytes);
}

export function generateBase32Secret(numBytes: number = 20): string {
  return encodeBase32(crypto.randomBytes(numBytes));
}

export function generateTotpCode(secret: string, counterOffset: number = 0, timestampMs: number = Date.now()): string {
  const key = decodeBase32(secret);
  const step = Math.floor(timestampMs / 1000 / 30) + counterOffset;
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));

  const hmac = crypto.createHmac("sha1", key).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const codeInt =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);

  return String(codeInt % 1000000).padStart(6, "0");
}

/**
 * The time step that a code belongs to, or null when the code is wrong.
 *
 * Each code works once: the step returned here has to be kept and given back as `usedStep`,
 * and a code of that step or an older one is no longer accepted.
 */
export function stepOfCode(secret: string, inputCode: string, usedStep: number = 0, window: number = 1, timestampMs: number = Date.now()): number | null {
  const cleanCode = String(inputCode || "").replace(/\s+/g, "").trim();
  if (!/^\d{6}$/.test(cleanCode) || !secret) return null;

  const now = Math.floor(timestampMs / 1000 / 30);
  // A step that is still to come was kept while the machine's clock was wrong. It would lock the person out until then.
  const used = usedStep > now + window ? 0 : usedStep;
  const inputBuf = Buffer.from(cleanCode, "utf8");
  for (let offset = -window; offset <= window; offset++) {
    if (now + offset <= used) continue;
    const candidate = generateTotpCode(secret, offset, timestampMs);
    const candBuf = Buffer.from(candidate, "utf8");
    if (inputBuf.length === candBuf.length && crypto.timingSafeEqual(inputBuf, candBuf)) {
      return now + offset;
    }
  }
  return null;
}

export function buildOtpAuthUri(username: string, secret: string, issuer: string = "Emberhelm"): string {
  const label = encodeURIComponent(`${issuer}:${username}`);
  const params = new URLSearchParams({
    secret,
    issuer,
    algorithm: "SHA1",
    digits: "6",
    period: "30",
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}
