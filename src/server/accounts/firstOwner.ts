import bcrypt from "bcryptjs";
import { randomUUID } from "crypto";
import { readJSON, updateJSON } from "../store/db.js";

/**
 * Creates the owner from the name and password that the installer or a compose file hands over, when there is no
 * owner yet. Both stay in the environment for good, so at every later start they are old: by then the owner may
 * have chosen another password or another name, and that must not be undone.
 */
export async function ensureFirstOwner(env: Record<string, string | undefined> = process.env): Promise<void> {
  const username = env.EMBERHELM_OWNER_USER?.trim();
  const password = env.EMBERHELM_OWNER_PASS;
  if (!username || !password) return;

  try {
    const hasOwner = (users: any[]) => users.some((user) => user.role === "owner");
    if (hasOwner((await readJSON("users.json")) ?? [])) return;

    const hash = await bcrypt.hash(password, 10);
    await updateJSON<any[]>("users.json", (saved) => {
      const users = saved ?? [];
      if (hasOwner(users)) return users;
      const known = users.find((user) => user.username?.toLowerCase() === username.toLowerCase());
      if (known) Object.assign(known, { role: "owner", password: hash, passwordVersion: (known.passwordVersion || 0) + 1 });
      else users.push({
        id: randomUUID(),
        username, password: hash, role: "owner", passwordVersion: 0, createdAt: new Date().toISOString(),
      });
      return users;
    });
    console.log(`The owner "${username}" was made.`);
  } catch (err) {
    console.error("The owner could not be made from the environment:", err);
  }
}
