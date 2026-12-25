// Scenes for the three things that change a world: how it looks (easel), how it is lit (prism) and what it can do (contraption).
import { defineShape, hash, smoothNoise3 } from "../world.mjs";
import { sculpt } from "./software.mjs";

const tone = (hex, k) => "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
const grainy = (hex, x, y, z, by = 0.12, seed = 1) => tone(hex, 1 - by / 2 + hash(x, y, z, seed) * by);
const wood = (x, y, z, hex = "#a47c4a") => grainy(hex, Math.floor(x / 5), Math.floor(y / 3), Math.floor(z / 3), 0.22, 3);
const scene = (title, build, view = {}, more = {}) => ({ title, seed: 5, build, view: { az: 45, el: 27, fov: 18, pad: 0.03, ...view }, look: { exposure: 1.6 }, ...more });
/** A patch of ground only two blocks thick, so that what stands on it can be big. */
const patch = (w, options) => {
  const g = w.island({ radius: 2.4, hills: 0, depth: 2, ragged: 0, ores: 0, ...options });
  for (const { x, y } of g.cells()) for (let z = -5; z < -1; z++) w.set(x, y, z, null);
  return g;
};
// Bare metal mirrors the night and goes black at this size, so these metals are polished paint.
const BRASS = { c: "#e3aa45", gloss: 0.5, rough: 0.24 }, BRASS_LIT = { c: "#f7d27c", gloss: 0.5, rough: 0.2 }, BRASS_DEEP = { c: "#a9772d", gloss: 0.4, rough: 0.3 };
const STEEL = { c: "#a9b1bf", gloss: 0.4, rough: 0.3 }, COPPER = { c: "#c8704a", gloss: 0.45, rough: 0.28 }, COPPER_LIT = { c: "#e79c74", gloss: 0.45, rough: 0.25 };

/* ── Easel ─────────────────────────────────────────────────────────────── */

const PICTURE = [ // one letter for each small square; a dot is bare canvas and a dash a pencil line
  "aaaaaaaa.a..",
  "aYYaaaaat...",
  "YYYYaattT.t.",
  "OYYOattTTT..",
  "bOObbtTTTT--",
  "bbbbbbbB.-..",
  "ggghggbBgg.g",
  "ghggggGBgg..",
  "GggrgGgG.g..",
];
const PAINT = { a: "#4aa9ee", b: "#8fd3f6", Y: "#ffd23c", O: "#ffae35", t: "#4fb052", T: "#2b7b40", B: "#80492a", g: "#74bf42", h: "#a6e05c", G: "#479436", r: "#ec4a5e" };
const greyStone = (x, y, z) => ["#5a616e", "#6a7280", "#79818f", "#8a929f"][Math.min(3, Math.floor((smoothNoise3(x / 3, y / 3, z / 2, 4) * 0.7 + hash(x, y, z, 6) * 0.3) * 4))];
const glaze = (a, b) => { const p = Math.abs(a - 7), q = Math.abs(b - 7), m = p + q; return { c: Math.max(p, q) > 6 ? "#f2e3bd" : m < 2 ? "#fff0c9" : m < 5 ? "#e8456a" : m < 7 ? "#ffbe38" : m > 10 ? "#2d5fd2" : "#14a6a4", gloss: 0.6, rough: 0.1 }; };
const DRIPS = [9, 9, 6, 6, 10, 11, 11, 7, 4, 4, 9, 10, 7, 7, 10];
/** A cube of 15 small cubes a side: 0 bare stone, 1 with glaze running down it, 2 glazed all over. */
const cube = (x, y, z, state) => {
  if (x < 0 || y < 0 || z < 0 || x > 14 || y > 14 || z > 14) return 0;
  const top = z === 14, a = top || y === 14 ? x : y, b = top ? y : z;
  return state === 0 || (state === 1 && z < DRIPS[y === 14 ? x : (y + 5) % 15]) ? greyStone(x, y, z) : glaze(a, b);
};

