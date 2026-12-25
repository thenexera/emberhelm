/** Why a backup was made. The panel writes the reason at the start of the file's name. */
export function backupReason(filename: string): string {
  if (/^backup-/i.test(filename)) return "Made by hand";
  if (/^auto-backup-/i.test(filename)) return "Made by a schedule";
  if (/^pre_world_import_/i.test(filename)) return "Made before a world was imported";
  const from = /^pre-version-(.+)-\d+\.zip$/i.exec(filename)?.[1];
  if (from) return `Made before the software was changed${from === "old" ? "" : ` from ${from}`}`;
  return "";
}

/** When a backup was made. The panel writes it into the name, which stays true when the files move to another machine. Their time on the disk does not. */
export function backupTime({ filename, createdAt }: { filename: string; createdAt: string }): string {
  const written = /(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)-(\d{3})Z\.zip$/.exec(filename);
  const counted = /^pre-version-.*-(\d{13})\.zip$/.exec(filename);
  const named = written ? Date.parse(`${written[1]}T${written[2]}:${written[3]}:${written[4]}.${written[5]}Z`) : Number(counted?.[1]);
  return Number.isNaN(named) ? createdAt : new Date(named).toISOString();
}
