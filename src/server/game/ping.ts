// Asks a Minecraft server for its status, the way the server list in the game does.
import fs from "fs";
import net from "net";
import os from "os";

function encodeVarInt(value: number): Buffer {
  const bytes: number[] = [];
  let v = value >>> 0;
  while ((v & ~0x7f) !== 0) {
    bytes.push((v & 0x7f) | 0x80);
    v >>>= 7;
  }
  bytes.push(v);
  return Buffer.from(bytes);
}

function readVarInt(buf: Buffer, offset: number): { value: number; next: number } | null {
  let numRead = 0;
  let result = 0;
  let read = 0;
  do {
    if (offset + numRead >= buf.length) return null;
    read = buf[offset + numRead];
    result |= (read & 0x7f) << (7 * numRead);
    numRead++;
    if (numRead > 5) return null;
  } while ((read & 0x80) !== 0);
  return { value: result, next: offset + numRead };
}

interface Answer {
  onlinePlayers: number;
  maxPlayers: number;
  latencyMs: number;
  versionName?: string;
  samplePlayers: string[];
}

/** The address of the machine as a container of its own network sees it, from what Linux writes in /proc/net/route. */
export function gatewayIn(routes: string): string | undefined {
  const gateway = routes.split("\n").map((line) => line.split("\t")).find(([, destination]) => destination === "00000000")?.[2];
  return gateway?.match(/../g)!.reverse().map((byte) => parseInt(byte, 16)).join(".");
}

/** Where the servers of this machine answer. A panel that runs in a container itself (docker-compose.yml) finds only its own programs at 127.0.0.1. */
const HERE = ["127.0.0.1"];
if (["/.dockerenv", "/proc/net/route"].every(fs.existsSync) && !os.networkInterfaces().docker0) {
  const machine = gatewayIn(fs.readFileSync("/proc/net/route", "utf8"));
  if (machine) HERE.push(machine);
}

/** Asks the server at this port of the machine for its status, as the server list in the game does. Null when none answers. */
export async function pingMinecraftServer(port: number, hosts = HERE): Promise<Answer | null> {
  for (const host of hosts) {
    const answer = await ask(port, host);
    if (answer) return answer;
  }
  return null;
}

function ask(port: number, host: string): Promise<Answer | null> {
  if (!port || port <= 0 || port > 65535) return Promise.resolve(null);
  return new Promise((resolve) => {
    const start = Date.now();
    const socket = new net.Socket();
    let settled = false;
    const done = (answer: Answer | null) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(answer);
    };

    socket.setTimeout(900);
    socket.on("timeout", () => done(null));
    socket.on("error", () => done(null));
    socket.on("close", () => done(null)); // hung up without a word, as a container does whose game is not listening yet

    const chunks: Buffer[] = [];
    socket.on("data", (chunk) => {
      chunks.push(chunk);
      const buf = Buffer.concat(chunks);
      const pktLen = readVarInt(buf, 0);
      if (!pktLen || buf.length < pktLen.next + pktLen.value) return;
      const pktId = readVarInt(buf, pktLen.next);
      if (!pktId || pktId.value !== 0x00) return done(null);
      const strLen = readVarInt(buf, pktId.next);
      if (!strLen || buf.length < strLen.next + strLen.value) return;
      try {
        const json = JSON.parse(buf.subarray(strLen.next, strLen.next + strLen.value).toString("utf8"));
        if (!json.version && !json.players) return done(null); // Forge, which says so while it is still starting
        const samplePlayers = Array.isArray(json.players?.sample)
          ? json.players.sample.map((p: any) => String(p.name)).filter(Boolean)
          : [];
        done({
          onlinePlayers: Number(json.players?.online ?? 0),
          maxPlayers: Number(json.players?.max ?? 0),
          latencyMs: Math.max(1, Date.now() - start),
          versionName: json.version?.name ? String(json.version.name) : undefined,
          samplePlayers,
        });
      } catch {
        done(null);
      }
    });

    socket.connect(port, host, () => {
      const hostBuf = Buffer.from(host, "utf8");
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(port, 0);
      const handshakeBody = Buffer.concat([
        Buffer.from([0x00]), // the kind of packet
        encodeVarInt(765), // the version of the protocol
        encodeVarInt(hostBuf.length),
        hostBuf,
        portBuf,
        Buffer.from([0x01]), // what comes next: a question for the status
      ]);
      const handshake = Buffer.concat([encodeVarInt(handshakeBody.length), handshakeBody]);
      const statusRequest = Buffer.from([0x01, 0x00]);
      socket.write(Buffer.concat([handshake, statusRequest]));
    });
  });
}
