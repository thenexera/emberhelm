// Two scenes for pages about what is yours: your account (a small house) and the computer that runs the servers (a machine cabinet).
import { defineShape, hash } from "../world.mjs";
import { sculpt } from "./software.mjs";

const tone = (hex, k) => "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
const grainy = (hex, x, y, z, by = 0.12, seed = 1) => tone(hex, 1 - by / 2 + hash(x, y, z, seed) * by);
const scene = (title, build, view = {}) => ({ title, seed: 5, build, view: { az: 45, el: 27, fov: 18, pad: 0.03, ...view }, look: { exposure: 1.6 } });
/** A little round patch of ground, two blocks thick so that what stands on it fills the picture. `keep` cuts its outline. */
const patch = (w, radius, { keep = () => true, ...options } = {}) => {
  const g = w.island({ radius, hills: 0, depth: 2, ragged: 0.3, flat: [{ x: 0, y: 0, r: radius }], ores: 0, ...options });
  for (const { x, y } of g.cells()) { w.set(x, y, -2, null); if (!keep(x, y)) w.box(x, y, -1, x, y, 0, null); else if (hash(x, y, 1, 8) < 0.4) w.set(x, y, -1, "rock"); }
  return g;
};
// Bare metal mirrors the dark night and turns black at this size, so metals are polished paint.
const metal = (c, gloss = 0.35, rough = 0.32) => ({ c, gloss, rough });
const BRASS = metal("#dda23c", 0.5, 0.24), BRASS_DARK = metal("#a8742a", 0.4, 0.3), IRON = metal("#4a5160", 0.3, 0.4);
/** The panel's usual lantern with a softer flame, so that it does not outshine what it stands beside. */
const lamp = (power) => defineShape(`softlantern:${power}`, (x, y, z) => {
  const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5), d = Math.max(dx, dy);
  if (z === 0 || z === 7) return d < 4 ? IRON : 0; if (z === 8) return d < 3 ? IRON : 0; if (z === 9) return d < 1.6 ? IRON : 0; if (z > 9 || d > 4) return 0;
  return dx > 2.9 && dy > 2.9 ? IRON : d < 3 ? { c: "#8a6232", glow: d < 1.6 ? 6 : 3.4, glowColour: d < 1.6 ? "#ffc878" : "#ffa940", lamp: true } : 0;
}, { light: { at: [0.5, 0.5, 0.25], radius: 0.17, power, colour: "#ffb557", group: 1 } });

/* ── The house ─────────────────────────────────────────────────────────── */

// In small cubes, 16 to a block: x runs from the back (8) to the front wall (63), y across from 8 to 71, z up. The roof sticks out by 8.
const MID = 39.5, RIDGE = 82, PITCH = 1.06, EAVES = 40, DOOR = 8.5, ARCH = 23;
const TILES = ["#a53e2b", "#cb563a", "#dc694a", "#e8805c"], PAINTED = "#2f9a93", TRIM = "#e6d9be", TIMBER = "#8b5d36", PLASTER = "#e2d2b0", STONE = ["#8d95a3", "#a3abb8", "#b8bfca"];
const stone = (a, b, wide, high, seed) => { const row = Math.floor(b / high), at = a + (row % 2) * (wide >> 1), col = Math.floor(at / wide); return b % high === high - 1 || at % wide === 0 ? "#5d6472" : grainy(STONE[Math.floor(hash(col, row, 1, seed) * 3)], a, b, 0, 0.1); };
const timber = (along, across, seed = 3) => tone(TIMBER, 0.86 + hash(along >> 2, across, 0, seed) * 0.26);

function roof(x, y, z) {
  const d = Math.abs(y - MID), side = y > MID ? 1 : 2; if (d > EAVES || x > 71) return 0;
  const deck = RIDGE - d * PITCH;
  if (x < 3 || x > 68) return z < deck + 1.5 && z > deck - 7 ? (z > deck - 0.5 || z < deck - 5.6 ? tone(TRIM, 0.86) : TRIM) : 0; // barge boards
  if (d < 2.5 && z > RIDGE - 4 && z < RIDGE + (d < 1.5 ? 3 : 2)) return x % 8 === 0 ? TILES[0] : grainy(TILES[3], x >> 3, 1, side, 0.16);
  const row = Math.floor(d / 5), down = d - row * 5, at = x + (row % 2) * 3, across = at % 6, col = Math.floor(at / 6), top = RIDGE - row * 5 * PITCH - down * 0.55, edge = down > 4;
  if (z > top || z < deck - 5) return 0;
  if ((across === 5 && z > top - 1) || (edge && (across === 0 || across === 4) && z > top - 2)) return 0; // the joint, and the rounded lower corners
  if (z < deck - 3) return timber(x, z, 5);
  return down < 1 ? TILES[0] : grainy(TILES[Math.min(3, Math.floor(hash(col, row, side, 21) * 3) + (edge ? 1 : 0))], x, y, z, 0.06);
}

