import ssh2 from "ssh2";
const { Server } = ssh2;
import crypto from "crypto";
import fs from "fs-extra";
import path from "path";
import bcrypt from "bcryptjs";
import { readJSON, updateJSON, writeJSON } from "../store/db.js";
import { recordAuditEvent } from "../panel/audit.js";
import { resolveWithin } from "./pathSafe.js";
import { O_CREAT, keepOpenWithin, makeFolderWithin, onEntries, onOpened, openWithin, ownerOf } from "./serverFolder.js";

export const SFTP_PORT = process.env.NODE_ENV === "production" ? 6868 : 6869;
const HOST_KEYS_DIR = path.join(process.cwd(), ".data", "ssh");
const SFTP_DB_FILE = "sftp_users.json";

const STATUS = {
  OK: 0,
  EOF: 1,
  NO_SUCH_FILE: 2,
  PERMISSION_DENIED: 3,
  FAILURE: 4,
  OP_UNSUPPORTED: 8,
} as const;

const OPEN_MODE = {
  READ: 0x00000001,
  WRITE: 0x00000002,
  APPEND: 0x00000004,
  CREAT: 0x00000008,
  TRUNC: 0x00000010,
  EXCL: 0x00000020,
} as const;

function mapOpenFlags(pflags: number): number {
  const canRead = (pflags & OPEN_MODE.READ) !== 0;
  const canWrite = (pflags & OPEN_MODE.WRITE) !== 0;
  let flags = canRead && canWrite
    ? fs.constants.O_RDWR
    : canWrite
      ? fs.constants.O_WRONLY
      : fs.constants.O_RDONLY;
  if (pflags & OPEN_MODE.CREAT) flags |= fs.constants.O_CREAT;
  if (pflags & OPEN_MODE.TRUNC) flags |= fs.constants.O_TRUNC;
  if (pflags & OPEN_MODE.APPEND) flags |= fs.constants.O_APPEND;
  if (pflags & OPEN_MODE.EXCL) flags |= fs.constants.O_EXCL;
  return flags;
}

function toAttrs(st: fs.Stats) {
  return {
    mode: st.mode,
    uid: st.uid,
    gid: st.gid,
    size: st.size,
    atime: Math.floor(st.atimeMs / 1000),
    mtime: Math.floor(st.mtimeMs / 1000),
  };
}

