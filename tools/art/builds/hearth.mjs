// Homes and strongholds: a windmill, a castle, an oasis temple, a cabin in the snow, a harbour and a manor in autumn.
import { slope, fence, defineShape, defineBlock, hash, smoothNoise, smoothNoise3 } from "../world.mjs";

/* ── Colours ───────────────────────────────────────────────────────────── */

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (v) => "#" + v.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("");
const tints = new Map();
/** A colour made lighter or darker, in small fixed steps so the list of paints stays short. */
const tint = (c, k) => { const q = Math.round(k * 25), id = c + q; let v = tints.get(id); if (!v) tints.set(id, (v = hex(rgb(c).map((x) => (x * q) / 25)))); return v; };

const PALE = ["#6c7382", "#838b9a", "#949cab", "#a4acba", "#b8bfcb"], WARM = ["#6f6251", "#8c7d69", "#9e8f79", "#afa089", "#c2b49d"];
const SLATE = ["#262c3a", "#38414f", "#465061", "#556073", "#6a7689"], SHINGLE = ["#2f2117", "#4a3424", "#5b422e", "#6c5039", "#846549"];
const GOLD = { c: "#e0ac42", metal: true, rough: 0.3 }, IRON = { c: "#3a3f4b", metal: true, rough: 0.5 };
/** Warm window glass, brightest in the middle. */
const lit = (warm = 1, c = "#ffb050") => ({ c: "#4a3a28", glow: Math.round(1.3 * warm * 10) / 10, glowColour: c, group: 1, gloss: 0.12, rough: 0.1 });

/* ── Sculpting: shapes that run across many cells, in cubes a sixteenth of a block wide ── */

const CUT = -1; // a fill function returns this to take material away
const at3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
class Clay {
  constructor(tag, like = "rock") { this.tag = tag; this.like = like; this.cells = new Map(); }
  dot(X, Y, Z, p) {
    const q = typeof p === "function" ? p(X, Y, Z) : p; if (!q) return;
    const cx = X >> 4, cy = Y >> 4, cz = Z >> 4, k = cx + 512 + 1024 * (cy + 512 + 1024 * (cz + 512)); let c = this.cells.get(k);
    if (!c) { if (q === CUT) return; this.cells.set(k, (c = { x: cx, y: cy, z: cz, v: new Array(4096).fill(0) })); }
    c.v[(X & 15) + 16 * ((Y & 15) + 16 * (Z & 15))] = q === CUT ? 0 : q;
  }
  /** Tries every small cube in a box (in blocks): F(x, y, z) gives a paint, nothing (leave as it is) or CUT. */
  fill([x0, y0, z0, x1, y1, z1], F) {
    for (let Z = Math.floor(z0 * 16); Z < z1 * 16; Z++) for (let Y = Math.floor(y0 * 16); Y < y1 * 16; Y++) for (let X = Math.floor(x0 * 16); X < x1 * 16; X++) { const p = F((X + 0.5) / 16, (Y + 0.5) / 16, (Z + 0.5) / 16, X, Y, Z); if (p) this.dot(X, Y, Z, p); }
    return this;
  }
  ball([x, y, z], r, p, flat = 1) { return this.fill([x - r, y - r, z - r * flat, x + r, y + r, z + r * flat], (a, b, c, X, Y, Z) => (Math.hypot(a - x, b - y, (c - z) / flat) <= r ? (typeof p === "function" ? p(X, Y, Z) : p) : 0)); }
  /** A round stick from a to b, r thick at a and r2 at b. */
  rod(a, b, r, p, r2 = r) {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) * 16, n = Math.max(1, Math.ceil(long / Math.max(0.6, Math.min(r, r2) * 16 * 0.6)));
    for (let i = 0; i <= n; i++) { const q = at3(a, b, i / n), s = Math.max(0.5, (r + (r2 - r) * (i / n)) * 16), [x, y, z] = q.map((v) => v * 16), m = Math.ceil(s); for (let c = Math.floor(z - m); c <= z + m; c++) for (let d = Math.floor(y - m); d <= y + m; d++) for (let e = Math.floor(x - m); e <= x + m; e++) if ((e + 0.5 - x) ** 2 + (d + 0.5 - y) ** 2 + (c + 0.5 - z) ** 2 <= s * s) this.dot(e, d, c, p); if (s < 0.9) this.dot(Math.floor(x), Math.floor(y), Math.floor(z), p); }
    return this;
  }
  /** A box with square edges, sizes in blocks. */
  box(x0, y0, z0, x1, y1, z1, p) { return this.fill([x0, y0, z0, x1, y1, z1], (a, b, c, X, Y, Z) => (typeof p === "function" ? p(X, Y, Z) : p)); }
  /** Puts it all into the world. What already stands there stays, unless `over`. */
  into(w, { over = false } = {}) {
    for (const { x, y, z, v } of this.cells.values()) {
      if (!over && w.has(x, y, z)) continue;
      if (!v.some((p) => p)) continue;
      const full = (i) => v[i] && !v[i].clear, inner = v.map((p, i) => { if (!full(i)) return p; const a = i & 15, b = (i >> 4) & 15, c = i >> 8; return a > 0 && a < 15 && b > 0 && b < 15 && c > 0 && c < 15 && full(i - 1) && full(i + 1) && full(i - 16) && full(i + 16) && full(i - 256) && full(i + 256) ? true : p; });
      w.set(x, y, z, defineShape(`hearth-${this.tag}-${x}_${y}_${z}`, (a, b, c) => inner[a + 16 * (b + 16 * c)], { like: typeof this.like === "function" ? this.like(x, y, z) : this.like }));
    }
    return this;
  }
}
/** A paint that varies a little from cube to cube. */
const grain = (c, much = 0.14, seed = 1) => (X, Y, Z) => tint(c, 1 + (hash(X, Y, Z, seed) - 0.5) * much);

/** Dressed stone: the colour `u` along a wall and `v` up it, both in sixteenths; null in the joints. `round` is the number of stones in a full circle. */
function dressed(pal, u, v, { seed = 1, long = 16, high = 8, round = 0 } = {}) {
  const row = Math.floor(v / high), a = u + ((row & 1) * long) / 2, n = Math.floor(a / long), left = a - n * long, up = v - row * high, id = round ? ((n % round) + round) % round : n;
  if (up < 1 || left < 1) return null;
  const k = up >= high - 1 || left < 2 ? 4 : up < 2 || left >= long - 1 ? 1 : 2 + (hash(u, v, 2, seed) < 0.34 ? 1 : 0) - (hash(u, v, 4, seed) < 0.2 ? 1 : 0);
  return tint(pal[k], 0.88 + hash(id, row, 1, seed) * 0.2);
}
/** What a point of a wall is, `a` across and `b` up from the middle of a window's sill: 0 wall, 1 frame, 2 glass, 3 bar. */
function windowAt(a, b, half, tall, { arch = false, frame = 0.1, cross = 1, rows = 2 } = {}) {
  const spring = tall - half, over = (r) => (arch ? (b > spring ? Math.hypot(a, b - spring) <= r : Math.abs(a) <= r) : Math.abs(a) <= r && b <= tall + r - half);
  if (b < -frame || !over(half + frame)) return 0; if (b < 0 || !over(half)) return 1;
  for (let i = 1; i <= cross; i++) if (Math.abs(a + half - (2 * half * i) / (cross + 1)) < 0.034) return 3;
  for (let i = 1; i < rows; i++) if (Math.abs(b - (tall * i) / rows) < 0.034) return 3;
  return 2;
}
/** The part of a whole turn between two angles, -half to half. */
const swing = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };
/**
 * A round wall of dressed stone. `grow(z)` makes it wider or narrower on the way up. Windows: { at: angle, z, half, tall, … };
 * ivy: (angle, z) => 0-1, how thickly it is overgrown there.
 */
function drum(c, { x, y, r, z0, z1, pal = PALE, seed = 1, thick = 0.5, grow = () => 0, windows = [], ivy = null, leaf = ["#46753a"], bands = [] }) {
  const N = Math.max(6, Math.round(2 * Math.PI * r)), m = r + 0.9;
  c.fill([x - m, y - m, z0, x + m, y + m, z1], (X, Y, Z, i, j, k) => {
    const dx = X - x, dy = Y - y, d = Math.hypot(dx, dy); let rr = r + grow(Z); if (d > rr + 0.2 || d < rr - thick) return 0; const a = Math.atan2(dy, dx);
    for (const o of windows) { const h = Z - o.z; if (h < -0.4 || h > o.tall + 0.4) continue; const part = windowAt(swing(a, o.at) * r, h, o.half, o.tall, o); if (part === 1) return d > rr + 0.08 ? 0 : tint(pal[4], 0.95); const sunk = Math.min(0.2, o.half * 0.5); if (part === 2) return d > rr - sunk ? 0 : lit(o.warm ?? 1.15, o.glow); if (part === 3) return d > rr - sunk * 0.6 ? 0 : "#2b2e37"; }
    if (ivy) { const thickness = ivy(a, Z) - smoothNoise(a * r * 2.4 + 50, Z * 2.4, seed + 9) * 0.7 - hash(i, j, k, 4) * 0.3; if (thickness > 0) { if (d <= rr + 0.06 + Math.min(0.1, thickness * 0.4) && d > rr) return tint(leaf[Math.floor(hash(i >> 1, j >> 1, k >> 1, 8) * leaf.length)], 0.7 + hash(i, j, k, 7) * 0.6); } }
    for (const [from, to, out] of bands) if (Z >= from && Z < to) { if (d > rr + out) return 0; return tint(pal[Z > to - 0.07 ? 4 : 3], 0.88 + hash(Math.floor((a + 4) * r * 1.1), Math.floor(from * 9), 1, seed) * 0.16); }
    if (d > rr) return 0;
    const s = dressed(pal, (a / (2 * Math.PI) + 0.5) * N * 16, (Z - z0) * 16, { seed, round: N });
    return s ?? (d > rr - 1 / 16 ? 0 : tint(pal[0], 0.62));
  });
}
/** The crown of a round tower: brackets, a walk behind a toothed parapet. `z` is the level of the walk. */
function crown(c, { x, y, r, z, pal = PALE, seed = 1, teeth = 10, out = 0.42 }) {
  const m = r + out + 0.1, N = Math.round(2 * Math.PI * (r + out));
  c.fill([x - m, y - m, z - 1, x + m, y + m, z + 0.95], (X, Y, Z) => {
    const dx = X - x, dy = Y - y, d = Math.hypot(dx, dy), h = Z - z, a = Math.atan2(dy, dx) / (2 * Math.PI) + 0.5; if (d > r + out + 0.05) return 0;
    if (h < -0.3) { const f = (a * teeth * 2) % 1; return d > r - 0.2 && d < r + Math.min(out - 0.06, (h + 1) * 0.75) * (f < 0.5 ? 1 : 0.12) ? tint(pal[f < 0.08 || f > 0.42 ? 1 : 3], 0.92) : 0; }
    if (h < 0) return h > -0.08 || h < -0.24 ? (d < r + out + 0.04 ? tint(pal[4], 0.9 + hash(Math.floor(a * N), 1, seed) * 0.12) : 0) : d < r + out ? tint(pal[2], 1) : 0;
    if (d < r + out - 0.3 || d > r + out) return 0; const f = (a * teeth + 0.25) % 1; if (h > 0.34 && f > 0.56) return 0; if (h > 0.86) return 0;
    if (h > 0.78 || (h > 0.28 && h < 0.34 && f > 0.56)) return tint(pal[4], 0.96);
    return dressed(pal, a * N * 16, h * 16 + 1, { seed, round: N, high: 6 }) ?? tint(pal[0], 0.7);
  });
}
/** A round pointed roof in rows of tiles, its foot kicked outward. `dormers`: angles at which a small lit gable looks out, `up` the way. */
function cone(c, { x, y, r, z, h, pal = SLATE, seed = 1, flare = 0.3, bow = 1, thick = 0.5, tip = 0.06, dormers = [], up: dormerAt = 0.16, size = 0.34, trim = "#6b4b2c" }) {
  const reach = (t) => tip + (r - tip) * Math.max(0, 1 - t) ** bow + flare * Math.max(0, 1 - t * 4.5) ** 2, m = r + flare + 0.2;
  const tiled = (n, i, row, up) => ({ c: tint(pal[up === 0 ? 1 : up === 3 ? 2 : 3], 0.84 + hash(((i % n) + n) % n, row, 1, seed) * 0.34), gloss: 0.1, rough: 0.4 });
  c.fill([x - m, y - m, z, x + m, y + m, z + h], (X, Y, Z) => {
    const v = Math.floor((Z - z) * 16), row = Math.floor(v / 4), up = v - row * 4, dx = X - x, dy = Y - y, d = Math.hypot(dx, dy);
    for (const at of dormers) {
      const o = dx * Math.cos(at) + dy * Math.sin(at), s = Math.abs(-dx * Math.sin(at) + dy * Math.cos(at)), e = Z - z - h * dormerAt, front = reach(dormerAt) + 0.02; if (o < 0 || o > front + 0.12 || e < -0.05 || s > size + 0.2) continue;
      const eave = size * 1.7, ridge = eave + (size + 0.16 - s) * 1.15; if (e > ridge) continue; if (e > ridge - 0.13) return tint(pal[3], 0.8 + hash(Math.floor(e * 8), Math.floor(o * 6), 1, 2) * 0.35);
      if (o > front || s > size) continue; if (o > front - 0.12) { if (s < size - 0.1 && e > 0.1 && e < eave - 0.02 + (size - s) * 0.5) { if (o > front - 0.07) continue; return s < 0.035 ? "#2b2e37" : lit(1.2); } return trim; } return trim;
    }
    const low = reach((row * 4) / 16 / h), high = reach(((row + 1) * 4) / 16 / h), rr = low + ((high - low) * up) / 5 + 0.03; if (d > rr || d < rr - thick) return 0;
    const n = Math.max(3, Math.round((2 * Math.PI * low) / 0.27)), a = (Math.atan2(dy, dx) / (2 * Math.PI) + 0.5) * n + (row & 1) * 0.5, i = Math.floor(a);
    return a - i < 0.16 && up > 0 ? tint(pal[0], 1) : tiled(n, i, row, up);
  });
}
/**
 * A pitched roof in fine rows of tiles over walls whose outer faces are x0..x1, y0..y1. `z` is the wall's top, `pitch` the climb per
 * block, `ridge` the way the top runs. Dormers: { side: 1 or -1, at: along the ridge, out: how far from the ridge its front stands }.
 */
function pitched(c, { x0, y0, x1, y1, z, ridge = "x", pitch = 1, over = 0.45, ends = 0.35, pal = SLATE, seed = 1, thick = 0.34, kick = 0.22, dormers = [], trim = "#5a3f27", under = "#4a3525", shine = 0.1, caps = 1 }) {
  const along = ridge === "x", a0 = (along ? x0 : y0) - ends, a1 = (along ? x1 : y1) + ends, mid = along ? (y0 + y1) / 2 : (x0 + x1) / 2, half = (along ? y1 - y0 : x1 - x0) / 2, top = z + half * pitch + 0.1, reach = half + over;
  const fall = (s) => top - s * pitch + kick * Math.max(0, (s - reach + 0.9) / 0.9) ** 2, step = 4.4 / Math.sqrt(1 + pitch * pitch) / 16;
  const tile = (row, n, edge) => ({ c: tint(pal[edge ? 1 : 2 + (hash(row, n, 3, seed) < 0.5 ? 1 : 0)], 0.82 + hash(n, row, 1, seed) * 0.36), gloss: shine, rough: 0.4 });
  const box = along ? [a0, mid - reach, z - over * pitch - 0.6, a1, mid + reach, top + 0.4] : [mid - reach, a0, z - over * pitch - 0.6, mid + reach, a1, top + 0.4];
  c.fill(box, (X, Y, Z) => {
    const a = along ? X : Y, off = (along ? Y : X) - mid, s = Math.abs(off), side = Math.sign(off);
    for (const o of dormers) {
      if (o.side !== side) continue; const w = o.half ?? 0.42, l = Math.abs(a - o.at), e = Z - fall(o.out); if (l > w + 0.24 || s > o.out + 0.16 || e < -0.1) continue;
      const eave = o.tall ?? 0.85, crest = eave + (w + 0.2 - l) * 1.05; if (e > crest) continue; if (e > crest - 0.15) return s > o.out + 0.1 ? trim : tile(Math.floor(l * 5), Math.floor(s * 4), false);
      if (s > o.out || l > w) continue; if (s > o.out - 0.14) { const part = windowAt(a - o.at, e - 0.16, w - 0.14, eave - 0.2, { frame: 0.09, cross: 1, rows: 2 }); if (part >= 2) { if (s > o.out - 0.06) continue; return part === 3 ? "#2b2e37" : lit(1.2); } return part === 1 ? trim : o.wall ?? "#d8ccb4"; } return o.wall ?? "#d8ccb4";
    }
    if (caps && s < 0.17 && Z > top - 0.12 && Z < top + 0.13 - s * 0.5) return tint(pal[3], ((a * 16) % 7 + 7) % 7 < 1 ? 0.65 : 1.05);
    const row = Math.floor(s / step), low = (row + 1) * step - s, face = fall(s) + (low < 0.075 ? 0.07 : 0.035); if (Z > face || Z < face - thick) return 0;
    if (a < a0 + 0.13 || a > a1 - 0.13) return Z > face - 0.3 ? tint(trim, 1.05) : 0; if (Z < face - 0.15) return Math.abs((((a * 16) % 12) + 12) % 12 - 6) < 1.6 || Z > face - 0.22 ? under : 0;
    const t = a * 3.6 + (row & 1) * 0.5, n = Math.floor(t); return t - n < 0.15 && low > 0.075 ? tint(pal[0], 1) : tile(row, n, low < 0.075);
  });
  return { top, fall, mid };
}
const BRICK = ["#5f4a42", "#8a3f30", "#96483a", "#a85643", "#b8634d"];
/** A brick stack with a stepped top and clay pots; the pots glow a little while the house is lit. */
function chimney(c, x, y, z0, z1, { wide = 0.9, deep = 0.7, pal = BRICK, pots = 2, seed = 1 } = {}) {
  c.fill([x - wide, y - deep, z0, x + wide, y + deep, z1 + 0.1], (X, Y, Z) => { const h = z1 - Z, grow = h < 0.18 ? 0.16 : h < 0.36 ? 0.1 : h < 0.52 ? 0.04 : 0, a = Math.abs(X - x) - wide / 2 - grow, b = Math.abs(Y - y) - deep / 2 - grow; if (a > 0 || b > 0) return 0; const u = a > b ? Y * 16 : X * 16; return dressed(pal, u + 320, (Z - z0) * 16, { long: 8, high: 4, seed }) ?? (Math.max(a, b) > -1 / 16 ? 0 : tint(pal[0], 0.9)); });
  for (let i = 0; i < pots; i++) { const px = x + (i - (pots - 1) / 2) * 0.42; c.fill([px - 0.2, y - 0.2, z1, px + 0.2, y + 0.2, z1 + 0.42], (X, Y, Z) => { const d = Math.hypot(X - px, Y - y); return d < 0.17 - (Z - z1) * 0.06 ? (d < 0.09 && Z > z1 + 0.3 ? { c: "#5a2a1a", glow: 1.4, glowColour: "#ff7a30", group: 1 } : "#a8623f") : 0; }); }
}

/** A gold ball and spike, with a flag flying toward +x if `cloth` is given. */
function finial(c, x, y, z, { cloth = null, tall = 1, long = 1.7, high = 0.72 } = {}) {
  c.ball([x, y, z + 0.1], 0.19, GOLD); c.rod([x, y, z], [x, y, z + tall], 0.055, GOLD); c.ball([x, y, z + tall], 0.1, GOLD);
  if (cloth) c.fill([x, y - 0.4, z + tall - high - 0.2, x + long, y + 0.4, z + tall + 0.2], (X, Y, Z) => { const u = (X - x) / long, h = (Z - (z + tall - 0.08 - high / 2 + Math.sin(u * 5) * 0.07)) / (high / 2); return Math.abs(Y - y - Math.sin(u * 6.5) * 0.14 * u) < 0.05 && Math.abs(h) < 1 - u * 0.35 && !(u > 0.72 && Math.abs(h) < (u - 0.72) * 2.3) ? tint(Math.abs(h) > 0.72 - u * 0.35 ? "#e8c66a" : cloth, 0.94 + Math.cos(u * 6.5) * 0.1) : 0; });
}
/** A long banner on a wall that faces the viewer's left ("s") or right ("e"): (x, y) is the middle of its top edge, just off the wall. */
function drape(c, x, y, z, { face = "s", wide = 1.2, tall = 3, cloth = "#2f57a8", trim = "#e8c66a", mark = "star" } = {}) {
  const across = face === "s" ? [1, 0] : [0, 1], out = face === "s" ? [0, 1] : [1, 0], P = (a, o, h) => [x + across[0] * a + out[0] * o, y + across[1] * a + out[1] * o, z + h];
  c.rod(P(-wide / 2 - 0.12, 0.1, 0), P(wide / 2 + 0.12, 0.1, 0), 0.06, "#6b4b2c"); for (const s of [-1, 1]) c.ball(P(s * (wide / 2 + 0.16), 0.1, 0), 0.1, GOLD);
  const p0 = P(-wide / 2, 0, -tall), p1 = P(wide / 2, 0.3, 0);
  c.fill([p0[0], p0[1], p0[2], p1[0], p1[1], p1[2]], (X, Y, Z, i, j, k) => {
    const a = face === "s" ? X - x : Y - y, o = face === "s" ? Y - y : X - x, h = z - Z, half = wide / 2, fold = 0.1 + Math.sin(a * 7 + h * 0.8) * 0.045 * Math.min(1, h); if (Math.abs(o - fold) > 0.055) return 0;
    if (h > tall - 0.55 + (0.55 * (half - Math.abs(Math.abs(a) - half / 2) * 2)) / half) return 0;
    if (Math.abs(a) > half - 0.12) return tint(trim, 0.95); const my = h - tall * 0.42, m = Math.abs(a), n = Math.abs(my);
    if (mark === "star" && tall > 1.6 && (m * 3.2 + n < 0.52 || m + n * 3.2 < 0.42 || m + n < 0.2)) return trim; if (tall > 1.6 && Math.abs(h - tall * 0.12) < 0.05 || (tall > 1.6 && Math.abs(h - tall * 0.74) < 0.05)) return trim;
    return tint(cloth, 0.95 + ((i + k + j) & 1) * 0.08);
  });
}
/**
 * The two walls of a house that we can see. `skin(face, u, Z)` gives [paint, how far it stands proud]; windows: { e: […], s: […] } with
 * { at, z, half, tall, … }, and `fill(q, h)` for a door or a view inside. `gable`: { ridge, pitch } carries the end wall up under the roof.
 */
