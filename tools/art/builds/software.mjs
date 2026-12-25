// One small object for each kind of software a server can run, shown beside its name when a server is made.
import { defineShape, hash, smoothNoise } from "../world.mjs";
import { smoothNoise3 } from "../blocks.mjs";

/** Sculpts something bigger than one block: fn(x, y, z) over size * 16 small cubes each way. */
export function sculpt(w, name, [nx, ny, nz], fn, ox = 0, oy = 0, oz = 0) {
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    let any = false; for (let z = 0; z < 16 && !any; z += 1) for (let y = 0; y < 16 && !any; y++) for (let x = 0; x < 16; x++) if (fn(x + i * 16, y + j * 16, z + k * 16)) { any = true; break; }
    if (any) w.set(ox + i, oy + j, oz + k, defineShape(`${name}:${i},${j},${k}`, (x, y, z) => fn(x + i * 16, y + j * 16, z + k * 16) || 0));
  }
}
const tone = (hex, k) => "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
const grainy = (hex, x, y, z, by = 0.1, seed = 1) => tone(hex, 1 - by / 2 + hash(x, y, z, seed) * by);
const M = 15.5; // the middle of a two-block sculpture

// Small things sit on dark panels at 44 pixels, so they get a stronger, plainer light than the islands.
const STUDIO = { zenith: [0.17, 0.2, 0.27], horizon: [0.2, 0.23, 0.3], below: [0.1, 0.115, 0.15], moon: { dir: [-0.25, 0.8, 0.9], colour: [0.93, 0.96, 1], power: 1.55, spread: 0.1 } };
const object = (title, build, size = [2, 2, 2]) => ({ title, seed: 2, build(w) { build(w, size); const [x, y, z] = size; w.light(x + 1.4, y * 0.35, z * 0.9, { power: 5.5, colour: "#ffd9a8", radius: 0.6, group: 0 }); }, view: { az: 45, el: 28, fov: 14, pad: 0.03 }, sky: STUDIO, look: { exposure: 1.2, richness: 0.96, bloom: 0.6 } });

export const paper = object("A stack of paper tied with a ribbon", (w, size) => sculpt(w, "paper", size, (x, y, z) => {
  if (z >= 24) { const d = Math.hypot(x - M, y - M); return z < 26 && d < 3.6 ? grainy("#b3312c", x, y, z) : 0; }
  const sheet = Math.floor(z / 2), dx = Math.round((hash(sheet, 1, 0, 4) - 0.5) * 3), dy = Math.round((hash(sheet, 2, 0, 4) - 0.5) * 3), ax = x - dx, ay = y - dy;
  if (z >= 22) return (Math.abs(x - M) < 2 || Math.abs(y - M) < 2) && x > 2 && x < 29 && y > 2 && y < 29 ? grainy("#a82f2b", x, y, z) : 0;
  if (ax < 3 || ax > 28 || ay < 3 || ay > 28) { const band = Math.abs(x - M) < 2 || Math.abs(y - M) < 2; return band && x > 0 && x < 31 && y > 0 && y < 31 && (ax < 3 ? ax > 1 : ax > 28 ? ax < 30 : true) && (ay < 3 ? ay > 1 : ay > 28 ? ay < 30 : true) ? grainy("#a82f2b", x, y, z) : 0; }
  return grainy(z % 2 ? "#cdbf9c" : hash(sheet, 3, 0, 4) < 0.3 ? "#e8dcbd" : "#f3ead2", x, y, sheet, 0.06);
}));

export const purpur = object("A carved violet block", (w, size) => sculpt(w, "purpur", size, (x, y, z) => {
  if (x < 3 || y < 3 || z < 3 || x > 28 || y > 28 || z > 28) return 0;
  const f = (a, b) => { const d = Math.max(Math.abs(a - M), Math.abs(b - M)); return d; };
  const onX = x === 28, onY = y === 28, onT = z === 28, d = onT ? f(x, y) : onX ? f(y, z) : onY ? f(x, z) : 13;
  const groove = (d > 9 && d < 11) || (d > 4 && d < 6);
  if (groove && (onX || onY || onT)) return 0;
  const inner = x === 27 || y === 27 || z === 27; if (d < 4 && (onX || onY || onT)) return { c: "#e2b8ff", glow: 0.7, glowColour: "#b974ff", group: 0 };
  return grainy(d > 11 ? "#a66bd0" : inner && !(onX || onY || onT) ? "#4f2b72" : "#8a4fb8", x, y, z, 0.14);
}));

