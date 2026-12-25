import { useEffect, useState } from "react";
import axios from "axios";
import type { ServerSummary } from "../lib/types";
import type { ServerLoad } from "../lib/telemetry";

const POLL_MS = 5_000;
const HISTORY = 24;
const AT_ONCE = 4;

/** Measured CPU load of the servers that are online, with a short history of each for the load chart. */
export function useServerLoads(servers: ServerSummary[]): Record<string, ServerLoad> {
  const [loads, setLoads] = useState<Record<string, ServerLoad>>({});
  const onlineIds = servers.filter((s) => s.status === "online").map((s) => s.id).join(",");

  useEffect(() => {
    if (!onlineIds) {
      setLoads({});
      return;
    }
    const ids = onlineIds.split(",");
    let alive = true;
    let timer: number | undefined;

    const measure = async () => {
      if (document.visibilityState === "visible") {
        const readings: Record<string, { cpu: number; limitCpu: number; ram?: number; limitRam?: number }> = {};
        // A few at a time: each reading makes the panel take a fresh sample from that server.
        for (let i = 0; i < ids.length && alive; i += AT_ONCE) {
          await Promise.all(ids.slice(i, i + AT_ONCE).map(async (id) => {
            try {
              const { data } = await axios.get(`/api/servers/${id}/stats`);
              if (data?.isRunning) readings[id] = { cpu: Number(data.cpu) || 0, limitCpu: Number(data.limitCpu) || 100, ram: Number(data.ram) || 0, limitRam: Number(data.limitRam) || undefined };
            } catch {}
          }));
        }
        if (!alive) return;
        setLoads((previous) => {
          const next: Record<string, ServerLoad> = {};
          for (const id of ids) {
            const reading = readings[id];
            if (reading) next[id] = { ...reading, history: [...(previous[id]?.history ?? []), reading.cpu].slice(-HISTORY) };
            else if (previous[id]) next[id] = previous[id]; // one missed reading keeps the chart
          }
          return next;
        });
      }
      timer = window.setTimeout(measure, POLL_MS);
    };

    void measure();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [onlineIds]);

  return loads;
}
