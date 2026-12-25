import { softwareLabel } from "../../shared/serverStatus";
import { sectionsOf } from "./serverSections";

/** A page the search can jump to. */
export interface Destination {
  id: string;
  title: string;
  subtitle: string;
  path: string;
  /** Other words people look for it by. */
  words?: string;
  /** Shown only to administrators and the owner, like the same pages in the menu. */
  adminOnly?: boolean;
}

const settings = (section: string, title: string, what: string, words: string): Destination =>
  ({ id: `nav-settings-${section}`, title, subtitle: what, words, path: `/admin/settings?section=${section}`, adminOnly: true });

const DESTINATIONS: Destination[] = [
  { id: "nav-overview", title: "Overview", subtitle: "Your servers and how this machine is doing", path: "/", words: "home start dashboard cpu memory disk slow" },
  { id: "nav-servers", title: "Servers", subtitle: "Every server you can open", path: "/servers", words: "list" },
  { id: "nav-machine", title: "Machine", subtitle: "How the machine that runs your servers is doing", path: "/machine", words: "host node cpu memory disk network" },
  { id: "nav-account", title: "Your account", subtitle: "Username, password and sign-in security", path: "/account", words: "profile login two-step 2fa code" },
  { id: "nav-create", title: "New server", subtitle: "Create a Minecraft server or another kind of server", path: "/servers/create", words: "add install", adminOnly: true },
  { id: "nav-all-servers", title: "All servers", subtitle: "Every server on the panel, whoever owns it", path: "/admin/servers", words: "suspend limits delete", adminOnly: true },
  { id: "nav-apikeys", title: "API keys", subtitle: "Keys that let other programs use the panel", path: "/api-keys", words: "token script", adminOnly: true },
  { id: "nav-settings", title: "Settings", subtitle: "Name, logo, colours and sign-in options for the whole panel", path: "/admin/settings", adminOnly: true },
  settings("branding", "Name and logo", "How the panel is called, and its mark", "rename title brand icon picture"),
  settings("appearance", "Appearance", "Colours and the view behind the pages", "theme color accent background blur picture"),
  settings("features", "Features", "Tunnels, sign-ups and the welcome tour", "register registration tutorial animation"),
  settings("auth", "Google sign-in", "Signing in with a Google account", "login firebase"),
  settings("users", "Users", "Everybody who can sign in to this panel", "people accounts friends invite role admin password"),
  settings("quotas", "Default limits", "How much each person may use", "quota memory ram cpu disk storage"),
  settings("runtime", "How servers run", "In containers, or straight on this machine", "docker process"),
  settings("playit", "Playit.gg tunnels", "Playing with friends without opening a port", "address forwarding agent"),
  settings("alerts", "Discord alerts", "Messages to a Discord channel", "webhook notifications"),
  settings("audit", "Audit log", "Who did what, and when", "history activity events"),
  settings("system", "Updates", "The panel's version", "upgrade new"),
];

/** The pages someone with this role may jump to. */
export function destinationsFor(role?: string | null): Destination[] {
  const isAdmin = role === "admin" || role === "owner";
  return DESTINATIONS.filter((destination) => isAdmin || !destination.adminOnly);
}

const split = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** Whether a word of the text begins with this one: "ram" is not looked for in the middle of "program". */
const says = (text: string, word: string) => split(text).some((said) => said.startsWith(word));

/** With nothing typed the pages of the menu are offered, and the sections of the settings are left out. */
export function matchesDestination({ title, subtitle, words = "", path }: Destination, query: string): boolean {
  const asked = split(query);
  if (!asked.length) return !path.includes("?");
  return asked.every((word) => says(`${title} ${subtitle} ${words}`, word));
}

interface SearchableServer {
  id: string;
  name: string;
  type?: string | null;
  version?: string | null;
  port?: number | null;
  ipAlias?: string | null;
}

/** True when the query appears in anything a person would recognise the server by. */
export function matchesServer(server: SearchableServer, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  const haystack = [
    server.name,
    server.id,
    softwareLabel(server.type, server.version),
    server.ipAlias,
    server.port,
  ].filter(Boolean).join("\n").toLowerCase();
  return haystack.includes(q);
}

/**
 * The sections of these servers that a query is about. A server's name may be part of it ("survival backup");
 * a name alone finds none, as the server itself is found by that.
 */
export function sectionsFor<S extends SearchableServer>(servers: S[], query: string, tunnels: boolean) {
  const asked = split(query);
  const called = (title: string) => Number(asked.some((word) => says(title, word)));
  return servers.flatMap((server) => {
    return sectionsOf(server.type, tunnels)
      .filter(({ title, what, words }) => {
        const about = asked.filter((word) => says(`${title} ${what} ${words}`, word));
        return about.length > 0 && asked.every((word) => about.includes(word) || says(server.name, word));
      })
      .map(({ title, path, what }) => ({ server, title, what, path: `/servers/${server.id}${path && `/${path}`}` }));
  }).sort((a, b) => called(b.title) - called(a.title));
}
