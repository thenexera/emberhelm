/**
 * Whether a world was last saved by an older or a newer version than the server's. Compared number by number:
 * Minecraft counts by year since 26.1, so the second number alone would make 1.21 newer than 26.3.
 */
export function worldAge(world?: string, server?: string): "same" | "older" | "newer" | "unknown" {
  const [ours, theirs] = [world, server].map((version) =>
    /(\d+)\.(\d+)(?:\.(\d+))?/.exec(version ?? "")?.slice(1).map((part) => Number(part ?? 0)));
  if (!ours || !theirs) return "unknown";
  const at = ours.findIndex((part, i) => part !== theirs[i]);
  return at < 0 ? "same" : ours[at] < theirs[at] ? "older" : "newer";
}
