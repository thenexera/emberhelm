// The two things most pages need, loaded once and shared: the list of servers and the host's readings.
import { useSyncExternalStore } from "react";
import axios from "axios";
import { createPoller } from "./poller";
import type { ServerSummary, SystemStats } from "../lib/types";

export interface ServerRecord extends ServerSummary {
  description?: string;
  type?: string;
  ram?: number;
  runtimeType?: string;
  [key: string]: any;
}

const serversPoller = createPoller<ServerRecord[]>(
  async () => {
    const { data } = await axios.get("/api/servers");
    return Array.isArray(data) ? data : [];
  },
  { every: 5000, initial: [] }
);

const hostPoller = createPoller<SystemStats | null>(
  async () => (await axios.get<SystemStats>("/api/system/stats")).data,
  { every: 5000, initial: null }
);

/** Every server this person can see, refreshed every few seconds. */
export function useServers() {
  const { data, state } = useSyncExternalStore(serversPoller.subscribe, serversPoller.get, serversPoller.get);
  return { servers: data, state, refresh: serversPoller.refresh };
}

/** The host's own measurements, refreshed every few seconds. `stats` is null until the first arrives. */
export function useHostStats() {
  const { data, state } = useSyncExternalStore(hostPoller.subscribe, hostPoller.get, hostPoller.get);
  return { stats: data, state };
}

/** Called when the signed-in person changes, so nobody sees the previous person's list. */
export function forgetPanelData() {
  serversPoller.reset();
  hostPoller.reset();
}