function chimney(x, y, z) {
  if (z < 56 || z > 95) return 0; const dx = Math.abs(x - 26.5), dy = Math.abs(y - 48.5), d = Math.max(dx, dy);
  if (z > 85 && z < 89) return d < 8.5 ? grainy(STONE[2], x, y, z, 0.1) : 0;
  if (z >= 89) return d < 5 ? (d < 3 && z > 92 ? { c: "#6b3a22", glow: 1.1, glowColour: "#ff8a3a", group: 1 } : d < 3 ? "#6b3a22" : grainy("#b8583d", x, y, z, 0.12)) : 0;
  return d < 7 ? stone(dx > dy ? y : x, z, 7, 5, 31) : 0;
}

/** The front of the house: a is how far left of the middle, z the height. Returns [paint, how far it stands out from the plaster]. */
function front(a, z) {
  const off = Math.abs(a), ring = z < ARCH ? off : Math.hypot(off, z - ARCH);
  if (ring < DOOR + 3.6 && z > 3) { const step = z < ARCH ? Math.floor(z / 4) : 6 + Math.floor((Math.atan2(z - ARCH, a) / Math.PI) * 7), joint = z < ARCH ? z % 4 === 3 : false; return [joint ? "#474e5c" : tone("#838b9a", step % 2 ? 1.06 : 0.84), 2]; }
  if (z < 6) return [stone(a + 64, z, 9, 6, 11), 1];
  if (off > 27) return [timber(z, a), 1];
  if (z > 40 && z < 45) return [timber(a, z), 1];
  if (z >= 45 && (off < 2 || Math.abs(z - 45 - off * 0.95) < 2.1)) return [timber(z, a), 1];
  return [grainy(PLASTER, a >> 1, z >> 1, 3, 0.07), 0];
}

/** The long side: b is the distance from the back wall. A lit window with painted shutters and a box of flowers. */
function side(b, z) {
  const u = b - 27.5, off = Math.abs(u), v = z - 13;
  if (off < 10 && v >= 0 && v < 18) {
    if (off > 8.4 || v < 1 || v > 16) return [TRIM, 1]; if (off < 1 || v === 9) return [tone(TRIM, 0.8), 0];
    const curtain = v > 9 && off > 3.5 + (16 - v) * 0.75, warm = 1.1 - Math.hypot(u, v - 7) / 24;
    return [{ c: "#6b4a26", glow: (curtain ? 0.7 : 1.55) * warm, glowColour: curtain ? "#ff7430" : "#ff9c34", group: 1 }, -1];
  }
  if (off < 18 && off > 10 && v >= 0 && v < 18) { const rim = off > 16.6 || off < 11.4 || v < 1 || v > 16 || v === 9; return [tone(PAINTED, rim ? 1.18 : v % 2 ? 0.78 : 1), 1]; }
  if (z < 6) return [stone(b, z, 9, 6, 12), 1];
  if (b < 5 || b > 50) return [timber(z, b), 1];
  return [grainy(PLASTER, b >> 1, z >> 1, 4, 0.07), 0];
}

const BLOOMS = ["#f2c84a", "#e8637a", "#f3ece2", "#e8637a", "#f0913e"];
/** Leaves with blossoms among them: r how far from the middle of the bush, 0 to 1. */
const bush = (x, y, z, r, blooms = 0.24) => r > 1 || (r > 0.8 && hash(x, y, z, 12) < 0.3) ? 0 : r > 0.72 && hash(x >> 1, y >> 1, z >> 1, 6) < blooms ? BLOOMS[Math.floor(hash(x >> 1, y >> 1, z >> 1, 7) * 5)] : grainy(["#3f7336", "#4f8a3c", "#5f9c48"][Math.floor(hash(x >> 1, y >> 1, z >> 1, 8) * 3)], x, y, z, 0.16);