function walls(c, { x0, y0, x1, y1, z0, z1, gable = null, windows = {}, skin, thick = 0.55, trim = "#5a3f27", bars = "#3a281b" }) {
  const gx = gable?.ridge === "x", mid = gx ? (y0 + y1) / 2 : (x0 + x1) / 2, half = gx ? (y1 - y0) / 2 : (x1 - x0) / 2, peak = gable ? half * gable.pitch : 0;
  c.fill([x0, y0, z0, x1 + 0.35, y1 + 0.35, z1 + peak], (X, Y, Z) => {
    const a = X - x1, b = Y - y1; let face = a > b ? "e" : "s"; if (Math.max(a, b) < -thick) return 0;
    if (Z > z1) { if (gx ? a < -thick || b > 0 : b < -thick || a > 0) return 0; face = gx ? "e" : "s"; if (Z > z1 + (half - Math.abs((gx ? Y : X) - mid)) * gable.pitch) return 0; }
    const u = face === "e" ? Y : X, out = face === "e" ? a : b;
    for (const o of windows[face] ?? []) {
      const q = u - o.at, h = Z - o.z; if (Math.abs(q) > o.half + 0.4 || h < -0.3 || h > o.tall + 0.5) continue; const part = windowAt(q, h, o.half, o.tall, o); if (!part) continue;
      if (part === 1) return out > (h < 0 ? 0.2 : 0.1) ? 0 : o.trim ?? trim; if (o.fill) { const p = o.fill(q, h, out); return p; }
      const deep = Math.min(0.18, o.half * 0.5); return part === 3 ? (out > -deep * 0.5 ? 0 : o.bars ?? bars) : out > -deep ? 0 : lit(o.warm ?? 1.2, o.glow);
    }
    const [p, lift] = skin(face, u, Z); return out > lift ? 0 : p;
  });
}
/** Posts, rails and braces of a timber-framed storey: true where there is timber. `w` between posts, `h` up from its foot, `tall` its height. */
function timbered(u, h, tall, w = 1.5, from = 0) { const t = (((u - from) % w) + w) % w, n = Math.floor((u - from) / w), m = Math.min(t, w - t); return m < 0.09 || h < 0.15 || h > tall - 0.15 || Math.abs(h - tall * 0.5) < 0.06 && (n & 1) === 0 || ((n & 1) === 1 && Math.abs((n & 2 ? t : w - t) / w - h / tall) < 0.055); }
/** A small lamp of iron and light, `s` blocks high. */
function lamp(c, w, [x, y, z], s = 0.6, { power = 9, metal = GOLD, colour = "#ffb557", core = 0.11 } = {}) {
  c.fill([x - s * 0.4, y - s * 0.4, z, x + s * 0.4, y + s * 0.4, z + s * 1.25], (X, Y, Z) => { const a = Math.abs(X - x) / s, b = Math.abs(Y - y) / s, m = Math.max(a, b), h = (Z - z) / s; if (h < 0.12) return m < 0.3 ? metal : 0; if (h > 0.78) return m < 0.36 - (h - 0.78) * 0.72 ? metal : 0; if (a > 0.2 && b > 0.2 && m < 0.28) return metal; return Math.hypot(a, b) < core ? { c: "#a07a48", glow: 9, glowColour: "#ffcf86", lamp: true } : 0; });
  w.light(x, y, z + s * 0.45, { power, colour, radius: s * 0.24 });
}
/** A rope that hangs a little between two points. */
function rope(c, a, b, sag, p = "#c9b283", r = 0.03) { const n = 14, at = (t) => { const q = at3(a, b, t); q[2] -= sag * 4 * t * (1 - t); return q; }; for (let i = 0; i < n; i++) c.rod(at(i / n), at((i + 1) / n), r, p); }
/** A square stone gatepost with a stepped cap; a ball or a lamp goes on top. */
function pier(c, w, x, y, z, { half = 0.34, tall = 1.7, pal = WARM, top = "ball", seed = 1, power = 6 } = {}) {
  c.fill([x - half - 0.12, y - half - 0.12, z, x + half + 0.12, y + half + 0.12, z + tall], (X, Y, Z) => { const h = Z - z, m = Math.max(Math.abs(X - x), Math.abs(Y - y)), out = h < 0.25 || h > tall - 0.14 ? 0.1 : h > tall - 0.24 ? 0.05 : 0; if (m > half + out) return 0; if (out) return tint(pal[4], h < 0.25 ? 0.82 : 0.98); return dressed(pal, (Math.abs(X - x) > Math.abs(Y - y) ? Y : X) * 16 + 320, h * 16, { long: 9, high: 5, seed }) ?? tint(pal[0], 0.8); });
  if (top === "ball") { c.rod([x, y, z + tall], [x, y, z + tall + 0.12], 0.1, pal[3]); c.ball([x, y, z + tall + 0.36], 0.29, tint(pal[3], 0.95)); } else if (top === "lamp") lamp(c, w, [x, y, z + tall], 0.62, { power, metal: IRON });
}
/** Wrought-iron railings between two points on level ground: spear heads, two rails, a ring in every other gap. */
function railings(c, [ax, ay], [bx, by], z, { tall = 1.15, metal = "#2c303b", gold = "#c99a3c", every = 0.25 } = {}) {
  const long = Math.hypot(bx - ax, by - ay), n = Math.max(2, Math.round(long / every)), P = (t, h) => [ax + (bx - ax) * t, ay + (by - ay) * t, z + h];
  for (const h of [0.2, tall - 0.28]) c.rod(P(0, h), P(1, h), 0.034, metal); for (let i = 1; i < n; i++) { c.rod(P(i / n, 0.04), P(i / n, tall - 0.08), 0.03, metal); c.ball(P(i / n, tall), 0.062, gold, 1.6); }
}
const ROCKS = ["#4a5160", "#626b7a", "#798291", "#8f98a6", "#a7afbc"];
/** A weathered boulder, a little moss on its crown. */
function boulder(c, x, y, z, r, { flat = 0.75, moss = 0.5, seed = 1, pal = ROCKS } = {}) {
  const f = r * 1.3; c.fill([x - f, y - f, z - r * 0.4, x + f, y + f, z + f * flat + 0.1], (X, Y, Z, i, j, k) => {
    const n = smoothNoise3(X * 1.5 / r + 30, Y * 1.5 / r + 30, Z * 1.5 / r + 30, seed), d = Math.max(Math.hypot(X - x, Y - y, (Z - z) / flat) / r, Math.abs((X - x) * 0.8 + (Y - y) * 0.6) / r * 1.12) + (n - 0.5) * 0.7; if (d > 1) return 0;
    const top = (Z - z) / (r * flat) + (smoothNoise3(X * 3 + 9, Y * 3 + 9, Z * 3 + 9, seed + 2) - 0.5) * 1.3; if (moss && top > 1.15 - moss) return tint("#557a42", 0.72 + hash(i, j, k, 3) * 0.5);
    return tint(pal[Math.max(0, Math.min(4, Math.floor(1 + smoothNoise3(X * 2.6 + 20, Y * 2.6 + 20, Z * 4 + 20, seed + 4) * 3 + hash(i, j, k, 5) * 0.8)))], 0.95);
  });
}
/** Small paving stones, worn round at the edges: four tiles, and the same pattern as a paint for sculpted steps. */
const SETTS = ["#77746f", "#8a857d", "#6e7077", "#97917f"];
const sett = (x, y, i = 0) => { const row = Math.floor(y / 4), n = Math.floor((x + (row & 1) * 3) / 5.34), left = (x + (row & 1) * 3) - n * 5.34, up = y - row * 4, edge = up === 0 || left < 1; return { p: { c: edge ? "#45454a" : tint(SETTS[Math.floor(hash(n, row, 1, 40 + i) * 4)], 0.86 + hash(n, row, 2, 40 + i) * 0.2 + hash(x, y, 3, i) * 0.07) }, h: edge ? -1.6 : up === 1 || left < 2 || up === 3 ? 0.2 : 0.7 }; };
for (let i = 0; i < 4; i++) defineBlock(`hearth-setts${i}`, { all: (x, y) => sett(x, y, i) });
const setts = (x, y, z) => `hearth-setts${Math.floor(hash(x, y, z, 7) * 4)}`;
/** Flames, brightest at the heart, over a bed of embers; `s` is about half their height. */
function flames(c, w, x, y, z, s, { power = 6, seed = 1 } = {}) {
  c.fill([x - s, y - s, z, x + s, y + s, z + s * 2.1], (X, Y, Z, i, j, k) => { const h = (Z - z) / (s * 2), a = Math.atan2(Y - y, X - x), sway = Math.sin(h * 5 + seed) * 0.14 * h * s, d = Math.hypot(X - x - sway, Y - y + sway) / s, tongue = 0.62 * (1 - h) ** 0.75 * (0.78 + 0.26 * Math.sin(a * 3 + h * 6 + seed) + (hash(i >> 1, j >> 1, k >> 1, seed) - 0.5) * 0.3); if (d > tongue || h > 1) return 0; const hot = d < tongue * 0.55 && h < 0.7; return { c: "#3a2418", glow: hot ? 9 : 4.5, glowColour: hot ? "#ffd98a" : "#ff8c2e", lamp: true }; });
  w.light(x, y, z + s, { power, colour: "#ffa544", radius: s * 0.35 });
}
/* ── Still water with a mirror on it, for the pool and the harbour ─────── */

const ripple = (x, y, k) => Math.sin(((x + 2 * y) * Math.PI) / 16) * 0.2 * k + Math.sin(((3 * x - y) * Math.PI) / 16 + 1.3) * 0.12 * k + Math.sin(((x - 3 * y) * Math.PI) / 16 + 4) * 0.1 * k;
/** Choppier water: ridges that lie across the view, so that a lamp draws a long broken streak. */
const chop = (x, y, k) => { const q = Math.PI / 16, a = x + y, b = x - y; return (Math.sin(a * 3 * q + 1.1 * Math.sin(b * q + 0.7)) * 0.42 + Math.sin(a * 5 * q + 2 + 1.3 * Math.sin(b * 2 * q)) * 0.26 + Math.sin(a * 7 * q + 4 + 1.5 * Math.sin(b * 3 * q + 2)) * 0.14) * k; };
/** The material (four tiles that join into one larger pattern) and the block, a little lower than the ground. */
const seaLike = (kind, x, y) => `hearth-${kind}${(x & 1) + 2 * (y & 1)}`;
function defineSea(kind, { c, deepC = c, gloss = 1.6, rough = 0.04, wave = 1, shape = ripple }) {
  for (let i = 0; i < 4; i++) { defineBlock(`hearth-${kind}${i}`, { all: (x, y) => { const X = x + 16 * (i & 1), Y = y + 16 * (i >> 1), h = shape(X, Y, wave); return { p: { c: h > 0.16 * wave ? c : deepC, gloss, rough }, h }; } }); defineShape(`hearth-${kind}Top${i}`, (x, y, z) => (z < 14 ? true : 0), { like: `hearth-${kind}${i}` }); }
}
const seaTop = (kind, x, y) => `hearth-${kind}Top${(x & 1) + 2 * (y & 1)}`;
/** The same with a broken line of foam along the sides given (1 east, 2 west, 4 south, 8 north). */
const foamed = new Set(), foamTop = (kind, x, y, sides) => {
  const i = (x & 1) + 2 * (y & 1), name = `hearth-${kind}Foam${i}-${sides}`; if (!sides) return seaTop(kind, x, y);
  if (!foamed.has(name)) { foamed.add(name); defineShape(name, (a, b, e) => { if (e > 13) return 0; if (e < 13) return true; const d = Math.min(sides & 1 ? 15 - a : 99, sides & 2 ? a : 99, sides & 4 ? 15 - b : 99, sides & 8 ? b : 99), h = hash(a >> 1, b >> 1, sides, 50 + i); return (d < 2 && h < 0.62) || (d === 2 && h < 0.3) || (d > 3 && d < 5 && h < 0.16) ? tint("#a4cbd8", 0.86 + hash(a, b, 1, i) * 0.16) : true; }, { like: `hearth-${kind}${i}` }); }
  return name;
};
defineSea("sea", { c: "#1b4f6b", gloss: 2.2, rough: 0.05, wave: 1, shape: chop });
defineSea("pool", { c: "#17707a", deepC: "#146a75", wave: 0.7 });

/* ── Trees of our own ──────────────────────────────────────────────────── */

const RUST = ["#7a3014", "#9c4218", "#bd5a20", "#d6762c", "#eb9a45"], AMBER = ["#8d5f16", "#b07a1e", "#cd962b", "#e2b03f", "#f3cc68"], GREENS = ["#2c4d26", "#3a6130", "#4b773b", "#5f8f49", "#7dab60"];
/** A broad tree: roots, a forked trunk, boughs that each carry a cloud of small leaves. */
function leafy(c, { x, y, z, tall = 5.5, r = 2.6, pal = RUST, seed = 1, lean = [0, 0], bark = "#54402a", clouds = 9, flat = 0.86, fruit = null }) {
  const top = [x + lean[0], y + lean[1], z + tall], fork = at3([x, y, z], top, 0.52), wood = grain(bark, 0.34, seed), puffs = [];
  c.rod([x, y, z - 0.2], fork, r * 0.14, wood, r * 0.1); for (let k = 0; k < 5; k++) { const a = k * 1.26 + seed; c.rod([x + Math.cos(a) * r * 0.27, y + Math.sin(a) * r * 0.27, z], [x, y, z + r * 0.3], 0.1, wood, 0.16); }
  for (let i = 0; i < clouds; i++) { const a = i * 2.4 + seed, ring = i === 0 ? 0.08 : i < clouds * 0.4 ? 0.42 : 0.72, p = [top[0] + Math.cos(a) * r * ring, top[1] + Math.sin(a) * r * ring, top[2] + (i === 0 ? 0.42 : (hash(i, seed, 1) - 0.42) * 0.5 - (ring > 0.5 ? 0.16 : -0.14)) * r]; puffs.push([...p, r * (0.42 + hash(i, seed, 2) * 0.16)]); c.rod(at3(fork, top, (i % 3) * 0.2), p, 0.12, wood, 0.05); }
  const m = r * 1.35; c.fill([top[0] - m, top[1] - m, top[2] - r * 0.95, top[0] + m, top[1] + m, top[2] + r * 1.1], (X, Y, Z, i, j, k) => {
    let v = -9; for (const [a, b, e, R] of puffs) { const d = 1 - Math.hypot(X - a, Y - b, (Z - e) / flat) / R; if (d > v) v = d; } if (v < -0.32) return 0;
    v += (smoothNoise3(X * 1.9 + 40, Y * 1.9 + 40, Z * 1.9 + 40, seed) - 0.5) * 0.62; if (v < 0.02) return 0; const leaf = hash(i >> 1, j >> 1, k >> 1, seed + 3); if (v < 0.34 && leaf < 0.3) return 0; if (v > 0.55) return pal[0];
    const tone = 1.1 + ((Z - top[2]) / r) * 1.5 + (smoothNoise3(X * 2.6 + 9, Y * 2.6 + 9, Z * 2.6 + 9, seed + 4) - 0.5) * 2.6 + leaf * 1.5; return tint(pal[Math.max(0, Math.min(4, Math.floor(tone)))], 0.92 + hash(i, j, k, 5) * 0.14);
  });
  if (fruit) puffs.forEach(([a, b, e, R], i) => { for (let n = 0; n < 5; n++) { const t = hash(i, n, seed, 7) * 2.6 - 0.6, up = hash(i, n, seed, 8) * 1.1 - 0.45; c.ball([a + Math.cos(t) * Math.cos(up) * R * 0.96, b + Math.sin(t) * Math.cos(up) * R * 0.96, e + Math.sin(up) * R * flat * 0.96], 0.135, grain(fruit, 0.2, n)); } });
}
/** A palm: ringed trunk that leans, a crown of feathered leaves. */
function palm(c, { x, y, z, tall = 7, lean = [1, 0.4], size = 3, leaves = 11, seed = 1, fruit = true }) {
  const trunk = (t) => [x + lean[0] * t * t, y + lean[1] * t * t, z + tall * t], n = Math.round(tall * 5);
  for (let i = 0; i < n; i++) { const a = trunk(i / n), b = trunk((i + 0.8) / n), r = (i < 3 ? 0.36 - i * 0.03 : 0.27) - (i / n) * 0.09; c.rod(a, b, r + 0.05, grain("#8d7049", 0.22, seed)); c.rod(at3(a, b, 0.9), trunk((i + 1) / n), r - 0.02, "#57422b"); }
  const top = trunk(1);
  if (fruit) for (let k = 0; k < 5; k++) { const a = k * 1.3 + seed; c.ball([top[0] + Math.cos(a) * 0.36, top[1] + Math.sin(a) * 0.36, top[2] - 0.28], 0.19, k % 2 ? "#8a5a2c" : "#a8702f"); }
  for (let k = 0; k < leaves; k++) {
    const a = (k / leaves) * Math.PI * 2 + (hash(k, seed, 1) - 0.5) * 0.35, high = k % 2 === 0, L = size * (0.88 + hash(k, seed, 2) * 0.24) * (high ? 0.98 : 1.08), up = high ? 0.95 : 0.42, drop = high ? 1.12 : 0.98, d = [Math.cos(a), Math.sin(a)], s = [-d[1], d[0]];
    const at = (t) => [top[0] + d[0] * L * t * (1 - 0.12 * t), top[1] + d[1] * L * t * (1 - 0.12 * t), top[2] + 0.1 + L * (up * t - drop * t * t)], steps = Math.round(L * 7.5);
    for (let i = 0; i < steps; i++) {
      const t = i / steps, p = at(t), q = at(t + 1 / steps), wide = 0.78 * Math.sin(Math.PI * Math.min(1, 0.12 + t * 0.9)) ** 0.75; c.rod(p, q, 0.055, "#8a9a4a");
      for (const side of [-1, 1]) { if (i % 5 === 4) continue; const tone = tint(high ? "#6a9e44" : "#4a7d3c", 0.78 + hash(i, k, side, seed) * 0.42 + t * 0.15); c.rod(p, [p[0] + s[0] * side * wide + d[0] * wide * 0.55, p[1] + s[1] * side * wide + d[1] * wide * 0.55, p[2] - wide * 0.42], 0.045, tone, 0.03); }
    }
  }
}
/** A pine of drooping tiers. `snow` (0-1) is how much of each tier is white; the fringe below stays green. */
function snowPine(c, { x, y, z, tall = 7, r = 2.2, seed = 1, snow = 0.62, green = "#23503f", tips = "#4f8a68" }) {
  c.rod([x, y, z], [x, y, z + tall * 0.8], 0.24, grain("#3b2c20", 0.25, seed), 0.08);
  const low = z + tall * 0.13, tiers = Math.max(3, Math.round(tall / 1.3)), step = (z + tall - low) / tiers;
  /** How deep a point lies in the boughs (below 0: outside), and how high up its own tier it is. */
  const bough = (X, Y, Z) => {
    if (Z < low - 0.5 || Z > z + tall) return [-1, 0]; const dx = X - x, dy = Y - y, d = Math.hypot(dx, dy); if (d > r * 1.3) return [-1, 0]; const a = Math.atan2(dy, dx); let best = -1, up = 0;
    for (let i = Math.max(0, Math.floor((Z - low) / step) - 1); i <= Math.min(tiers - 1, Math.floor((Z - low) / step) + 1); i++) {
      const R = r * (1 - i / tiers) ** 0.85 + 0.12, n = 7 + (i % 3), reach = 0.8 + 0.2 * Math.cos(a * n + i * 2.1 + seed) + (hash(Math.floor((a + 4) * 9), i, 1, seed) - 0.5) * 0.12, h = (Z - (low + i * step - 0.36 * Math.min(1.2, d / R) ** 1.6)) / (step * 1.4);
      if (h < 0 || h > 1) continue; const deep = R * reach * (1 - h) ** 0.8 + 0.04 - d; if (deep > best) { best = deep; up = h; }
    }
    return [best, up];
  };
  c.fill([x - r * 1.25, y - r * 1.25, low - 0.5, x + r * 1.25, y + r * 1.25, z + tall + 0.1], (X, Y, Z, a, b, e) => {
    const [deep, up] = bough(X, Y, Z); if (deep < 0) return 0; if (deep > 0.3) return deep > 0.5 && Z < z + tall - 0.6 ? 0 : tint(green, 0.6);
    if (snow && deep < 0.16 && up > 0.52 - snow * 0.5 + (smoothNoise3(X * 2.1, Y * 2.1, Z * 1.4, seed + 5) - 0.5) * 0.75) return tint("#dbe6f1", 0.9 + up * 0.1 + hash(a, b, e, 3) * 0.05);
    if (hash(a, b, e, 6) < 0.16) return 0; return up > 0.12 && hash(a, b, e, 5) < 0.4 ? tint(tips, 0.72 + hash(a, b, e, 4) * 0.5) : tint(green, 0.7 + hash(a, b, e, 4) * 0.6);
  });
}

/* ── 1. A windmill in a barley field ───────────────────────────────────── */

for (let v = 0; v < 8; v++) defineShape(`hearth-barley${v}`, (x, y, z) => {
  const low = v > 3 ? 3 : 0, lean = low ? (z > 9 ? 2 : z > 6 ? 1 : 0) : (z > 9 ? 1 : 0) * (v % 2), X = x - lean; if (X < 0 || (y % 4 !== 1 && y % 4 !== 2)) return 0; if (hash(X, y, 1, 40 + v) > 0.5) return 0;
  const h = 10.5 - low + hash(X, y, 2, 40 + v) * 5.5; if (z >= h) return 0;
  return z > h - 6 ? tint("#eec25a", 0.86 + hash(X, y, z >> 1, 5) * 0.28) : tint("#a88a3c", 0.7 + (z / 16) * 0.5);
});
defineShape("hearth-stubble", (x, y, z) => (y % 5 === 1 && hash(x, y, 1, 44) < 0.5 && z < 1 + hash(x, y, 2, 44) * 3 ? tint("#b08c42", 0.75 + hash(x, y, z, 3) * 0.35) : z === 0 && hash(x, y, 3, 44) < 0.1 ? "#a08040" : 0));

/** A wheel with spokes, standing upright, turning about the level direction `n`. */
function wheel(c, [x, y, z], r, n, { spokes = 8, thick = 0.09, rim = 0.12, wood = "#7b5c37" } = {}) {
  c.fill([x - r - 0.2, y - r - 0.2, z - r, x + r + 0.2, y + r + 0.2, z + r], (X, Y, Z) => { const p = X - x, q = Y - y, h = Z - z, off = Math.abs(p * n[0] + q * n[1]); if (off > thick + 0.08) return 0; const a = -p * n[1] + q * n[0], d = Math.hypot(a, h); if (d > r) return 0; if (d < 0.17) return "#4a3525"; if (off > thick) return 0; if (d > r - 0.05) return "#4a4f5c"; if (d > r - rim) return wood; const t = (Math.atan2(h, a) / (Math.PI * 2)) * spokes; return Math.abs(t - Math.round(t)) * ((Math.PI * 2) / spokes) * d < 0.055 ? tint(wood, 0.9) : 0; });
}
/** A filled sack tied at the neck. */
function sack(c, x, y, z, s = 1, seed = 1, cloth = "#d8c9a4") { c.ball([x, y, z + 0.34 * s], 0.36 * s, grain(cloth, 0.12, seed), 0.95); c.ball([x, y, z + 0.66 * s], 0.13 * s, "#8a6a3c"); c.ball([x + 0.02, y, z + 0.8 * s], 0.14 * s, tint(cloth, 1.04), 0.7); }
/** A round bale lying on its side along `n`, straw wound in rings. */
function bale(c, x, y, z, r, n, seed) {
  c.fill([x - r - 0.4, y - r - 0.4, z, x + r + 0.4, y + r + 0.4, z + 2 * r], (X, Y, Z, a, b, e) => { const p = X - x, q = Y - y, h = Z - z - r, off = p * n[0] + q * n[1], s = -p * n[1] + q * n[0], d = Math.hypot(s, h); if (d > r || Math.abs(off) > 0.62) return 0; if (Math.abs(off) > 0.56) { const k = Math.floor(d * 9 + Math.atan2(h, s) / 6.283); return tint(k & 1 ? "#d9b04a" : "#ad8430", 0.88 + hash(a, b, e, seed) * 0.24); } if (Math.abs(Math.abs(off) - 0.28) < 0.045) return "#8f3b2a"; return tint("#cfa440", 0.78 + hash(Math.floor(Math.atan2(h, s) * 14), Math.floor(off * 5), e & 1, seed) * 0.4); });
}

