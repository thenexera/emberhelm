import { EventEmitter } from "events";

/**
 * What one part of the panel tells the others, and what the open pages are told: "log", "clear_logs" and "status" about a
 * server, "settings_updated" and "system_update_started" about the panel.
 */
export const panelEvents = new EventEmitter();