function house(x, y, z) {
  const a = y - MID, off = Math.abs(a), deck = RIDGE - off * PITCH;
  const cover = roof(x, y, z) || (z > deck - 4 ? chimney(x, y, z) : 0); if (cover) return cover;
  const ring = z < ARCH ? off : Math.hypot(off, z - ARCH), open = ring < DOOR && z > 3;
  if (x > 63) { // in front of the wall: steps, the open door, a lamp and a bush beside it
    if (z < 2 && off < 15 && x < 78) return stone(y, x, 10, 7, 13);
    if (z < 4 && off < 12 && x < 72) return stone(y + 4, x, 8, 8, 14);
    if (x < 65 && !open && z > 3) { const [paint, out] = front(a, z); if (out > 1) return paint; }
    if (y > 27 && y < 31 && x < 79 && z > 4) { // the door, wide open
      const u = x - 71.5, h = z - ARCH, r = z < ARCH ? Math.abs(u) : Math.hypot(u, h); if (r > 7.6) return 0;
      if (Math.hypot(u, z - 24) < 2.6) return y === 29 ? { c: "#ffd98f", glow: 0.7, glowColour: "#ffc06a", group: 1 } : 0;
      if (r > 6.4) return tone(PAINTED, 0.72); if (y === 30 && (z === 9 || z === 10 || z === 18) && x < 76) return IRON; if (u > 4 && u < 6 && z > 13 && z < 16) return BRASS; return tone(PAINTED, x % 4 === 0 ? 0.74 : 1 + hash(x >> 2, z >> 3, 0, 4) * 0.1);
    }
    const lx = x - 67.5, ly = a - 19.5; // the lamp by the door
    if (Math.abs(ly) < 1 && z === 36 && x < 69) return IRON; if (Math.abs(ly) < 1 && Math.abs(lx) < 1 && z > 33 && z < 36) return IRON;
    const l = Math.max(Math.abs(lx), Math.abs(ly)); if (z > 24 && z < 34) { if (z === 25 || z === 33) return l < 3 ? IRON : 0; if (z === 32) return l < 4 ? IRON : 0; if (l < 3) return Math.abs(lx) > 2 && Math.abs(ly) > 2 ? IRON : { c: "#a07a48", glow: 2.6, glowColour: "#ffb450", lamp: true }; }
    return bush(x, y, z, Math.hypot((x - 69) / 6, (y - 64.5) / 7, z / 11));
  }
  if (y > 71) { // under the window: a box of flowers
    const u = x - 35.5; if (Math.abs(u) < 12 && y < 78 && z > 4 && z < 10) return y === 77 || Math.abs(u) > 11 || z === 5 ? timber(x, z, 8) : "#4a3324";
    if (Math.abs(u) < 11.5 && y < 79 && z >= 10 && z < 11 + hash(x >> 1, y >> 1, 2, 9) * 4) return z > 11 && hash(x >> 1, y >> 1, 1, 6) < 0.66 ? BLOOMS[Math.floor(hash(x >> 1, y >> 1, 3, 6) * 5)] : grainy("#4f8a3c", x, y, z, 0.3);
    return 0;
  }
  if (x < 8 || y < 8 || z > deck - 4) return 0;
  const wallX = x > 58 || x < 12, wallY = y > 67 || y < 12;
  if (!wallX && !wallY) { // the room, seen through the door
    if (z < 4) return x > 38 && x < 57 && off < 11 ? (off > 9 || x < 40 || x > 55 ? "#f0dcae" : (x + y) % 5 === 0 ? "#d9823f" : "#b8402f") : grainy("#c08a50", x >> 3, y >> 1, 0, 0.2);
    return 0;
  }
  if (open && x > 58) return 0; if (x < 59 && y < 68 && x > 10 && y > 10) return { c: "#f0b25a", glow: 1.7, glowColour: "#ff9a2e", group: 1 };
  if (x > 58) { const [paint, out] = front(a, z), edge = 62 + out; if (y > 70 && (off <= 27 || z < 6)) return y === 71 && z >= 6 && z <= 40 ? 0 : paint; return x <= edge ? paint : 0; }
  if (y > 67) { const [paint, out] = side(x - 8, z); return y <= 70 + out ? paint : 0; }
  return stone(x + y, z, 9, 6, 15);
}

