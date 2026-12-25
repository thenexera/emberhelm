import { isApp, isProxy, isVelocity } from "./software.ts";

/** From which version of the game on which Java is needed. The newest come first. */
const SINCE: [year: number, minor: number, java: string][] = [
  [21, 11, "25"], [20, 5, "21"], [18, 0, "17"], [17, 0, "16"], [13, 0, "11"], [0, 0, "8"],
];

/** The Java that a version of Minecraft or of a proxy runs with. Apps need none. */
export function getJavaVersionForMinecraft(version?: string, software?: string): string {
  if (isApp(software)) return "";
  if (isProxy(software)) return isVelocity(software) ? "21" : "17";
  const [major, year, minor = 0] = /^(\d+)\.(\d+)(?:\.(\d+))?/.exec(version ?? "")?.slice(1).map((part) => Number(part ?? 0)) ?? [];
  if (major !== 1) return "25"; // 26.1 and later, when it began to count by year, and "latest"
  return SINCE.find(([y, m]) => year > y || (year === y && minor >= m))![2];
}