function sunflower(c, x, y, z, tall, seed) {
  const top = [x + (hash(seed, 1) - 0.5) * 0.3, y + 0.05, z + tall], n = [0.72, 0.62, 0.3]; c.rod([x, y, z], top, 0.055, "#4f7a34");
  for (let k = 0; k < 3; k++) { const a = seed * 2 + k * 2.2, h = z + tall * (0.3 + k * 0.2); c.fill([x - 0.5, y - 0.5, h - 0.1, x + 0.5, y + 0.5, h + 0.2], (X, Y, Z) => { const u = (X - x) * Math.cos(a) + (Y - y) * Math.sin(a), v = -(X - x) * Math.sin(a) + (Y - y) * Math.cos(a); return u > 0 && u < 0.45 && Math.abs(v) < 0.16 * Math.sin((u / 0.45) * Math.PI) && Math.abs(Z - h - u * 0.2) < 0.05 ? tint("#5b8a3a", 0.8 + hash(k, seed) * 0.4) : 0; }); }
  c.fill([top[0] - 0.5, top[1] - 0.5, top[2] - 0.5, top[0] + 0.5, top[1] + 0.5, top[2] + 0.5], (X, Y, Z) => { const p = X - top[0], q = Y - top[1], r = Z - top[2], off = p * n[0] + q * n[1] + r * n[2] - 0.08, d = Math.hypot(p, q, r); if (Math.abs(off) > (d < 0.2 ? 0.09 : 0.055)) return 0; if (d < 0.2) return tint("#5a3418", 0.8 + hash(X * 16, Y * 16, Z * 16) * 0.4); const a = Math.atan2(r, p - q); return d < 0.36 + 0.09 * Math.cos(a * 9) ? tint("#f2bc34", 0.86 + (d - 0.2) * 0.9) : 0; });
}
/** Straw hat pushed back, checked shirt, arms out, a stitched smile: `s` times life size, facing (0.64, 0.77). */
function scarecrow(c, x, y, z, s) {
  const F = [0.643, 0.766], S = [0.766, -0.643], P = (a, b, h) => [x + (a * S[0] + b * F[0]) * s, y + (a * S[1] + b * F[1]) * s, z + h * s], STRAW = "#e2bd62";
  c.rod(P(0, -0.1, 0), P(0, -0.1, 2), 0.1, "#6b4b2c"); c.rod(P(-1.12, -0.08, 1.72), P(1.12, -0.08, 1.72), 0.075, "#6b4b2c");
  c.fill([x - 1.3 * s, y - 1.3 * s, z + 0.3 * s, x + 1.3 * s, y + 1.3 * s, z + 2 * s], (X, Y, Z, i, j, k) => {
    const p = (X - x) / s, q = (Y - y) / s, h = (Z - z) / s, a = p * S[0] + q * S[1], b = p * F[0] + q * F[1], m = Math.abs(a), check = ((Math.floor(a * 7 + 40) + Math.floor(h * 7)) & 1) === 0;
    if (m < 0.27 + (1.86 - h) * 0.06 && h > 1.02 && h < 1.88 && Math.abs(b) < 0.19) return b > 0.13 && m < 0.035 && Math.abs(((h * 5) % 1) - 0.5) < 0.2 ? "#f0dca6" : tint(check ? "#b5402f" : "#e0c79a", h < 1.1 ? 0.7 : 0.96);
    if (h > 1.52 - m * 0.12 && h < 1.88 - m * 0.1 && m < 0.92 && Math.abs(b) < 0.14) return tint(check ? "#b5402f" : "#e0c79a", 0.94); if (h > 1.38 && h < 1.86 && m >= 0.92 && m < 1.14 && Math.abs(b) < 0.1 && hash(i, j, k, 2) < 0.7 - (m - 0.92) * 1.6) return STRAW;
    if (h > 0.42 && h <= 1.04 && m < 0.29 && m > 0.03 && Math.abs(b) < 0.15) return h < 0.5 && hash(i, j, 1, 3) < 0.5 ? STRAW : a > 0.1 && a < 0.24 && h > 0.68 && h < 0.84 && b > 0.08 ? "#c98f34" : tint("#3f5f86", 0.95); return 0;
  });
  c.ball(P(0, 0, 2.17), 0.31 * s, grain("#dcc393", 0.08)); for (const a of [-0.12, 0.12]) c.ball(P(a, 0.27, 2.22), 0.052 * s, "#2a1c12"); for (let t = -2; t <= 2; t++) c.ball(P(t * 0.06, 0.29 - Math.abs(t) * 0.012, 2.03 + t * t * 0.013), 0.032 * s, "#7a3a2c"); c.ball(P(0, 0.31, 2.13), 0.05 * s, "#d8762c");
  const [hx, hy, hz] = P(0, -0.06, 2.36); c.fill([hx - s * 0.6, hy - s * 0.6, hz - s * 0.3, hx + s * 0.6, hy + s * 0.6, hz + s * 0.7], (X, Y, Z) => { const p = (X - hx) / s, q = (Y - hy) / s, b = p * F[0] + q * F[1], d = Math.hypot(p, q), h = (Z - hz) / s - b * 0.42; return h > 0 && ((h < 0.075 && d < 0.52) || (h < 0.46 && d < 0.29 - h * 0.22)) ? (h > 0.075 && h < 0.17 ? "#8f2f28" : tint("#d3a648", 0.9 + hash(Math.floor(d * 15), 1) * 0.16)) : 0; });
}

export const windmill = {
  title: "Windmill in a barley field",
  seed: 7,
  build(w) {
    const g = w.island({ radius: 9.6, hills: 0.7, depth: 7, ragged: 0.62, flat: [{ x: -2, y: -2, r: 5.6 }, { x: -8, y: 6, r: 5.2 }, { x: 8.5, y: -7, r: 4.6 }, { x: 4, y: 4, r: 3.6 }, { x: 8, y: 0, r: 2.6 }] });
    const c = new Clay("mill"), ax = -1.5, ay = -1.5, WOOD = "#6b4b2c", CREAM = "#e2d8c2", CAP = ["#3a261b", "#6b4631", "#87593c", "#a06d49", "#b98560"];
    /** Eight-sided plan: which face a point belongs to, how far out it is and how far along. */
    const eight = (X, Y) => { const dx = X - ax, dy = Y - ay, f = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)), a = (f * Math.PI) / 4; return [((f % 8) + 8) % 8, dx * Math.cos(a) + dy * Math.sin(a), -dx * Math.sin(a) + dy * Math.cos(a)]; };
    const on = (f, out, along, z) => { const a = (f * Math.PI) / 4; return [ax + Math.cos(a) * out - Math.sin(a) * along, ay + Math.sin(a) * out + Math.cos(a) * along, z]; };

    // Stone foot, with the door on the face that looks at us and a lit window on the shaded side
    c.fill([ax - 4, ay - 4, 1, ax + 4, ay + 4, 4], (X, Y, Z, x, y, z) => {
      const [f, out, along] = eight(X, Y), h = Z - 1, A = 3.35 - h * 0.08, door = f === 1 ? windowAt(along, h, 0.62, 2.1, { arch: true, frame: 0.24, cross: 0, rows: 1 }) : 0, win = f === 0 || f === 2 ? windowAt(along, h - 0.95, 0.42, 1.05, { arch: true, frame: 0.14 }) : 0;
      if (out < A - 0.7) return 0;
      if (door === 2) return out > A - 0.22 ? 0 : h > 1.55 ? (Math.abs(along) < 0.04 ? "#4a331e" : lit(1.1)) : tint("#7a3a2c", ((Math.floor(along * 16 + 400) & 3) === 0 ? 0.66 : 0.95) + hash(Math.floor(along * 4 + 9), z >> 2, 1, 2) * 0.12);
      if (door === 1) return out > A + 0.1 ? 0 : tint(WARM[4], 0.84 + hash(Math.floor((h < 1.48 ? h : Math.atan2(h - 1.48, along) + 9) * 3), Math.sign(along), 2, 3) * 0.26);
      if (win === 2) return out > A - 0.2 ? 0 : lit(1.15); if (win === 3) return out > A - 0.14 ? 0 : "#4a331e"; if (win === 1) return out > A + 0.07 ? 0 : tint(WARM[4], 0.95);
      if (out > A) return 0; const s = dressed(WARM, along * 16 + 200, h * 16, { seed: f }); return s ?? (out > A - 1 / 16 ? 0 : tint(WARM[0], 0.62));
    });
    // White boarded body with dark corner posts, a belt half way and small lit windows
    c.fill([ax - 3.2, ay - 3.2, 4, ax + 3.2, ay + 3.2, 9.7], (X, Y, Z, x, y, z) => {
      const [f, out, along] = eight(X, Y), A = 2.92 - (Z - 4) * 0.145, half = A * 0.4142; if (out > A + 0.16 || out < A - 0.6) return 0;
      const lap = (z & 3) === 0 ? 1 / 16 : 0, corner = Math.abs(along) > half - 0.17, belt = Math.abs(Z - 7.05) < 0.13 || Z > 9.45;
      const low = f <= 2 ? windowAt(along, Z - 5.2, 0.36, 1.05, { frame: 0.12 }) : 0, high = f === 0 || f === 2 ? windowAt(along, Z - 7.75, 0.27, 0.75, { frame: 0.1 }) : 0, win = low || high;
      if (win === 2) return out > A - 0.16 ? 0 : lit(1.1); if (win === 3) return out > A - 0.1 ? 0 : "#4a331e"; if (win === 1) return out > A + 0.12 ? 0 : tint(WOOD, 0.9);
      if (corner || belt) return out > A + 0.1 ? 0 : tint(SHINGLE[2], 0.8 + hash(f, z >> 1, 1, 3) * 0.3);
      return out > A + lap ? 0 : tint(CREAM, ((z & 3) === 0 ? 0.78 : 0.93) + hash(Math.floor(along * 1.2 + (z >> 2) * 0.37), z >> 2, f, 5) * 0.13);
    });
    // Gallery round the waist
    const R = 3.8;
    c.fill([ax - 4.6, ay - 4.6, 3.8, ax + 4.6, ay + 4.6, 5.2], (X, Y, Z) => {
      const [f, out, along] = eight(X, Y), h = Z - 3.85; if (out > R + 0.08 || out < 2.6) return 0;
      if (h >= 0 && h < 0.2) return out > R - 0.08 ? tint(SHINGLE[2], 0.95) : tint("#9a7348", ((Math.floor(out * 16) & 3) === 0 ? 0.6 : 0.9) + hash(Math.floor(out * 4), Math.floor(along * 1.5), f, 2) * 0.2);
      return out > R - 0.16 && out < R - 0.03 && (Math.abs(h - 1.08) < 0.07 || Math.abs(h - 0.64) < 0.045) ? "#8a673e" : 0;
    });
    for (let k = 0; k < 8; k++) { const a = ((k + 0.5) * Math.PI) / 4, r = (R - 0.1) / Math.cos(Math.PI / 8), q = (s, z) => [ax + Math.cos(a) * s, ay + Math.sin(a) * s, z]; c.rod(q(r, 3.7), q(r, 5.12), 0.1, WOOD); c.rod(q(3.45, 2.5), q(r - 0.12, 3.8), 0.1, "#5a3f27"); for (const s of [-0.85, 0, 0.85]) c.rod(on(k, R - 0.1, s, 4), on(k, R - 0.1, s, 4.95), 0.055, WOOD); }

    // Cap: a shingled boat turned to the moon, with its own little window
    c.fill([ax - 3.2, ay - 3.4, 9.5, ax + 3.2, ay + 3.4, 12.7], (X, Y, Z, x, y, z) => {
      const u = Y - ay, s = X - ax, h = Z - 9.6, row = Math.floor((h * 16) / 4), up = h * 16 - row * 4; if (h < 0) return 0;
      const k = Math.sqrt(Math.max(0, 1 - (row / 4 / 2.8) ** 2)), a = 3.1 * (0.22 + 0.78 * k), b = 2.62 * k + (4 - up) * 0.022; if (k <= 0.03) return 0;
      if ((Math.abs(u) / a) ** 2.6 + (Math.abs(s) / b) ** 2 > 1 || u > 2.62) return 0;
      if (u > 2.4) return tint(CREAM, (Math.floor(s * 16 + 160) & 3) === 0 ? 0.68 : 0.92);
      const t = u * 3.5 + (row & 1) * 0.5 + 40, n = Math.floor(t); return t - n < 0.14 && up > 1 ? CAP[0] : tint(CAP[up < 1 ? 1 : up > 3 ? 2 : 3], 0.85 + hash(n, row, s > 0 ? 1 : 2, 6) * 0.38);
    });
    c.fill([ax - 3, ay + 2.3, 9.5, ax + 3, ay + 2.86, 12.6], (X, Y, Z) => { const s = Math.abs(X - ax), h = Z - 9.6, k = Math.sqrt(Math.max(0, 1 - (h / 2.8) ** 2)), b = 2.62 * k; return h >= 0 && s <= b + 0.1 && s > b - 0.2 ? tint(CREAM, 0.9) : h >= 0 && h < 0.16 && s < b ? tint(CREAM, 0.78) : 0; });
    c.ball([ax, ay + 2.7, 12.62], 0.22, GOLD); c.rod([ax, ay + 2.7, 12.6], [ax, ay + 2.7, 13.5], 0.05, GOLD);

    // Sails: lattice on one long spar, cloth laced over most of it, each corner a little full of wind
    const H = [ax, ay + 4.5, 10.4], turn = (27 * Math.PI) / 180, long = 6.5;
    c.rod([ax, ay + 2.4, 10.4], [ax, ay + 4.6, 10.4], 0.3, grain("#5a3f27", 0.2)); c.fill([ax - 0.45, H[1] - 0.25, H[2] - 0.45, ax + 0.45, H[1] + 0.3, H[2] + 0.45], (X, Y, Z) => (Math.hypot(X - ax, Z - H[2]) < 0.44 ? IRON : 0)); c.ball([H[0], H[1] + 0.34, H[2]], 0.27, GOLD);
    c.fill([H[0] - 6.8, H[1] - 0.2, H[2] - 6.8, H[0] + 6.8, H[1] + 0.6, H[2] + 6.8], (X, Y, Z) => {
      const a = X - H[0], b = Z - H[2], depth = Y - H[1]; if (a * a + b * b > 46) return 0;
      const k = Math.round((Math.atan2(b, a) - turn) / (Math.PI / 2)), th = turn + (k * Math.PI) / 2, L = a * Math.cos(th) + b * Math.sin(th), W = -a * Math.sin(th) + b * Math.cos(th);
      if (L > long || L < 0) return 0;
      if (Math.abs(W) < 0.14 && Math.abs(depth) < 0.14) return tint(SHINGLE[3], 0.85 + hash(Math.floor(L * 4), k, 1, 3) * 0.25);
      if (L < 0.95 || W < -0.46 || W > 2) return 0;
      const cell = 0.66, q = (L - 0.95) / cell, inBay = q - Math.floor(q), bar = inBay < 0.13 || L > long - 0.12, edge = W > 1.87 || W < -0.34 || Math.abs(W - 0.94) < 0.05;
      const cloth = q < 6.9 && W > 0.13 && W < 1.95; if (cloth) { const belly = 0.2 + 0.2 * Math.sin(Math.PI * Math.min(1, W / 1.95)) * Math.sin(Math.PI * inBay) ** 0.5; if (depth > belly - 0.1 && depth <= belly) return W > 1.68 ? tint("#b23a34", 0.95) : tint("#f1e2bf", inBay < 0.1 ? 0.8 : 0.96 + hash(Math.floor(L * 9), Math.floor(W * 9), k, 4) * 0.06); if (depth <= belly && depth > 0.08 && (W > 1.86 || q > 6.78)) return "#d8ccaf"; }
      return depth > -0.02 && depth < 0.09 && (bar || edge) ? tint(WOOD, 0.95) : 0;
    });

    // Steps, a millstone against the wall, sacks waiting at the door
    c.fill([0, 0, 1, 4, 4, 1.8], (X, Y, Z) => { const [f, out, along] = eight(X, Y); return f === 1 && Math.abs(along) < 1.05 && out > 3.2 && ((Z < 1.25 && out < 4.35) || (Z < 1.5 && out < 3.95)) ? tint(WARM[3], 0.86 + hash(Math.floor(along * 2 + 5), Z > 1.25 ? 1 : 0, 1, 4) * 0.2) : 0; });
    c.fill([1.7, -2.6, 1, 2.9, -0.6, 2.7], (X, Y, Z) => { const t = (Z - 1) * 0.28, off = X - 2.42 + t, d = Math.hypot(Y + 1.65, Z - 1.8); if (Math.abs(off) > 0.13 || d > 0.8 || d < 0.17) return 0; const a = Math.atan2(Z - 1.8, Y + 1.65) * 8; return tint("#8f8a80", off > 0.05 && Math.sin(a) > 0.75 ? 0.7 : 0.95 + hash(Math.floor(a), Math.floor(d * 9), 1, 2) * 0.12); });
    sack(c, 0.7, 3.1, 1, 1.05, 1); sack(c, 0.1, 3.5, 1, 0.95, 2); sack(c, 0.55, 3.75, 1, 0.8, 3, "#cbb98d");

    // The miller's cart, loaded, its shafts resting on the grass
    const co = [5.2, 1.6], ct = (-28 * Math.PI) / 180, ch = [Math.cos(ct), Math.sin(ct)], cart = (u, v, z) => [co[0] + u * ch[0] - v * ch[1], co[1] + u * ch[1] + v * ch[0], z];
    c.fill([2.6, -1.2, 1.4, 8, 4.4, 2.8], (X, Y, Z) => { const p = X - co[0], q = Y - co[1], u = p * ch[0] + q * ch[1], v = -p * ch[1] + q * ch[0]; if (Math.abs(u) > 1.45 || Math.abs(v) > 0.82 || Z < 1.72 || Z > 2.42) return 0; if (Z < 1.86) return tint("#8a663d", (Math.floor(v * 16 + 160) & 3) === 0 ? 0.66 : 0.98); const side = Math.abs(v) > 0.72 || Math.abs(u) > 1.35; return side && (Z > 2.3 || (Z > 2.0 && Z < 2.14) || Math.abs((((u + 1.45) * 16) % 14.5) - 7) < 1.3) ? tint("#7a3a2c", 1.05) : 0; });
    for (const v of [-1, 1]) { const p = cart(-0.1, v * 0.98, 1.86); wheel(c, p, 0.84, [-ch[1], ch[0]], { wood: "#8a663d" }); c.rod(cart(1.4, v * 0.6, 1.9), cart(3, v * 0.42, 1.1), 0.075, "#7b5c37"); }
    sack(c, ...cart(-0.95, 0.3, 1.86), 0.95, 4); sack(c, ...cart(-0.9, -0.38, 1.86), 1, 5, "#cbb98d"); sack(c, ...cart(-0.2, 0.05, 1.86), 1, 6); sack(c, ...cart(0.5, 0.35, 1.86), 0.9, 7, "#cbb98d"); sack(c, ...cart(0.55, -0.34, 1.86), 0.95, 8); sack(c, ...cart(-0.55, 0, 2.45), 0.85, 9);

    // Straw bales on the mown strip, and someone to mind the crows
    bale(c, 6.8, -3.2, 1, 0.92, [0.92, 0.39], 1); bale(c, 8.9, -4.3, 1, 0.92, [0.3, 0.95], 2); bale(c, 6.2, -5.6, 1, 0.92, [0.99, 0.1], 3);
    scarecrow(c, -6.4, 6.6, 1, 1.55);
    for (const [x, y, tall, k] of [[2.55, -3.1, 2.3, 1], [3.05, -3.7, 1.8, 2], [2.2, -3.9, 2.7, 3], [2.75, -4.5, 2.1, 4]]) sunflower(c, x, y, 1, tall, k);
    leafy(c, { x: 5.6, y: -8.4, z: 1, tall: 5.6, r: 2.75, pal: GREENS, seed: 5, fruit: "#c4382b" }); leafy(c, { x: 10.6, y: -8.6, z: 1, tall: 4, r: 1.8, pal: GREENS, seed: 8, fruit: "#c4382b" });
    for (const [x, y] of [[4.1, -6.7], [6.6, -6.9], [7.6, -7.6], [4.7, -6.3]]) c.ball([x, y, 1.12], 0.13, "#c4382b");
    c.into(w);

    // Barley in rows on the left, stubble where the bales lie
    const field = (x, y) => Math.hypot(x + 7.5, y - 6) < 5.9 && y > 1 && x < 0 && !w.edge(x, y) && g(x, y) === 1, mown = (x, y) => Math.hypot(x - 8.5, y + 6) < 4.9 && x > 4 && y < -1 && !w.edge(x, y) && g(x, y) === 1;
    for (const { x, y } of g.cells()) { if (field(x, y)) { w.set(x, y, 0, "farmland"); if (((x % 5) + 5) % 5 !== 1) w.add(x, y, 1, `hearth-barley${Math.floor(hash(x, y, 1, 9) * 4) + (smoothNoise(x / 2.6 + 20, y / 3.4 + 20, 5) < 0.46 ? 4 : 0)}`); } else if (mown(x, y)) { w.set(x, y, 0, "farmland"); w.add(x, y, 1, "hearth-stubble"); } }
    w.path(g, [[2, 2], [4, 4], [4, 9]], "path", { wide: 2 }); w.path(g, [[4, 4], [9, 0]], "path");
    // Fence between lane and field
    for (let y = 5; y <= 11; y++) if (g(0, y) !== null) w.add(0, y, g(0, y), fence("oakPlanks"));
    w.lamppost(1, 5, g(1, 5) ?? 1, 1); w.lamppost(6, 5, g(6, 5) ?? 1, 2);
    w.lantern(2, -1, 3, { hang: true }); w.lantern(0, 2, 3, { hang: true });
    w.light(0.9, 0.9, 3.2, { power: 4 }); w.light(2.6, -1.5, 5.8, { power: 3 }); w.light(-1.5, 2.6, 5.8, { power: 2 });
    w.scatter(g, ["grass", "grass", "grass", "flowerRed", "flowerBlue"], 0.34); w.hangings(g, 0.3);
  },
  view: { az: 50 },
};
/* ── 2. A small proud castle ───────────────────────────────────────────── */

for (const [side, across, out] of [["e", (x, y) => y, (x) => 15 - x], ["s", (x) => x, (x, y) => 15 - y], ["w", (x, y) => y, (x) => x], ["n", (x) => x, (x, y) => y]]) defineShape(`hearth-merlon${side}`, (x, y, z) => { const a = across(x, y), o = out(x, y); if (o > 6) return z === 0 ? tint(PALE[2], 0.9 + hash(x, y, 1) * 0.12) : 0; if (z < 6) return z === 5 ? tint(PALE[4], 0.95) : tint(PALE[a === 0 ? 0 : 2 + (hash(a, z, 2) < 0.4 ? 1 : 0)], 0.95); const wide = z > 13 ? [2, 13] : [3, 12]; if (z > 14 || a < wide[0] || a > wide[1]) return 0; return z > 13 ? tint(PALE[4], 1) : tint(PALE[a === 3 ? 4 : a === 12 ? 1 : 2 + (hash(a, z, 3) < 0.4 ? 1 : 0)], z === 9 && a !== 7 ? 0.8 : 0.97); });

