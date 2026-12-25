import bcrypt from "bcryptjs";
import { Refused } from "../panel/refused.js";

/** Turns a new password into what is saved of it. */
export async function hashOf(password: unknown): Promise<string> {
  if (typeof password !== "string" || password.length < 8) throw new Refused(400, "A password needs at least 8 characters.");
  return bcrypt.hash(password, 10);
}

export const isPassword = async (typed: unknown, hash: string): Promise<boolean> => typeof typed === "string" && await bcrypt.compare(typed, hash);