export const folia = object("A small round tree", (w, size) => sculpt(w, "folia", size, (x, y, z) => {
  const r = Math.hypot(x - M, y - M); if (z < 14 && r < 2.6 + (z < 2 ? 1.5 : 0)) return grainy((x + y) % 3 ? "#6b4a2d" : "#54381f", x, y, z);
  const n = smoothNoise3(x / 5, y / 5, z / 5, 7), d = Math.hypot(x - M, y - M, (z - 20) * 1.15);
  if (z < 9 || d > 12.6 + (n - 0.5) * 7 || hash(x, y, z, 5) < 0.1) return 0;
  if (hash(x, y, z, 8) < 0.045 && d > 10) return "#f6d1de";
  return ["#2f5a2b", "#3f7336", "#569044", "#74ad56", "#98c86f"][Math.max(0, Math.min(4, Math.floor((z - 9) / 5 + n * 2 - 0.4)))];
}));

// Real metal mirrors the night around it and turns black at this size, so these metals are polished paint.
const BRASS = { c: "#e3aa45", gloss: 0.5, rough: 0.24 }, BRASS_DARK = { c: "#b98231", gloss: 0.45, rough: 0.3 };
export const spigot = object("A brass tap with a drop of water", (w, size) => sculpt(w, "spigot", size, (x, y, z) => {
  if (y < 5) return x > 3 && x < 28 && z > 3 && z < 30 ? grainy(z % 9 === 3 || (x + (Math.floor(z / 9) % 2) * 6) % 12 === 0 ? "#4b515e" : "#8790a0", x, y, z, 0.16) : 0;
  const a = Math.hypot(x - M, z - 19); if (y < 8 && a < 6.2) return BRASS_DARK; if (y < 22 && a < 3.7) return BRASS;
  if (y >= 20 && y < 28 && z >= 11 && z <= 22 && Math.hypot(x - M, y - 23.5) < (z < 13 ? 4.4 : 3.7)) return z < 13 ? BRASS_DARK : BRASS;
  if (z > 21 && z < 27 && Math.hypot(x - M, y - 14.5) < 1.8) return BRASS_DARK;
  if (z >= 27 && z < 30) { const r = Math.hypot(x - M, y - 14.5); if ((r > 5 && r < 7.6) || (r <= 5 && (Math.abs(x - M) < 1.2 || Math.abs(y - 14.5) < 1.2))) return { c: "#c23a30", gloss: 0.4, rough: 0.2 }; }
  const drop = Math.hypot(x - M, y - 23.5) - (z < 5 ? 2.9 - Math.abs(z - 3.4) * 0.5 : 2.6 - (z - 4) * 0.62); return z >= 1 && z < 9 && drop < 0 ? { c: "#58b6ea", gloss: 0.8, rough: 0.05, glow: 0.18, glowColour: "#58b6ea", group: 0 } : 0;
}));

export const fabric = object("A roll of woven cloth", (w, size) => sculpt(w, "fabric", size, (x, y, z) => {
  const r = Math.hypot(y - 13, z - 13), a = Math.atan2(z - 13, y - 13), weave = (x + (r > 11 ? Math.floor(a * 9) : y)) % 2 ? 1.06 : 0.92;
  if (x > 1 && x < 30 && r < 12.5) { if (r < 2.2) return "#5c4327"; if (x === 29 || x === 2) return Math.floor(r + a / 1.57) % 3 === 0 ? "#8f7a56" : "#dccba4"; return tone(x > 5 && x < 9 || x > 22 && x < 26 ? "#b5563f" : "#d9c79d", weave); }
  if (x > 1 && x < 30 && z < 3 && y >= 13 && y < 31) return tone(x > 5 && x < 9 || x > 22 && x < 26 ? "#b5563f" : "#d9c79d", weave); return 0;
}));

const PATCH = ["#b5483f", "#d8a13a", "#3f8f86", "#6a53a8", "#c96f8f", "#4f7fc0", "#6f9a4b", "#d9c79d"];
export const quilt = object("A folded patchwork quilt", (w, size) => sculpt(w, "quilt", size, (x, y, z) => {
  const layer = Math.floor(z / 8), h = z % 8, soft = (a) => Math.min(a - 1, 30 - a), edge = Math.min(soft(x), soft(y)); if (layer > 2 || edge < 0 || (h === 0 || h === 7) && edge < 2 || (h === 1 || h === 6) && edge < 1) return 0;
  const px = Math.floor((x + layer * 3) / 7), py = Math.floor((y + layer * 5) / 7), seam = (x + layer * 3) % 7 === 0 || (y + layer * 5) % 7 === 0;
  if (h === 7 || h === 0) { if (seam && layer === 2) return "#f0e6cd"; } const c = PATCH[Math.floor(hash(px, py, layer, 3) * PATCH.length)]; return seam ? tone(c, 0.72) : tone(c, (x + y + z) % 2 ? 1.05 : 0.94);
}));

