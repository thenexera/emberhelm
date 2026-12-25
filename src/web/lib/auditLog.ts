export interface AuditEvent {
  id: string;
  timestamp: string;
  actorId: string;
  actorName: string;
  action: string;
  category: string;
  targetName?: string;
  details: string;
  ip?: string;
  severity: "info" | "warning" | "critical";
}

const IN_WORDS: Record<string, string> = {
  auth_login: "Signed in",
  auth_login_failed: "Failed to sign in",
  auth_2fa_failed: "Entered a wrong two-step code",
  auth_2fa_enabled: "Turned on two-step sign-in",
  auth_2fa_disabled: "Turned off two-step sign-in",
  auth_password_changed: "Changed their password",
  auth_rate_limited: "Blocked after too many sign-ins",
  register_rate_limited: "Blocked after too many sign-ups",
  user_registered: "Signed up",
  user_created: "Created an account",
  user_deleted: "Deleted an account",
  user_role_changed: "Changed somebody's role",
  user_password_set: "Set a new password for somebody",
  user_limits_changed: "Changed somebody's limits",
  access_given: "Gave somebody access to a server",
  access_removed: "Took away somebody's access to a server",
  server_owner_changed: "Gave a server another owner",
  api_key_created: "Created an API key",
  api_key_deleted: "Deleted an API key",
  settings_changed: "Changed the panel's settings",
  server_created: "Created a server",
  server_start: "Started a server",
  server_start_failed: "Could not start a server",
  server_stop: "Stopped a server",
  server_restart: "Restarted a server",
  server_version_changed: "Changed a server's software or version",
  server_linked: "Connected a server to a proxy",
  world_reset: "Reset a part of a world",
  world_imported: "Put in another world",
  addon_installed: "Installed an add-on",
  addon_removed: "Removed an add-on",
  modpack_installed: "Installed a modpack",
  server_delete: "Deleted a server",
  server_crash: "A server crashed",
  server_note: "Left a note about a server",
  server_suspended: "Suspended a server",
  suspension_lifted: "Lifted a suspension",
  suspension_ended: "A suspension ended",
  resources_updated: "Changed a server's limits",
  autorestart_updated: "Changed what happens after a crash",
  backup_created: "Made a backup",
  backup_deleted: "Deleted a backup",
  backup_restored: "Restored a backup",
  backup_cut_off: "A backup was cut off",
  schedule_backup_complete: "Made a scheduled backup",
  schedule_backup_failed: "A scheduled backup failed",
  schedule_restart_complete: "Ran a scheduled restart",
  schedule_task_failed: "A scheduled task failed",
  schedule_created: "Created a schedule",
  schedule_changed: "Changed a schedule",
  schedule_deleted: "Deleted a schedule",
  sftp_password_created: "Created a new SFTP password",
  sftp_login_failed: "Failed to sign in by SFTP",
  audit_cleared: "Cleared the audit log",
  record_restored: "Put back a list from its copy",
  record_damaged: "Found a damaged list",
  record_lost: "Found a list gone",
};

/** What was done, in words. An action this list does not know is shown by its own name. */
export function inWords(action: string): string {
  const plain = action.replace(/_/g, " ").trim();
  return IN_WORDS[action] ?? plain.charAt(0).toUpperCase() + plain.slice(1);
}

/** Whether the panel did it by itself. Somebody unknown at the sign-in page has no account either, but is not the panel. */
export const byPanel = (event: Pick<AuditEvent, "actorId" | "category">): boolean => event.actorId === "system" && event.category !== "security";

const dayOf = (when: Date) => new Date(when.getFullYear(), when.getMonth(), when.getDate());

/** Events, newest first, gathered under the day they happened on: today, yesterday, or its date. */
export function byDay(events: readonly AuditEvent[], now: Date, language?: string): { day: string; events: AuditEvent[] }[] {
  const days: { day: string; events: AuditEvent[] }[] = [];
  for (const event of events) {
    const when = dayOf(new Date(event.timestamp));
    const ago = Math.round((dayOf(now).getTime() - when.getTime()) / 86_400_000);
    const day = ago === 0 ? "Today" : ago === 1 ? "Yesterday"
      : when.toLocaleDateString(language, { weekday: "long", day: "numeric", month: "long", ...(when.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }) });
    const last = days[days.length - 1];
    if (last?.day === day) last.events.push(event);
    else days.push({ day, events: [event] });
  }
  return days;
}
