import { recordAuditEvent } from "../panel/audit.js";
import { saveServer } from "../store/servers.js";
import type { DiagnosticIssue } from "./diagnostics.js";

/** Says what the panel did to a server beyond what was asked. Its console page shows this until somebody has read it, and the list of what happened keeps it. */
export async function leaveNote(server: any, title: string, detail: string): Promise<void> {
  server.notes = [...(server.notes ?? []), { id: `note-${Date.now()}`, title, detail }];
  try {
    await saveServer(server.id, { notes: server.notes });
    await recordAuditEvent({
      action: "server_note", category: "server",
      targetId: server.id, targetName: server.name, details: `${title} ${detail}`, severity: "warning",
    });
  } catch (error: any) {
    console.warn(`A note was not saved: ${title} ${detail}`, error.message); // what it is about has happened all the same
  }
}

export const notesFor = (server: any): DiagnosticIssue[] =>
  (server.notes ?? []).map((note: any) => ({ ...note, severity: "warn", fixAction: note.id, fixLabel: "Understood" }));

export const forgetNote = (server: any, id: string) =>
  saveServer(server.id, { notes: (server.notes ?? []).filter((note: any) => note.id !== id) });