export const castle = {
  title: "Small castle with a gatehouse",
  seed: 11,
  build(w) {
    const g = w.island({ radius: 10, hills: 0.9, depth: 6.5, ragged: 0.5, flat: [{ x: -2, y: -1.5, r: 7.9, z: 1 }, { x: 10, y: -9, r: 4 }, { x: -9, y: 9.5, r: 4.4 }, { x: 8, y: 4, r: 3.6 }, { x: 3, y: 8, r: 2.4 }] });
    const c = new Clay("castle", "hewn"), G = 2, BLUE = "#2f5cb8", yc = -1;
    // The crag the walls stand on: rock where the plateau steps down
    for (const { x, y, z } of g.cells()) if (z === 2 && [[1, 0], [0, 1]].some(([a, b]) => g(x + a, y + b) === 1)) w.set(x, y, 1, hash(x, y, 1, 3) < 0.6 ? "rock" : "mossCobble");
    // The road: through the gate, out along the terrace, down five broad steps and away over the meadow
    const way = new Set(), pave = (x0, y0, x1, y1, z) => { for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (g(x, y) !== null) { way.add(x + 64 * y); w.set(x, y, z, setts); if (z > 0 && !w.has(x, y, z - 1)) w.set(x, y, z - 1, "hewnMossy"); } };
    pave(-4, -2, 7, -1, 1); pave(-1, -4, 1, 2, 1); pave(8, -2, 9, 0, 1); pave(8, 1, 9, 4, 0); pave(7, 5, 8, 7, 0); w.set(9, 5, 0, setts); way.add(9 + 64 * 5); for (let y = -2; y <= 0; y++) w.set(9, y, 0, y === -1 ? "mossCobble" : "hewnMossy");
    c.fill([8, 1, 1, 10, 3, 2], (X, Y, Z, i, j, k) => { const n = Math.floor((Y - 1) / 0.4), top = 1.8 - n * 0.2, f = (Y - 1) / 0.4 - n; if (Z > top) return 0; return Z > top - 0.0625 ? (f > 0.84 ? tint("#a8a193", 0.96) : sett(i & 15, j & 15, 1).p) : dressed(["#4f4e50", "#6a6764", "#77736d", "#858077", "#96907f"], (Math.abs(X - 10) < 0.07 ? j : i) + 160, k, { long: 9, high: 5, seed: 4 }) ?? "#3f3f43"; });
    for (const [x, y, z] of [[9.82, -1.8, 2], [9.82, -0.55, 2], [9.82, 0.75, 2], [9.8, 3.4, 1], [9.75, 4.7, 1]]) c.fill([x - 0.2, y - 0.2, z, x + 0.2, y + 0.2, z + 0.62], (X, Y, Z) => (Math.hypot(X - x, Y - y) < 0.17 - Math.max(0, Z - z - 0.45) * 0.5 ? tint("#8f897c", 0.8 + hash(Math.floor(X * 16), Math.floor(Y * 16), Math.floor(Z * 16)) * 0.25) : 0));
    for (const { x, y, z } of g.cells()) if (z === 2) for (const [a, b] of [[1, 0], [0, 1]]) if (g(x + a, y + b) === 1 && !way.has(x + a + 64 * (y + b)) && [[7, 1], [6, 7]].every(([p, q]) => Math.hypot(p - x - a, q - y - b) > 1.1) && hash(x, y, a, 6) < 0.52) boulder(c, x + 0.5 + a * 0.55 + (hash(x, y, a, 7) - 0.5) * 0.3, y + 0.5 + b * 0.55 + (hash(x, y, a, 8) - 0.5) * 0.3, 1 + hash(x, y, a, 9) * 0.2, 0.66 + hash(x, y, a, 10) * 0.3, { seed: x * 9 + y * 5 + a, flat: 0.95, moss: 0.24 });

    // Curtain walls, their walk boarded on the inside
    const X0 = -6, Y0 = -7, X1 = 2, Y1 = 4, stone = (x, y, z) => (z <= G && hash(x, y, z, 5) < 0.55 ? "hewnMossy" : "hewn");
    w.box(X0, Y0, G - 1, X1, Y1, G + 3, stone, { hollow: true }); w.box(X0 + 1, Y0 + 1, G + 3, X1 - 1, Y1 - 1, G + 3, "pinePlanks", { hollow: true });
    for (let x = X0; x <= X1; x++) { w.set(x, Y1, G + 4, "hearth-merlons"); w.set(x, Y0, G + 4, "hearth-merlonn"); } for (let y = Y0 + 1; y < Y1; y++) { w.set(X1, y, G + 4, "hearth-merlone"); w.set(X0, y, G + 4, "hearth-merlonw"); }
    for (const x of [-3, 0]) { w.box(x, Y1 + 1, G - 1, x, Y1 + 1, G + 1, "hewn"); w.set(x, Y1 + 1, G + 2, slope("hewn", "n", 0, 16)); }

    // Round towers
    const tower = (x, y, r, high, roof, seed, { windows = [], ivy = null, dormers = [], cloth = BLUE, teeth = 9, flag = true } = {}) => {
      const top = G + high; drum(c, { x, y, r, z0: G - 1, z1: top, seed, windows, ivy, grow: (z) => Math.max(0, G + 0.6 - z) * 0.22, bands: [[G + 3.9, G + 4.1, 0.08]] }); crown(c, { x, y, r, z: top, seed, teeth });
      drum(c, { x, y, r: r - 0.22, z0: top, z1: top + 1.05, seed: seed + 7 }); cone(c, { x, y, r: r + 0.12, z: top + 1, h: roof, seed, flare: 0.28, dormers }); finial(c, x, y, top + 1 + roof - 0.1, flag ? { cloth, tall: 1.25 } : { tall: 0.7 });
    };
    const slit = (at, z) => ({ at, z, half: 0.13, tall: 1, cross: 0, rows: 1, frame: 0.1, warm: 1.5 });
    tower(-5.5, 4.5, 1.85, 5.6, 3.7, 1, { windows: [slit(1.2, G + 2.6), slit(0.35, G + 4.5)], ivy: (a, z) => 1.15 - (z - G) * 0.24 - Math.abs(swing(a, 1.9)) * 0.35 });
    tower(2.5, 4.5, 1.8, 4.6, 3.3, 2, { flag: false, windows: [slit(1.25, G + 2.3), slit(0.2, G + 2.9)] });
    tower(2.5, -6.5, 1.85, 6.6, 3.8, 3, { windows: [slit(0.5, G + 2.8), slit(0.95, G + 5)] });

    // The keep, with a lit room under its roof
    const kx = -3.6, ky = -3.9, kr = 2.55, kt = G + 8.2;
    drum(c, { x: kx, y: ky, r: kr, z0: G, z1: kt, seed: 4, windows: [{ at: 0.35, z: G + 5.2, half: 0.34, tall: 1.4, arch: true, frame: 0.14 }, { at: 1.25, z: G + 5.2, half: 0.34, tall: 1.4, arch: true, frame: 0.14 }], bands: [[G + 4.6, G + 4.8, 0.08]] }); crown(c, { x: kx, y: ky, r: kr, z: kt, seed: 4, teeth: 12, out: 0.5 });
    drum(c, { x: kx, y: ky, r: kr - 0.2, z0: kt, z1: kt + 1.7, seed: 5, windows: [-0.35, 0.25, 0.85, 1.45, 2.05].map((at) => ({ at, z: kt + 0.45, half: 0.26, tall: 0.95, arch: true, frame: 0.1, warm: 1.35 })) });
    cone(c, { x: kx, y: ky, r: kr + 0.2, z: kt + 1.65, h: 4.3, seed: 6, flare: 0.36, dormers: [0.3, 1.3], up: 0.17, size: 0.36 }); finial(c, kx, ky, kt + 5.85, { cloth: BLUE, tall: 1.6, long: 2.3, high: 0.95 });

    // A hall in the ward: only its roof and its chimney look over the wall
    w.box(-2, -6, G, 1, -4, G + 4, "hewn"); c.fill([1.7, -6, G + 5, 2, -3, G + 7], (X, Y, Z) => (Z < G + 5 + (1.5 - Math.abs(Y + 4.5)) * 1.15 ? (Math.hypot(Y + 4.5, Z - G - 5.55) < 0.36 ? lit(1.3, "#ffc46a") : tint(PALE[2], 0.95)) : 0));
    pitched(c, { x0: -2, y0: -6, x1: 2, y1: -3, z: G + 5, pitch: 1.15, seed: 4, dormers: [{ side: 1, at: -0.2, out: 1.35, half: 0.36, tall: 0.7, wall: PALE[2] }] });

    // Gatehouse: two turrets, an arch between them, the portcullis drawn up
    w.box(X1, -2, G, X1, -1, G + 3, null); w.box(X1 - 1, -2, G, X1 - 1, -1, G + 2, null);
    for (const s of [-1, 1]) { const y = yc + s * 2.2; drum(c, { x: 3.55, y, r: 1.2, z0: G - 1, z1: G + 4.9, seed: 10 + s, windows: [slit(0.45, G + 2.4)], grow: (z) => Math.max(0, G + 0.5 - z) * 0.2 }); crown(c, { x: 3.55, y, r: 1.2, z: G + 5, seed: 12 + s, teeth: 7, out: 0.34 }); }
    c.fill([2, yc - 1.4, G - 1, 5.2, yc + 1.4, G + 5], (X, Y, Z) => {
      const a = Y - yc, h = Z - G, front = 4.75, part = windowAt(a, h, 0.92, 2.7, { arch: true, frame: 0.3, cross: 0, rows: 1 }); if (h < 0) return X < front ? tint(PALE[2], 0.8) : 0; if (part >= 2) return X < 4.35 && X > 4.18 && h > 1.75 && (Math.abs(((a + 5) * 16) % 5) < 1.6 || Math.abs((h * 16) % 6) < 1.5) ? IRON : 0;
      if (part === 1 && X < front - 0.4) return dressed(PALE, X * 16 + 160, h * 16, { seed: 5 }) ?? tint(PALE[0], 0.62); if (part === 1) return X < front + 0.12 ? tint(PALE[4], 0.82 + hash(Math.floor((h < 1.78 ? h * 2.6 : (Math.atan2(h - 1.78, a) + 9) * 3.4)), Math.sign(a), 2, 3) * 0.24) : 0;
      if (h > 4.05) { if (h > 4.3 && X > 5.02) return 0; const tooth = Math.floor((a + 1.4) / 0.4) & 1; if (h > 4.62 && tooth) return 0; return X < 5.05 && X > 4.6 ? tint(PALE[h > 4.56 && !(h > 4.62 && h < 4.9) ? 4 : 3], 0.92) : X <= 4.6 && h < 4.2 ? tint(PALE[2], 0.95) : 0; }
      if (h > 3.6 && X > front) return X < front + (h - 3.6) * 0.7 && ((Math.floor((a + 1.4) / 0.2) & 1) === 0) ? tint(PALE[2], 0.95) : 0;
      return X < front ? dressed(PALE, a * 16 + 160, h * 16, { seed: 9 }) ?? (X > front - 1 / 16 ? 0 : tint(PALE[0], 0.62)) : 0;
    });
    c.fill([4.74, yc - 0.4, G + 2.85, 5, yc + 0.4, G + 3.65], (X, Y, Z) => { const a = Math.abs(Y - yc), h = Z - G - 2.88, half = 0.33 * Math.min(1, 0.12 + (h / 0.36) ** 0.6); if (a > half || h > 0.74) return 0; return a > half - 0.075 || h > 0.67 ? GOLD : X > 4.92 ? 0 : a < 0.045 || Math.abs(h - 0.42) < 0.045 ? GOLD : BLUE; });
    for (const s of [-1, 1]) drape(c, 4.78, yc + s * 2.2, G + 3.9, { face: "e", wide: 0.95, tall: 2.6, cloth: BLUE });
    // Long banners down the moonlit wall and the keep
    drape(c, -1, Y1 + 1.02, G + 3.6, { wide: 1.3, tall: 3, cloth: BLUE });
    drape(c, kx + 0.1, ky + kr + 0.03, G + 7.2, { wide: 1.2, tall: 3.2, cloth: BLUE });

    // A striped pavilion on the meadow
    const px = -9.4, py = 9, PR = 1.75; const strip = (a, k) => (Math.floor(((a / (2 * Math.PI)) + 0.5) * 16) & 1 ? tint("#e6dcc3", k) : tint(BLUE, k));
    c.fill([px - 2.2, py - 2.2, 1, px + 2.2, py + 2.2, 4.9], (X, Y, Z) => { const dx = X - px, dy = Y - py, d = Math.hypot(dx, dy), a = Math.atan2(dy, dx), h = Z - 1; if (h < 1.75) { const gap = Math.abs(swing(a, 0.75)); if (gap < 0.32 - h * 0.1) return 0; const r = PR + Math.sin(a * 16) * 0.05 + (gap < 0.5 - h * 0.1 ? 0.14 : 0); return d < r && d > r - 0.13 ? strip(a, 0.94) : 0; } const t = (h - 1.75) / 2, r = (PR + 0.22) * (1 - t) ** 1.25 + 0.05; if (t > 1) return 0; return d < r && d > r - 0.2 ? strip(a, 1) : 0; });
    c.fill([px - 2.2, py - 2.2, 2.4, px + 2.2, py + 2.2, 2.85], (X, Y, Z) => { const d = Math.hypot(X - px, Y - py), a = Math.atan2(Y - py, X - px), h = 2.85 - Z; return d < PR + 0.24 && d > PR + 0.12 && h < 0.2 + 0.2 * Math.abs(Math.sin(a * 8)) ? (h > 0.12 + 0.2 * Math.abs(Math.sin(a * 8)) ? "#e8c66a" : strip(a, 0.98)) : 0; });
    finial(c, px, py, 4.7, { cloth: BLUE, tall: 0.9, long: 1.1, high: 0.5 }); w.light(px, py, 2.4, { power: 7 });
    // Where the archers practise, with a fire to sit at
    c.fill([-6.2, 10.1, 1, -4.4, 11.8, 3.2], (X, Y, Z) => { const p = X + 5.3, q = Y - 11, n = p * 0.5 + q * 0.86 + (Z - 2.1) * 0.12, a = -p * 0.86 + q * 0.5, d = Math.hypot(a, Z - 2.15); if (Math.abs(n) < 0.12 && d < 0.72) return n > 0.02 ? (d < 0.15 ? "#e8c66a" : d < 0.32 ? "#b23a34" : d < 0.5 ? "#e6dcc3" : d < 0.65 ? BLUE : "#b8923e") : "#b8923e"; return Z < 2.2 && Math.abs(Math.abs(a) - 0.5 + (Z - 1) * 0.2) < 0.055 && Math.abs(n + 0.18) < 0.06 ? "#6b4b2c" : 0; });
    for (const [x, y, z] of [[-5.05, 11.2, 2.3], [-5.5, 11.35, 2.05]]) { c.rod([x, y, z], [x + 0.35, y + 0.6, z + 0.12], 0.035, "#8a663d"); c.ball([x + 0.35, y + 0.6, z + 0.12], 0.07, "#e6dcc3"); }
    w.set(-6, 8, g(-6, 8) ?? 1, "campfire"); c.rod([-6.6, 9.4, 1.18], [-5.2, 9.7, 1.18], 0.19, grain("#5d452c", 0.25));

    // Pines
    for (const [x, y, tall, r, s] of [[10.5, -9.5, 7.6, 2.2, 1], [8, -11, 6.2, 1.9, 2], [12, -6.5, 5.6, 1.8, 3], [-11, 5, 6.4, 1.9, 4], [-13, 8, 4.8, 1.5, 5]]) if (g(x, y) !== null) snowPine(c, { x: x + 0.5, y: y + 0.5, z: g(x, y), tall, r, seed: s, snow: 0, green: "#1f4a38", tips: "#3f7a58" });
    c.into(w);

    w.light(3.3, yc, G + 2, { power: 10, colour: "#ffb052" }); w.light(0, yc, G + 2.2, { power: 9, colour: "#ffb052" }); w.light(6.2, yc, G + 1.8, { power: 4 }); w.light(kx + 3.4, ky + 1.2, G + 6, { power: 3 }); w.light(kx + 1.2, ky + 3.6, G + 6, { power: 3 });
    for (const [x, y] of [[7, 1], [6, 7]]) if (g(x, y) !== null) w.lamppost(x, y, g(x, y), 2);
    w.scatter(g, ["grass", "grass", "grass", "flowerBlue", "flowerWhite"], 0.32); w.hangings(g, 0.3);
  },
};

/* ── 3. A temple by an oasis ───────────────────────────────────────────── */

const SANDS = ["#a5854f", "#c2a468", "#d3b67a", "#dfc68e", "#ecd8a8"], TEAL = ["#123a40", "#1d5a60", "#27787d", "#338c8d", "#55aca6"];
/** Sand blown into ripples, and the layered rock of a desert cliff. */
defineBlock("hearth-dune", { all: (x, y) => { const v = Math.sin(((x + 2 * y) * Math.PI) / 8 + Math.sin((x * Math.PI) / 8) * 1.2); return { p: { c: tint(v > 0.6 ? "#e0c78e" : v < -0.65 ? "#d2b67c" : "#dabf85", 0.95 + hash(x, y, 1, 3) * 0.09) }, h: v * 0.8 }; } });
/** A wind-shaped dune on the island's cover: a long gentle side, a sharp crest, a steep lee. */
function dune(c, g, { x, y, wide, long, high, turn }) {
  const co = Math.cos(turn), si = Math.sin(turn), m = Math.max(wide, long) * 1.4;
  const rise = (X, Y) => { const p = ((X - x) * co + (Y - y) * si) / wide, q = (-(X - x) * si + (Y - y) * co) / long; if (Math.abs(q) >= 1) return 0; const t = p + q * q * 0.8; return high * (1 - q * q) * Math.max(0, t < 0 ? 1 - (-t) ** 1.25 : 1 - t * 2.1); };
  c.fill([x - m, y - m, 0, x + m, y + m, high + 3], (X, Y, Z, i, j) => { const base = g(Math.floor(X), Math.floor(Y)); if (base === null || Z < base) return 0; const r = rise(X, Y); if (r < 0.02 || Z >= base + r) return 0; const v = Math.sin((((X - x) * co + (Y - y) * si) * 9 + Math.sin(Y * 2.2) * 1.4)); return tint(v > 0.6 ? "#e3ca92" : v < -0.7 ? "#cfb37a" : "#dabf85", 0.95 + hash(i, j, 1, 3) * 0.09); });
}
const CLIFF = ["#d8b878", "#c99a5a", "#b9743f", "#a85c34", "#c58a50", "#96502f", "#b87a48", "#8a4a2e"];
for (let i = 0; i < 8; i++) defineBlock(`hearth-cliff${i}`, { all: (x, y) => { const line = Math.floor((y + smoothNoise(x / 4, i, 5, 4) * 2.4) / 5), c = CLIFF[(i + line) % 8], edge = Math.floor((y + 1 + smoothNoise(x / 4, i, 5, 4) * 2.4) / 5) !== line; return { p: { c: tint(c, (edge ? 0.76 : 0.95) + hash(x, y, 1, i) * 0.09) }, h: edge ? -1 : 0.3 }; } });

