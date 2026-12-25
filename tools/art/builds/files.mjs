// Small objects for the file list: a chest for a folder, and one object for each kind of file.
import { hash, smoothNoise } from "../world.mjs";
import { sculpt } from "./software.mjs";

const tone = (hex, k) => "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
const grainy = (hex, x, y, z, by = 0.12, seed = 1) => tone(hex, 1 - by / 2 + hash(x, y, z, seed) * by);
const M = 15.5; // the middle of a two-block sculpture
const STUDIO = { zenith: [0.17, 0.2, 0.27], horizon: [0.2, 0.23, 0.3], below: [0.1, 0.115, 0.15], moon: { dir: [-0.25, 0.8, 0.9], colour: [0.93, 0.96, 1], power: 1.55, spread: 0.1 } };
const object = (title, name, fn, size = [2, 2, 2]) => ({
  title, seed: 2,
  build(w) { sculpt(w, name, size, fn); const [x, y, z] = size; w.light(x + 1.4, y * 0.35, z * 0.9, { power: 5.5, colour: "#ffd9a8", radius: 0.6, group: 0 }); },
  view: { az: 45, el: 28, fov: 14, pad: 0.04 }, sky: STUDIO,
});
const STEEL = { c: "#d3d9e4", gloss: 0.4, rough: 0.25 }, BRASS = { c: "#e9b04a", gloss: 0.5, rough: 0.24 }, BRASS_DARK = { c: "#a8742a", gloss: 0.4, rough: 0.3 };
/** How far in from the edges of a face a point is, for faces of a box that runs from `lo` to `hi`. */
const inset = (a, b, lo, hi, bottom, top) => Math.min(a - lo, hi - a, b - bottom, top - b);

export const chest = object("A wooden chest", "chest", (x, y, z) => {
  if (y >= 30 && x > 11 && x < 20 && z > 11 && z < 21) return y === 30 || (x > 12 && x < 19 && z > 12) ? STEEL : 0;
  if (x < 2 || y < 2 || x > 29 || y > 29 || z > 26) return 0;
  const onX = x === 29, onY = y === 29, onTop = z === 26;
  if (!onX && !onY && !onTop) return "#4a2d15";
  const d = onTop ? inset(x, y, 2, 29, 2, 29) : inset(onX ? y : x, z, 2, 29, 0, 26);
  if (!onTop && z > 15 && z < 18) return z === 16 ? "#2a180b" : grainy("#5b381a", x, y, z);
  if (d < 3) return grainy("#5b381a", x, y, z, 0.2);
  const plank = onTop ? y : z, joint = plank % 6 === 1;
  return grainy(joint ? "#7d4f26" : "#b77c42", x >> 1, y >> 1, z, 0.2);
});

export const jar = object("A glass jar full of light", "jar", (x, y, z) => {
  const cx = x - M, cy = y - M, r = Math.hypot(cx, cy);
  if (z >= 27) return z < 32 && r < 9 ? grainy(z === 27 ? "#5d3d1f" : "#a5733d", x, y, z, 0.24) : 0;
  const most = z < 2 ? 9.6 : z < 22 ? 11.6 : z < 25 ? 11.6 - (z - 21) * 1.15 : 7.6; if (r > most) return 0;
  const shine = Math.atan2(cy, cx); // along the left of the glass, where the moon falls
  if (z > 4 && z < 23 && r > most - 1.6 && shine > 1.86 && shine < 2.1) return { c: "#fff6df", glow: 0.7, glowColour: "#fff6df", group: 0 };
  if (z < 3) return "#7f95ab"; if (z > 21) return { c: "#8fa6bb", gloss: 0.6, rough: 0.08 }; if (z > 19) return { c: "#ffe09a", glow: 0.5, glowColour: "#ffc25a", group: 0 };
  const swirl = smoothNoise((shine + 4) * 2.2 + z / 7, z / 5, 5); const c = swirl > 0.62 ? "#ffc65c" : swirl > 0.36 ? "#f39a26" : "#cf6c12"; return { c, glow: 0.42, glowColour: c, group: 0 };
});