export const home = scene("A small house with its door open and a light in the window", (w) => {
  const g = patch(w, 3.4, { seed: 7 });
  sculpt(w, "homehouse", [5, 5, 7], house, -3, -2, 1);
  w.light(-0.5, 0.5, 2.9, { power: 13, colour: "#ffa848", radius: 0.3 }); w.light(1.75, 1.75, 2.7, { power: 1.3, colour: "#ffb557", radius: 0.12 }); w.light(-0.7, 3.5, 2.2, { power: 1.6, colour: "#ffa84a", radius: 0.3 });
  const steps = [[1.35, 0.55, 0.5], [2.1, 1.05, 0.44], [2.45, 1.85, 0.42], [3.15, 2.35, 0.46], [2.75, 3.05, 0.36]]; // flat stones from the door toward the viewer
  sculpt(w, "homepath", [3, 4, 1], (x, y, z) => {
    if (z > 1) return 0; for (const [cx, cy, r] of steps) { const px = x / 16 + 1 - cx + 0.03, py = y / 16 - cy + 0.03, far = Math.hypot(px, py * 1.12) / r + (hash(x >> 2, y >> 2, 1, 3) - 0.5) * 0.16; if (far < (z ? 0.84 : 1)) return grainy(far > 0.86 ? "#8f8878" : "#c4b89d", x >> 1, y >> 1, z, 0.14); } return 0;
  }, 2, 0, 1);
  sculpt(w, "homepost", [1, 1, 2], (x, y, z) => { // the letterbox
    const dy = Math.abs(y - 6.5), dx = x - 8.5; if (z < 13) return dy < 1.6 && Math.abs(dx) < 1.6 ? timber(z, y, 6) : 0;
    const h = z - 13, round = h < 6 ? dy < 4.6 : Math.hypot(dy, h - 5.5) < 4.6; if (Math.abs(dx) < 7 && round) return x > 14 ? (h === 6 && dy < 3 ? "#16303a" : tone(PAINTED, 1.2)) : tone(PAINTED, x === 14 ? 0.8 : 1.02);
    return y === 12 && ((dx > -3 && dx < 0 && h > 3 && h < 13) || (dx > -3 && dx < 3 && h > 9 && h < 13)) ? "#e2574a" : 0;
  }, 3, -1, 1);
  w.set(2, -3, g(2, -3) ?? 1, "lanternPost"); w.set(2, -3, (g(2, -3) ?? 1) + 1, lamp(10));
  w.set(0, 3, 1, "flowerWhite"); w.set(-2, 3, 1, "flowerYellow"); w.set(1, 3, 1, "flowerPink");
  w.scatter(g, ["grass", "grass", "flowerWhite", "flowerPink"], 0.3); w.hangings(g, 0.35);
}, { az: 42, el: 23, pad: 0.01 });

/* ── The cabinet ───────────────────────────────────────────────────────── */

// In small cubes, inside the cabinet's own box: u runs across the front (0-43), b from the back to the front (0-29), v up (0-51).
const FRAME = "#414e67", PANEL = "#65738f", LIGHT = "#b4bfd2", ENAMEL = "#2c7680", SLOT = "#1b2430";
const steel = (hex, a, b) => metal(grainy(hex, a, b, 0, 0.06), 0.3, 0.35);
const led = (c, glow = 3.2) => ({ c, glow, glowColour: c, group: 1 });
const GREEN = "#1be270", AMBER = "#ff9c1c", BLUE = "#3492ff";