export const easel = scene("A half-painted picture on an easel, beside stones turning into tiles", (w) => {
  const g = patch(w, { radius: 2.9, wide: 1.25, seed: 9 });
  for (const { x, y } of g.cells()) if (hash(x, y, 3, 9) < 0.3) w.set(x, y, -1, "rock");
  sculpt(w, "easel", [5, 3, 4], (x, y, z) => {
    const front = 23 - Math.floor((z - 13) / 10), a = Math.abs(x - 33.5), d = y - front; // d: how far before the canvas
    if (x >= 4 && x < 64 && z >= 13 && z < 58) {
      const col = Math.floor((x - 4) / 5), row = 8 - Math.floor((z - 13) / 5), mark = PICTURE[row][col];
      if (PAINT[mark] && d > 0 && d < ("YOtTBr".includes(mark) ? 3 : 2)) return grainy(PAINT[mark], col, row, 1, 0.14);
      if (d === 0) return mark === "-" && z % 5 === 0 ? "#9c8b6a" : grainy("#e6d9bc", x, z, 0, 0.05);
      if (d < 0 && d > -3) return "#d3c4a0";
    }
    if (z >= 10 && z < 13 && a < 30 && d > -3 && d < 5) return wood(x, 0, z, "#bb8d53");
    if (z >= 58 && z < 61 && a < 5 && d > -7 && d < 2) return wood(x, 0, z, "#bb8d53");
    if (z < 59 && d > -7 && d < -2 && (Math.abs(a - 2 - (59 - z) * 0.36) < 2 || (z > 3 && z < 6 && a < 22 && d > -6 && d < -3))) return wood(0, x, z, "#b07f47");
    if (z >= 61 && x > 28 && x < 76 && y > 18 && y < 22) return wood(x, 0, z, "#bb8d53"); if (z >= 48 && z < 61 && x === 72 && y === 20) return BRASS;
    const back = 1 + z * 0.2; if (z < 58 && a < 1.7 && Math.abs(y - back) < 1.6) return wood(0, x, z, "#8a6236");
    return 0;
  }, -2, -2, 1);
  w.set(2, -1, 3, defineShape("easelLantern", (x, y, z) => { // hangs from the beam, over the paint pots
    const dx = Math.abs(x - 8), dy = Math.abs(y - 4), d = Math.max(dx, dy); if (z < 2 || (z > 11 && d > 0)) return 0; if (z === 2 || z === 10) return d < 4 ? BRASS : 0; if (z === 11) return d < 3 ? BRASS_DEEP : 0;
    return z > 11 ? BRASS : dx > 2 && dy > 2 && d < 4 ? BRASS : d < 3 ? { c: "#8a6232", glow: 5, glowColour: "#ffb457", lamp: true } : 0;
  }, { light: { at: [0.53, 0.28, 0.4], radius: 0.17, power: 8, colour: "#ffb557", group: 1 } }));
  w.light(1.1, 1.3, 3.8, { power: 3, colour: "#ffd9a0", radius: 0.4 });
  sculpt(w, "easelStones", [5, 2, 1], (x, y, z) => cube(x, y - 8, z, 0) || cube(x - 26, y - 13, z, 1) || cube(x - 53, y - 10, z, 2), -2, 1, 1);
  sculpt(w, "easelPots", [1, 1, 2], (x, y, z) => {
    if (z < 6) return Math.hypot(x - 7.5, y - 7.5) < 7 ? (z === 5 ? (Math.floor(Math.hypot(x - 7.5, y - 7.5)) % 2 ? "#a97b48" : "#c0915a") : grainy("#5d452c", x, y, z >> 2, 0.2)) : 0;
    for (const [px, py, c] of [[4, 11, "#e8456a"], [11, 11, "#ffbe38"], [11, 4, "#2d5fd2"]]) { const r = Math.hypot(x - px, y - py); if (r < 3.2 && z < 12) return z > 9 && r < 2.4 ? (z === 10 ? { c, gloss: 0.5, rough: 0.1 } : 0) : z === 11 || (z > 8 && hash(x, y, 0, 2) > 0.5) ? { c, gloss: 0.4, rough: 0.15 } : STEEL; }
    const t = z - 10; return t >= 0 && t < 17 && Math.abs(x - 10.6 + t * 0.3) < 0.9 && Math.abs(y - 10.6 + t * 0.12) < 0.9 ? (t > 12 ? "#ffbe38" : t > 10 ? STEEL : "#d39a5c") : 0;
  }, 2, -1, 1);
  w.light(2.8, 3.4, 3.2, { power: 4, colour: "#ffd9a8", radius: 0.5 });
  w.scatter(g, ["grass", "flowerRed", "flowerYellow", "flowerBlue"], 0.5); w.hangings(g, 0.35);
}, { az: 55, pad: 0.015 });

/* ── Prism ─────────────────────────────────────────────────────────────── */

