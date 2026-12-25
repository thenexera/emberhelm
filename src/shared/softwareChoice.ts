// What the settings page shows as chosen. It is sent when somebody presses the button, so it must
// never hold a version or a Java that nobody asked for.
import { getJavaVersionForMinecraft } from "./minecraftJava.ts";
import { softwareLabel } from "./serverStatus.ts";
import { takesMods, takesPlugins } from "./software.ts";

/** `own` is the server's version while its own software is chosen, and null for any other software. */
export const versionToShow = (listed: string[], chosen: string, own: string | null): string =>
  chosen === own || listed.includes(chosen) ? chosen : own ?? listed[0] ?? "";

/** The versions to choose from. The server's own stays on offer when the catalogue has dropped it. */
export const withOwnVersion = (listed: string[], own: string | null): string[] =>
  !own || listed.includes(own) ? listed : [...listed, own];

/** The Java somebody picked by hand. The panel also stores the one it chose itself: that is not a pick. */
export const chosenJava = (server: { type?: string; version?: string; javaVersion?: string }): string =>
  !server.javaVersion || server.javaVersion === getJavaVersionForMinecraft(server.version, server.type) ? "" : server.javaVersion;

/** Why this software cannot run without a container, or nothing when it can. It has to be installed first, and its container does that. */
export const onlyInContainer = (type?: string): string =>
  ["FORGE", "NEOFORGE", "QUILT"].includes((type ?? "").toUpperCase()) ? `${softwareLabel(type)} only runs in a Docker container.` : "";

/** What this software loads from a folder. */
export const addonsOf = (type?: string): "plugins" | "mods" | "" =>
  !type ? "" : takesMods(type) ? "mods" : takesPlugins(type) ? "plugins" : "";