const STEEL = { c: "#a3abba", gloss: 0.4, rough: 0.3 }, STEEL_DARK = { c: "#747d8f", gloss: 0.35, rough: 0.4 };
export const forge = object("An anvil and hammer", (w, size) => sculpt(w, "forge", size, (x, y, z) => {
  const dx = Math.abs(x - M), dy = Math.abs(y - M), r = Math.hypot(dx, dy), l = x - M;
  if (z < 8) return r < 13 ? grainy(z === 7 ? (Math.floor(r) % 3 === 2 ? "#6b4b2a" : "#9a7347") : r > 11.6 && (x + y) % 4 === 0 ? "#3b2817" : "#5a3f26", x, y, z) : 0;
  if (z < 10) return dx < 9 && dy < 6 ? STEEL_DARK : 0; if (z < 12) return dx < 7 && dy < 4.6 ? STEEL_DARK : 0; if (z < 16) return dx < 4.4 && dy < 3.4 ? STEEL_DARK : 0; if (z < 18) return dx < 7.6 && dy < 4.6 ? STEEL_DARK : 0;
  if (z < 24) { const taper = l > 6 ? (l - 6) * 0.62 : 0; return x > 1 && x < 31 && dy < 5.8 - taper && z >= 18 + taper * 0.7 ? (z === 23 ? { c: "#dfe4ec", gloss: 0.5, rough: 0.2 } : STEEL) : 0; }
  return 0;
}));

export const neoforge = object("A forge hearth with a hot fire", (w, size) => sculpt(w, "neoforge", size, (x, y, z) => {
  const brick = (a, b) => (b % 5 === 4 || (a + (Math.floor(b / 5) % 2) * 4) % 8 === 7 ? "#4a3630" : null);
  if (z >= 22) { const t = 10.5 - (z - 22) * 0.55; return Math.abs(x - M) < t && Math.abs(y - M) < t ? (z > 29 && Math.max(Math.abs(x - M), Math.abs(y - M)) < t - 2.4 ? { c: "#ff9a3c", glow: 1.4, glowColour: "#ff7a22", group: 0 } : grainy("#3a4150", x, y, z, 0.18)) : 0; }
  if (x < 2 || y < 2 || x > 29 || y > 29) return 0; if (z > 19 || z < 3) return grainy(z > 19 ? "#6c7484" : "#4c5361", x, y, z, 0.14);
  const mouthX = Math.abs(y - M) < 8 && z < 15 - Math.max(0, Math.abs(y - M) - 4), mouthY = Math.abs(x - M) < 8 && z < 15 - Math.max(0, Math.abs(x - M) - 4);
  const deepX = x > 20 && mouthX, deepY = y > 20 && mouthY; if (deepX || deepY) { const f = 5 + smoothNoise(x / 3, y / 3, 4) * 7; return z < f ? { c: "#ffb04a", glow: 3.4 - z * 0.12, glowColour: z < 6 ? "#ffc05a" : "#ff7a22", group: 0 } : 0; }
  if ((mouthX || mouthY) && x > 8 && y > 8) return { c: "#5a2a1c", glow: 0.5, glowColour: "#ff5a18", group: 0 };
  const side = x === 29 ? y : x; return brick(side, z) ?? grainy("#a4553f", side >> 2, z >> 2, 0, 0.24);
}));

export const bungeecord = object("A coil of bright cord", (w, size) => sculpt(w, "bungeecord", size, (x, y, z) => {
  const r = Math.hypot(x - M, y - M), a = Math.atan2(y - M, x - M);
  for (let k = 0; k < 3; k++) { const d = Math.hypot(r - 10.8, z - 4.6 - k * 7.4); if (d < 4.4) return Math.sin(a * 6 + (z - 4.6 - k * 7.4) * 0.5 + k) > 0.82 ? "#5a2f14" : grainy(d < 3.5 ? "#f0a040" : "#dd7d20", x, y, z, 0.06); }
  const h = Math.hypot(x - 26, z - 25.5); if (Math.abs(y - 15.5) < 2 && z > 21 && h > 2.2 && h < 5.4 && !(x < 25 && z < 25)) return { c: "#d5dbe5", gloss: 0.5, rough: 0.2 }; return 0;
}));

