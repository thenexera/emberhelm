// Small objects for rows in a list: the three dimensions of a world, and a machine that runs servers.
import { hash, smoothNoise } from "../world.mjs";
import { smoothNoise3 } from "../blocks.mjs";
import { sculpt } from "./software.mjs";

const tone = (hex, k) => "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
const grainy = (hex, x, y, z, by = 0.12, seed = 1) => tone(hex, 1 - by / 2 + hash(x, y, z, seed) * by);
const M = 15.5;
const STUDIO = { zenith: [0.17, 0.2, 0.27], horizon: [0.2, 0.23, 0.3], below: [0.1, 0.115, 0.15], moon: { dir: [-0.25, 0.8, 0.9], colour: [0.93, 0.96, 1], power: 1.55, spread: 0.1 } };
const object = (title, build, size = [2, 2, 2]) => ({ title, seed: 2, build(w) { build(w, size); const [x, y, z] = size; w.light(x + 1.4, y * 0.35, z * 0.9, { power: 4.5, colour: "#ffd9a8", radius: 0.6, group: 0 }); }, view: { az: 45, el: 28, fov: 14, pad: 0.03 }, sky: STUDIO, look: { exposure: 1.2, richness: 0.96, bloom: 0.6 } });

export const overworld = object("A small cube of the overworld", (w, size) => sculpt(w, "overworld", size, (x, y, z) => {
  const top = 13 + Math.round(smoothNoise(x / 9, y / 9, 3) * 5), pond = Math.hypot(x - 22, y - 21) < 6.4;
  if (z < 32 && x > 5 && x < 13 && y > 5 && y < 13) { const r = Math.hypot(x - 9, y - 9); if (z >= top && z < 23 && r < 1.7) return grainy("#6b4a2d", x, y, z); }
  const leaf = Math.max(Math.abs(x - 9), Math.abs(y - 9)); if (z >= 20 && z < 31 && leaf < (z < 27 ? 7 : 4.4) && !(leaf > 5.4 && hash(x, y, z, 4) < 0.35)) return ["#3f7336", "#569044", "#74ad56"][Math.floor(hash(x >> 1, y >> 1, z >> 1, 6) * 3)];
  if (x < 1 || y < 1 || x > 30 || y > 30) return 0; if (pond && z > 11) return 0; if (pond && z > 9 && z <= 11) return { c: z === 11 ? "#3f8fd0" : "#2d6fa8", gloss: 0.8, rough: 0.05 };
  if (z >= top) return z === top && !pond && hash(x, y, 9, 2) < 0.02 ? "#f3e27a" : 0; if (z === top - 1 || (z >= top - 3 && hash(x, y, z, 7) < 0.4)) return ["#5d9a3e", "#6aab47", "#79bb52"][Math.floor(hash(x, y, 1, 3) * 3)];
  return z < 5 + smoothNoise(x / 4, y / 4, 8) * 3 ? grainy("#6f7888", x >> 1, y >> 1, z >> 1, 0.24) : grainy("#7a5638", x >> 1, y >> 1, z >> 1, 0.26);
}));

export const nether = object("A small cube of the Nether", (w, size) => sculpt(w, "nether", size, (x, y, z) => {
  const u = y - 5, frame = x > 5 && x < 10 && u >= 0 && u < 20 && z >= 13; // a portal standing at the back
  if (frame && z < 32) { const edge = u < 4 || u > 15 || z < 16 || z > 28; if (edge) return x > 5 && x < 10 ? grainy("#2a1f3f", x >> 1, y >> 1, z >> 1, 0.4) : 0; return x > 6 && x < 9 ? { c: ["#8a3fe0", "#a45cf2", "#7a2fd0"][Math.floor(smoothNoise3(u / 3, z / 3, 1, 3) * 3)], glow: 1.6, glowColour: "#8a3fe0", group: 0 } : 0; }
  if (x < 1 || y < 1 || x > 30 || y > 30) return 0; const lava = Math.hypot(x - 22, y - 21) < 6.6 + smoothNoise(x / 3, y / 3, 2) * 1.4, spill = x > 26 && Math.abs(y - 21) < 3.4;
  const top = 13 + (lava || spill ? 0 : Math.round(smoothNoise(x / 6, y / 6, 5) * 2)); if (z >= top) return 0;
  if ((lava && z > 10) || (spill && x === 30 && z > 3)) return z > 11 && lava ? 0 : { c: hash(x >> 1, y >> 1, z >> 1, 3) < 0.4 ? "#ffcf5a" : "#ff8a24", glow: 2.6, glowColour: "#ff7a1c", group: 0 };
  const n = smoothNoise3(x / 3, y / 3, z / 3, 9); return n > 0.66 && z < 10 ? { c: "#ffb14a", glow: 0.9, glowColour: "#ff9a3a", group: 0 } : grainy(n < 0.36 ? "#4a1a1c" : "#7a2b2c", x >> 1, y >> 1, z >> 1, 0.34);
}));