export const oasis = {
  title: "Desert temple by an oasis",
  seed: 5,
  build(w) {
    const g = w.island({ radius: 10, hills: 1.1, depth: 6.5, ragged: 0.45, top: "hearth-dune", under: (x, y, z) => `hearth-cliff${(((-z) % 8) + 8) % 8}`, core: (x, y, z) => `hearth-cliff${(((-z) % 8) + 8) % 8}`, ores: 0, flat: [{ x: -3.5, y: -3.5, r: 6.6 }, { x: 4, y: 4, r: 6 }, { x: 9, y: -7, r: 4 }, { x: -8, y: 8, r: 4.2 }, { x: 4.6, y: -5, r: 4.2 }, { x: -4, y: 5, r: 2.4 }, { x: 8.4, y: -1, r: 1.8 }] });
    const c = new Clay("oasis", "sandstone"), stone = (pal, s = 1) => (u, v) => dressed(pal, u, v, { seed: s });
    // Pool, stepped down to on the temple side
    const pool = [], inPool = (x, y) => x >= 1 && y >= -5 && Math.hypot((x - 3.6) / 5.4, (y - 2.2) / 6.6) + (smoothNoise(x / 2, y / 2, 3) - 0.5) * 0.2 < 1 && [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [2, 0], [0, 2]].every(([a, b]) => g(x + a, y + b) !== null);
    for (const { x, y } of g.cells()) if (inPool(x, y)) { for (let z = 1; z < 4; z++) w.set(x, y, z, null); w.set(x, y, 0, seaTop("pool", x, y)); w.set(x, y, -1, "sandstone"); pool.push([x, y]); }

    // Platform with a gold line round it
    const X1 = 0, Y1 = 1.5, X0 = -8, Y0 = -8;
    c.fill([X0, Y0, 0, X1 + 1, Y1 + 1.2, 2.2], (X, Y, Z) => { const step = Z < 1.5 ? 0.85 : 0, a = X - X1 - step, b = Y - Y1 - step; if (a > 0 || b > 0 || (Z < 1 && b > -0.2 && X < 0.3)) return 0; if (Math.max(a, b) < -0.7 && Z < 1.9) return 0; const u = a > b ? Y * 16 : X * 16; if (Z > 2.08) return Math.max(a, b) > -0.28 ? tint(SANDS[4], 0.98) : tint(((Math.floor(X * 1.25 + 40) + Math.floor(Y * 1.25 + 40)) & 1) ? "#cfae74" : "#2f7f80", 0.95 + hash(Math.floor(X * 16), Math.floor(Y * 16), 1) * 0.08); if (Z > 1.92) return GOLD; return dressed(SANDS, u + 320, Z * 16, { seed: 2 }) ?? tint(SANDS[0], 0.8); });
    // Hall behind the columns: carved walls, tall lit doorways
    const hall = [-7, -7, -2, -0.5];
    c.fill([hall[0], hall[1], 2.2, hall[2], hall[3], 6.9], (X, Y, Z) => {
      const a = X - hall[2], b = Y - hall[3], east = a > b, u = east ? Y : X, h = Z - 2.2; if (Math.max(a, b) < -0.55) return 0;
      const bays = east ? [-5.6, -3.75, -1.9] : [-5.7, -3.4]; for (const m of bays) { const part = windowAt(u - m, h, 0.52, 3.1, { arch: true, frame: 0.2, cross: 1, rows: 3 }); if (part === 1) return Math.max(a, b) > 0 ? 0 : { ...GOLD }; if (part === 3) return Math.max(a, b) > -0.2 ? 0 : "#6b4b2c"; if (part === 2) return Math.max(a, b) > -0.3 ? 0 : lit(1.2, "#ffae4a"); }
      if (h > 3.7 && h < 4.1) return ((Math.floor(u * 4 + 80) + Math.floor(h * 4)) & 1) ? TEAL[3] : "#e6cf98"; return dressed(SANDS, u * 16 + 320, h * 16, { seed: 4 }) ?? tint(SANDS[0], 0.8);
    });
    // Columns with lotus heads in gold and teal
    const column = (x, y) => c.fill([x - 0.7, y - 0.7, 2.2, x + 0.7, y + 0.7, 6.5], (X, Y, Z) => {
      const dx = X - x, dy = Y - y, d = Math.hypot(dx, dy), h = Z - 2.2, f = Math.cos(Math.atan2(dy, dx) * 8), sq = Math.max(Math.abs(dx), Math.abs(dy));
      if (h < 0.22) return sq < 0.52 ? tint(SANDS[4], 0.95) : 0; if (h < 0.42) return d < 0.48 ? GOLD : 0; if (h > 4.05) return sq < 0.56 ? tint(SANDS[4], 0.96) : 0;
      if (h > 3.2) { const t = (h - 3.2) / 0.85, r = 0.34 + 0.26 * t ** 1.6; return d < r + (f > 0.2 ? 0.03 : 0) ? (t > 0.86 ? GOLD : f > 0.2 ? TEAL[3] : GOLD) : 0; } if (h > 3.04 || Math.abs(h - 1.1) < 0.06) return d < 0.4 ? GOLD : 0;
      const r = 0.37 - h * 0.012; return d < r - (f < -0.4 ? 0.05 : 0) ? tint(f < -0.4 ? SANDS[1] : SANDS[3], 0.92 + hash(Math.floor(h * 5), 1, 2) * 0.1) : 0;
    });
    for (const y of [-7.3, -5.15, -3, -0.85, 1]) column(-0.55, y); for (const x of [-7.4, -5.1, -2.8]) column(x, 1);
    // Beam, carved frieze, gold edge, low wall on the roof
    const roof = (z0, z1, out, paintOf) => c.fill([X0, Y0, z0, X1 + out + 0.1, Y1 + out + 0.1, z1], (X, Y, Z) => { const a = X - X1 - out, b = Y - Y1 - out; if (a > 0 || b > 0) return 0; if (Math.max(a, b) < -1.2 && Z < z1 - 0.1) return 0; return paintOf(a > b ? Y : X, Z, Math.max(a, b)); });
    roof(6.45, 7.3, 0, (u, z, e) => { const h = z - 6.45; if (h < 0.1 || h > 0.75) return GOLD; const k = ((u * 1.6) % 1 + 1) % 1, m = Math.abs(k - 0.5) + Math.abs(h - 0.42) * 1.1; if (m < 0.16) return e > -0.04 ? GOLD : GOLD; if (m < 0.33) return TEAL[3]; return e > -0.06 && m < 0.4 ? 0 : tint(SANDS[3], 0.95); });
    roof(7.3, 7.75, 0.42, (u, z, e) => { const h = z - 7.3; return h > 0.36 && e > -0.3 ? GOLD : h > 0.36 ? (((u * 16) % 20 + 20) % 20 < 1 ? SANDS[1] : tint(SANDS[3], 0.9 + hash(Math.floor(u * 0.8), Math.floor(e * 1.1), 1) * 0.1)) : e > -(0.42 - h * 1.1) || e < -0.5 ? tint(SANDS[4], 0.94) : tint(SANDS[3], 0.92); });
    c.fill([X0, Y0, 7.75, X1 + 0.4, Y1 + 0.4, 8.5], (X, Y, Z) => { const a = X - X1 - 0.18, b = Y - Y1 - 0.18, m = Math.max(a, b), u = a > b ? Y : X, h = Z - 7.75; if (m > 0 || m < -0.34) return 0; const k = ((u * 1.25) % 1 + 1) % 1; if (h > 0.34 && Math.abs(k - 0.5) > 0.42 - (h - 0.34) * 0.9) return 0; return h > 0.6 ? GOLD : dressed(SANDS, u * 16 + 320, h * 16, { seed: 7, high: 6 }) ?? tint(SANDS[0], 0.85); });
    // Drum of small arches and the ribbed dome
    const dx0 = -4, dy0 = -3.3, DR = 2.55;
    drum(c, { x: dx0, y: dy0, r: DR + 0.12, z0: 7.7, z1: 9.1, pal: SANDS, seed: 8, windows: Array.from({ length: 12 }, (_, i) => ({ at: (i * Math.PI) / 6 + 0.26, z: 8, half: 0.24, tall: 0.78, arch: true, frame: 0.08, warm: 1.4, cross: 0, rows: 1 })), bands: [[8.96, 9.1, 0.1]] });
    c.fill([dx0 - 3, dy0 - 3, 9.1, dx0 + 3, dy0 + 3, 13.2], (X, Y, Z, i, j, k) => { const h = (Z - 9.1) / 3.6; if (h > 1) return 0; const r = DR * (h < 0.32 ? 1 + 0.07 * Math.sin((h / 0.32) * Math.PI) : Math.sqrt(Math.max(0, 1 - ((h - 0.32) / 0.68) ** 2)) * (1 - 0.12 * ((h - 0.32) / 0.68)) ), d = Math.hypot(X - dx0, Y - dy0); const a = (Math.atan2(Y - dy0, X - dx0) / (Math.PI * 2)) * 12 + 24, f = a - Math.floor(a), rib = Math.min(f, 1 - f) * ((Math.PI * 2 * r) / 12) < 0.09; if (d > r + (rib ? 0.06 : 0) || d < r - 0.45) return 0; if (rib) return GOLD; const row = Math.floor((Z - 9.1) * 5.3), t = Math.floor(f * 5 + (row & 1) * 0.5); return { c: tint(TEAL[((row % 4) + 4) % 4 === 3 ? 4 : 2 + (hash(t, row, Math.floor(a)) < 0.45 ? 1 : 0)], 0.86 + hash(t, row, Math.floor(a), 2) * 0.3), gloss: 0.35, rough: 0.22 }; });
    c.ball([dx0, dy0, 12.8], 0.36, GOLD, 0.7); c.ball([dx0, dy0, 13.25], 0.22, GOLD); c.rod([dx0, dy0, 13.2], [dx0, dy0, 14.3], 0.1, GOLD, 0.03);

    // A path of old flagstones half lost in the sand, and a fire burning on either side of the steps
    const line = [[-2.3, 11], [-2, 8.2], [-1.2, 5.2], [-1, 2.3]], off = (X, Y) => { let best = 9; for (let i = 1; i < line.length; i++) { const [a, b] = line[i - 1], [p, q] = line[i], L = (p - a) ** 2 + (q - b) ** 2, t = Math.max(0, Math.min(1, ((X - a) * (p - a) + (Y - b) * (q - b)) / L)); best = Math.min(best, Math.hypot(X - a - (p - a) * t, Y - b - (q - b) * t)); } return best; };
    c.fill([-4, 2.2, 1, 1, 11.2, 1.125], (X, Y, Z, i, j) => {
      const d = off(X, Y); if (d > 1.15 || g(Math.floor(X), Math.floor(Y)) !== 1) return 0; let a = 9, b = 9, id = 0; const u = X * 1.45, v = Y * 1.45;
      for (let p = Math.floor(u) - 1; p <= Math.floor(u) + 1; p++) for (let q = Math.floor(v) - 1; q <= Math.floor(v) + 1; q++) { const e = Math.hypot(p + 0.2 + hash(p, q, 1, 9) * 0.6 - u, q + 0.2 + hash(p, q, 2, 9) * 0.6 - v); if (e < a) { b = a; a = e; id = hash(p, q, 3, 9); } else if (e < b) b = e; }
      if (b - a < 0.13 || d > 0.72 + id * 0.45 || id < 0.08) return 0; return b - a < 0.22 && Z > 1.0625 ? 0 : tint(["#b7a37c", "#c9b48a", "#a8926a", "#d3c096"][Math.floor(id * 40) % 4], 0.9 + hash(i, j, 4) * 0.12);
    });
    for (const [x, y] of [[-2.6, 3.3], [0.35, 3.3]]) {
      c.fill([x - 0.6, y - 0.6, 1, x + 0.6, y + 0.6, 2.62], (X, Y, Z) => { const h = Z - 1, sq = Math.max(Math.abs(X - x), Math.abs(Y - y)), d = Math.hypot(X - x, Y - y); if (h < 0.2) return sq < 0.44 ? tint(SANDS[4], 0.95) : 0; if (h < 0.95) return d < 0.27 ? (h > 0.5 && h < 0.62 ? GOLD : tint(SANDS[3], 0.94)) : 0; const r = 0.24 + 0.32 * Math.min(1, (h - 0.95) / 0.42) ** 0.6; return h < 1.5 && d < r && !(h > 1.34 && d < r - 0.1) ? (h > 1.38 ? GOLD : { c: "#8a5a34", metal: true, rough: 0.4 }) : 0; });
      flames(c, w, x, y, 2.32, 0.5, { power: 5, seed: x * 3 });
    }
    // Water lilies in the quiet corner of the pool
    for (const [x, y, r, bloom] of [[2.2, 7.3, 0.36, true], [3, 7.7, 0.28, false], [2.9, 6.7, 0.3, false], [6.3, 5.2, 0.34, true], [6.9, 4.4, 0.27, false], [1.6, 5.9, 0.26, false]]) {
      c.fill([x - r, y - r, 1, x + r, y + r, 1.06], (X, Y) => { const d = Math.hypot(X - x, Y - y), a = swing(Math.atan2(Y - y, X - x), hash(x * 10, 3) * 6); return d < r && Math.abs(a) > 0.28 ? tint("#4f8a45", d > r - 0.07 ? 0.78 : 0.95 + hash(Math.floor(a * 3), 2) * 0.12) : 0; });
      if (bloom) c.fill([x - 0.3, y - 0.3, 1.06, x + 0.3, y + 0.3, 1.42], (X, Y, Z) => { const h = (Z - 1.06) / 0.34, d = Math.hypot(X - x, Y - y), a = Math.atan2(Y - y, X - x); return d < 0.07 && h < 0.7 ? "#f2c84a" : d < 0.1 + h * 0.17 && d > h * 0.17 - 0.02 && Math.cos(a * 7) > -0.3 + h * 0.8 ? tint("#e58fb0", 0.85 + h * 0.3) : 0; });
    }
    // Palms
    palm(c, { x: 7.6, y: -7.2, z: 1, tall: 8.4, lean: [-1.4, 1.2], seed: 2, size: 3.4 }); palm(c, { x: 9.8, y: -5.8, z: 1, tall: 6, lean: [1.1, 0.7], seed: 8, size: 2.8 });
    palm(c, { x: -7.4, y: 8.4, z: 1, tall: 7.2, lean: [1.2, -0.5], seed: 5, size: 3.2 }); palm(c, { x: -9.3, y: 6.6, z: 1, tall: 5, lean: [-0.8, 0.5], seed: 6, size: 2.6 }); palm(c, { x: -0.6, y: 10.6, z: 1, tall: 4.6, lean: [-0.9, 0.5], seed: 9, size: 2.4 });

    dune(c, g, { x: -4.6, y: 8.6, wide: 2.2, long: 3.4, high: 1.15, turn: 0.5 }); dune(c, g, { x: 9.4, y: -2.2, wide: 2, long: 2.8, high: 0.95, turn: 0.9 }); dune(c, g, { x: -9.6, y: 3.2, wide: 2, long: 2.6, high: 1, turn: 2 });
    // What is left of an older temple
    const shaft = (at, dir, long, r, broken) => { const m = long + r, [ex, ey, ez] = dir; c.fill([at[0] - m, at[1] - m, Math.max(1, at[2] - r), at[0] + m, at[1] + m, at[2] + m], (X, Y, Z) => { const p = [X - at[0], Y - at[1], Z - at[2]], t = p[0] * ex + p[1] * ey + p[2] * ez, q = p.map((v, i) => v - dir[i] * t), d = Math.hypot(...q); if (t < 0 || d > r) return 0; const a = Math.atan2(q[0] * ey - q[1] * ex + q[2] * 0.01, ez > 0.7 ? q[1] : q[2]); if (t > long - (broken ? 0.45 * smoothNoise(q[0] * 5 + 9, q[1] * 5 + q[2] * 5 + 9, 3) : 0)) return 0; const f = Math.cos(a * 8); return d > r - 0.05 && f < -0.5 ? 0 : t % 1.1 < 0.07 ? SANDS[0] : tint(f < -0.5 ? SANDS[1] : SANDS[3], 0.95); }); };
    shaft([8.3, 1.6, 1], [0, 0, 1], 1.7, 0.42, true); shaft([9.2, 2.3, 1.36], [0.35, -0.937, 0], 2.1, 0.42, true); c.box(7.7, 1, 1, 8.9, 2.2, 1.22, grain(SANDS[3], 0.1));

    // A teal awning with a striped edge, rugs and jars in its shade
    const [ax, bx, ay, by] = [-7.6, -3.4, 2.3, 5.4]; for (const [x, z] of [[ax + 0.15, 4.1], [bx - 0.15, 4.1]]) c.rod([x, by - 0.15, 1], [x, by - 0.15, z], 0.085, "#7b5c37");
    c.fill([ax, ay, 3.4, bx, by + 0.1, 5.4], (X, Y, Z) => { const t = (Y - ay) / (by - ay), s = (X - ax) / (bx - ax), sag = 5 - t * 0.95 - Math.sin(s * Math.PI) * Math.sin(Math.min(1, t) * Math.PI) * 0.34; const band = Math.floor(s * 9) & 1; if (Y > by - 0.06) return Z < 4.08 && Z > 3.74 - 0.12 * Math.abs(Math.cos(s * Math.PI * 9)) ? (Z < 3.8 ? "#e8c66a" : tint(band ? "#e6dcc3" : "#2c8b8c", 0.98)) : 0; return Math.abs(Z - sag) < 0.055 ? tint(band ? "#e6dcc3" : "#2c8b8c", 0.96 + ((Math.floor(X * 16) + Math.floor(Y * 16)) & 1) * 0.07) : 0; });
    c.fill([-6.9, 2.8, 1, -4.2, 4.6, 1.12], (X, Y) => { const a = Math.min(X + 6.9, -4.2 - X), b = Math.min(Y - 2.8, 4.6 - Y), m = Math.min(a, b); return a < 0.12 ? (Math.floor(Y * 16) & 1 ? "#e6dcc3" : 0) : m < 0.28 ? "#e8c66a" : m < 0.42 ? "#7a2430" : ((Math.floor(X * 3) + Math.floor(Y * 3)) & 1) ? "#a8322f" : "#8a2834"; });
    const jar = (x, y, z, s, col) => c.fill([x - s, y - s, z, x + s, y + s, z + s * 2.2], (X, Y, Z) => { const d = Math.hypot(X - x, Y - y) / s, h = (Z - z) / s; const r = h < 1.5 ? 0.35 + 0.4 * Math.sin(Math.min(1, h / 1.5) * Math.PI * 0.92 + 0.12) : h < 1.85 ? 0.3 : 0.42; return d < r && !(h > 1.9 && d < 0.26) ? tint(h > 0.75 && h < 0.95 ? "#e6cf98" : col, 0.95) : 0; });
    jar(-3.6, 3, 1, 0.55, "#b4643a"); jar(-3.1, 3.7, 1, 0.42, "#2f7f80"); jar(-7.5, 2.7, 1, 0.5, "#a4532f");
    c.into(w);

    w.set(-1, -5, 5, "lanternHanging"); w.set(-1, -2, 5, "lanternHanging"); w.set(-4, 0, 5, "lanternHanging");
    w.light(-1.2, -3.6, 3.4, { power: 3 }); w.light(-1.2, -0.4, 3.6, { power: 4 }); w.light(-6.6, 0.4, 3.6, { power: 3 }); w.light(-1.2, -6.6, 3.6, { power: 3 }); w.light(-5.6, 3.8, 3.4, { power: 1.6 });
    for (const [x, y] of [[-10, 9], [10, -10], [11, -3]]) if (g(x, y) !== null) { const z = g(x, y); w.add(x, y, z, "cactus"); if (x < 0) { w.add(x, y, z + 1, "cactus"); w.add(x, y, z + 2, "flowerPink"); } else w.add(x, y, z + 1, "flowerPink"); }
    w.scatter(g, ["dryGrass"], 0.07, { on: ["hearth-dune"] });
    for (const [x, y] of pool) for (const [a, b] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) { const X = x + a, Y = y + b, z = g(X, Y); if (z === null || pool.some(([p, q]) => p === X && q === Y)) continue; if (X > 0 && z === 1 && hash(X, Y, 1, 6) < 0.72) { w.set(X, Y, z - 1, "turf"); w.add(X, Y, z, ["reeds", "grass", "grass", "flowerPink"][Math.floor(hash(X, Y, 2, 6) * 4)]); } }
  },
};

/* ── 4. A cabin in the snow ────────────────────────────────────────────── */

const SNOW = "#dde7f1", BARKS = ["#33241a", "#4a3222", "#5d4029", "#6f4d31"];
/** Snow with soft blue hollows in it. */
const snowy = (X, Y, Z) => tint(SNOW, 0.88 + smoothNoise3(X / 26, Y / 26, Z / 26, 12) * 0.14 + hash(X, Y, Z, 3) * 0.035);
/** A soft heap of snow lying on the ground. */
function heap(c, g, x, y, r, high, seed = 1) {
  c.fill([x - r, y - r, 0, x + r, y + r, high + 3], (X, Y, Z, i, j, k) => { const base = g(Math.floor(X), Math.floor(Y)); if (base === null || Z < base) return 0; const d = Math.hypot(X - x, Y - y) / r + (smoothNoise(X * 1.3 + 30, Y * 1.3 + 30, seed) - 0.5) * 0.45; return d < 1 && Z < base + high * (1 - d * d) ** 1.4 + (hash(i >> 1, j >> 1, 5) - 0.45) * 0.07 ? snowy(i, j, k) : 0; });
}
/** An icicle hanging from (x, y, z). */
const icicle = (c, x, y, z, long) => c.rod([x, y, z], [x, y, z - long], 0.075, { c: "#a9d3ea", gloss: 0.6, rough: 0.08 }, 0.025);