const GLASS = ["gyb", "brg", "ybr", "gry"], TINT = { r: [1, 0.03, 0.03], y: [1, 0.46, 0.02], g: [0.03, 0.72, 0.12], b: [0.04, 0.2, 1] }; // rows from the sill up
const SILL = 5, SPRING = 18, ROWS = [SILL, 17, 28, 36.5, 99];
/** Whether a point `u` small cubes from the middle and `v` above the floor lies inside a pointed arch. */
const arch = (u, v, half) => (v < SPRING ? Math.abs(u) < half : Math.hypot(Math.abs(u) + 14, v - SPRING) < half + 14);
/** The colour of the glass at a point of the window; null on lead and stone. Each pane has a cut diamond in its middle. */
function glassAt(u, v, cut) {
  if (v < SILL || !arch(u, v, 18)) return null;
  const col = u < -6.2 ? 0 : u < 6.2 ? 1 : 2, row = ROWS.findIndex((top, i) => v < ROWS[i + 1]);
  if (Math.abs(Math.abs(u) - 6.2) < 0.55 || (row && v - ROWS[row] < 1)) return null;
  const colour = TINT[GLASS[row][col]], heart = Math.abs(Math.abs(u) - (col === 1 ? 0 : 12)) + Math.abs(v - (ROWS[row] + Math.min(ROWS[row + 1], 45)) / 2 - 0.5) < 3;
  return heart ? colour.map(cut) : colour;
}
const toHex = (rgb) => "#" + rgb.map((v) => Math.round(255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0")).join("");
/** A paint that shines with this much light of each colour. */
const shining = (c, rgb, more = {}) => { const top = Math.max(...rgb); return top < 0.02 ? { c, ...more } : { c, glow: Math.round(top * 40) / 40, glowColour: toHex(rgb.map((v) => Math.round((v / top) * 32) / 32)), ...more }; };

export const prism = scene("A lamp behind a window of coloured glass, and its colours on the floor", (w) => {
  const g = patch(w, { radius: 2.9, deep: 1.25, top: "hewn", under: "hewn", seed: 4 }), lamp = [-1.5, 0.5, 4.15], plane = -0.15;
  // The renderer lets light through glass but does not colour it, so where each pane's light lands is worked out here.
  const fall = (X, Y) => {
    const sum = [0, 0, 0], n = 12;
    for (let i = 0; i < n; i++) { const a = i * 2.4, r = 0.07 * Math.sqrt((i + 0.5) / n), ly = lamp[1] + r * Math.cos(a), lz = lamp[2] + r * Math.sin(a), t = (plane - X) / (lamp[0] - X); if (t < 0 || t > 1) continue; const c = glassAt((Y + t * (ly - Y) - 0.5) * 16, t * lz * 16, (v) => v * 1.35); if (c) for (let k = 0; k < 3; k++) sum[k] += c[k] / n; }
    return sum;
  };
  for (const { x, y } of g.cells()) w.set(x, y, 0, defineShape(`prismfloor:${x},${y}`, (i, j, k) => {
    if (k < 15) return true;
    const rim = i === 0 || j === 0 ? 1.1 : i === 15 || j === 15 ? 0.72 : 0.97 + hash(x * 16 + i, y * 16 + j, 1, 8) * 0.07, X = x + (i + 0.5) / 16, light = fall(X, y + (j + 0.5) / 16), top = Math.max(...light, 0.001);
    const stone = [0.66, 0.63, 0.56].map((v, n) => Math.min(1, v * rim * rim * (1 - 0.92 * Math.min(1, top * 1.4) * (1 - light[n] / top)))); // lit stone keeps little of any other colour
    return shining(toHex(stone), light.map((v) => v * (1.05 - 0.13 * X) * rim), { gloss: 0.1, rough: 0.3 });
  }, { like: "hewn" }));
  sculpt(w, "colourwindow", [1, 5, 4], (x, y, z) => {
    const u = y - 39.5, a = Math.abs(u); if (z < 4 && a < 29 && x > 4) return grainy(z === 3 ? "#e0dacd" : "#b9b3a7", x, y, z, 0.08);
    if (x < 8 || !arch(u, z, 25)) return 0;
    if (z >= SILL && arch(u, z, 18)) { if (x < 12 || x > 13) return 0; const c = glassAt(u, z + 0.5, (v) => v + (1 - v) * 0.16); return c ? shining(toHex(c.map((v) => v * 0.25)), c.map((v) => v * (1.05 + hash(y >> 1, z >> 1, 0, 3) * 0.4)), { gloss: 0.3, rough: 0.1 }) : "#3a3f4c"; }
    const joint = z < SPRING ? z % 6 === 0 : Math.floor(Math.atan2(z - SPRING, a + 14) * 40) % 7 === 0; return grainy(joint ? "#a09a8e" : arch(u, z, 19.5) || !arch(u, z, 23.6) ? "#efe9dc" : "#d6d0c3", x, y, z, 0.08);
  }, -1, -2, 1);
  sculpt(w, "tallamp", [1, 1, 5], (x, y, z) => {
    const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)), both = Math.abs(x - 7.5) > 4 && Math.abs(y - 7.5) > 4;
    if (z < 5) return d < 6 - (z > 2 ? 1 : 0) ? grainy("#b9b3a7", x, y, z, 0.08) : 0; if (z < 57) return d < (z % 18 < 3 ? 2.6 : 1.6) ? (z % 18 < 3 ? BRASS_LIT : BRASS_DEEP) : 0;
    if (z < 60) return d < 6 ? BRASS : 0; if (z < 71) return d < 6 && both ? BRASS : d < 5 ? { c: "#a07a48", glow: 4, glowColour: "#ffcb85", lamp: true } : 0; return d < 7 - (z - 71) * 1.2 ? BRASS : 0;
  }, -2, 0, 1);
  w.light(-1.5, 0.5, 5.1, { power: 15, colour: "#ffdcae", radius: 0.12 });
  // a clipped shrub in a stone pot, at the window's right foot
  sculpt(w, "shrub", [1, 1, 2], (x, y, z) => {
    const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); if (z < 8) return d < (z > 5 ? 5.6 : 4.6) ? (z === 7 && d < 4.6 ? "#4a3222" : grainy(z > 5 ? "#efe9dc" : "#cdc7ba", x, y, z, 0.08)) : 0; if (z < 11) return d < 1 ? "#5d452c" : 0;
    const n = smoothNoise3(x / 3, y / 3, z / 3, 7), r = Math.hypot(x - 7.5, y - 7.5, z - 17); return r < 6 + n * 1.8 ? (r > 5 && hash(x, y, z, 8) < 0.07 ? "#fff0f2" : ["#2f5f2e", "#3f7a38", "#559646", "#74b358"][Math.min(3, Math.floor(n * 2 + (z - 10) / 7))]) : 0;
  }, -1, -3, 1);
  w.light(3.4, 2.6, 3.8, { power: 5, colour: "#ffe9cf", radius: 0.5 });
  w.hangings(g, 0.35);
}, { az: 34, pad: 0.015 }, { sky: { moon: { power: 0.5 } } });

