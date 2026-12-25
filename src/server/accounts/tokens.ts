// What somebody carries around once they are signed in, and what they get while only their password was right.
import jwt from "jsonwebtoken";
import { Refused } from "../panel/refused.js";
import { getJwtSecret } from "./jwt.js";

const HALFWAY = "2fa_verify";
const about = (user: any) => ({ id: user.id, username: user.username, role: roleOf(user), passwordVersion: user.passwordVersion || 0 });

/** Who has no role written down is nobody special. */
export const roleOf = (user: any): string => user.role || "user";

/** Holds for a week, or until the password changes. */
export const tokenFor = (user: any): string => jwt.sign(about(user), getJwtSecret(), { expiresIn: "7d" });

/** For somebody whose password was right, and who still has to type a code. */
export const halfwayTokenFor = (user: any): string => jwt.sign({ ...about(user), purpose: HALFWAY }, getJwtSecret(), { expiresIn: "5m" });

export function whoIsHalfway(token: unknown): { id: string; passwordVersion: number } {
  try {
    const halfway: any = jwt.verify(String(token), getJwtSecret());
    if (halfway.purpose === HALFWAY) return halfway;
  } catch { /* it is too old, or no token at all */ }
  throw new Refused(401, "This took too long. Sign in again.");
}