export const end = object("A small cube of the End", (w, size) => sculpt(w, "end", size, (x, y, z) => {
  const px = x - 9, py = y - 9; if (z >= 12 && z < 25 && Math.abs(px) < 4 && Math.abs(py) < 4) return grainy("#221a34", x >> 1, y >> 1, z >> 1, 0.5);
  if (z === 25 && Math.abs(px) < 3 && Math.abs(py) < 3) return "#4a4f5c"; const c = Math.abs(px) + Math.abs(py) + Math.abs(z - 28.5); if (c < 4) return { c: c < 2 ? "#fff0ff" : "#f49af2", glow: 2.6, glowColour: "#e070f0", group: 0 };
  const ex = x - 22, ey = y - 21; if (z >= 14 && z < 21 && Math.hypot(ex, ey, (z - 16.5) * 0.8) < 3.4) return { c: "#1c1430", gloss: 0.4, rough: 0.15, ...(hash(x, y, z, 5) < 0.12 ? { c: "#b56cf0", glow: 1, glowColour: "#a55cf0", group: 0 } : {}) };
  if (x < 1 || y < 1 || x > 30 || y > 30) return 0; const top = 13 + Math.round(smoothNoise(x / 7, y / 7, 11) * 2); if (z >= top || (z < 5 && smoothNoise3(x / 4, y / 4, z / 3, 2) > 0.5 + z * 0.04)) return 0;
  return grainy(smoothNoise3(x / 3, y / 3, z / 3, 6) > 0.62 ? "#c9c688" : "#dfdca6", x >> 1, y >> 1, z >> 1, 0.16);
}));

const STEEL = { c: "#8b93a3", metal: true, rough: 0.35 }, IRON = { c: "#454b59", metal: true, rough: 0.45 };
export const machine = object("A machine that runs servers", (w, size) => sculpt(w, "machine", size, (x, y, z) => {
  const dx = Math.abs(x - M), dy = Math.abs(y - M); if (dx > 12 || dy > 12 || z > 45) return 0; if (z < 3) return dx < 11 && dy < 11 ? IRON : 0; if (z > 42) return dx < 11 && dy < 11 ? STEEL : 0;
  const front = x === 27, side = y === 27, edge = (front && dy > 10) || (side && dx > 10) || (dx > 11 && dy > 11); if (edge) return STEEL; const slot = (z - 3) % 10, unit = Math.floor((z - 3) / 10);
  if (front) { if (slot === 9 || slot === 0) return IRON; if (slot > 2 && slot < 7 && y > 7 && y < 12) return { c: ["#8dffb0", "#ffd27a", "#8dffb0", "#7ad7ff"][unit], glow: 2.6, glowColour: ["#4bd28a", "#ffb43a", "#4bd28a", "#63c5f2"][unit], group: 0 }; return y > 14 && y < 25 && slot % 2 === 0 ? "#0c0f15" : "#262c38"; }
  if (side) return x > 7 && x < 24 && z > 8 && z < 40 && z % 4 < 2 ? "#0c0f15" : grainy("#363d4b", x, 1, z, 0.08); return grainy("#363d4b", x, y, z, 0.08);
}), [2, 2, 3]);
