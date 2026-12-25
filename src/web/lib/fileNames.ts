/** Names of the things in one folder of the file manager. */
interface Item { name: string; isDirectory: boolean }

/** What to say when a name is already taken in this folder, or "" while it is free. `own` is the name of what is being renamed. */
export function nameTaken(name: string, here: Item[], own?: string): string {
  const wanted = name.trim().replace(/\/+$/, "").toLowerCase();
  const there = here.find((item) => item.name !== own && item.name.toLowerCase() === wanted);
  return there ? `There is already a ${there.isDirectory ? "folder" : "file"} called ${there.name} here.` : "";
}

/** "archive.zip", or "archive-2.zip" when that is taken, and so on. */
export function freeName(name: string, here: Item[]): string {
  let free = name;
  for (let n = 2; nameTaken(free, here); n++) free = name.replace(/(\.[^.]*)?$/, `-${n}$1`);
  return free;
}

/** Folders first, then files, each by name. */
export function inOrder<T extends Item>(items: T[]): T[] {
  return [...items].sort((a, b) => Number(b.isDirectory) - Number(a.isDirectory) || a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }));
}

/** Why something that was dropped or chosen cannot be unpacked, or "" when it can. */
export function archiveProblem(name: string, isFolder = false): string {
  if (isFolder) return `${name} is a folder. Zip it first, then drop the .zip here.`;
  return /\.(zip|tar|gz|tgz)$/i.test(name) ? "" : `${name} cannot be unpacked here. Use a .zip, .tar, .gz or .tgz file.`;
}
