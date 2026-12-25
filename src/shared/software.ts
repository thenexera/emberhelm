// What kind of program a server runs. Everything that depends on it asks here.
const upper = (type?: string | null) => String(type || "PAPER").toUpperCase();
const oneOf = (...names: string[]) => (type?: string | null) => names.includes(upper(type));

export const isNode = oneOf("NODEJS", "NODE");
export const isPython = oneOf("PYTHON", "PYTHON3");
/** An app that somebody has written, and no game. */
export const isApp = (type?: string | null) => isNode(type) || isPython(type);
/** Passes players on to other servers and has no world of its own. */
export const isProxy = oneOf("VELOCITY", "BUNGEECORD", "WATERFALL");
export const isVelocity = oneOf("VELOCITY");
/** A Minecraft server that players play on. */
export const isGame = (type?: string | null) => !isApp(type) && !isProxy(type);

export const takesMods = oneOf("FABRIC", "FORGE", "NEOFORGE", "QUILT");
export const takesPlugins = oneOf("PAPER", "PURPUR", "FOLIA", "SPIGOT", "BUKKIT", "VELOCITY", "BUNGEECORD", "WATERFALL");