export const velocity = object("Two crystal arrowheads, one chasing the other", (w, size) => sculpt(w, "velocity", size, (x, y, z) => {
  if (y < 11 || y > 20) return 0;
  const t = Math.abs(z - M); if (t > 13) return 0;
  for (let k = 0; k < 2; k++) {
    const back = 27.5 - k * 13 - t * 0.86 - x; // how far behind the leading edge
    if (back < 0 || back > 8.4) continue;
    const edge = back < 1.7, lit = k === 0 ? 1 : 0.55;
    return { c: edge ? "#dffaff" : grainy(k === 0 ? "#45c3e6" : "#2b86b8", x, y, z, 0.12), gloss: 0.5, rough: 0.14, glow: (edge ? 1.5 : 0.2) * lit, glowColour: "#58d8ff", group: 0 };
  }
  return 0;
}));

export const nodejs = object("A small robot with green eyes", (w, size) => sculpt(w, "nodejs", size, (x, y, z) => {
  const dx = Math.abs(x - M), dy = Math.abs(y - M);
  if (z < 5) return dx < 6 && dy < 6 ? STEEL_DARK : 0;
  if (z < 25) { if (dx > 12 || dy > 12 || (dx > 11 && dy > 11)) { return z > 11 && z < 18 && ((dx < 14.5 && dy < 3.5) || (dy < 14.5 && dx < 3.5)) && (x < 4 || y < 4) ? STEEL : 0; }
    const front = x === 27, left = y === 27, rim = z === 5 || z === 24 || (front ? dy > 10 : left ? dx > 10 : false);
    const face = (a) => { const eye = z > 13 && z < 20 && Math.abs(Math.abs(a - M) - 5) < 2.2, smile = z > 8 && z < 11 && Math.abs(a - M) < 5.2; return eye || smile ? { c: "#a8ff9a", glow: 2.4, glowColour: "#5cf06a", group: 0 } : "#14211a"; };
    if (front && !rim) return face(y); if (left && !rim) return grainy("#4c9a58", x, y, z, 0.08); return grainy(rim ? "#6fbd74" : "#58a862", x, y, z, 0.08); }
  if (z < 29) return dx < 1.2 && dy < 1.2 ? STEEL : 0; return Math.hypot(dx, dy, z - 29.6) < 2.6 ? { c: "#b8ffab", glow: 2.2, glowColour: "#5cf06a", group: 0 } : 0;
}));

export const python = object("A coiled block-built snake", (w, size) => sculpt(w, "python", size, (x, y, z) => {
  const r = Math.hypot(x - M, y - M), a = Math.atan2(y - M, x - M), scale = (c, k) => tone(c, (Math.floor(a * 10) + z) % 3 === 0 ? k * 0.86 : k);
  if (z < 8) { const d = Math.hypot((r - 10.6) * 0.95, (z - 3.6) * 1.15); return d < 4.2 ? scale(z < 3 ? "#e9c65a" : "#3f7fc0", 1) : 0; }
  if (z < 15) { const d = Math.hypot((r - 7.4) * 0.95, (z - 11) * 1.2); return d < 3.9 ? scale(z < 10 ? "#2f6199" : "#f2c84a", 1) : 0; }
  if (z < 24 && Math.hypot(x - 14, y - 12 - (z - 15) * 0.55) < 3.6) return scale("#3f7fc0", 1.05);
  if (z >= 21 && z < 29 && x > 7 && x < 21 && y > 12 && y < 29 && !(z > 26 && (x < 9 || x > 19 || y > 26))) { if (z > 23 && z < 27 && y > 20 && y < 24 && (x === 20 || x === 8)) return "#10151d"; if (z > 23 && z < 26 && y === 28 && (x === 11 || x === 16)) return "#1d3f66"; return grainy(z < 23 ? "#f2c84a" : "#4a8bcd", x, y, z, 0.08); }
  if (z === 22 && Math.abs(x - 14) < 1.5 && y >= 29 && y < 32) return "#d8433c"; return 0;
}));

export const vanilla = object("A block of turf", (w, size) => w.box(0, 0, 0, 0, 0, 0, "turf"), [1, 1, 1]);