function formatLongname(name: string, st: fs.Stats): string {
  const isDir = st.isDirectory();
  const isLink = st.isSymbolicLink();
  const typeChar = isDir ? "d" : isLink ? "l" : "-";
  const perm = (m: number) =>
    ((m & 4) ? "r" : "-") + ((m & 2) ? "w" : "-") + ((m & 1) ? "x" : "-");
  const modeStr =
    typeChar +
    perm((st.mode >> 6) & 7) +
    perm((st.mode >> 3) & 7) +
    perm(st.mode & 7);
  const d = new Date(st.mtimeMs);
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const dateStr = `${months[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, " ")} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
  return `${modeStr} ${String(st.nlink || 1).padStart(3)} ${st.uid} ${st.gid} ${String(st.size).padStart(10)} ${dateStr} ${name}`;
}

function mapFsError(err: any): number {
  if (err?.code === "ENOENT" || err?.code === "ENOTDIR") return STATUS.NO_SUCH_FILE;
  if (err?.code === "EACCES" || err?.code === "EPERM") return STATUS.PERMISSION_DENIED;
  return STATUS.FAILURE;
}

function toVirtualPosix(rootDir: string, absPath: string): string {
  const rel = path.relative(rootDir, absPath).split(path.sep).join("/");
  return rel ? `/${rel}` : "/";
}

/** Rights and dates that a client gives to a file. */
async function applyAttrs(fd: number, attrs: any) {
  if (typeof attrs?.mode === "number") await fs.fchmod(fd, attrs.mode & 0o777);
  if (typeof attrs?.mtime === "number") await fs.futimes(fd, attrs.atime ?? attrs.mtime, attrs.mtime);
}

/** A folder can hold more files than fit into one answer, so its names are sent in portions. */
const NAMES_AT_ONCE = 100;

function attachSftpVirtualFs(sftpStream: any, rootDir: string) {
  let nextHandleId = 1;
  const openFiles = new Map<number, { fd: number }>();
  const openDirs = new Map<number, { folder: ReturnType<typeof keepOpenWithin>; names: string[] }>();

  const allocHandle = (): { id: number; buf: Buffer } => {
    const id = nextHandleId++;
    const buf = Buffer.allocUnsafe(4);
    buf.writeUInt32BE(id, 0);
    return { id, buf };
  };

  const readHandleId = (buf: Buffer): number => (buf?.length >= 4 ? buf.readUInt32BE(0) : -1);

  // With `itself`, the path is the file, folder or link of this name, and not what a link leads to.
  const safeResolve = (reqPath: string, itself = false): string | null => {
    const normalized = path.posix.normalize("/" + String(reqPath || "/"));
    return resolveWithin(rootDir, normalized, itself);
  };

  sftpStream.on("REALPATH", async (reqid: number, reqPath: string) => {
    try {
      await fs.ensureDir(rootDir);
      const target = safeResolve(reqPath);
      if (!target) return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
      const vPath = toVirtualPosix(rootDir, target);
      const st = await fs.stat(target).catch(() => null);
      sftpStream.name(reqid, [
        {
          filename: vPath,
          longname: st ? formatLongname(vPath, st) : `drwxr-xr-x 1 0 0 4096 Jan  1 00:00 ${vPath}`,
          attrs: st ? toAttrs(st) : undefined,
        },
      ]);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("STAT", async (reqid: number, reqPath: string) => {
    const target = safeResolve(reqPath);
    if (!target) return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
    try {
      const st = await fs.stat(target);
      sftpStream.attrs(reqid, toAttrs(st));
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("LSTAT", async (reqid: number, reqPath: string) => {
    const target = safeResolve(reqPath, true);
    if (!target) return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
    try {
      const st = await fs.lstat(target);
      sftpStream.attrs(reqid, toAttrs(st));
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("FSTAT", async (reqid: number, handle: Buffer) => {
    const entry = openFiles.get(readHandleId(handle));
    if (!entry) return sftpStream.status(reqid, STATUS.FAILURE);
    try {
      const st = await fs.fstat(entry.fd);
      sftpStream.attrs(reqid, toAttrs(st));
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("SETSTAT", async (reqid: number, reqPath: string, attrs: any) => {
    const target = safeResolve(reqPath);
    if (!target) return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
    try {
      await onOpened(rootDir, target, (fd) => applyAttrs(fd, attrs));
      sftpStream.status(reqid, STATUS.OK);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("FSETSTAT", async (reqid: number, handle: Buffer, attrs: any) => {
    const entry = openFiles.get(readHandleId(handle));
    if (!entry) return sftpStream.status(reqid, STATUS.FAILURE);
    try {
      await applyAttrs(entry.fd, attrs);
      sftpStream.status(reqid, STATUS.OK);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("OPENDIR", async (reqid: number, reqPath: string) => {
    const target = safeResolve(reqPath);
    if (!target) return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
    try {
      await fs.ensureDir(rootDir);
      const folder = keepOpenWithin(rootDir, target);
      const { id, buf } = allocHandle();
      openDirs.set(id, { folder, names: await fs.readdir(folder.path) });
      sftpStream.handle(reqid, buf);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("READDIR", async (reqid: number, handle: Buffer) => {
    const entry = openDirs.get(readHandleId(handle));
    if (!entry) return sftpStream.status(reqid, STATUS.FAILURE);

    try {
      const list = [];
      while (list.length < NAMES_AT_ONCE && entry.names.length > 0) {
        const name = entry.names.shift()!;
        const st = await fs.lstat(path.join(entry.folder.path, name)).catch(() => null);
        if (!st) continue;
        list.push({
          filename: name,
          longname: formatLongname(name, st),
          attrs: toAttrs(st),
        });
      }
      if (list.length === 0) return sftpStream.status(reqid, STATUS.EOF);
      sftpStream.name(reqid, list);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("OPEN", async (reqid: number, filename: string, pflags: number, attrs: any) => {
    const target = safeResolve(filename);
    if (!target) return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
    try {
      const flags = mapOpenFlags(pflags);
      if (flags & O_CREAT) await makeFolderWithin(rootDir, path.dirname(target));
      const mode = typeof attrs?.mode === "number" ? attrs.mode & 0o777 : 0o644;
      const fd = openWithin(rootDir, target, flags, mode);
      const { id, buf } = allocHandle();
      openFiles.set(id, { fd });
      sftpStream.handle(reqid, buf);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("READ", async (reqid: number, handle: Buffer, offset: number, length: number) => {
    const entry = openFiles.get(readHandleId(handle));
    if (!entry) return sftpStream.status(reqid, STATUS.FAILURE);
    const readLen = Math.min(Math.max(1, length), 65536);
    const buf = Buffer.allocUnsafe(readLen);
    try {
      const { bytesRead } = await fs.read(entry.fd, buf, 0, readLen, offset);
      if (bytesRead === 0) return sftpStream.status(reqid, STATUS.EOF);
      sftpStream.data(reqid, buf.subarray(0, bytesRead));
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("WRITE", async (reqid: number, handle: Buffer, offset: number, data: Buffer) => {
    const entry = openFiles.get(readHandleId(handle));
    if (!entry) return sftpStream.status(reqid, STATUS.FAILURE);
    try {
      // On a disk that is almost full, the first part may still fit.
      for (let done = 0; done < data.length;) {
        done += (await fs.write(entry.fd, data, done, data.length - done, offset + done)).bytesWritten;
      }
      sftpStream.status(reqid, STATUS.OK);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("CLOSE", async (reqid: number, handle: Buffer) => {
    const id = readHandleId(handle);
    const dir = openDirs.get(id);
    if (dir) {
      openDirs.delete(id);
      dir.folder.release();
      return sftpStream.status(reqid, STATUS.OK);
    }
    const entry = openFiles.get(id);
    if (!entry) return sftpStream.status(reqid, STATUS.FAILURE);
    openFiles.delete(id);
    try {
      await fs.close(entry.fd);
      sftpStream.status(reqid, STATUS.OK);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("REMOVE", async (reqid: number, reqPath: string) => {
    const target = safeResolve(reqPath, true);
    if (!target || target === path.resolve(rootDir)) return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
    try {
      await onEntries(rootDir, [target], (place) => fs.unlink(place));
      sftpStream.status(reqid, STATUS.OK);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("MKDIR", async (reqid: number, reqPath: string, attrs: any) => {
    const target = safeResolve(reqPath);
    if (!target) return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
    try {
      const mode = typeof attrs?.mode === "number" ? attrs.mode & 0o777 : 0o755;
      await onEntries(rootDir, [target], async (place) => {
        await fs.mkdir(place, { mode });
        const owner = ownerOf(path.dirname(place));
        if (owner) await fs.lchown(place, owner.uid, owner.gid);
      });
      sftpStream.status(reqid, STATUS.OK);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("RMDIR", async (reqid: number, reqPath: string) => {
    const target = safeResolve(reqPath, true);
    if (!target || target === path.resolve(rootDir)) return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
    try {
      await onEntries(rootDir, [target], (place) => fs.rmdir(place));
      sftpStream.status(reqid, STATUS.OK);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("RENAME", async (reqid: number, oldPath: string, newPath: string) => {
    const src = safeResolve(oldPath, true);
    const dst = safeResolve(newPath, true);
    if (!src || !dst || src === path.resolve(rootDir)) {
      return sftpStream.status(reqid, STATUS.PERMISSION_DENIED);
    }
    try {
      await onEntries(rootDir, [src, dst], (from, to) => fs.rename(from, to));
      sftpStream.status(reqid, STATUS.OK);
    } catch (err) {
      sftpStream.status(reqid, mapFsError(err));
    }
  });

  sftpStream.on("READLINK", (reqid: number) => sftpStream.status(reqid, STATUS.OP_UNSUPPORTED));
  sftpStream.on("SYMLINK", (reqid: number) => sftpStream.status(reqid, STATUS.OP_UNSUPPORTED));

  // A client that is done says so and waits for the same from here before it ends.
  sftpStream.on("end", () => sftpStream.end());

  sftpStream.on("close", () => {
    for (const entry of openFiles.values()) {
      fs.close(entry.fd).catch(() => {});
    }
    for (const { folder } of openDirs.values()) folder.release();
    openFiles.clear();
    openDirs.clear();
  });
}

const MAX_WRONG_TRIES = 10;
const WRONG_TRIES_MS = 5 * 60 * 1000;
/** When a wrong password came from which address, so that nobody can go on guessing. */
const wrongTries = new Map<string, number[]>();
const recentWrongTries = (address: string) => (wrongTries.get(address) ?? []).filter((at) => Date.now() - at < WRONG_TRIES_MS);

function noteWrongTry(address: string, username: string) {
  for (const known of [...wrongTries.keys()]) if (recentWrongTries(known).length === 0) wrongTries.delete(known);
  wrongTries.set(address, [...recentWrongTries(address), Date.now()]);
  if (recentWrongTries(address).length < MAX_WRONG_TRIES) return;
  recordAuditEvent({
    actorName: username,
    action: "sftp_login_failed",
    category: "auth",
    details: `${MAX_WRONG_TRIES} wrong passwords for SFTP from ${address}. It has to wait for a few minutes.`,
    ip: address,
    severity: "warning",
  }).catch(() => {});
}

/** The clients that are signed in, by server. */
const signedIn = new Map<string, Set<{ end(): unknown }>>();

/** A password that was replaced or removed must not go on working for somebody who is signed in with it. */
function endSessions(serverId: string) {
  for (const client of signedIn.get(serverId) ?? []) client.end();
}

// Initialize SSH keys and DB
export async function initSFTPServer() {
  await fs.ensureDir(HOST_KEYS_DIR);

  const hostKeyPath = path.join(HOST_KEYS_DIR, "host_rsa");
  if (!fs.existsSync(hostKeyPath)) {
    const { privateKey } = crypto.generateKeyPairSync("rsa", {
      modulusLength: 2048,
      publicKeyEncoding: { type: "spki", format: "pem" },
      privateKeyEncoding: { type: "pkcs1", format: "pem" },
    });
    fs.writeFileSync(hostKeyPath, privateKey);
  }

  if (!fs.existsSync(path.join(process.cwd(), ".data", SFTP_DB_FILE))) {
    await writeJSON(SFTP_DB_FILE, []);
  }

  const server = createSftpServer(fs.readFileSync(hostKeyPath));

  server.on("error", (err: any) => {
    console.error("SFTP does not work:", err?.message || err);
  });

  server.listen(SFTP_PORT, "0.0.0.0", () => {
    console.log(`SFTP is open on port ${SFTP_PORT}.`);
  });

  process.on("SIGTERM", () => server.close());
  process.on("SIGINT", () => server.close());
}

export function createSftpServer(hostKey: Buffer) {
  return new Server({ hostKeys: [hostKey] }, (client, { ip }) => {
    let sftpUser: any = null;

    client.on("authentication", async (ctx) => {
      try {
        if (ctx.method !== "password") {
          return ctx.reject(["password"]);
        }
        if (recentWrongTries(ip).length >= MAX_WRONG_TRIES) {
          ctx.reject();
          return client.end();
        }

        const users = (await readJSON(SFTP_DB_FILE)) || [];
        const user = users.find((u: any) => u.username === ctx.username);
        const match = user && await bcrypt.compare(ctx.password, user.passwordHash);
        if (!match) {
          noteWrongTry(ip, ctx.username);
          return ctx.reject();
        }

        wrongTries.delete(ip);
        sftpUser = user;
        const clients = signedIn.get(user.serverId) ?? new Set();
        signedIn.set(user.serverId, clients.add(client));
        client.on("close", () => clients.delete(client));
        ctx.accept();
      } catch (err) {
        console.error("Could not check who signs in over SFTP:", err);
        ctx.reject();
      }
    });

    client.on("ready", () => {
      client.on("session", (accept) => {
        const session = accept();
        session.on("sftp", (acceptSftp, rejectSftp) => {
          if (!sftpUser) return rejectSftp();
          const sftpStream = acceptSftp();
          const userDir = path.join(process.cwd(), ".data", "servers", sftpUser.serverId);
          attachSftpVirtualFs(sftpStream, userDir);
        });
      });
    });

    client.on("error", () => {});
  });
}

/** A new password for a server's files. `madeBy` is who gets to see it, and null when nobody does. */
export async function createSftpUser(serverId: string, madeBy: string | null = null) {
  const username = "srv_" + crypto.randomBytes(3).toString("hex");
  const password = crypto.randomBytes(8).toString("hex") + "!";
  const passwordHash = await bcrypt.hash(password, 10);

  const newUser = {
    id: crypto.randomUUID(),
    serverId,
    username,
    passwordHash,
    madeBy,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };

  await updateJSON<any[]>(SFTP_DB_FILE, (users) => {
    if (users?.some((u) => u.serverId === serverId)) throw new Error("SFTP user already exists for this server");
    return [...(users ?? []), newUser];
  });

  return { username, password };
}

export async function resetSftpPassword(serverId: string, madeBy: string | null = null) {
  const password = crypto.randomBytes(8).toString("hex") + "!";
  const passwordHash = await bcrypt.hash(password, 10);

  const users = await updateJSON<any[]>(SFTP_DB_FILE, (all) => {
    if (!all?.some((u) => u.serverId === serverId)) throw new Error("SFTP user not found");
    return all.map((u) => (u.serverId === serverId ? { ...u, passwordHash, madeBy, updatedAt: new Date().toISOString() } : u));
  });
  endSessions(serverId);

  return { username: users.find((u) => u.serverId === serverId).username, password };
}

export async function getSftpUser(serverId: string) {
  const users = (await readJSON(SFTP_DB_FILE)) || [];
  return users.find((u: any) => u.serverId === serverId);
}

export async function deleteSftpUser(serverId: string) {
  await updateJSON<any[]>(SFTP_DB_FILE, (users) => (users ?? []).filter((u) => u.serverId !== serverId));
  endSessions(serverId);
}
