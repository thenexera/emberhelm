const PAGES: Record<string, string> = {
  "/": "Overview",
  "/servers": "Servers",
  "/machine": "Machine",
  "/admin/servers": "All servers",
  "/admin/settings": "Settings",
  "/api-keys": "API keys",
  "/account": "Your account",
};

/** Where you are, for the top bar. A server's pages carry the server's own name once the list has arrived. */
export function sectionOf(path: string, servers: { id: string; name: string }[] | null | undefined): { label: string; to?: string } {
  if (path === "/servers/create") return { label: "New server", to: "/servers" };
  if (path.startsWith("/servers/")) {
    const id = path.split("/")[2];
    return { label: servers?.find((s) => s.id === id)?.name || "Server", to: "/servers" };
  }
  return { label: PAGES[path] ?? "" };
}