export const frostcabin = {
  title: "Log cabin in deep snow",
  seed: 9,
  build(w) {
    const g = w.island({ radius: 9.2, hills: 0.9, depth: 6.5, ragged: 0.5, top: "snow", flat: [{ x: -3, y: -3, r: 6 }, { x: 5, y: 3.5, r: 5.2 }, { x: 8.7, y: -7.5, r: 4.1 }, { x: -8.3, y: 7.2, r: 4.3 }, { x: -2, y: 6, r: 3 }, { x: -4.5, y: 3.5, r: 3 }, { x: 3.5, y: -6.5, r: 3 }] });
    const c = new Clay("frost", "ice"), FIRE = "#ff9e3e";
    // Frozen pond
    const ice = (x, y) => Math.hypot((x - 5.2) / 4.3, (y - 3.6) / 3.9) + (smoothNoise(x / 2, y / 2, 4) - 0.5) * 0.3 < 1 && [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1]].every(([a, b]) => g(x + a, y + b) !== null);
    const sheetOf = new Set(); for (const { x, y } of g.cells()) if (ice(x, y)) { for (let z = 0; z < 4; z++) w.set(x, y, z, null); sheetOf.add(x + 64 * y); }
    // Dark ice you can see the windows in: long cracks, a few white bubbles, snow blown in from the edges
    const [hx, hy] = [5.4, 4.4], onIce = (X, Y) => sheetOf.has(Math.floor(X) + 64 * Math.floor(Y)), seeds = Array.from({ length: 26 }, (_, i) => [hash(i, 1, 9) * 11, hash(i, 2, 9) * 10 - 1.5]);
    c.fill([-1, -2, 0, 12, 10, 0.875], (X, Y, Z, i, j, k) => {
      if (!onIce(X, Y)) return 0; const d = Math.hypot(X - hx, Y - hy), hole = 0.62 + Math.cos(Math.atan2(Y - hy, X - hx) * 5) * 0.05; if (d < hole) return Z < 0.6 ? { c: "#0a1e2b", gloss: 1, rough: 0.02 } : 0; if (k < 13) return true;
      let a = 99, b = 99; for (const [p, q] of seeds) { const e = Math.hypot(p - X - Math.sin(Y * 2.3) * 0.12, q - Y - Math.sin(X * 2.7) * 0.12); if (e < a) { b = a; a = e; } else if (e < b) b = e; }
      let rim = 9; for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) for (const m of [0.35, 0.8, 1.3]) if (!onIce(X + p * m, Y + q * m)) rim = Math.min(rim, m);
      if ((rim < 9 && smoothNoise(X * 1.5 + 9, Y * 1.5 + 9, 6) + hash(i, j, 1) * 0.12 > 0.3 + rim * 0.36) || d < hole + 0.16) return snowy(i, j, 14);
      const crack = b - a < 0.045, haze = b - a < 0.13, pale = smoothNoise(X * 0.8 + 5, Y * 0.8 + 5, 2);
      return { c: crack ? "#d5e8f4" : haze ? "#5e93b4" : hash(i >> 1, j >> 1, 4) < 0.012 ? "#a8cbe0" : tint("#2c6188", 0.86 + pale * 0.36), gloss: 1.2, rough: 0.06 };
    });

    // Log walls: round logs laid in courses half a block high, their ends crossing at the corners
    const X0 = -6.5, X1 = 0.5, Y0 = -6, Y1 = 0.5, mid = (Y0 + Y1) / 2, base = 1.5, top = 5;
    const bark = (u, k, s) => tint(BARKS[Math.min(3, Math.floor(smoothNoise(u * 1.3 + s * 7, k * 0.9, 5) * 2.6 + hash(Math.floor(u * 16), Math.floor(k), s, 6) * 1.5))], 0.95);
    const door = { at: mid, z: base, half: 0.62, tall: 2.15 }, eastWin = [{ at: mid - 2, z: base + 0.85, half: 0.55, tall: 1.15 }, { at: mid + 2, z: base + 0.85, half: 0.55, tall: 1.15 }, { at: mid, z: 6.05, half: 0.42, tall: 0.95 }], southWin = [{ at: -1.4, z: base + 0.85, half: 0.55, tall: 1.15 }];
    c.fill([X0, Y0, 1, X1 + 0.8, Y1 + 0.8, 8.4], (X, Y, Z) => {
      const a = X - X1, b = Y - Y1; if (Math.max(a, b) < -0.55) return 0;
      if (Z < base) { const m = Math.max(a, b); if (m > 0.16) return 0; const u = a > b ? Y * 16 : X * 16; return dressed(PALE, u + 320, (Z - 1) * 16 + (hash(Math.floor(u / 9), 1) * 3), { long: 11, high: 8, seed: 3 }) ?? tint(PALE[0], 0.55); }
      const roofLine = top + 0.1 + (Y1 - mid - Math.abs(Y - mid)) * 1.02; if (Z > (a > -0.6 ? roofLine : top)) return 0;
      const east = a >= b || b > 0.001 && a > b, course = (lift) => { const v = (Z - base + lift) * 2, n = Math.floor(v); return [n, Math.sqrt(Math.max(0, 1 - (2 * (v - n) - 1) ** 2))]; };
      // the crossing ends
      const [ne, re] = course(0), [ns, rs] = course(0.25);
      if (b > 0.02 && b < 0.5 && Math.abs(a + 0.12) < 0.27 * re && Z < top + 0.1) return b > 0.44 ? tint(Math.floor(Math.hypot(a + 0.12, (((Z - base) * 2) % 1 - 0.5) * 0.5) * 22) & 1 ? "#a88453" : "#c29a63", 0.95) : bark(Y, ne, 1);
      if (a > 0.02 && a < 0.5 && Math.abs(b + 0.12) < 0.27 * rs && Z < top + 0.1) return a > 0.44 ? tint(Math.floor(Math.hypot(b + 0.12, (((Z - base + 0.25) * 2) % 1 - 0.5) * 0.5) * 22) & 1 ? "#a88453" : "#c29a63", 0.95) : bark(X, ns, 2);
      if (a > 0.3 || b > 0.3) return 0; const face = a > b, u = face ? Y : X, out = face ? a : b, [n, r] = face ? [ne, re] : [ns, rs];
      for (const o of face ? eastWin : southWin) { const part = windowAt(u - o.at, Z - o.z, o.half, o.tall, { frame: 0.13, cross: 1, rows: 2 }); if (part === 2) return out > -0.12 ? 0 : lit(1.5, FIRE); if (part === 3) return out > -0.05 ? 0 : "#3a281b"; if (part === 1) return out > 0.27 ? 0 : Z < o.z ? snowy(Math.floor(X * 16), Math.floor(Y * 16), 1) : tint("#8a5c36", 1); }
      if (face) { const part = windowAt(u - door.at, Z - door.z, door.half, door.tall, { frame: 0.16, cross: 0, rows: 1 }); if (part === 1) return out > 0.27 ? 0 : tint("#8a5c36", 0.95); if (part === 2) { const q = u - door.at, h = Z - door.z; if (Math.abs(q) < 0.27 && h > 1.25 && h < 1.8) return out > -0.02 ? 0 : Math.abs(q) < 0.035 ? "#3a281b" : lit(1.4, FIRE); if (out > 0.02 + (Math.abs(q - 0.44) < 0.05 && Math.abs(h - 1) < 0.09 ? 0.08 : 0)) return 0; return Math.abs(q - 0.44) < 0.05 && Math.abs(h - 1) < 0.09 ? GOLD : Math.abs(h - 0.4) < 0.05 || Math.abs(h - 1.98) < 0.05 ? "#2b2e37" : tint("#8f3a2c", (Math.floor(q * 16 + 160) & 3) === 0 ? 0.62 : 0.98); } }
      if (out > 0.23 * r) return 0; return r < 0.42 ? "#c3c9cf" : bark(u, n, face ? 3 : 4);
    });
    // Roof boards, then the snow that has settled on them, worn thin round the chimney
    const R = { x0: X0, y0: Y0, x1: X1, y1: Y1, z: top, pitch: 1.02, over: 0.85, ends: 0.75, pal: SHINGLE, seed: 5, kick: 0.1, caps: 0 }, { fall } = pitched(c, R), chim = [-4.3, -1.45];
    c.fill([X0 - 1, Y0 - 1, 3.6, X1 + 1.1, Y1 + 1.2, 9.6], (X, Y, Z, i, j, k) => {
      const s = Math.abs(Y - mid), a = Math.min(X - (X0 - 0.85), X1 + 0.87 - X), e = Y1 - mid + 0.98 - s; if (a < 0 || e < 0) return 0; const h = Z - fall(Math.min(s, 4.05)) - 0.04; if (h < -0.24) return 0;
      const near = Math.hypot(X - chim[0], Y - chim[1]), deep = (0.42 + smoothNoise(X * 0.8 + 20, Y * 0.8 + 20, 7) * 0.4) * Math.min(1, Math.max(0, (near - 0.75) * 1.3)) * Math.min(1, Math.sqrt(Math.min(a, e) * 3.2 + 0.05)); const slid = Y > mid && s > 2.55 + smoothNoise(X * 1.1 + 30, 2, 9) * 0.5 && X > -3.3 && X < -1.35 - (s - 3) * 0.25; return h < deep && h > (Math.min(a, e) < 0.12 ? -0.2 : 0) && deep > 0.06 && !slid ? snowy(i, j, k) : 0;
    });
    for (let i = 0; i < 26; i++) { const x = X0 - 0.4 + i * 0.3 + hash(i, 1) * 0.15; if (hash(i, 3) < 0.75) icicle(c, x, Y1 + 0.78, 4.42, 0.25 + hash(i, 2) ** 2 * 0.9); }
    for (let i = 0; i < 16; i++) { const y = Y1 + 0.5 - i * 0.44, z = fall(Math.abs(y - mid)) - 0.3; if (hash(i, 5) < 0.6 && Math.abs(y - mid) > 0.5) icicle(c, X1 + 0.72, y, z, 0.2 + hash(i, 6) ** 2 * 0.6); }
    // Chimney of field stones, with its smoke
    c.fill([chim[0] - 0.8, chim[1] - 0.8, 5.5, chim[0] + 0.8, chim[1] + 0.8, 10], (X, Y, Z, i, j, k) => { const a = Math.abs(X - chim[0]), b = Math.abs(Y - chim[1]), m = Math.max(a, b), cap = Z > 9.35 && Z < 9.6 ? 0.12 : 0; if (m > 0.55 + cap || Z > 9.75) return 0; if (Z > 9.6) return m > 0.3 && hash(Math.floor(X * 5), Math.floor(Y * 5), 2) < 0.8 ? snowy(i, j, k) : m < 0.3 ? { c: "#5a2a1a", glow: 1.6, glowColour: "#ff7a30", group: 1 } : 0; return dressed(["#4d535f", "#6a6f78", "#7f838a", "#8f8d88", "#a3a19a"], (a > b ? Y : X) * 16 + 160 + Math.floor(Z * 2) * 3, (Z - 5) * 16, { long: 9, high: 7, seed: 6 }) ?? (m > 0.49 + cap ? 0 : "#3a3d45"); });
    const puffs = [[-4.2, -1.5, 10.35, 0.42], [-3.9, -1.75, 11.05, 0.62], [-3.3, -2.3, 11.85, 0.85], [-2.5, -2.9, 12.75, 1.1], [-1.35, -3.9, 13.5, 1.3], [0.1, -4.9, 14, 1.15], [1.5, -5.9, 14.2, 0.85]];
    c.fill([-6, -8, 9.8, 3.5, 1, 15.6], (X, Y, Z, i, j, k) => { let v = -9; for (const [x, y, z, r] of puffs) v = Math.max(v, 1 - Math.hypot(X - x, Y - y, (Z - z) * 1.25) / r); v += (smoothNoise3(X * 1.9 + 20, Y * 1.9 + 20, Z * 1.9, 8) - 0.5) * 0.7; if (v < 0.1) return 0; return tint("#c3cfe0", 0.86 + smoothNoise3(X * 2.5 + 20, Y * 2.5 + 20, Z * 2.5, 4) * 0.2 + hash(i, j, k, 2) * 0.04); });
    w.light(-4.3, -0.4, 10.4, { power: 0.8, colour: "#ff8a40" });

    // Porch: two posts, a small roof of its own under snow, steps
    c.box(X1 + 0.1, mid - 1.35, 1, X1 + 1.9, mid + 1.35, 1.5, (X, Y, Z) => (Z % 16 > 5 ? tint("#7b5c37", (Y & 3) === 0 ? 0.6 : 0.95) : "#4a3525")); c.box(X1 + 1.9, mid - 0.8, 1, X1 + 2.35, mid + 0.8, 1.25, grain("#7b5c37", 0.14));
    for (const s of [-1, 1]) c.rod([X1 + 1.75, mid + s * 1.22, 1.5], [X1 + 1.75, mid + s * 1.22, 4.05], 0.13, grain("#5d4029", 0.3));
    const P = pitched(c, { x0: X1 + 0.1, y0: mid - 1.3, x1: X1 + 1.9, y1: mid + 1.3, z: 4.1, pitch: 0.8, over: 0.25, ends: 0.2, pal: SHINGLE, seed: 6, kick: 0, caps: 0, thick: 0.26 });
    c.fill([X1, mid - 1.8, 3.6, X1 + 2.3, mid + 1.8, 6], (X, Y, Z, i, j, k) => { const s = Math.abs(Y - mid), a = X1 + 2.2 - X, e = 1.66 - s; if (a < 0 || e < 0) return 0; const h = Z - P.fall(s) - 0.03, deep = 0.4 * Math.min(1, Math.sqrt(Math.min(a, e) * 5 + 0.05)); return h > (Math.min(a, e) < 0.1 ? -0.15 : 0) && h < deep ? snowy(i, j, k) : 0; });
    for (let i = 0; i < 5; i++) icicle(c, X1 + 2.12, mid - 1.2 + i * 0.58, P.fall(Math.abs(-1.2 + i * 0.58)) - 0.24, 0.16 + hash(i, 9) * 0.3);

    // Split logs stacked under the eave, cut ends outward, and the block they are split on
    for (let r = 0; r < 5; r++) for (let i = 0; i < 9 - (r > 3 ? 3 : 0); i++) { const x = -6.05 + i * 0.4 + (r & 1) * 0.2, z = 1.2 + r * 0.35, q = 0.17 + hash(i, r, 4) * 0.035; c.fill([x - 0.22, Y1 + 0.3, z - 0.22, x + 0.22, Y1 + 1.25, z + 0.22], (X, Y, Z) => { const d = Math.hypot(X - x, Z - z); if (d > q || Y > Y1 + 1.12 + hash(i, r, 5) * 0.12) return 0; return Y > Y1 + 1.02 ? (d > q - 0.04 ? BARKS[1] : tint(Math.floor(d * 20) & 1 ? "#c49a62" : "#d9b47c", 0.92 + hash(i, r) * 0.12)) : BARKS[2]; }); }
    c.fill([-6.5, Y1 + 0.25, 2.7, -2.4, Y1 + 1.5, 3.3], (X, Y, Z, i, j, k) => { const lift = X > -3.7 ? 2.5 : 2.86, e = Math.min(X + 6.4, -2.6 - X, Y1 + 1.4 - Y); return e > 0 && Z > lift - 0.1 && Z < lift + (0.16 + smoothNoise(X * 2 + 20, Y * 2, 2) * 0.16) * Math.min(1, Math.sqrt(e * 5)) ? snowy(i, j, k) : 0; });
    c.fill([-5.4, 3.2, 1, -4.2, 4.4, 1.85], (X, Y, Z) => { const d = Math.hypot(X + 4.8, Y - 3.8); return d < 0.48 ? (Z > 1.78 ? tint(Math.floor(d * 15) & 1 ? "#b88d58" : "#d2ab74", 1) : bark(Math.atan2(Y - 3.8, X + 4.8) * 2, Z, 2)) : 0; });
    c.rod([-4.75, 3.85, 1.85], [-4.1, 4.1, 2.75], 0.05, "#9a7348"); c.fill([-5.1, 3.6, 1.75, -4.4, 4.1, 2.2], (X, Y, Z) => (Math.abs((X + 4.78) * -0.36 + (Y - 3.84) * 0.93) < 0.05 && Math.hypot(X + 4.78, Y - 3.84) < 0.3 && Z < 2.15 ? IRON : 0));
    for (const [x, y, a] of [[-4, 3.2, 0.6], [-5.8, 4.2, 2], [-4.9, 4.9, 1.2]]) c.rod([x, y, 1.12], [x + Math.cos(a) * 0.6, y + Math.sin(a) * 0.6, 1.12], 0.13, "#c49a62");

    // Someone is fishing: a hole in the ice, a rod on its rest, a stool, the catch
    c.fill([hx - 1, hy - 1, 0.875, hx + 1, hy + 1, 1.05], (X, Y, Z, i, j, k) => { const d = Math.hypot(X - hx, Y - hy), r = 0.62 + Math.cos(Math.atan2(Y - hy, X - hx) * 5) * 0.05; return d > r && d < r + 0.2 && Z < 0.875 + 0.14 * Math.sin(((d - r) / 0.2) * Math.PI) ? snowy(i, j, k) : 0; });
    const [ax, ay] = [hx - 1.5, hy + 1.25]; c.rod([ax + 0.5, ay - 0.42, 0.9], [ax + 0.5, ay - 0.42, 1.62], 0.05, "#6b4b2c"); c.rod([ax - 0.15, ay + 0.12, 1.42], [hx - 0.05, hy + 0.04, 2.95], 0.05, "#b07a3e", 0.03); c.rod([hx - 0.05, hy + 0.04, 2.95], [hx - 0.05, hy + 0.04, 0.6], 0.02, "#eef4f9"); c.ball([hx - 0.05, hy + 0.04, 0.7], 0.09, "#d8392f");
    c.box(ax - 0.75, ay - 0.05, 1.34, ax - 0.05, ay + 0.65, 1.46, grain("#8a663d", 0.16)); for (const [a, b] of [[-0.68, 0.02], [-0.12, 0.02], [-0.68, 0.58], [-0.12, 0.58]]) c.rod([ax + a, ay + b, 0.88], [ax + a, ay + b, 1.35], 0.05, "#5d4029"); c.fill([ax - 0.68, ay + 0.02, 1.46, ax - 0.1, ay + 0.6, 1.54], (X, Y) => ((Math.floor(X * 6) + Math.floor(Y * 6)) & 1 ? "#b8322f" : "#d9cdb4"));
    for (const [x, y, a] of [[hx + 0.9, hy - 0.7, 0.5], [hx + 1.15, hy - 0.35, 0.7]]) c.fill([x - 0.5, y - 0.5, 0.875, x + 0.5, y + 0.5, 1.05], (X, Y, Z) => { const u = (X - x) * Math.cos(a) + (Y - y) * Math.sin(a), v = -(X - x) * Math.sin(a) + (Y - y) * Math.cos(a), body = 0.13 * Math.sqrt(Math.max(0, 1 - ((u - 0.06) / 0.34) ** 2)), tail = u < -0.24 ? 0.05 + (-u - 0.24) * 0.6 : 0; return u > -0.42 && Math.abs(v) < Math.max(body, tail) ? (Math.abs(v) < 0.04 ? "#5f86a3" : { c: "#a9c3d6", gloss: 0.5, rough: 0.2 }) : 0; });

    // A sledge with a young fir roped to it
    const so = [1.2, 5.6], st = -0.5, sh = [Math.cos(st), Math.sin(st)], sl = (u, v, z) => [so[0] + u * sh[0] - v * sh[1], so[1] + u * sh[1] + v * sh[0], z];
    for (const v of [-0.36, 0.36]) { c.rod(sl(-1.2, v, 1.08), sl(0.9, v, 1.08), 0.055, "#b23a34"); c.rod(sl(0.9, v, 1.08), sl(1.3, v, 1.34), 0.055, "#b23a34"); c.rod(sl(1.3, v, 1.34), sl(1.2, v, 1.55), 0.055, "#b23a34"); for (const u of [-0.9, 0, 0.7]) c.rod(sl(u, v, 1.08), sl(u, v, 1.36), 0.045, "#8a663d"); }
    for (let i = -2; i <= 2; i++) c.rod(sl(-1.15, i * 0.16, 1.4), sl(0.95, i * 0.16, 1.4), 0.06, i & 1 ? "#a87c4a" : "#96703f");
    c.fill([so[0] - 1.8, so[1] - 1.8, 1.4, so[0] + 1.8, so[1] + 1.8, 2.4], (X, Y, Z, i, j, k) => { const p = X - so[0], q = Y - so[1], u = p * sh[0] + q * sh[1], v = -p * sh[1] + q * sh[0], r = Math.hypot(v, Z - 1.78), t = (u + 1.15) / 2.6; if (t < 0 || t > 1) return 0; const R2 = 0.4 * (1 - t) ** 0.8 * (0.75 + 0.25 * Math.abs(Math.sin(t * 19))) + 0.03; if (Math.abs(u + 0.55) < 0.05 && r < 0.4) return "#d8c9a4"; return r < R2 && hash(i, j, k, 3) > 0.2 ? tint("#2a5c46", 0.75 + hash(i, j, k, 4) * 0.55) : 0; }); c.rod(sl(-1.5, 0, 1.78), sl(-1.1, 0, 1.78), 0.09, "#7b5c37");

    // A snowman to greet whoever comes home
    const mx = -1.6, my = 6.6, look = [0.74, 0.67], S = (a, o, z) => [mx + look[0] * o - look[1] * a, my + look[1] * o + look[0] * a, z];
    c.ball([mx, my, 1.55], 0.68, snowy, 0.92); c.ball([mx, my, 2.5], 0.5, snowy, 0.95); c.ball([mx, my, 3.22], 0.36, snowy);
    c.fill([mx - 0.6, my - 0.6, 2.8, mx + 0.6, my + 0.6, 3.05], (X, Y, Z) => { const d = Math.hypot(X - mx, Y - my); return d < 0.43 && Z > 2.84 ? tint("#b8322f", ((Math.floor(Math.atan2(Y - my, X - mx) * 5) & 1) ? 0.85 : 1.05)) : 0; }); c.rod(S(0.2, 0.42, 2.9), S(0.3, 0.55, 2.3), 0.1, "#b8322f");
    c.rod(S(0, 0.32, 3.2), S(0, 0.72, 3.16), 0.075, "#e07a2a", 0.03); for (const a of [-0.13, 0.13]) c.ball(S(a, 0.33, 3.33), 0.055, "#1b1e26"); for (const z of [2.4, 2.62]) c.ball(S(0, 0.5, z), 0.055, "#1b1e26");
    c.fill([mx - 0.6, my - 0.6, 3.46, mx + 0.6, my + 0.6, 4.05], (X, Y, Z) => { const d = Math.hypot(X - mx, Y - my); return (Z < 3.54 && d < 0.46) || d < 0.29 ? (Z > 3.54 && Z < 3.66 ? "#b8322f" : "#262932") : 0; });
    for (const s of [-1, 1]) { c.rod(S(s * 0.45, 0, 2.6), S(s * 1.05, 0.1, 3.05), 0.04, "#5d4029"); c.rod(S(s * 0.85, 0.06, 2.9), S(s * 0.92, 0.1, 3.18), 0.03, "#5d4029"); }

    // Pines bowed with snow, drifts at their feet and along the walls
    for (const [x, y, tall, r, s] of [[-8.8, 3.2, 8, 2.2, 1], [-10.2, 6.4, 5.8, 1.8, 2], [-7.2, 9, 4.2, 1.45, 3], [5.6, -7.9, 7.2, 2.1, 4], [8.8, -8.4, 8, 2.2, 5], [10.2, -4.9, 5.4, 1.75, 6]]) { const z = g(Math.floor(x), Math.floor(y)); if (z !== null) { snowPine(c, { x, y, z, tall, r, seed: s, snow: 0.55 }); heap(c, g, x, y, 1.5, 0.45, s); } }
    heap(c, g, 1.4, -5.6, 1.7, 0.8, 7); heap(c, g, -6.9, 1.4, 1.5, 0.7, 8); heap(c, g, -0.2, 2, 1.5, 0.55, 9); heap(c, g, 9.2, -0.8, 1.5, 0.5, 10); heap(c, g, 2.2, 8.6, 1.7, 0.45, 12);
    // Footprints from the lane to the door, and out to the ice; a rail fence with snow on it
    const track = (pts) => { let side = 1; for (let i = 1; i < pts.length; i++) { const [ax, ay] = pts[i - 1], [bx, by] = pts[i], L = Math.hypot(bx - ax, by - ay), d = [(bx - ax) / L, (by - ay) / L]; for (let t = 0; t < L; t += 0.46) { side = -side; const X = ax + d[0] * t - d[1] * side * 0.17, Y = ay + d[1] * t + d[0] * side * 0.17, base = g(Math.floor(X), Math.floor(Y)); if (base === null || onIce(X, Y)) continue; c.fill([X - 0.3, Y - 0.3, base, X + 0.3, Y + 0.3, base + 0.06], (p, q) => { const u = (p - X) * d[0] + (q - Y) * d[1], v = -(p - X) * d[1] + (q - Y) * d[0]; return (Math.hypot((u - 0.05) / 0.13, v / 0.085) < 1 || Math.hypot((u + 0.11) / 0.06, v / 0.07) < 1) ? "#8fa9c6" : 0; }); } } };
    track([[-3.4, 11], [-2.9, 8], [0.4, 4.2], [2.6, 0.2], [2.9, -2]]); track([[2.8, -1.6], [4.2, 0.6]]);
    for (let i = 0; i < 6; i++) { const x = -9.2 + i * 1.25, y = 10.6 - Math.abs(i - 2) * 0.12, z = g(Math.floor(x), Math.floor(y)); if (z === null || (x > -4.4 && x < -2.2)) continue; c.rod([x, y, z], [x, y, z + 1.15], 0.1, grain("#5d4029", 0.3)); c.ball([x, y, z + 1.2], 0.17, snowy, 0.7); if (i < 5 && g(Math.floor(x + 1.25), Math.floor(y)) === z && !(x + 1.25 > -4.4)) for (const h of [0.45, 0.88]) { c.rod([x, y, z + h], [x + 1.25, y, z + h], 0.065, "#6f4d31"); if (h > 0.6) c.rod([x + 0.1, y, z + h + 0.09], [x + 1.15, y, z + h + 0.09], 0.055, "#dde7f1"); } }
    // Ice hanging from the island's rim
    for (const { x, y, z } of g.cells()) for (const [a, b, ox, oy] of [[1, 0, 1.03, 0], [0, 1, 0, 1.03]]) if (g(x + a, y + b) === null && hash(x, y, a, 21) < 0.5) for (let i = 0; i < 3; i++) if (hash(x, y, i + a * 5, 22) < 0.7) { const u = 0.18 + i * 0.32; icicle(c, x + (a ? ox : u), y + (b ? oy : u), z - 0.35, 0.35 + hash(x, y, i, 23) ** 2 * 1.5); }
    lamp(c, w, [7.6, 1.4, g(7, 1) ?? 1], 0.8, { power: 8, metal: IRON }); c.into(w);

    w.lantern(2, -2, 3, { hang: true }); w.lamppost(1, 2, g(1, 2) ?? 1, 2);
    w.light(1.9, mid - 2, 3, { power: 3.2, colour: "#ffa24a" }); w.light(1.9, mid + 2, 3, { power: 3.2, colour: "#ffa24a" }); w.light(-1.4, 1.9, 3, { power: 3, colour: "#ffa24a" });
  },
};

/* ── 5. A harbour ──────────────────────────────────────────────────────── */

const REDS = ["#4f1f17", "#7c3425", "#944231", "#a8523e", "#c26d55"];
for (let i = 0; i < 4; i++) defineBlock(`hearth-flags${i}`, { all: (x, y) => { const row = Math.floor((y + i * 3) / 5.34), cut = 4 + Math.floor(hash(row, i, 1, 5) * 8), down = (y + i * 3) % 5.34, s = x < cut ? 0 : 1, edge = down < 1 || x === cut || x === 0; return { p: { c: edge ? "#565a64" : tint(["#838792", "#918f8c", "#7c828e", "#9a968e"][Math.floor(hash(row, s, 2, i) * 4)], 0.93 + hash(x, y, 1, i) * 0.12) }, h: edge ? -1.6 : 0.4 + hash(x, y, 2, i) * 0.4 }; } });
const flags = (x, y, z) => `hearth-flags${Math.floor(hash(x, y, z, 6) * 4)}`;