/* ── Contraption ───────────────────────────────────────────────────────── */

/** A cog seen face on: 0 outside, 1 tooth and rim, 2 spoke, 3 hub. */
const cog = (a, b, teeth, tip, root, turn) => {
  const r = Math.hypot(a, b), t = Math.atan2(b, a) - turn; if (r < tip * 0.22) return 3; if (r > tip) return 0;
  if (r > root) return Math.cos(t * teeth) > -0.15 + ((r - root) / (tip - root)) * 0.5 ? 1 : 0;
  return r > root - 3.6 ? 1 : Math.abs(Math.sin(t * 2.5)) * r < 2.2 ? 2 : 0;
};
/** A cube with brass edges, 13 small cubes a side, that fits the machine's socket. It shines once it is in. */
const plug = (x, y, z, c, glow = 0) => { if (Math.min(x, y, z) < 0 || Math.max(x, y, z) > 12) return 0; return [x, y, z].filter((v) => v < 1 || v > 11).length > 1 ? BRASS_LIT : { c, gloss: 0.4, rough: 0.1, glow, glowColour: c }; };
const ENAMEL = "#2f8a84", REACH = 27.6, LEAN = -0.26;

export const contraption = scene("A small machine with cogs, lamps and a button to press", (w) => {
  const g = patch(w, { flat: [{ x: 1, y: -1, r: 2.1 }, { x: -1, y: 1, r: 2.1 }], top: (x, y) => (hash(x, y, 1, 6) < 0.4 ? "hewnMossy" : "hewn"), under: "hewn", seed: 21 });
  sculpt(w, "contraption", [5, 3, 4], (x, y, z) => {
    if (z < 5) { const in_ = z === 4 ? 1 : 0; return x > 6 + in_ && x < 73 - in_ && y > 1 + in_ && y < 48 - in_ ? grainy(z === 4 ? "#8d95a5" : (x + (z >> 1) * 5) % 12 === 0 || (y + (z >> 1) * 5) % 12 === 0 ? "#525a69" : "#737b8b", x, y, z, 0.1) : 0; }
    // the cogs, and the rod that goes up from the big one
    const bx = x - 26, bz = z - 27, sx = bx - REACH * Math.cos(LEAN), sz = bz - REACH * Math.sin(LEAN);
    if (y >= 32 && y < 37) {
      const big = cog(bx, bz, 15, 20, 16, LEAN), small = cog(sx, sz, 8, 11.6, 7.8, LEAN + Math.PI - Math.PI / 8);
      if (big) return big === 3 ? STEEL : big === 1 ? (y === 36 && Math.hypot(bx, bz) > 18.4 ? BRASS_LIT : BRASS) : y < 35 ? BRASS_DEEP : 0;
      if (small) return small === 3 ? BRASS_DEEP : small === 1 || y < 35 ? STEEL : 0;
    }
    if ((Math.hypot(bx, bz) < 2.2 || Math.hypot(sx, sz) < 1.6) && y >= 29 && y < 39) return STEEL;
    // the body
    if (x >= 11 && x < 58 && y >= 6 && y < 30 && z < 37) {
      const edges = (x < 13 || x > 55) + (y < 8 || y > 27) + (z < 7 || z > 34), from = Math.max(Math.abs(x - 47), Math.abs(y - 18));
      if (from < 7 && z > 28) return 0; if (edges >= 2) return z === 36 || x === 57 || y === 29 ? BRASS : BRASS_DEEP; if (from < 9 && z === 36) return BRASS;
      return { c: grainy(ENAMEL, x, y, z, 0.05), gloss: 0.35, rough: 0.25 };
    }
    // the cube going in, and the arm that presses it down
    const cube = plug(x - 41, y - 12, z - 32, "#3fd6bc", 0.42); if (cube) return cube;
    const cy = Math.abs(y - 18), arm = 55 + (33 - x) * 0.16; if (x > 11 && x < 54 && cy < 2 && Math.abs(z - arm) < 2) return x < 14 || x > 51 ? BRASS : "#c04a34";
    if (Math.hypot(x - 47, y - 18) < (z < 47 ? 4.2 : 1.8) && z >= 45 && z < 54) return STEEL;
    if (Math.abs(x - 32.5) < 2.4 && cy < 3 && z < 56) return BRASS;
    if (Math.abs(x - 17 - (37 - z) * 0.05) < 1.2 && y >= 37 && y < 39 && z >= 28 && z < 59) return STEEL; if (Math.hypot(x - 16, z - 57.6) < 1.6 && y > 15 && y < 40) return STEEL;
    // three lamps on the right side
    if (x >= 58 && x < 62 && z > 22 && z < 34) for (let i = 0; i < 3; i++) { const r = Math.hypot(y - 9 - i * 8.5, z - 28); if (r < 3.7 && x < 59) return BRASS; if (r < 3 - (x - 59) * 0.8 && x > 58 && x < 61) return i === 2 ? { c: "#d9602c", glow: 1.5, glowColour: "#ff8f45" } : { c: "#b32a1e", gloss: 0.5, rough: 0.12, glow: 0.12, glowColour: "#ff3a20" }; }
    // the button, and the copper pipe from it to the machine
    const r = Math.hypot(x - 64, y - 38); if (z < 12 && r < 9) return z === 11 ? (r > 7.2 ? { ...BRASS_LIT, glow: 0.3, glowColour: "#ffc25a" } : BRASS) : z > 8 ? BRASS : r < 8 ? "#8d95a5" : 0; if (z < 16 && r < (z === 15 ? 6.4 : 7.2)) return { c: z === 15 && r > 5 ? "#ff6b58" : "#e8392a", gloss: 0.3, rough: 0.3, glow: 0.2, glowColour: "#ff3a20" };
    if ((Math.hypot(x - 64, z - 9) < 2.5 && y >= 11 && y < 31) || (Math.hypot(x - 64, y - 11) < 2.5 && z >= 9 && z < 20) || (Math.hypot(y - 11, z - 19) < 2.5 && x >= 58 && x < 66)) return y === 23 || y === 24 || z === 14 || x === 60 ? COPPER_LIT : COPPER;
    return 0;
  }, -2, -1, 1);
  sculpt(w, "spareplugs", [2, 3, 1], (x, y, z) => plug(x - 3, y - 6, z, "#3f8be0") || plug(x - 15, y - 22, z, "#8a5fe0"), -3, 1, 1);
  w.light(2.3, 0.66, 2.8, { power: 0.6, colour: "#ff9a50", radius: 0.12 }); w.light(3.4, 3.2, 4, { power: 5, colour: "#ffd9a8", radius: 0.5 });
  w.scatter(g, ["grass"], 0.2, { on: ["hewnMossy"] }); w.hangings(g, 0.2);
}, { pad: 0.015 });