/** One drawer's face: s runs across (0-33), v up (0-7). Returns [paint, how far it stands out]. */
function drawer(k, s, v) {
  if (v > 7 || s < 0 || s > 33) return [SLOT, -2];
  if ((s === 2 || s === 31) && v > 0 && v < 7) return [v === 1 || v === 6 ? BRASS_DARK : BRASS, 2];
  if (v === 7 || s === 0) return [steel(LIGHT, s, k), 0]; if (v === 0 || s === 33) return [steel("#4a5670", s, k), 0];
  const plain = [steel(PANEL, s, v), 0]; if (s < 5 || s > 28) return plain;
  if (k === 4) { // a small screen with a pulse on it, and a gauge
    if (s < 19) { if (s === 5 || s === 18 || v === 1 || v === 6) return [metal("#36415a"), 0]; const beat = { 9: 4, 10: 5, 11: 2, 12: 4 }[s] ?? 3; return [v === beat ? led(GREEN, 3) : { c: "#12403a", glow: 0.35, glowColour: "#2fbf9a", group: 1, gloss: 0.4, rough: 0.1 }, -1]; }
    const dx = s - 24, dz = v - 3.5, r = Math.hypot(dx, dz); if (r < 2.7) return [Math.abs(dx - dz * 0.6) < 0.7 && dz > -0.6 ? "#a02c20" : { c: "#f2e6c8", glow: 0.4, glowColour: "#ffd9a0", group: 1 }, 0]; return r < 3.8 ? [BRASS, 1] : plain;
  }
  if (k === 3) { const n = Math.floor((s - 5) / 4), at = (s - 5) % 4; if (v === 1 || v === 6) return [steel("#55627c", s, v), 0]; return (v === 3 || v === 4) && (at === 1 || at === 2) ? [led([GREEN, GREEN, AMBER, GREEN, BLUE, GREEN][n]), 0] : plain; }
  if (k === 2) { if (s < 18) return s % 2 === 1 && v > 1 && v < 6 ? [SLOT, -1] : plain; const at = (s - 19) % 4; return v > 2 && v < 5 && s > 18 && (at === 0 || at === 1) ? [led([AMBER, GREEN, BLUE][Math.floor((s - 19) / 4)]), 0] : plain; }
  if (k === 1) { const bay = (s - 5) % 5, n = Math.floor((s - 5) / 5); if (n > 4 || bay === 4) return s === 28 ? plain : [SLOT, -1]; if (v === 6) return [bay === 1 || bay === 2 ? led(n === 3 ? AMBER : GREEN) : steel("#55627c", s, v), 0]; return v === 2 && (bay === 1 || bay === 2) ? [BRASS, 0] : [steel(v < 2 ? "#6d7a92" : LIGHT, s, v), 0]; }
  if (s < 21) return v % 2 === 0 ? [SLOT, -1] : plain; const r = Math.hypot(s - 24.5, v - 3.5); return r < 1.2 ? [led(BLUE), 0] : r < 3 ? [metal("#36415a"), 0] : plain;
}
/** The drawer that is out: a tray with a green board, small chips and gold contacts. */
function tray(s, v, b) {
  if (s < 1 || s > 32 || v > 6) return 0; if (s < 3 || s > 30 || v < 1) return steel(PANEL, s, b); if (v < 3) return grainy("#3a8f5c", s, b, 0, 0.14);
  const chip = s % 9 > 1 && s % 9 < 7 && b % 5 > 0; return v < 5 && chip ? (v === 4 && s % 9 === 4 ? led(s < 12 ? AMBER : GREEN, 1.6) : "#39435a") : v === 3 && s % 9 === 0 ? BRASS : 0;
}
/** The round vent on the roof: fins with light between them under a low dome. */
function vent(dx, dy, h) {
  const r = Math.hypot(dx, dy), a = Math.atan2(dy, dx); if (h < 2) return r < 11.5 ? steel(FRAME, dx, dy) : 0;
  if (h < 8) return r > 9.6 ? 0 : r > 7.4 ? (Math.cos(a * 14) > 0.1 ? steel(LIGHT, h, dx) : 0) : { c: "#2f8f8a", glow: 1.6, glowColour: "#2fdccb", group: 1 };
  const cap = h === 8 ? 10.8 : 10.8 - (h - 8) * (h - 8) * 0.75; return h < 12 && r < cap ? steel(h === 8 ? PANEL : ENAMEL, dx, dy) : h < 14 && r < 1.6 ? BRASS : 0;
}
/** A coil of cable on a brass hook, hung on the side wall; its loose end hangs down to a plug. */
function coil(out, c, h) {
  if (out < 0 || out > 4) return 0; if (Math.abs(c) < 1 && h > 7 && h < 11) return BRASS;
  if (c > 5 && c < 8 && h < 0 && h > -17 && out < 3 && out > 0) return h < -12 ? (h < -15 ? BRASS : "#39435a") : grainy("#d9742f", c, h >> 1, 0, 0.1);
  const r = Math.hypot(c, h * 0.9), ring = Math.floor((r - 4.6) / 2); if (r < 4.6 || r > 10.6) return 0; const across = (r - 4.6) % 2, high = 2.4 + (ring === 1 ? 1.4 : 0);
  if (Math.abs(c) < 1.6 && h < 0) return out < high + 0.6 ? "#39435a" : 0;
  return out < high - (across < 0.5 ? 1.2 : 0) ? tone(ring === 1 ? "#e9c25a" : "#d9742f", (across < 0.5 ? 0.62 : 1) * (1 + (hash(Math.floor(Math.atan2(h, c) * 6), ring, 0, 3) - 0.5) * 0.1)) : 0;
}