export const harbour = {
  title: "Ship in a quiet harbour",
  seed: 3,
  build(w) {
    const g = w.island({ radius: 9.4, hills: 0.8, depth: 6.5, ragged: 0.45, under: (x, y, z) => (y > 0 || x < -6 ? (hash(x, y, z, 31) < 0.3 ? "mossCobble" : "rock") : "dirt"), flat: [{ x: 2, y: -5, r: 5.4 }, { x: -2, y: 4, r: 6.4 }, { x: 4, y: 5, r: 5 }, { x: 9, y: -6, r: 4 }, { x: -9, y: 7, r: 3.8 }, { x: 8.5, y: 1.5, r: 3 }] });
    const c = new Clay("harbour", "oakPlanks"), ship = new Clay("ship", (x, y, z) => (z === 0 ? seaLike("sea", x, y) : "oakPlanks"));

    // The cove, held by the island's own rock
    const wet = new Set(), near = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]];
    for (const { x, y } of g.cells()) if (y >= 1 && x <= 7 && Math.hypot((x + 1.2) / 9.2, (y - 3.6) / 5.6) + (smoothNoise(x / 2.2, y / 2.2, 8) - 0.5) * 0.14 < 1 && near.every(([a, b]) => g(x + a, y + b) !== null)) wet.add(x + 64 * y);
    const sea = (x, y) => wet.has(x + 64 * y);
    for (const { x, y } of g.cells()) if (sea(x, y)) { for (let z = 1; z < 4; z++) w.set(x, y, z, null); w.set(x, y, 0, foamTop("sea", x, y, (sea(x + 1, y) ? 0 : 1) + (sea(x - 1, y) ? 0 : 2) + (sea(x, y + 1) ? 0 : 4) + (sea(x, y - 1) ? 0 : 8))); w.set(x, y, -1, "rock"); }
    for (const { x, y, z } of g.cells()) if (!sea(x, y) && y > 0 && near.some(([a, b]) => sea(x + a, y + b))) { const left = x < -5 && y > 3; if (z > 2) w.set(x, y, z - 1, null); w.set(x, y, Math.min(1, z - 1), left ? "sand" : hash(x, y, 1, 4) < 0.5 ? "rock" : "mossCobble"); if (!left && x < 8 && y > 2 && hash(x, y, 2, 4) < 0.7) boulder(c, x + 0.3 + hash(x, y, 6) * 0.4, y + 0.3 + hash(x, y, 7) * 0.4, Math.min(1, z - 1) + 0.95, 0.42 + hash(x, y, 8) ** 2 * 0.55, { seed: x * 7 + y, flat: 0.85, moss: 0.26 }); }
    // Rock shouldering out of the cliff, so that the shore has no straight edge
    for (const { x, y } of g.cells()) if (y > 5 && y < 11 && x > -11 && x < 8 && g(x, y + 1) === null && hash(x, y, 9, 4) < 0.6) boulder(c, x + 0.2 + hash(x, y, 10) * 0.6, y + 1.02, -0.9 + hash(x, y, 11) * 1.1, 0.5 + hash(x, y, 12) * 0.4, { seed: x * 5 + y, flat: 1.1, moss: 0.3 });

    // Quay: a long side and an arm that shelters the stern
    const quay = (x0, y0, x1, y1) => { w.box(x0, y0, 0, x1, y1, 0, "hewnMossy"); w.box(x0, y0, 1, x1, y1, 1, flags); };
    for (let x = -7; x <= 10; x++) for (let y = -2; y <= 0; y++) if (g(x, y) !== null) quay(x, y, x, y); for (let y = 1; y <= 5; y++) for (let x = 8; x <= 10; x++) if (g(x, y) !== null) quay(x, y, x, y);
    for (const [x, y] of [[-5.5, 0.55], [-1.6, 0.55], [5.5, 0.55], [8.45, 3.4]]) { c.rod([x, y, 2], [x, y, 2.42], 0.16, IRON); c.ball([x, y, 2.48], 0.21, IRON, 0.6); }

    // Warehouse: stone below, timber above, doors open to the quay
    const H = { x0: -1.5, y0: -8.2, x1: 5.2, y1: -3 }, z0 = 1, floor = 3.7, top = 5.9, PLASTER = "#e3d7bf", crateIn = (q, h, out) => { if (out > -0.3) return 0; const crate = (a, b, s) => Math.abs(q - a) < s && h > b && h < b + s * 2; if (crate(-0.55, 0, 0.32) || crate(-0.42, 0.64, 0.24) || crate(0.62, 0, 0.27)) return tint("#6b4526", Math.abs(q * 16) % 5 < 1 ? 0.7 : 1); return lit(0.75 + h * 0.3, "#ffa840"); };
    walls(c, { ...H, z0, z1: top, gable: { ridge: "x", pitch: 1.05 }, trim: "#4a3525",
      windows: { s: [{ at: 1.1, z: z0, half: 1, tall: 2.35, arch: true, frame: 0.2, cross: 0, rows: 1, trim: tint(PALE[4], 0.95), fill: crateIn }, { at: 4.1, z: z0 + 1, half: 0.42, tall: 0.95, arch: true, frame: 0.13, trim: PALE[4] }, ...[-0.6, 1.1, 2.7, 4.2].map((at) => ({ at, z: floor + 0.7, half: 0.36, tall: 0.95 }))],
        e: [{ at: -6.9, z: z0 + 1, half: 0.42, tall: 1, arch: true, frame: 0.13, trim: PALE[4] }, { at: -4.4, z: z0 + 1, half: 0.42, tall: 1, arch: true, frame: 0.13, trim: PALE[4] }, { at: -7, z: floor + 0.7, half: 0.4, tall: 0.95 }, { at: -5.6, z: floor + 0.7, half: 0.4, tall: 0.95 }, { at: -4.2, z: floor + 0.7, half: 0.4, tall: 0.95 }, { at: -5.6, z: top + 0.45, half: 0.46, tall: 1.05, cross: 1, rows: 1 }] },
      skin: (face, u, Z) => { if (Z < floor - 0.12) return [dressed(PALE, u * 16 + 320, (Z - z0) * 16, { seed: 5 }) ?? tint(PALE[0], 0.66), 0]; if (Z < floor + 0.12) return [tint("#4a3525", 0.95), 0.14]; const beam = Z > top ? Math.abs(((u + 40) % 1.3) - 0.65) < 0.08 || Z < top + 0.16 : timbered(u, Z - floor, top - floor, 1.42, face === "e" ? -8.2 : -1.5); return beam ? [tint("#5a3f27", 0.9 + hash(Math.floor(Z * 6), Math.floor(u * 3), 1) * 0.2), 0.06] : [tint(PLASTER, 0.93 + smoothNoise(u * 2 + 40, Z * 2, 3) * 0.1), 0]; } });
    pitched(c, { ...H, z: top, pitch: 1.05, over: 0.55, ends: 0.5, pal: REDS, seed: 11, dormers: [{ side: 1, at: 0.3, out: 1.9, half: 0.44, wall: PLASTER }, { side: 1, at: 3.4, out: 1.9, half: 0.44, wall: PLASTER }] });
    chimney(c, -0.5, -5.1, 7.4, 9.6, { seed: 2 });
    c.rod([5.2, -5.6, 8], [6.9, -5.6, 8], 0.11, "#5a3f27"); c.rod([6.7, -5.6, 7.95], [6.7, -5.6, 4.6], 0.025, "#c9b283"); c.box(6.32, -5.98, 3.75, 7.08, -5.22, 4.5, (X, Y, Z) => tint("#9c7a4c", (X + Y) % 6 === 0 || Z % 6 === 0 ? 0.62 : 0.98));

    // The ship: u runs from stern (-) to bow (+), her stern turned to us
    const o = [-0.4, 3.75], way = (174 * Math.PI) / 180, hx = Math.cos(way), hy = Math.sin(way), loc = (X, Y) => [(X - o[0]) * hx + (Y - o[1]) * hy, -(X - o[0]) * hy + (Y - o[1]) * hx], P = (u, v, z) => [o[0] + u * hx - v * hy, o[1] + u * hy + v * hx, z];
    const STERN = -5.4, sheer = (u) => 2.45 + (u > 0 ? 0.034 : 0.03) * u * u, rail = (u) => sheer(u) + (u < -2.7 ? 0.85 : u > 3.7 ? 0.35 : 0), deck = (u) => sheer(u) + (u < -2.7 ? 0.35 : u > 3.7 ? -0.05 : -0.55);
    const beamAt = (u, z) => { const t = u - (u > 2 ? 0.34 * (z - 0.9) * Math.min(1, (u - 2) / 2) : 0); const plan = t > -0.5 ? 1.9 * Math.sqrt(Math.max(0, 1 - (Math.max(0, t + 0.5) / 6.3) ** 2.3)) : 1.9 - 0.42 * ((-0.5 - t) / 4.9) ** 2; return plan * (0.66 + 0.34 * Math.min(1, Math.max(0, (z - 0.1) / 1.7)) ** 0.7); };
    ship.fill([-8, 0.6, 0, 6.6, 7, 5.2], (X, Y, Z, i, j, k) => {
      const [u, v] = loc(X, Y), a = Math.abs(v), back = STERN - 0.16 * (Z - 1); if (u < back || u > 6.9) return 0; const r = rail(u), b = beamAt(u, Z); if (Z > r + 0.02 || a > b + 0.07) return 0; const d = deck(u), from = r - Z;
      if (u < back + 0.24 && Z > 1.2) { // the stern: three tall lights, gold about them
        if (a > b) return 0; const h = Z - 2.35; for (const m of [-0.84, 0, 0.84]) { const part = windowAt(v - m, h, 0.29, 0.92, { arch: true, frame: 0.09, cross: 1, rows: 2 }); if (part === 2) return u < back + 0.1 ? 0 : lit(1.5, "#ffb04c"); if (part === 3) return u < back + 0.05 ? 0 : "#5a3522"; if (part === 1) return GOLD; }
        if (a > b - 0.1 || Math.abs(h + 0.24) < 0.05 || Math.abs(from - 0.12) < 0.06) return GOLD; if (h > -0.2) return "#8d2f28"; return (Math.abs(v) + Math.abs(Z - 1.72) * 1.6) % 0.42 < 0.09 && Z > 1.45 ? "#c98f34" : tint("#6b3a24", 0.95);
      }
      const shell = a > b - 0.17; if (!shell) { if (Z > d) return 0; if (Z > d - 0.12) return tint("#b08a58", (Math.floor((v + 4) * 16) & 3) === 0 ? 0.68 : 0.92 + hash(Math.floor(v * 4 + 40), Math.floor(u * 0.7 + 20), 1) * 0.12); return u < -2.7 && u > -2.95 ? (Math.abs(a - 0.85) < 0.3 && Z > d - 0.75 && Z < d - 0.3 ? lit(1.3) : a < 0.3 && Z < d - 0.2 ? "#4a2c1a" : "#8a5530") : Z < d - 0.4 ? true : "#8a5530"; }
      const s = (sheer(u) - Z) / 0.185, n = Math.floor(s), f = s - n; if (from < 0.1) return a < b + 0.07 ? "#5a3522" : 0;
      const wale = n === 2 || n === 5; if (a > b + (wale ? 0.055 : 0)) return 0; if (u < -2.9 && Z > sheer(u) + 0.02) { for (const m of [-3.6, -4.5]) { const part = windowAt(u - m, Z - sheer(u) - 0.16, 0.2, 0.44, { frame: 0.07, cross: 0, rows: 2 }); if (part === 2) return a > b - 0.06 ? 0 : lit(1.4); if (part === 1) return GOLD; if (part === 3) return "#5a3522"; } return tint("#8d2f28", 0.95); }
      if (wale) return tint("#d8a03a", 0.86 + (f < 0.3 ? 0.14 : 0)); if (n < 2) return tint("#8d2f28", f < 0.16 ? 0.72 : 0.95); const tone = f < 0.18 ? 0.62 : 0.9 + hash(Math.floor(u * 0.75 + n * 0.41 + 20), n, 1, 2) * 0.22; return tint(n < 5 ? "#8a5530" : "#4c3022", tone);
    });
    // Rails on the raised decks, hatch, wheel, casks
    for (const v of [-1, 1]) { for (let u = -2.7; u > -5.5; u -= 0.4) ship.rod(P(u, v * (beamAt(u, 3.6) - 0.1), rail(u)), P(u, v * (beamAt(u, 3.6) - 0.1), rail(u) + 0.38), 0.045, "#d8a03a"); for (let u = -2.7; u > -5.3; u -= 0.2) ship.rod(P(u, v * (beamAt(u, 3.6) - 0.1), rail(u) + 0.4), P(u - 0.2, v * (beamAt(u - 0.2, 3.6) - 0.1), rail(u - 0.2) + 0.4), 0.06, "#6b3a24"); }
    for (let v = -1.5; v <= 1.51; v += 0.375) ship.rod(P(STERN - 0.42, v * 0.93, 4.15), P(STERN - 0.42, v * 0.93, 4.55), 0.045, "#d8a03a"); ship.rod(P(STERN - 0.42, -1.42, 4.58), P(STERN - 0.42, 1.42, 4.58), 0.065, "#6b3a24");
    ship.fill([-3, 2.5, 1.9, 3, 5, 2.4], (X, Y, Z) => { const [u, v] = loc(X, Y); return Math.abs(u - 0.9) < 0.75 && Math.abs(v) < 0.62 && Z < 2.14 ? (Math.abs(u - 0.9) > 0.65 || Math.abs(v) > 0.52 ? "#6b3a24" : ((Math.floor(u * 16) & 3) === 0 || (Math.floor(v * 16) & 3) === 0) ? "#8a663d" : "#2a1c12") : 0; });
    wheel(ship, P(-3.15, 0, 4), 0.42, [hx, hy], { spokes: 8, thick: 0.05, rim: 0.09 }); lamp(ship, w, P(STERN - 0.3, 0, 4.62), 0.62, { power: 9 });
    // Masts, yards braced round to catch the moon, sails with a little wind in them
    const mast = (u, tall) => { ship.rod(P(u, 0, 1.8), P(u, 0, tall), 0.17, grain("#7b5632", 0.16), 0.08); ship.ball(P(u, 0, tall + 0.06), 0.13, GOLD); }, brace = (-41 * Math.PI) / 180;
    mast(-1.35, 14.6); mast(2.75, 13.1);
    const sail = (u, z0, z1, low, high, full) => {
      const m = P(u, 0, 0), dir = [hx * Math.cos(brace) + hy * Math.sin(brace), hy * Math.cos(brace) - hx * Math.sin(brace)], side = [-dir[1], dir[0]], at = (q, f, z) => [m[0] + side[0] * q + dir[0] * f, m[1] + side[1] * q + dir[1] * f, z];
      ship.rod(at(-high - 0.25, 0.12, z1), at(high + 0.25, 0.12, z1), 0.09, "#5a3f27");
      ship.fill([m[0] - 3.3, m[1] - 3.3, z0 - 0.2, m[0] + 3.3, m[1] + 3.3, z1], (X, Y, Z) => { const a = X - m[0], b = Y - m[1], f = a * dir[0] + b * dir[1], q = a * side[0] + b * side[1], t = (Z - z0) / (z1 - z0), wide = low + (high - low) * t, foot = 0.35 * (1 - (q / wide) ** 2); if (Math.abs(q) > wide || t < foot * 0.35 - 0.02) return 0; const belly = 0.14 + full * Math.sin(Math.PI * (0.1 + t * 0.9)) * (1 - 0.75 * (q / wide) ** 2); if (Math.abs(f - belly) > 0.07) return 0; const band = Math.floor(((q / wide) * 0.5 + 0.5) * 7) & 1, seam = Math.abs(((t * 4) % 1) - 0.5) > 0.47; return tint(band ? "#b8392f" : "#ece0c6", (seam ? 0.84 : 0.97) + hash(Math.floor(X * 16), Math.floor(Z * 16), 1) * 0.04); });
    };
    sail(-1.35, 5, 8.9, 2.75, 2.45, 0.75); sail(-1.35, 9.2, 12.6, 2.3, 1.75, 0.6); sail(2.75, 4.9, 8.2, 2.35, 2.1, 0.7); sail(2.75, 8.5, 11.4, 2, 1.5, 0.55);
    // Bowsprit and headsails
    const tip = P(9.4, 0, 6); ship.rod(P(5.2, 0, 3.5), tip, 0.13, "#7b5632", 0.06);
    const jib = (a, b, d, tone) => { const lo = [0, 1, 2].map((i) => Math.min(a[i], b[i], d[i]) - 0.3), hi = [0, 1, 2].map((i) => Math.max(a[i], b[i], d[i]) + 0.3); const [ua, va] = loc(a[0], a[1]), [ub] = loc(b[0], b[1]), [ud] = loc(d[0], d[1]); ship.fill([...lo, ...hi], (X, Y, Z) => { const [u, v] = loc(X, Y), D = (ub - ua) * (d[2] - a[2]) - (ud - ua) * (b[2] - a[2]), s = ((u - ua) * (d[2] - a[2]) - (ud - ua) * (Z - a[2])) / D, t = ((ub - ua) * (Z - a[2]) - (u - ua) * (b[2] - a[2])) / D; if (s < 0 || t < 0 || s + t > 1) return 0; return Math.abs(v - va + s * 0.12) < 0.065 ? tint(tone, (Math.min(s, t, 1 - s - t) < 0.02 ? 0.78 : Math.abs(((s * 5) % 1) - 0.5) > 0.465 ? 0.86 : 0.98) + hash(Math.floor(X * 16), Math.floor(Z * 16), 1) * 0.04) : 0; }); };
    jib(P(3.1, 0, 11.2), P(4.2, 0, 4.4), P(7.2, 0, 4.9), "#ece0c6"); jib(P(3, 0, 12.6), P(6.4, 0, 6.2), P(9.2, 0, 6.05), "#b8392f");
    // Rigging
    for (const [u, h] of [[-1.35, 9], [2.75, 8.3]]) for (const v of [-1, 1]) { const foot = [-0.75, -0.3, 0.15].map((q) => P(u + q - 0.5, v * (beamAt(u + q - 0.5, 2.6) + 0.02), sheer(u + q - 0.5))), head = P(u, v * 0.08, h); for (const f of foot) ship.rod(f, head, 0.03, "#3b2c20"); for (let t = 0.08; t < 0.8; t += 0.075) ship.rod(at3(foot[0], head, t), at3(foot[2], head, t), 0.03, "#4a3a2a"); }
    for (const [a, b] of [[P(-1.35, 0, 14.4), P(2.75, 0, 11.6)], [P(2.75, 0, 13), tip], [P(-1.35, 0, 14.2), P(STERN - 0.2, 0, 4.6)], [P(-1.35, 0, 9.1), P(2.75, 0, 3)]]) ship.rod(a, b, 0.03, "#4a3a2a");
    const pennant = (x, y, z, long, high) => ship.fill([x - long, y - 0.4, z - high, x, y + 0.4, z + 0.2], (X, Y, Z) => { const t = (x - X) / long, h = (Z - (z - high / 2 + Math.sin(t * 5) * 0.09)) / (high / 2); return Math.abs(Y - y - Math.sin(t * 6) * 0.15 * t) < 0.05 && Math.abs(h) < 1 - t * 0.9 ? tint("#c23a30", 0.95 + Math.cos(t * 6) * 0.1) : 0; });
    pennant(...P(-1.35, 0, 14.5), 2.4, 0.6); pennant(...P(2.75, 0, 13), 1.7, 0.5);
    // Lanterns: one on each mast, two hung out over the rail so that the water carries them
    for (const [u, z] of [[-1.35, 4.35], [2.75, 4.2]]) { const q = P(u - 0.42, 0.42, z); ship.rod(P(u, 0, z + 0.72), [q[0], q[1], z + 0.72], 0.05, IRON); lamp(ship, w, q, 0.6, { power: 6, core: 0.17 }); }
    for (const u of [-2.55, 0.7, 3.7]) { const v = -(beamAt(u, 3) + 0.46), z = rail(u) - 0.3; ship.rod(P(u, v + 0.5, z + 0.85), P(u, v, z + 0.85), 0.05, IRON); lamp(ship, w, P(u, v, z), 0.64, { power: 4.5, core: 0.2 }); }
    // Waterline: a broken line of foam, and the sea closed up round the hull
    for (const k of ship.cells.values()) if (k.z === 0) for (let i = 0; i < 4096; i++) if (!k.v[i] && i >> 8 < 14) { const X = k.x + ((i & 15) + 0.5) / 16, Y = k.y + (((i >> 4) & 15) + 0.5) / 16, [u, v] = loc(X, Y); k.v[i] = i >> 8 === 13 && u > STERN - 0.2 && Math.abs(v) < beamAt(u, 0.875) + 0.1 && hash(Math.floor(u * 5), v > 0 ? 1 : 2, 3) < 0.7 ? "#8dbccf" : true; }
    ship.into(w, { over: true });

    // Lines ashore, and the plank the crew uses
    rope(c, [-5.5, 0.6, 2.45], P(4.6, -1.05, 3.05), 0.35); rope(c, [5.5, 0.6, 2.45], P(-5, 1.3, 3.2), 0.3); rope(c, [8.4, 3.4, 2.45], P(-5.5, 0.4, 3.1), 0.35);
    for (let i = -2; i <= 2; i++) c.rod([0.9 + i * 0.15, 0.4, 2.08], [0.7 + i * 0.15, 2.15, 2.72], 0.06, i & 1 ? "#a87c4a" : "#8d683c");

    // The crane, a load swinging from it
    const k0 = [9.8, -0.8], arm = [-0.6, 0.8]; c.box(k0[0] - 0.8, k0[1] - 0.8, 2, k0[0] + 0.8, k0[1] + 0.8, 2.28, (X, Y) => tint("#7b5c37", (X & 3) === 0 ? 0.62 : 0.95));
    c.rod([...k0, 2.2], [...k0, 7.1], 0.2, grain("#94693c", 0.2), 0.16); const jibEnd = [k0[0] + arm[0] * 3.6, k0[1] + arm[1] * 3.6, 8.2]; c.rod([k0[0], k0[1], 4.2], jibEnd, 0.15, grain("#a87842", 0.18), 0.1); c.rod([k0[0], k0[1], 7], at3([k0[0], k0[1], 4.2], jibEnd, 0.72), 0.07, "#6b4b2c"); c.rod([k0[0], k0[1], 6.9], jibEnd, 0.03, "#c9b283");
    for (const [a, b] of [[0.9, 0], [-0.9, 0], [0, -0.9]]) c.rod([k0[0] + a, k0[1] + b, 2.25], [k0[0], k0[1], 3.9], 0.085, "#5a3f27"); wheel(c, [k0[0] - arm[0] * 0.75, k0[1] - arm[1] * 0.75, 3.5], 0.95, [-arm[1], arm[0]], { spokes: 6, thick: 0.2, wood: "#8a663d" });
    c.rod(jibEnd, [jibEnd[0], jibEnd[1], 5.2], 0.03, "#c9b283"); c.ball([jibEnd[0], jibEnd[1], 5.2], 0.13, IRON); const lx = jibEnd[0], ly = jibEnd[1]; for (const [a, b] of [[0.42, 0.42], [-0.42, 0.42], [0.42, -0.42], [-0.42, -0.42]]) c.rod([lx, ly, 5.15], [lx + a, ly + b, 4.5], 0.025, "#c9b283");
    c.box(lx - 0.5, ly - 0.5, 3.6, lx + 0.5, ly + 0.5, 4.5, (X, Y, Z) => tint("#9c7a4c", (Z & 15) % 5 === 0 ? 0.6 : 0.97));

    // A light at the end of the arm
    drum(c, { x: 9.5, y: 5, r: 0.62, z0: 2, z1: 4, seed: 3, grow: (z) => Math.max(0, 2.4 - z) * 0.4 + (z > 3.8 ? 0.14 : 0) }); lamp(c, w, [9.5, 5, 4], 0.95, { power: 15, metal: IRON }); cone(c, { x: 9.5, y: 5, r: 0.62, z: 4.78, h: 0.95, pal: REDS, flare: 0.1 });

    // Beach on the left: a boat drawn up, nets on their frame, floats
    const bo = [-8.8, 5.6], bt = 0.95, bh = [Math.cos(bt), Math.sin(bt)]; c.fill([bo[0] - 2.2, bo[1] - 2.2, 1, bo[0] + 2.2, bo[1] + 2.2, 2.3], (X, Y, Z) => { const p = X - bo[0], q = Y - bo[1], u = (p * bh[0] + q * bh[1]) / 1.75, v = -p * bh[1] + q * bh[0]; if (Math.abs(u) > 1) return 0; const top2 = 1.78 + 0.3 * u * u, b = 0.68 * Math.sqrt(1 - Math.abs(u) ** 2.4) * (0.5 + 0.5 * Math.min(1, (Z - 0.95) / 0.7)); if (Z > top2 || Math.abs(v) > b) return 0; if (Math.abs(v) < b - 0.09 && Z > 1.14) return Math.abs(Math.abs(u) - 0.3) < 0.07 && Z > 1.5 && Z < 1.6 ? "#a87c4a" : 0; return Z > top2 - 0.1 ? "#e6dcc3" : tint("#2f6f86", (Math.floor((top2 - Z) * 16) % 3) === 0 ? 0.72 : 1); });
    const net = (a, b, z) => { const L = Math.hypot(b[0] - a[0], b[1] - a[1]); for (const q of [a, b]) c.rod([...q, 1], [...q, z + 0.15], 0.08, "#6b4b2c"); c.rod([...a, z], [...b, z], 0.06, "#7b5632"); for (let t = 0; t <= 1.001; t += 0.0625) { const p = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t], sag = 0.3 * Math.sin(t * Math.PI * 3) ** 2; for (let h = 0; h < 1.55 - sag; h += 0.19) { const s = 0.0625, p2 = [a[0] + (b[0] - a[0]) * (t + s), a[1] + (b[1] - a[1]) * (t + s)], out = 0.18 * Math.sin(h * 1.4); if (t < 0.99) { c.rod([p[0] + out, p[1] + out * 0.4, z - h], [p2[0] + out, p2[1] + out * 0.4, z - h - 0.19], 0.02, "#b9a16c"); c.rod([p[0] + out, p[1] + out * 0.4, z - h - 0.19], [p2[0] + out, p2[1] + out * 0.4, z - h], 0.02, "#a08a58"); } } if (Math.round(t * 16) % 3 === 0) c.ball([p[0] + 0.16, p[1] + 0.08, z - 1.6 + sag], 0.11, Math.round(t * 16) % 2 ? "#c23a30" : "#e0a83a"); } return L; };
    net([-11, 4.4], [-9.1, 2.6], 3.1); net([-9.1, 2.6], [-7.4, 1.6], 3.1);
    for (const [x, y, s] of [[-6.4, 8.8, 0.34], [-5.9, 9.3, 0.28]]) c.fill([x - s, y - s, 1, x + s, y + s, 1 + s * 1.7], (X, Y, Z, i, j, k) => (Math.hypot(X - x, Y - y) < s && ((i % 3 === 0) || (j % 3 === 0) || k % 4 === 0) ? "#8a6a3c" : 0));
    // Coils of rope on the quay
    for (const [x, y] of [[-3.4, -0.4], [7.3, -1.4]]) c.fill([x - 0.5, y - 0.5, 2, x + 0.5, y + 0.5, 2.35], (X, Y, Z) => { const d = Math.hypot(X - x, Y - y); return d < 0.42 && d > 0.16 ? tint("#c9b283", (Math.floor(Z * 16) + Math.floor(d * 14)) & 1 ? 0.78 : 1) : 0; });
    for (const [x, y, tall, r, s] of [[10, -8, 7.4, 2, 1], [11.6, -5.4, 5.6, 1.7, 2], [7.4, -9.4, 5.8, 1.7, 3], [-11.4, 7.8, 5, 1.5, 4]]) { const z = g(Math.floor(x), Math.floor(y)); if (z !== null) snowPine(c, { x, y, z, tall, r, seed: s, snow: 0, green: "#1f4a38", tips: "#3f7a58" }); }
    c.into(w);

    for (const [x, y, z, n] of [[3, -2, 2, "crate"], [3, -2, 3, "crate"], [4, -2, 2, "barrel"], [5, -2, 2, "barrel"], [-3, -2, 2, "barrel"], [-4, -2, 2, "crate"], [-4, -2, 3, "barrel"], [10, 3, 2, "barrel"], [10, 2, 2, "crate"]]) w.add(x, y, z, n);
    w.lamppost(-6, -1, 2, 2); w.lamppost(7, -2, 2, 2);
    w.light(0.7, -1.6, 2.6, { power: 7 }); w.light(6.6, -4.4, 2.6, { power: 3 }); w.light(6.6, -5.8, 5.2, { power: 2.5 }); w.light(...P(STERN - 1.4, 0, 2.7), { power: 4 });
    w.scatter(g, ["grass", "grass", "dryGrass", "flowerWhite"], 0.3); w.hangings(g, 0.25);
  },
};

/* ── 6. A manor in autumn ──────────────────────────────────────────────── */

const PLUM = ["#2b2038", "#433152", "#574163", "#6b5278", "#8b7296"], IVY = ["#5c1f1e", "#7a2b22", "#963d27", "#b0562e", "#862f23"];
for (let v = 0; v < 7; v++) defineShape(`hearth-litter${v}`, (x, y, z) => {
  if (z === 0) { const p = hash((x + (y >> 1 & 1)) >> 1, y >> 1, 1, 60 + v); return p < (v === 6 ? 0.07 : 0.12 + v * 0.07) ? tint([...RUST, ...AMBER][2 + Math.floor(hash(x >> 1, y >> 1, 2, 60 + v) * 8) % 8], 0.86 + hash(x, y, 3, v) * 0.3) : 0; }
  if (v < 3) { const on = x === y || x === 15 - y; return on && x > 2 && x < 13 && z < 3 + hash(x, y, 1, 70 + v) * 7 ? tint("#a88f42", 0.75 + z * 0.05) : 0; } return z === 1 && v < 6 && hash(x >> 1, y >> 1, 4, 60 + v) < 0.05 ? RUST[3] : 0;
});

