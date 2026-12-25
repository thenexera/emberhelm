import { isGame, takesMods, takesPlugins } from "../../shared/software";

/** One tab of a server's page. */
interface ServerSection {
  path: string;
  title: string;
  /** What is on it, and other words people look for it by. */
  what: string;
  words: string;
  /** Which servers have it. Every server does when this is missing. */
  on?: (type: string | null | undefined, tunnels: boolean) => boolean;
}

export const SERVER_SECTIONS: ServerSection[] = [
  { path: "", title: "Console", what: "what it writes, how hard it works, and commands", words: "log chat start stop restart crash error lag slow cpu tps" },
  { path: "files", title: "Files", what: "everything in its folder", words: "upload download edit config jar folder" },
  { path: "players", title: "Players", what: "who is online, operators, whitelist and bans", words: "ban kick unban op admin friends", on: isGame },
  { path: "world", title: "Worlds", what: "download, reset or replace its world", words: "map seed nether end dimension import upload", on: isGame },
  { path: "properties", title: "Properties", what: "difficulty, game mode, player limit", words: "gamemode pvp motd message slots spawn view distance hardcore flight command blocks cracked offline online", on: isGame },
  { path: "plugins", title: "Plugins", what: "find and install plugins", words: "addon modrinth", on: takesPlugins },
  { path: "mods", title: "Mods", what: "find and install mods", words: "addon modrinth", on: takesMods },
  { path: "modpacks", title: "Modpacks", what: "install a whole set of mods", words: "addon modrinth", on: takesMods },
  { path: "shaders", title: "Shaders", what: "shader packs for its players", words: "graphics light", on: isGame },
  { path: "resourcepacks", title: "Resource packs", what: "textures and sounds for its players", words: "texture", on: isGame },
  { path: "backup", title: "Backups", what: "copies of its files, and schedules", words: "restore save schedule timer automatic daily restart" },
  { path: "sftp", title: "SFTP", what: "its files in a program on your computer", words: "ftp filezilla winscp password" },
  { path: "subusers", title: "Sub-users", what: "people who help with it", words: "friends access share permission invite" },
  { path: "playit", title: "Tunnel", what: "an address for friends without opening a port", words: "playit forwarding join", on: (_, tunnels) => tunnels },
  { path: "settings", title: "Settings", what: "version, memory, address and owner", words: "ram cpu limit slow update java startup crash port ip domain rename name delete" },
];

export const sectionsOf = (type: string | null | undefined, tunnels: boolean) => SERVER_SECTIONS.filter(({ on }) => !on || on(type, tunnels));
