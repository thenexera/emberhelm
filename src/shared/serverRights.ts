/**
 * What somebody may do on a server. The panel decides by these rules and its pages ask them too,
 * so that no page offers what the panel would refuse.
 */
interface Someone {
  id?: string;
  role?: string;
}

interface SharedServer {
  owner?: string;
  subUsers?: { userId: string; permissions?: string[] }[];
}

/** A right that comes with another one. */
const COMES_WITH: Record<string, string[]> = {
  kill: ["stop"],
  console: ["start", "stop", "restart"],
  sftp: ["files"],
};

/** Whether somebody runs the whole panel. */
export const isAdmin = (user: Someone | null | undefined): boolean => user?.role === "admin" || user?.role === "owner";

/** Whether the server is theirs, or they run the whole panel. Both may do everything on it. */
export function ownsServer(server: SharedServer | null | undefined, user: Someone | null | undefined): boolean {
  if (!server || !user) return false;
  return isAdmin(user) || (Boolean(user.id) && server.owner === user.id);
}

/** Whether somebody may do this on a server. Without a right: whether they may see it at all. */
export function hasServerAccess(server: SharedServer | null | undefined, user: Someone | null | undefined, right?: string): boolean {
  if (!server || !user) return false;
  if (ownsServer(server, user)) return true;
  const entry = Array.isArray(server.subUsers) ? server.subUsers.find((su) => su.userId === user.id) : null;
  if (!entry) return false;
  if (!right) return true;
  const rights = Array.isArray(entry.permissions) ? entry.permissions : [];
  return [right, ...(COMES_WITH[right] ?? [])].some((r) => rights.includes(r));
}

/** What it takes to make, change, run or delete a schedule of this kind. */
export function scheduleNeeds(type: unknown): string {
  return type === "restart" ? "restart" : type === "command" ? "console" : "backup";
}

/** What a section of a server's page needs before it can show anything: any one of these rights. */
const SECTION_NEEDS: Record<string, string[]> = {
  "": ["console"],
  files: ["files"],
  players: ["console"],
  world: ["files"],
  properties: ["files"],
  plugins: ["plugins"],
  mods: ["mods"],
  modpacks: ["mods"],
  shaders: ["files"],
  resourcepacks: ["files"],
  backup: ["backup", "restart", "settings"], // the schedules are there too, for whoever may restart or set up the server
  sftp: ["sftp"],
  playit: ["settings"],
  settings: ["settings"],
};

/** Whether somebody may open a section of a server's page. Who else may do something there is only for its owner to see. */
export function mayOpenSection(server: SharedServer | null | undefined, user: Someone | null | undefined, section: string): boolean {
  if (section === "subusers") return ownsServer(server, user);
  return (SECTION_NEEDS[section] ?? []).some((right) => hasServerAccess(server, user, right));
}