/** A ribbed pumpkin `s` blocks from middle to side. With `face` it is carved and lit, looking along `turn`. */
function gourd(c, w, x, y, z, s, { turn = 0.8, face = false, seed = 1, power = 3 } = {}) {
  c.fill([x - s * 1.15, y - s * 1.15, z, x + s * 1.15, y + s * 1.15, z + s * 2], (X, Y, Z) => {
    const dx = X - x, dy = Y - y, h = (Z - z) / s, d = Math.hypot(dx, dy) / s, a = Math.atan2(dy, dx), rib = Math.abs(Math.cos(a * 4.5 + seed));
    if (h > 1.36) return Math.hypot(dx / s - (h - 1.36) * 0.25, dy / s) < 0.15 - (h - 1.36) * 0.08 && h < 1.88 ? tint("#6d7a38", 0.8 + (h - 1.36) * 0.5) : 0;
    const R = Math.sqrt(Math.max(0, 1 - ((h - 0.7) / 0.76) ** 2)) * (0.9 + 0.1 * rib ** 0.5); if (d > R) return 0;
    if (face) {
      const t = swing(a, turn), q = Math.sin(t), e = h - 0.84; let cut = false;
      if (Math.abs(t) < 1.1) {
        const eye = e > 0.06 && e < 0.5 && Math.abs(Math.abs(q) - 0.36 + (e - 0.06) * 0.16) < 0.25 - (e - 0.06) * 0.52, nose = Math.abs(q) < 0.1 - (e + 0.1) * 0.55 && e > -0.1 && e < 0.06, lip = -0.16 + q * q * 0.42, jaw = -0.46 + q * q * 0.72;
        const tooth = (Math.abs(q - 0.2) < 0.085 && e > lip - 0.13) || (Math.abs(q + 0.2) < 0.085 && e > lip - 0.13) || (Math.abs(q) < 0.085 && e < jaw + 0.12); cut = eye || nose || (Math.abs(q) < 0.78 && e < lip && e > jaw && !tooth);
      }
      if (cut) return d > R - 0.13 ? 0 : { c: "#c98a3a", glow: 4.6, glowColour: "#ffb03a", lamp: true };
    }
    return tint("#cf7424", (rib < 0.35 ? 0.66 : 0.86 + rib * 0.2) + hash(Math.floor(a * 9), Math.floor(h * 7), seed) * 0.08);
  });
  if (face) w.light(x + Math.cos(turn) * (s + 1), y + Math.sin(turn) * (s + 1), z + 0.3, { power, colour: "#ffa03c", radius: 0.2 });
}

export const autumnmanor = {
  title: "Manor house in autumn",
  seed: 13,
  build(w) {
    const g = w.island({ radius: 9.4, hills: 0.8, depth: 6.5, ragged: 0.5, top: "autumnTurf", flat: [{ x: -3, y: -3.5, r: 6.4 }, { x: 4, y: -4, r: 4.6 }, { x: 9, y: -7, r: 3.9 }, { x: -9, y: 6.5, r: 4 }, { x: 4, y: 4, r: 4.6 }, { x: -2, y: 6, r: 4 }] });
    const c = new Clay("manor", "oakPlanks"), CREAM = "#dccfb6", z0 = 1, floor = 4.1, top = 7.2, PITCH = 1.45;
    const tall = (at, z, half = 0.42, high = 1.55) => ({ at, z, half, tall: high, arch: true, frame: 0.14, cross: 1, rows: 3, trim: CREAM, warm: 1.3 });
    /** Warm stone with pale corners, a string course, and creeper turned crimson. */
    const skin = (corners, ivy) => (face, u, Z) => {
      if (ivy) { const v = ivy(face, u, Z) - smoothNoise(u * 1.9 + 60, Z * 1.9, 9) * 0.75 - hash(Math.floor(u * 16), Math.floor(Z * 16), 3) * 0.25; if (v > 0) return [tint(IVY[Math.floor(hash(Math.floor(u * 7), Math.floor(Z * 7), 4) * 5)], 0.75 + hash(Math.floor(u * 16), Math.floor(Z * 16), 5) * 0.5), 0.05 + Math.min(0.13, v * 0.4)]; }
      if (Math.abs(Z - floor) < 0.1 || Math.abs(Z - top + 0.08) < 0.12) return [tint(CREAM, 0.95), 0.1]; if (Z < 1.35) return [tint(WARM[1], 0.9), 0.1];
      const row = Math.floor((Z - 1) * 2.2); for (const e of corners[face] ?? []) if (Math.abs(u - e) < (row & 1 ? 0.52 : 0.34)) return [((Z - 1) * 2.2) % 1 < 0.1 ? WARM[1] : tint(CREAM, 0.92 + hash(row, 1, 2) * 0.08), 0.05];
      return [dressed(["#5a5048", "#77695b", "#897a69", "#9a8a77", "#b0a08b"], u * 16 + 320, (Z - 1) * 16, { long: 12, high: 7, seed: 6 }) ?? "#4d443c", 0];
    };

    // Main house, its front wing, and their roofs
    const M = { x0: -8, y0: -7, x1: 0, y1: -1.5 }, F = { x0: -7.8, y0: -4, x1: -4.5, y1: 1 };
    walls(c, { ...M, z0, z1: top, gable: { ridge: "x", pitch: PITCH }, windows: { s: [tall(-2.95, floor + 0.65, 0.5, 1.7)], e: [tall(-5.6, floor + 0.65), tall(-3.4, floor + 0.65), { ...tall(-4.25, top + 0.75, 0.46, 1.5) }] }, skin: skin({ e: [-1.5, -7] }) });
    pitched(c, { ...M, z: top, pitch: PITCH, pal: PLUM, seed: 21, over: 0.45, ends: 0.35, trim: CREAM, dormers: [{ side: 1, at: -2.6, out: 1.65, half: 0.45, tall: 0.95, wall: "#9a8a77" }] });
    walls(c, { ...F, z0, z1: top, gable: { ridge: "y", pitch: PITCH }, windows: { s: [{ ...tall(-6.15, 1.75, 0.85, 1.95), cross: 3 }, { ...tall(-6.15, floor + 0.55, 0.85, 1.95), cross: 3 }, { at: -6.15, z: top + 0.6, half: 0.3, tall: 0.75, arch: true, frame: 0.11, trim: CREAM, cross: 1, rows: 1 }], e: [tall(0, 2, 0.28, 1.4), tall(0, floor + 0.7, 0.28, 1.4)] },
      skin: skin({ s: [-7.8, -4.5], e: [1] }, (face, u, Z) => (face === "s" ? 1.2 - Math.abs(u + 7.9) * 0.62 - (Z - 1) * 0.1 : 0.75 - Math.abs(u - 1) * 0.6 - (Z - 1) * 0.16)) });
    pitched(c, { x0: F.x0, y0: -4, x1: F.x1, y1: F.y1, z: top, ridge: "y", pitch: PITCH, pal: PLUM, seed: 22, over: 0.4, ends: 0.35, trim: CREAM });
    for (const [x, y, z] of [[-6.15, 1.3, 9.95], [0.3, -4.25, 11.5], [-8.3, -4.25, 11.5]]) { c.rod([x, y, z - 0.3], [x, y, z + 0.8], 0.06, GOLD, 0.03); c.ball([x, y, z + 0.1], 0.13, GOLD); }
    for (let x = -7.6; x < 0; x += 0.36) { c.rod([x, -4.25, 11.35], [x, -4.25, 11.72], 0.035, "#2b2e37"); c.rod([x, -4.25, 11.55], [x + 0.36, -4.25, 11.55], 0.035, "#2b2e37"); }
    chimney(c, -5.2, -5.4, 9, 12.9, { wide: 1.35, deep: 0.75, pots: 3, seed: 4 }); chimney(c, -1.3, -5.7, 8.6, 12.2, { wide: 0.95, deep: 0.75, pots: 2, seed: 5 });

    // Corner turret, a tall pointed hat on it
    const tx = 0.1, ty = -1.3, tr = 1.55, tt = 8.7, ring = (z, high) => [-0.25, 0.42, 1.12, 1.8].map((at) => ({ at, z, half: 0.3, tall: high, arch: true, frame: 0.1, warm: 1.35, rows: 3 }));
    drum(c, { x: tx, y: ty, r: tr, z0: 1, z1: tt, pal: ["#5a5048", "#77695b", "#897a69", "#9a8a77", "#b0a08b"], seed: 9, windows: [...ring(2, 1.5), ...ring(4.75, 1.6), ...ring(7, 1.1)], bands: [[1, 1.4, 0.12], [4.02, 4.26, 0.12], [6.55, 6.74, 0.12], [8.45, 8.7, 0.18]], ivy: (a, z) => 1.1 - (z - 1) * 0.15 - Math.abs(swing(a, 1.35)) * 0.5, leaf: IVY });
    cone(c, { x: tx, y: ty, r: tr + 0.22, z: tt, h: 5.1, pal: PLUM, seed: 23, flare: 0.42, bow: 1.08, dormers: [0.75], up: 0.2, size: 0.27, trim: CREAM }); c.ball([tx, ty, tt + 5.1], 0.2, GOLD); c.rod([tx, ty, tt + 5], [tx, ty, tt + 6.5], 0.055, GOLD, 0.03); c.rod([tx - 0.6, ty, tt + 5.9], [tx + 0.6, ty, tt + 5.9], 0.045, GOLD); c.fill([tx + 0.4, ty - 0.1, tt + 5.6, tx + 1, ty + 0.1, tt + 6.2], (X, Y, Z) => (Math.abs(Z - tt - 5.9) < 0.22 - (X - tx - 0.45) * 0.42 && Math.abs(Y - ty) < 0.05 ? GOLD : 0)); c.fill([tx - 0.95, ty - 0.1, tt + 5.6, tx - 0.4, ty + 0.1, tt + 6.2], (X, Y, Z) => (Math.abs(Z - tt - 5.9) < 0.06 + (tx - 0.5 - X) * 0.4 && Math.abs(Y - ty) < 0.05 ? GOLD : 0));

    // Porch between wing and turret
    const px = -2.95; for (const s of [-1, 1]) { c.rod([px + s * 0.95, 0.15, 1.5], [px + s * 0.95, 0.15, 3.85], 0.13, tint(CREAM, 0.98)); c.box(px + s * 0.95 - 0.2, -0.05, 1.45, px + s * 0.95 + 0.2, 0.35, 1.7, WARM[4]); }
    c.box(px - 1.35, -1.5, 1, px + 1.35, 0.5, 1.5, (X, Y, Z) => tint(WARM[3], 0.9 + hash(X >> 3, Y >> 3, Z >> 3) * 0.14)); c.box(px - 0.95, 0.5, 1, px + 0.95, 0.95, 1.25, grain(WARM[2], 0.12));
    pitched(c, { x0: px - 1.15, y0: -1.5, x1: px + 1.15, y1: 0.35, z: 3.85, ridge: "y", pitch: 0.95, pal: PLUM, seed: 24, over: 0.2, ends: 0.12, trim: CREAM, thick: 0.26 });
    c.fill([px - 0.8, -1.6, 1.5, px + 0.8, -1.25, 4], (X, Y, Z) => { const q = X - px, h = Z - 1.5, part = windowAt(q, h, 0.55, 2.2, { arch: true, frame: 0.16, cross: 0, rows: 1 }); if (part === 1) return Y < -1.36 ? CREAM : 0; if (part < 2) return 0; if (h > 1.62) return Y < -1.48 ? (Math.abs(((Math.atan2(h - 1.62, q) / Math.PI) * 5) % 1 - 0.5) > 0.42 ? CREAM : lit(1.5)) : 0; return Y < -1.44 ? (Math.hypot(q - 0.36, h - 0.95) < 0.07 ? GOLD : tint("#2f6660", (Math.abs(Math.abs(q) - 0.28) < 0.2 && (Math.abs(h - 0.45) < 0.28 || Math.abs(h - 1.18) < 0.3)) ? 0.75 : 1)) : 0; });

    // The glass house: pale iron ribs, a curved roof, green things in the warm light
    const K = { x0: 0.6, x1: 6, y0: -6.7, y1: -2.5 }, ky = (K.y0 + K.y1) / 2, hw = (K.y1 - K.y0) / 2, spring = 3.7, high = 2, RIB = "#7f9c93", GLASS = { c: "#cfe9ee", clear: 0.93 }, px1 = 1 / 16;
    c.fill([K.x0, K.y0 - 0.1, 1, K.x1 + 0.12, K.y1 + 0.12, spring + high + 0.1], (X, Y, Z) => {
      const q = Y - ky, side = Math.abs(q), over = Z > spring, rho = over ? Math.hypot(q / hw, (Z - spring) / high) : side / hw, shell = (1 - rho) * (over ? Math.min(hw, high) : hw), end = K.x1 - X;
      if (Z < 1.65) { const m = Math.min(shell, end); return m > -0.1 && m < 0.3 ? (Z > 1.52 ? tint(CREAM, 0.96) : dressed(WARM, (end < shell ? Y : X) * 16 + 160, (Z - 1) * 16, { long: 10, high: 5, seed: 3 }) ?? tint(WARM[0], 0.7)) : m >= 0.3 && Z < 1.12 ? (((Math.floor(X * 2) + Math.floor(Y * 2 + 40)) & 1) ? "#c9b48a" : "#6d5a7c") : 0; }
      const arc = over ? Math.atan2(Z - spring, q) / Math.PI : 0, bay = (((X - K.x0) / 0.9) % 1 + 1) % 1, onRib = bay < 0.09, bar = over ? Math.abs(((arc * 6) % 1) - 0.5) > 0.465 : Math.abs(Z - 2.7) < 0.045 || Math.abs(Z - spring) < 0.07;
      if (shell >= -0.03 && shell < 0.1 && end > -0.02) { if (onRib || bar || end < 0.1) return RIB; return shell >= 0 && shell < px1 ? GLASS : 0; }
      if (end >= 0 && end < 0.1 && shell > 0) { const door = side < 0.52 && Z < 3.55, fan = over ? Math.abs((((Math.atan2(Z - spring, q) / Math.PI) * 6) % 1) - 0.5) > 0.44 || Math.abs(rho - 0.52) < 0.03 : false, m = over ? fan : door ? side > 0.44 || side < 0.035 || Z > 3.46 || Math.abs(Z - 2.5) < 0.04 : (side % 0.52) < 0.07 || Math.abs(Z - 2.7) < 0.045; if (m || Math.abs(Z - spring) < 0.07 || shell < 0.13) return RIB; return end < px1 ? GLASS : 0; }
      return 0;
    });
    for (let x = K.x0 + 0.1; x < K.x1 + 0.1; x += 0.3) c.rod([x, ky, spring + high - 0.05], [x, ky, spring + high + (Math.round((x - K.x0) / 0.3) % 2 ? 0.16 : 0.32)], 0.035, RIB); c.rod([K.x1 + 0.02, ky, spring + high], [K.x1 + 0.02, ky, spring + high + 0.7], 0.05, GOLD, 0.03);
    palm(c, { x: 3.1, y: ky - 0.1, z: 1.4, tall: 2.5, lean: [0.2, 0.2], seed: 4, size: 1.35, leaves: 9, fruit: false }); const pot = (x, y, s, fruit) => { c.fill([x - s, y - s, 1.1, x + s, y + s, 1.1 + s * 1.5], (X, Y, Z) => (Math.hypot(X - x, Y - y) < s * (0.55 + (Z - 1.1) * 0.35) ? "#b4643a" : 0)); c.rod([x, y, 1.5], [x, y, 2.1], 0.06, "#6b4b2c"); c.ball([x, y, 2.45], s * 1.25, (X, Y, Z) => (hash(X, Y, Z, 4) < 0.18 ? 0 : hash(X >> 1, Y >> 1, Z >> 1, 5) < 0.09 ? fruit : tint("#4f8a3f", 0.75 + hash(X, Y, Z, 6) * 0.6))); };
    pot(1.7, -3.3, 0.38, "#f2a83a"); pot(4.9, -3.3, 0.42, "#f2a83a"); pot(5, -5.7, 0.4, "#e76f8f"); pot(1.6, -5.8, 0.4, "#e76f8f"); pot(3.3, -3.1, 0.3, "#f3e6e0");
    w.light(3.3, ky, 4.9, { power: 8, colour: "#ffce82" }); w.light(4.9, ky + 0.3, 3.3, { power: 4.5, colour: "#ffc878" }); w.light(1.6, ky + 0.4, 3.4, { power: 4, colour: "#ffc878" });

    // The pumpkin patch
    const patch = [[4.4, 1.3, 0.72, true, 0.9], [6.7, 0.9, 0.55, false], [2.9, 3.3, 0.62, true, 0.7], [5.7, 3.3, 0.98, true, 0.78], [7.8, 2.7, 0.5, false], [4.1, 5.1, 0.6, false], [7.6, 5, 0.62, true, 0.85], [2, 5.6, 0.42, false], [5.7, 5.9, 0.48, false], [3.4, 6.8, 0.58, true, 0.8]];
    patch.forEach(([x, y, s, face, turn], i) => { const z = g(Math.floor(x), Math.floor(y)); if (z !== null) gourd(c, w, x, y, z, s, { face, turn, seed: i, power: 0.8 + s * 1.6 }); });
    for (let i = 1; i < patch.length; i++) { const [ax, ay] = patch[i - 1], [bx, by] = patch[i]; if (Math.hypot(ax - bx, ay - by) > 3.4) continue; for (let t = 0; t < 1; t += 0.06) { const x = ax + (bx - ax) * t + Math.sin(t * 9 + i) * 0.25, y = ay + (by - ay) * t + Math.cos(t * 8 + i) * 0.25, z = g(Math.floor(x), Math.floor(y)); if (z === null) continue; c.ball([x, y, z + 0.05], 0.05, "#5d7a35"); if (hash(i, Math.floor(t * 50), 2) < 0.4) c.fill([x - 0.25, y - 0.25, z + 0.1, x + 0.25, y + 0.25, z + 0.17], (X, Y) => (Math.hypot(X - x, Y - y) < 0.17 + 0.05 * Math.cos(Math.atan2(Y - y, X - x) * 5) ? tint("#6d9440", 0.75 + hash(i, Math.floor(t * 50)) * 0.45) : 0)); } }
    gourd(c, w, px - 1.3, 1, 1, 0.44, { face: true, turn: 1, power: 0.8 }); gourd(c, w, px + 1.35, 1.1, 1, 0.5, { face: true, turn: 0.85, power: 0.9 });

    // A barrow of the harvest, waiting by the path
    const bx = 0.9, by = 5.9, hold = (X, Y, Z) => { const h = (Z - 1.42) / 0.46, half = 0.27 + h * 0.14, a = X - bx, b = Math.abs(Y - by); if (h < 0 || a < -0.55 - h * 0.12 || a > 0.42 + h * 0.2 || b > half) return 0; return h < 0.16 || b > half - 0.08 || a < -0.46 - h * 0.12 || a > 0.33 + h * 0.2 ? tint("#8a5f38", (Math.floor((Z - 1.42) * 16) % 4) === 0 ? 0.7 : 0.95) : 0; };
    c.fill([bx - 0.75, by - 0.5, 1.4, bx + 0.7, by + 0.5, 1.9], hold); for (const s of [-1, 1]) { c.rod([bx + 0.95, by + s * 0.12, 1.32], [bx - 1.3, by + s * 0.36, 1.72], 0.045, "#6b4b2c"); c.rod([bx - 0.4, by + s * 0.27, 1.45], [bx - 0.5, by + s * 0.3, 1], 0.045, "#6b4b2c"); }
    wheel(c, [bx + 0.92, by, 1.32], 0.32, [1, 0], { spokes: 6, thick: 0.05, rim: 0.06 }); for (const [a, b, s] of [[-0.26, 0.05, 0.27], [0.22, -0.08, 0.24], [0.05, 0.2, 0.2]]) gourd(c, w, bx + a, by + b, 1.62, s, { seed: a * 10 });

    // Gate and railings along the front
    const gy = 8.5; for (const [x, top] of [[-2.35, "lamp"], [1.35, "lamp"], [-8.6, "ball"], [7.4, "ball"]]) pier(c, w, x, gy, 1, { top, tall: top === "lamp" ? 1.75 : 1.35, power: 6, seed: x * 3 }); railings(c, [-8.3, gy], [-2.7, gy], 1); railings(c, [1.7, gy], [7.1, gy], 1);
    railings(c, [-2.3, gy - 0.3], [-2.55, gy - 1.75], 1, { tall: 1.4 }); railings(c, [1.3, gy - 0.3], [1.55, gy - 1.75], 1, { tall: 1.4 });

    // Trees, a swing on the biggest, a heap of raked leaves
    leafy(c, { x: -9, y: 6, z: g(-9, 6) ?? 1, tall: 5.4, r: 3, pal: RUST, seed: 3 }); leafy(c, { x: 9.6, y: -6.6, z: g(9, -7) ?? 1, tall: 5.6, r: 2.8, pal: AMBER, seed: 6 }); leafy(c, { x: 6.6, y: -9.2, z: g(6, -10) ?? 1, tall: 4.6, r: 2.1, pal: RUST, seed: 9 }); leafy(c, { x: -11, y: 1.6, z: g(-11, 1) ?? 1, tall: 4.2, r: 1.9, pal: AMBER, seed: 12 });
    const hx = -5.4, hy = 7.4; c.fill([hx - 1.4, hy - 1.4, 1, hx + 1.4, hy + 1.4, 2.2], (X, Y, Z, i, j, k) => { const d = Math.hypot(X - hx, Y - hy) / 1.25; return d < 1 && Z - 1 < 0.95 * (1 - d * d) ** 0.8 + (hash(i >> 1, j >> 1, 4) - 0.5) * 0.18 ? tint([...RUST, ...AMBER][2 + Math.floor(hash(i >> 1, j >> 1, k >> 1, 3) * 8) % 8], 0.85 + hash(i, j, k, 2) * 0.25) : 0; });
    c.rod([hx + 0.2, hy + 0.9, 1.5], [hx + 1.3, hy + 0.1, 3.2], 0.045, "#a87c4a"); for (let i = -3; i <= 3; i++) c.rod([hx + 0.2 + i * 0.06, hy + 0.9 + i * 0.09, 1.5], [hx + 0.02 + i * 0.09, hy + 1.05 + i * 0.12, 1.2], 0.025, "#8a663d");
    // A swing on the old tree
    c.rod([-9.2, 7.6, 5.4], [-7, 7.7, 5.2], 0.1, "#54402a"); for (const x of [-8.45, -7.65]) c.rod([x, 7.65, 5.3], [x, 7.65, 1.85], 0.025, "#c9b283"); c.box(-8.6, 7.48, 1.78, -7.5, 7.82, 1.87, "#8a5f38");
    c.into(w);

    w.path(g, [[-3, 1], [-3, 4], [-1, 6], [-1, 11]], "gravel", { wide: 2 });
    w.lantern(-3, -1, 3, { hang: true }); w.lamppost(0, 3, 1, 2);
    w.light(-6.1, 2.2, 3, { power: 3.5 }); w.light(-6.1, 2.2, 6, { power: 3 }); w.light(1.8, 0.6, 5.6, { power: 3 }); w.light(1.5, 0.3, 2.8, { power: 3 }); w.light(1.3, -4.4, 6.6, { power: 2 });
    const trunks = [[-9, 6], [9.6, -6.6], [6.6, -9.2], [-11, 1.6]];
    for (const { x, y, z } of g.cells()) { if (w.has(x, y, z) || !["autumnTurf", "gravel"].includes(w.get(x, y, z - 1))) continue; if (w.get(x, y, z - 1) === "gravel") { w.set(x, y, z, "hearth-litter6"); continue; } const d = Math.min(...trunks.map(([a, b]) => Math.hypot(a - x - 0.5, b - y - 0.5))), thick = Math.max(0, Math.min(1, 1.35 - d / 5)) + (hash(x, y, 7) - 0.5) * 0.5; if (hash(x, y, 8) < 0.25 + thick * 0.75) w.set(x, y, z, `hearth-litter${Math.max(0, Math.min(5, Math.floor(thick * 5 + hash(x, y, 9) * 2)))}`); }
    w.scatter(g, ["dryGrass", "dryGrass", "flowerRed"], 0.12); w.hangings(g, 0.2);
  },
};

