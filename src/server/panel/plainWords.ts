const FULL = "There is no room left on the disk. Delete files or backups that nobody needs any more, then try again.";
const WORDS: Record<string, string> = {
  ENOSPC: FULL,
  EDQUOT: FULL,
  EROFS: "The disk cannot be written to. Whoever looks after the machine has to see to it.",
  EACCES: "The machine does not let the panel do this.",
  EPERM: "The machine does not let the panel do this.",
  ENOENT: "This file or folder is not there any more.",
  EISDIR: "This is a folder, not a file.",
  ENOTDIR: "This is a file, not a folder.",
  ENAMETOOLONG: "This name is too long.",
  EMFILE: "The panel has too many files open. Try again in a moment.",
};

/** Puts what the system says about a failure, as in "ENOSPC: no space left on device, open '/opt/…'", into words for people. */
export const inPlainWords = (message: string): string =>
  message.replace(/\b(E[A-Z]{3,}): [^,']+, \w+(?: '.*')?$/, (whole, code) => WORDS[code] ?? whole);
