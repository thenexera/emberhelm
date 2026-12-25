// Turns the panel's real readings into what the dashboard shows.
// Everything here is derived from its arguments: no invented values and no randomness.
import type { ServerSummary, SystemStats } from "./types";

/** Live CPU readings for one server: the latest, its limit, and the recent history. */
export interface ServerLoad {
  cpu: number;
  limitCpu: number;
  history: number[];
  /** Memory in use and its limit, in MB, when the server reported them. */
  ram?: number;
  limitRam?: number;
}

export type HostLevel = "ok" | "warn" | "down" | "unknown";

const GB = 1024 ** 3;

/** 2059320 -> "23d 20h", 19440 -> "5h 24m", 125 -> "2m". */
export function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const days = Math.floor(hours / 24);
  if (days > 0) return `${days}d ${hours % 24}h`;
  if (hours > 0) return `${hours}h ${minutes % 60}m`;
  return minutes > 0 ? `${minutes}m` : "<1m";
}

/** A size held in GB, which is how the API reports a server's disk use and disk limit. */
export function formatGb(gb: number | null | undefined): string {
  if (gb === null || gb === undefined) return "—";
  return gb < 1 ? `${(gb * 1024).toFixed(2)} MB` : `${gb.toFixed(2)} GB`;
}

interface HostReading {
  key: "cpu" | "memory" | "disk" | "uptime" | "containers";
  label: string;
  value: string;
  /** A few words of context, or "" when the host does not report them. */
  detail: string;
  /** 0 to 100 for readings that are a share of something, otherwise null. */
  share: number | null;
}

/** What the host measures, ready to show. Empty until the first reading arrives. */
export function hostReadings(stats: SystemStats | null): HostReading[] {
  if (!stats) return [];
  const readings: HostReading[] = [
    { key: "cpu", label: "CPU", value: `${stats.cpuUsage}%`, detail: stats.cores ? `${stats.cores} cores` : "", share: stats.cpuUsage },
  ];

  const total = stats.totalMemory ? Math.round(stats.totalMemory / GB) : 0;
  const used = stats.totalMemory && stats.freeMemory !== undefined ? Math.round((stats.totalMemory - stats.freeMemory) / GB) : null;
  readings.push({
    key: "memory", label: "Memory", value: `${stats.ramUsage}%`,
    detail: total ? (used !== null ? `${used} of ${total} GB in use` : `of ${total} GB`) : "",
    share: stats.ramUsage,
  });

  if (stats.diskTotal) {
    const free = Math.round((stats.diskTotal - (stats.diskUsed ?? 0)) / GB);
    readings.push({ key: "disk", label: "Disk", value: `${stats.diskUsage ?? 0}%`, detail: `${free} GB free`, share: stats.diskUsage ?? 0 });
  }
  if (stats.uptime) readings.push({ key: "uptime", label: "Host uptime", value: formatDuration(stats.uptime), detail: "", share: null });
  if (stats.totalContainers) {
    readings.push({ key: "containers", label: "Containers", value: `${stats.activeContainers ?? 0} of ${stats.totalContainers} running`, detail: "", share: null });
  }
  return readings;
}

/** How many readings in a row have to be high before the processor counts as busy: a moment's work is no news. */
export const BUSY_READINGS = 3;

/**
 * The top bar's host status. `reachable` is false when the panel did not answer the last check, `recentCpu` holds
 * the latest readings of the processor, the newest last.
 */
export function hostStatus(stats: SystemStats | null, reachable: boolean, recentCpu: number[] = []): { level: HostLevel; label: string; detail: string } {
  if (!reachable) return { level: "down", label: "Panel not responding", detail: "The panel did not answer the last status check." };
  if (!stats) return { level: "unknown", label: "Checking host", detail: "Waiting for the first reading." };

  const disk = stats.diskUsage ?? 0;
  const detail = `CPU ${stats.cpuUsage}%, memory ${stats.ramUsage}%, disk ${disk}%`;
  if (disk >= 90) return { level: "warn", label: "Disk almost full", detail };
  if (stats.ramUsage >= 90) return { level: "warn", label: "Memory almost full", detail };
  const cpu = recentCpu.slice(-BUSY_READINGS);
  if (cpu.length === BUSY_READINGS && cpu.every((share) => share >= 90)) return { level: "warn", label: "Host busy", detail };
  return { level: "ok", label: "Host healthy", detail };
}

/** What a server's own page says while the machine under it is near its limits. Empty as long as it is not. */
export function hostStrain(stats: Pick<SystemStats, "cpuUsage" | "ramUsage"> | null): string {
  if (!stats) return "";
  const strained = [["CPU", stats.cpuUsage], ["memory", stats.ramUsage]].filter(([, share]) => Number(share) >= 90);
  return strained.length > 0 ? `The machine is busy: ${strained.map(([name, share]) => `${name} ${share}%`).join(", ")}` : "";
}

/**
 * One server's row on the dashboard. `load` is CPU use in percent of one core (null when there is
 * no measurement), `loadBar` is that as a share of the server's CPU limit, 0 to 100.
 */
export function serverReadings(
  server: Pick<ServerSummary, "status" | "startedAt">,
  load: ServerLoad | undefined,
  now: number
): { load: number | null; loadBar: number; uptime: string } {
  const online = server.status === "online";
  const measured = online && load ? load : null;
  const started = online && server.startedAt ? Date.parse(server.startedAt) : NaN;
  return {
    load: measured ? Math.round(measured.cpu) : null,
    loadBar: measured && measured.limitCpu > 0 ? Math.min(100, Math.round((measured.cpu / measured.limitCpu) * 100)) : 0,
    uptime: started <= now ? formatDuration((now - started) / 1000) : "—",
  };
}

/** The value the top row of lamps in a chart stands for: the limit, or a half or a quarter of it while no reading is above that. */
export function trendTop(readings: number[], limit: number): number {
  const peak = Math.max(0, ...readings);
  return [limit / 4, limit / 2, limit].find((top) => top > 0 && peak <= top) ?? (peak || 1);
}

/** How many of a column's `rows` lamps a reading lights. */
export const lampsLit = (value: number, top: number, rows: number) =>
  value > 0 ? Math.max(1, Math.min(rows, Math.round((value / top) * rows))) : 0;

/** The limits of all servers taken together, in GB and as a share of the machine in percent. Null until the machine is measured. */
export function setAside(servers: Pick<ServerSummary, "ram" | "disk">[], stats: SystemStats | null) {
  if (!stats?.totalMemory || !stats.diskTotal) return null;
  const sum = (key: "ram" | "disk") => servers.reduce((all, server) => all + (Number(server[key]) || 0), 0);
  const [memoryGb, diskGb] = [sum("ram"), sum("disk")];
  return {
    memoryGb, memory: Math.round((memoryGb * GB * 100) / stats.totalMemory),
    diskGb, disk: Math.round((diskGb * GB * 100) / stats.diskTotal),
  };
}

/** A server's memory as a share of the host's real memory, in percent. Null until that is known. */
export function memoryFootprint(ramGb: number, hostMemoryBytes: number | undefined): number | null {
  if (!hostMemoryBytes || hostMemoryBytes <= 0) return null;
  return Math.round(((ramGb * GB) / hostMemoryBytes) * 100);
}