function cabinet(x, y, z) {
  if (z < 8) { // the plinth of cut stone
    const edge = Math.min(x - 10, 63 - x, y - 2, 43 - y); if (edge >= 0 && !(z === 7 && edge < 1)) return z === 7 || edge > 3 ? stone(x + 3, y + 5, 15, 15, 41) : stone(y > 42 ? x : y + 3, z, 15, 8, 42);
  }
  const u = x - 15, b = y - 8, v = z - 8; if (v < 0) return 0;
  if (v > 51) return vent(x - 36.5, y - 22.5, v - 52);
  const cu = Math.min(u, 43 - u), cb = Math.min(b, 29 - b), cv = Math.min(v, 51 - v), k = Math.floor((v - 4) / 9), inner = v - 4 - k * 9, s = u - 5;
  const bracket = [cu, cb, cv].sort((p, q) => p - q); if (cu >= -1 && cb >= -1 && (cu < 0 || cb < 0) && cu + cb > -2 && bracket[1] < 3 && bracket[2] < 8 && cv >= 0) return cv === 1 || bracket[2] === 6 ? BRASS_DARK : BRASS;
  if (u > 43) return coil(u - 44, b - 14.5, v - 19);
  if (cu < 0 || b < 0 || b > 40) return 0;
  const post = u < 4 || u > 39, bar = v < 4 || k > 4;
  if (!post && !bar && b > 25) {
    if (k !== 2) { const [paint, out] = drawer(k, s, inner); return b <= 28 + out && !(out === 2 && b === 29 && inner > 1 && inner < 6) ? paint : 0; }
    if (inner < 8 && b >= 35) { const [paint, out] = drawer(k, s, inner); return b <= 36 + out && !(out === 2 && b === 37 && inner > 1 && inner < 6) ? paint : 0; }
    return inner < 8 ? tray(s, inner, b) : b < 28 ? SLOT : 0;
  }
  if (b > 29) return 0;
  if (b > 28 && post && v % 9 === 4 && (u === 1 || u === 42)) return metal(LIGHT); // bolts
  if (u > 41 && b > 3 && b < 26 && !bar) { // the right side: an enamelled panel with louvres
    const rim = b === 4 || b === 25 || v === 4 || v === 48, slot = v > 31 && v < 46 && b > 6 && b < 23 && v % 3 === 0; return u === 43 ? (rim || slot ? 0 : metal(grainy(ENAMEL, b >> 1, v >> 1, 0, 0.08), 0.45, 0.2)) : slot ? SLOT : steel("#1f545c", b, v);
  }
  return steel(u === 0 || u === 43 || v === 51 || (post && (u === 3 || u === 40)) ? "#8793ab" : FRAME, x + y, z);
}

export const rack = scene("A machine cabinet with lit drawers", (w) => {
  const g = patch(w, 2.6, { top: "hewnPlate", under: "hewnMossy", seed: 21, keep: (x, y) => y < 2 || x === 0 || x === -1 });
  sculpt(w, "rackcabinet", [4, 3, 5], cabinet, -2, -2, 1);
  sculpt(w, "racktools", [2, 1, 1], (x, y, z) => { // a carrier of tools
    const u = x - 5, d = Math.abs(y - 8.5); if (u < 0 || u > 21) return 0;
    if (z > 9 && z < 12 && d < 1) return "#c79a5e"; if (u < 2 || u > 19) return z < 13 - Math.max(0, d - 1.5) * (z > 6 ? 1.8 : 0) && d < 5 ? grainy("#a8713c", y, z >> 1, 1, 0.2) : 0;
    if (z < 7 && d < 5 && (d > 4 || z < 1)) return z === 6 ? "#7b5029" : grainy("#a8713c", x >> 2, z >> 1, 0, 0.2);
    if (d > 1 && d < 4 && y > 8) { if (u > 3 && u < 6 && z < 12) return metal("#b9c3d4"); if (u > 2 && u < 7 && z >= 12 && z < 16 && !(z > 13 && (u === 4 || u === 5))) return metal("#b9c3d4"); if (u > 13 && u < 17 && z < 14 && z > 4) return z > 8 ? "#d8483a" : metal("#b9c3d4"); if (u === 10 && z < 12) return "#c79a5e"; if (u > 7 && u < 13 && z >= 12 && z < 15) return metal("#6d7a92"); }
    return 0;
  }, -2, 1, 1);
  w.set(2, 1, g(2, 1) ?? 1, lamp(7.5)); w.light(4.2, -0.6, 3.6, { power: 4, colour: "#ffe6c8", radius: 0.4 }); w.hangings(g, 0.4);
}, { az: 57, el: 21, pad: 0.01 });