export const box = object("A sealed travelling box", "box", (x, y, z) => {
  const clamp = (a) => a > 11 && a < 20 && z > 11 && z < 24;
  if ((y === 31 && clamp(x)) || (x === 31 && clamp(y))) return z === 17 || z === 18 ? "#59616f" : STEEL;
  const lid = z > 17; if (z > 28 || z === 17) return z === 17 && x > 3 && y > 3 && x < 28 && y < 28 ? "#0f3338" : 0;
  const lo = lid ? 1 : 3, hi = lid ? 30 : 28; if (x < lo || y < lo || x > hi || y > hi) return 0;
  const onX = x === hi, onY = y === hi, onTop = z === 28; if (!onX && !onY && !onTop) return "#1c545a";
  const d = onTop ? inset(x, y, lo, hi, lo, hi) : inset(onX ? y : x, z, lo, hi, lid ? 18 : 0, lid ? 28 : 16);
  return grainy(d < 2 ? "#4aa3a8" : onTop && d > 6 && d < 9 ? "#205c62" : lid ? "#31838a" : "#286f76", x, y, z, 0.1);
});

export const book = object("A bound book", "book", (x, y, z) => {
  const cover = y > 20 || y < 11; if (y < 8 || y > 23) return y === 24 && ((x - M) ** 2 + (z - 17) ** 2) ** 0.5 < 5 ? (Math.hypot(x - M, z - 17) < 2.6 ? "#7c2420" : BRASS) : 0;
  if (x < 3 || x > 29 || z > 31) return 0;
  if (x < 6) return z % 9 === 4 ? BRASS : grainy("#8b2d28", x, y, z);
  if (cover) { const front = y === 23, d = inset(x, z, 3, 29, 0, 31); return front && ((d > 1 && d < 3) || (x > 24 && (z < 5 || z > 26))) ? BRASS : grainy(front ? "#b03b34" : "#8b2d28", x >> 1, y, z >> 1, 0.14); }
  if (x > 27 || z > 29 || z < 2) return 0; return grainy(y % 2 ? "#cdbf9c" : "#f6eed9", x, y, z, 0.06);
});

export const cog = object("A brass cog", "cog", (x, y, z) => {
  if (y < 11 || y > 20) return 0; const cx = x - M, cz = z - M, r = Math.hypot(cx, cz), turn = ((Math.atan2(cz, cx) / (Math.PI * 2)) * 8 + 8.25) % 1;
  if (r < 5.2) return y < 13 ? "#1b130a" : 0; if (r > 11.6 && (turn > 0.5 || r > 16.4)) return 0;
  return y === 20 && r > 11 && r < 11.9 ? 0 : r < 7.4 ? BRASS_DARK : BRASS;
});

export const painting = object("A framed painting", "painting", (x, y, z) => {
  if (z < 3 || z > 30 || y < 15 || y > 20) return 0; const d = inset(x, z, 0, 31, 3, 30);
  if (d < 4) return y > 19 && (d === 0 || d === 3) ? 0 : y > 18 && d === 3 ? BRASS : grainy("#8a5a2d", x >> 1, y, z >> 1, 0.24); if (y > 17) return 0; if (y < 17) return "#3a2816";
  const lit = (c, glow = 0.5) => ({ c, glow, glowColour: c, group: 0 }), hill = 13 + Math.round(smoothNoise(x / 5, 2, 4) * 7), near = 10 + Math.round(Math.sin(x / 4) * 1.6);
  if (z <= near) return lit(z === near ? "#6aab47" : "#3f7336"); if (z <= hill) return lit("#33507a"); if (Math.abs(x - 21) < 3 && Math.abs(z - 21) < 3) return lit("#fff2c4", 1.4);
  return lit(z < 19 ? "#ffbe78" : z < 23 ? "#f08a6a" : "#7a68b4", 0.6);
});

export const stone = object("A cut stone", "stone", (x, y, z) => {
  if (x < 2 || y < 2 || x > 29 || y > 29 || z > 27) return 0; const onX = x === 29, onY = y === 29, onTop = z === 27; const d = onTop ? inset(x, y, 2, 29, 2, 29) : inset(onX ? y : x, z, 2, 29, 0, 27);
  if ((onX || onY || onTop) && d > 3 && d < 6) return 0; const deep = !onX && !onY && !onTop; const n = smoothNoise((x + z) / 4, (y - z) / 4, 3);
  return grainy(deep ? "#4d5666" : d < 1 ? "#8b94a5" : n > 0.62 ? "#7b8596" : "#6b7587", x >> 1, y >> 1, z >> 1, 0.12);
});
