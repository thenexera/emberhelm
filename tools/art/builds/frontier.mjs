// frontier: working country. Six places where somebody is busy.
import { stairs, slab, slope, layer, post, beam, fence, wall, pane, defineShape, defineBlock, hash, smoothNoise, smoothNoise3 } from "../world.mjs";

/* ── Paint box ─────────────────────────────────────────────────────────── */

const rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const hex = (v) => "#" + v.map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, "0")).join("");
const memo = (fn) => { const kept = new Map(); return (...a) => { const k = a.join("|"); let v = kept.get(k); if (v === undefined) kept.set(k, (v = fn(...a))); return v; }; };
const tint = memo((h, k) => hex(rgb(h).map((c) => c * k)));
const mix = memo((a, b, t) => { const p = rgb(a), q = rgb(b); return hex(p.map((c, i) => c + (q[i] - c) * t)); });
const lim = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const soft = (t) => { t = lim(t, 0, 1); return t * t * (3 - 2 * t); };
const mod = (a, n) => ((a % n) + n) % n;

/* ── Clay: anything at 16 small cubes to a block, over as many blocks as it needs ── */

class Clay {
  constructor() { this.cells = new Map(); this.lamps = new Map(); }
  /** A light inside the model. Its own block never shades it, so keep the thing that glows within one block. */
  lamp(x, y, z, { power = 6, colour = "#ffb557", radius = 0.2, group = 1 } = {}) { const c = [x, y, z].map(Math.floor); this.lamps.set(c.join("_"), { at: [x - c[0], y - c[1], z - c[2]], power, colour, radius, group }); return this; }
  buf(a, b, c, make) { const k = `${a}_${b}_${c}`; let v = this.cells.get(k); if (!v && make) this.cells.set(k, (v = new Array(4096).fill(0))); return v; }
  /** What is at a point given in blocks. */
  at(x, y, z) { const i = Math.floor(x * 16), j = Math.floor(y * 16), k = Math.floor(z * 16), v = this.buf(i >> 4, j >> 4, k >> 4, false); return v ? v[(i & 15) + 16 * ((j & 15) + 16 * (k & 15))] : 0; }
  /** One small cube, counted in sixteenths. */
  dot(i, j, k, v) { i = Math.floor(i); j = Math.floor(j); k = Math.floor(k); this.buf(i >> 4, j >> 4, k >> 4, true)[(i & 15) + 16 * ((j & 15) + 16 * (k & 15))] = v; return this; }
  /** Every small cube between lo and hi (in blocks) for which at(x, y, z) gives a paint, or true for the borrowed texture. `cut` removes instead. */
  part(lo, hi, at, { cut = false, skip = null } = {}) {
    const a = lo.map((v) => Math.floor(v * 16)), b = hi.map((v) => Math.ceil(v * 16));
    for (let cz = a[2] >> 4; cz * 16 < b[2]; cz++) for (let cy = a[1] >> 4; cy * 16 < b[1]; cy++) for (let cx = a[0] >> 4; cx * 16 < b[0]; cx++) {
      if (skip && skip(cx + 0.5, cy + 0.5, cz + 0.5)) continue;
      let v = this.buf(cx, cy, cz, false); if (cut && !v) continue;
      const i0 = Math.max(a[0], cx * 16), i1 = Math.min(b[0], cx * 16 + 16), j0 = Math.max(a[1], cy * 16), j1 = Math.min(b[1], cy * 16 + 16), k0 = Math.max(a[2], cz * 16), k1 = Math.min(b[2], cz * 16 + 16);
      for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
        const p = at((i + 0.5) / 16, (j + 0.5) / 16, (k + 0.5) / 16); if (!p) continue;
        v ??= this.buf(cx, cy, cz, true); v[(i & 15) + 16 * ((j & 15) + 16 * (k & 15))] = cut ? 0 : p;
      }
    }
    return this;
  }
  /** A squared timber from p to q. look(along, across, up) gives the paint. */
  bar(p, q, half, look, deep = half) {
    const d = q.map((v, i) => v - p[i]), len = Math.hypot(...d), t = d.map((v) => v / len);
    let s = [t[1], -t[0], 0]; const m = Math.hypot(...s); s = m < 1e-3 ? [1, 0, 0] : s.map((v) => v / m);
    const u = [s[1] * t[2] - s[2] * t[1], s[2] * t[0] - s[0] * t[2], s[0] * t[1] - s[1] * t[0]], pad = [0, 1, 2].map((i) => Math.abs(s[i]) * half + Math.abs(u[i]) * deep + 0.02);
    return this.part([0, 1, 2].map((i) => Math.min(p[i], q[i]) - pad[i]), [0, 1, 2].map((i) => Math.max(p[i], q[i]) + pad[i]), (x, y, z) => {
      const a = x - p[0], b = y - p[1], c = z - p[2], l = a * t[0] + b * t[1] + c * t[2]; if (l < 0 || l > len) return 0;
      const e = a * s[0] + b * s[1] + c * s[2]; if (e < -half || e >= half) return 0;
      const f = a * u[0] + b * u[1] + c * u[2]; return f < -deep || f >= deep ? 0 : typeof look === "function" ? look(l, e, f) : look;
    });
  }
}
const worked = new Map();
/** Makes a model once and hands back its blocks: [x, y, z, name]. */
function model(key, make, { like = null } = {}) {
  if (!worked.has(key)) {
    const c = new Clay(), out = []; make(c);
    for (const [at, v] of c.cells) if (v.some(Boolean)) { const p = at.split("_").map(Number); out.push([...p, defineShape(`frontier-${key}-${at}`, (i, j, k) => v[i + 16 * (j + 16 * k)], { like: typeof like === "function" ? like(...p) : like, light: c.lamps.get(at) ?? null })]); }
    worked.set(key, out);
  }
  return worked.get(key);
}
/** Sets a model down with its own (0, 0, 0) at x, y, z. `keep` leaves what already stands there. */
function put(w, blocks, x = 0, y = 0, z = 0, { keep = false, from = -99 } = {}) { for (const [a, b, c, name] of blocks) if (z + c >= from) (keep ? w.add(x + a, y + b, z + c, name) : w.set(x + a, y + b, z + c, name)); }

const PINE = ["#33241a", "#4a3525", "#5b432f", "#6c513a", "#7e6147"], OAK = ["#5c4327", "#7b5c37", "#927045", "#a88453", "#bb9763"], WET = ["#241b14", "#3a2b1e", "#4d3a28", "#614a33", "#765c41"];
const IRON = { c: "#3f4552", metal: true, rough: 0.5 }, IRONLIT = { c: "#6b7384", metal: true, rough: 0.42 };
/** Sawn timber: grain along the length, worn light edges. */
const wood = (pal, seed = 1, half = 0.25, deep = half) => (l, a, b) => {
  const p = Math.floor((a + 8) * 16), q = Math.floor((b + 8) * 16), g = smoothNoise(l * 2.4 + seed * 7.3, p * 0.8 + q * 0.47, seed) * 0.62 + hash(Math.floor(l * 8), p, q, seed) * 0.38;
  return pal[Math.min(4, 1 + Math.floor(g * 3) + (half - Math.abs(a) < 0.07 && deep - Math.abs(b) < 0.07 ? 1 : 0))];
};


const EMBERGLASS = { c: "#8a6232", glow: 4.2, glowColour: "#ffa940", lamp: true }, EMBERCORE = { c: "#a07a48", glow: 9, glowColour: "#ffcf86", lamp: true };
/** An iron lantern about (x, y, z), nudged to sit inside one block so that nothing of its own shades it; `rope` hangs it from that much line. */
function hung(c, x, y, z, { rope = 0, power = 14, colour = "#ffb557", size = 1 } = {}) {
  const r = 0.19 * size, snap = (v, e) => Math.floor(v) + lim(v - Math.floor(v), e, 1 - e); x = snap(x, r + 0.07); y = snap(y, r + 0.07); z = snap(z, r * 1.6);
  c.part([x - r - 0.07, y - r - 0.07, z - r * 1.5], [x + r + 0.07, y + r + 0.07, z + r * 2.1], (a, b, h) => { const dx = Math.abs(a - x), dy = Math.abs(b - y), d = Math.max(dx, dy), t = (h - z) / r; if (t < -1.15) return d < r + 0.06 ? IRON : 0; if (t < 1.05) return dx > r - 0.055 && dy > r - 0.055 ? (d < r + 0.02 ? IRONLIT : 0) : d < r ? (d < r * 0.55 ? EMBERCORE : EMBERGLASS) : 0; return t < 1.4 ? (d < r + 0.06 ? IRONLIT : 0) : t < 1.75 ? (d < r * 0.65 ? IRON : 0) : d < 0.05 ? IRON : 0; });
  for (let k = r * 2; k < rope; k += 0.05) c.dot(x * 16, y * 16, (z + k) * 16, "#4d4030"); return c.lamp(x, y, z, { power, colour, radius: r * 0.9 });
}
const GREYROCK = ["#4b4f59", "#626772", "#797e89", "#9196a0", "#a9adb5"];
/** A weathered boulder, a little chiselled, with an optional cap of `moss` colours. */
const boulder = (key, rx, ry, rz, { pal = GREYROCK, cap = null, seed = 1 } = {}) => model(`boulder-${key}`, (c) => {
  const solid = (x, y, z) => Math.hypot(x / rx, y / ry, z / rz) + (smoothNoise3(x * 1.3 + seed * 7, y * 1.3, z * 1.3, seed) - 0.5) * 0.75 < 1, q = (v) => (Math.floor(v * 8) + 0.5) / 8;
  c.part([-rx * 1.35, -ry * 1.35, 0], [rx * 1.35, ry * 1.35, rz * 1.35], (x, y, z) => { if (!solid(q(x), q(y), q(z))) return 0; const bare = solid(q(x), q(y), q(z) + 0.2); if (cap && !bare && smoothNoise(x * 2, y * 2, seed) > 0.3) return cap[lim(Math.floor(hash(Math.floor(x * 16), Math.floor(y * 16), Math.floor(z * 16), 3) * 3 + smoothNoise(x * 4, y * 4, 2) * 2), 0, cap.length - 1)]; const crack = Math.abs(smoothNoise3(x * 1.6, y * 1.6, z * 2.2, seed + 5) - 0.5) < 0.022; return crack ? pal[0] : pal[lim(Math.floor(0.8 + smoothNoise3(x * 3, y * 3, z * 5, seed + 9) * 2.6 + (bare ? 0 : 0.8) + hash(Math.floor(x * 16), Math.floor(y * 16), Math.floor(z * 16), 5) * 0.6), 0, 4)]; });
});
/** Lays soft banks of `cover` over the ground, never more than a third of a block deep. */
const drifts = (w, g, cover, { seed = 5, depth = 6, scale = 3.2, over = () => true } = {}) => { for (const { x, y, z } of g.cells()) { const k = Math.round((smoothNoise(x / scale, y / scale, seed) - 0.42) * depth * 2); if (k > 0 && !w.has(x, y, z) && w.has(x, y, z - 1) && over(x, y, w.get(x, y, z - 1))) w.set(x, y, z, layer(cover, Math.min(depth, k))); } };

/* ── Ground of any outline, wider across the picture than it is deep ───── */

/**
 * a: half its width as the picture shows it; b: half its depth. rise(x, y, up, solid) may answer another height for the top block, or null for sky.
 * Returns ground(x, y) like w.island() does.
 */
function land(w, { a = 12, b = 9.5, ragged = 0.42, hills = 0.8, depth = 6, top = "turf", under = "dirt", core = "rock", soil = 1, flat = [], rise = null, bite = null, seed = w.seed, lean = 0 } = {}) {
  const R = Math.ceil(Math.max(a, b) * 1.2) + 2, side = 2 * R + 3, at = (x, y) => (y + R + 1) * side + x + R + 1, near = [[1, 0], [-1, 0], [0, 1], [0, -1]], far = [[1, 1], [-1, 1], [1, -1], [-1, -1]];
  let ok = new Float32Array(side * side);
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    let s = 1 - Math.hypot((x - y) / Math.SQRT2 / a, (x + y - lean) / Math.SQRT2 / b) + (smoothNoise(x / 3.4 + 40, y / 3.4 + 40, seed) - 0.5) * ragged + (smoothNoise(x / 1.9 + 90, y / 1.9, seed + 3) - 0.5) * ragged * 0.2;
    if (bite) s = bite(x, y, s);
    ok[at(x, y)] = flat.some((f) => Math.hypot(x - f.x, y - f.y) <= f.r + 0.5) ? Math.max(s, 0.12) : s;
  }
  for (let pass = 0; pass < 3; pass++) {
    const next = ok.slice();
    for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
      const sides = near.filter(([p, q]) => ok[at(x + p, y + q)] > 0.02).length, corners = far.filter(([p, q]) => ok[at(x + p, y + q)] > 0.02).length, here = ok[at(x, y)];
      if (here > 0.02 && (sides <= 1 || (sides === 2 && corners <= 1))) next[at(x, y)] = 0; else if (here <= 0.02 && (sides >= 3 || (sides === 2 && corners >= 3))) next[at(x, y)] = 0.05;
    }
    ok = next;
  }
  const heights = new Map(), key = (x, y) => (x + 100) * 1000 + y + 100;
  for (let y = -R; y <= R; y++) for (let x = -R; x <= R; x++) {
    const s = ok[at(x, y)]; if (s <= 0.02) continue;
    let up = Math.round((smoothNoise(x / 4.6 + 10, y / 4.6 + 70, seed + 9) - 0.42) * hills * 2.4 * Math.min(1, s * 3));
    for (const f of flat) { const d = Math.hypot(x - f.x, y - f.y); if (d <= f.r) up = f.z ?? 0; else if (d < f.r + 1.5) up = Math.round((up + (f.z ?? 0)) / 2); }
    if (rise) up = rise(x, y, up, s); if (up === null) continue;
    const down = Math.max(2, Math.round((0.2 + 0.8 * Math.min(1, s * 1.5) ** 1.1) * depth * (0.62 + smoothNoise(x / 2.3, y / 2.3 + 20, seed + 17) * 0.7)));
    for (let z = -down; z <= up; z++) w.set(x, y, z, z === up ? top : up - z <= soil + (hash(x, y, 1, seed) < 0.35 ? 1 : 0) ? under : core);
    heights.set(key(x, y), up + 1);
  }
  const g = (x, y) => heights.get(key(Math.round(x), Math.round(y))) ?? null;
  g.cells = () => [...heights].map(([k, z]) => ({ x: Math.floor(k / 1000) - 100, y: (k % 1000) - 100, z }));
  g.move = (x, y, z) => heights.set(key(x, y), z);
  return g;
}

/* ── 1. Mining camp ────────────────────────────────────────────────────── */

const BLEACHED = ["#8a6a43", "#ad8856", "#c8a269", "#dcbb84", "#eed5a4"];
/** The headframe: four leaning legs, two long raking struts, the winding wheel on top and its rope. The deck stands at 7. */
const headframe = () => model("headframe", (c) => {
  const H = 7, W = 2.75, at = (z, sx, sy) => [sx * (1.75 - 0.7 * z / H), sy * (1.45 - 0.33 * z / H), z];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) c.bar(at(0, sx, sy), at(H, sx, sy), 0.2, wood(BLEACHED, sx + sy * 3 + 9, 0.2));
  for (const z of [2.4, 4.7]) for (const s of [-1, 1]) { c.bar(at(z, -1, s), at(z, 1, s), 0.13, wood(BLEACHED, z + s, 0.13)); c.bar(at(z, s, -1), at(z, s, 1), 0.13, wood(BLEACHED, z + s + 5, 0.13)); }
  for (const [lo, hi] of [[0.1, 2.4], [2.4, 4.7], [4.7, H]]) for (const s of [-1, 1]) { c.bar(at(lo, -1, s), at(hi, 1, s), 0.09, wood(OAK, lo + 2, 0.09)); c.bar(at(lo, 1, s), at(hi, -1, s), 0.09, wood(OAK, lo + 3, 0.09)); c.bar(at(lo, s, -1), at(hi, s, 1), 0.09, wood(OAK, lo + 4, 0.09)); c.bar(at(lo, s, 1), at(hi, s, -1), 0.09, wood(OAK, lo + 5, 0.09)); }
  c.part([-1.8, -1.55, H], [2.3, 1.55, H + 0.19], (x, y, z) => (mod(x, 0.375) < 0.05 ? PINE[0] : wood(BLEACHED, 5)(y, Math.floor(x / 0.375) * 0.2, z)));
  for (const s of [-1, 1]) { c.bar([0.9, s * 1.08, H], [5.4, s * 1.75, 0], 0.2, wood(BLEACHED, 20 + s, 0.2)); c.bar([-0.9, s * 0.62, H + 0.2], [0.6, s * 0.5, H + W], 0.14, wood(BLEACHED, 30 + s, 0.14)); c.bar([2, s * 0.62, H + 0.2], [0.6, s * 0.5, H + W], 0.14, wood(BLEACHED, 40 + s, 0.14)); c.bar([-1.75, s * 1.5, H + 0.95], [2.25, s * 1.5, H + 0.95], 0.045, wood(OAK, 44, 0.05)); for (const x of [-1.72, -0.4, 0.95, 2.22]) c.bar([x, s * 1.5, H], [x, s * 1.5, H + 1], 0.05, wood(OAK, x + 40, 0.05)); }
  for (const t of [0.35, 0.68]) c.bar([0.9 + 4.5 * t, -1.08 - 0.67 * t, H * (1 - t)], [0.9 + 4.5 * t, 1.08 + 0.67 * t, H * (1 - t)], 0.12, wood(BLEACHED, 50 + t * 9, 0.12));
  wheel(c, [0.6, 0, H + W], 2.42, { half: 0.24 });
  c.bar([2.45, 0, H + W + 1.15], [5.1, 0, 1.4], 0.045, "#1c1e24"); c.bar([-1.55, 0, H + W], [-0.95, 0, 1.2], 0.045, "#1c1e24");
  c.part([4.4, -1.15, 0.3], [6, 1.15, 1.8], (x, y, z) => { const r = Math.hypot(x - 5.2, z - 1.02); return Math.abs(y) > 0.92 ? (r < 0.74 ? (r > 0.62 || r < 0.14 ? IRONLIT : IRON) : 0) : r < 0.46 ? (mod(y, 0.125) < 0.0625 ? "#8a744f" : "#5f4e36") : 0; });
  for (const s of [-1, 1]) { c.bar([4.75, s * 1.28, 0], [5.2, s * 1.28, 1.1], 0.1, wood(BLEACHED, 60, 0.1)); c.bar([5.65, s * 1.28, 0], [5.2, s * 1.28, 1.1], 0.1, wood(BLEACHED, 61, 0.1)); }
  // The ore tub on its rope, just above the shaft
  c.part([-1.4, -0.45, 0.55], [-0.5, 0.45, 1.45], (x, y, z) => { const r = Math.hypot(x + 0.95, y), R = 0.32 + (z - 0.55) * 0.12; return r > R ? 0 : z > 1.25 && r < R - 0.08 ? { c: "#7fe0ff", gloss: 0.25, rough: 0.2, glow: 0.5, group: 0 } : mod(z, 0.35) < 0.07 ? IRONLIT : WET[2 + (Math.floor(Math.atan2(y, x + 0.95) * 3) & 1)]; });
});
/** A spoked wheel standing across y, its rim grooved for a rope. */
function wheel(c, [cx, cy, cz], R, { spokes = 8, half = 0.2 } = {}) {
  c.part([cx - R, cy - half - 0.25, cz - R], [cx + R, cy + half + 0.25, cz + R], (x, y, z) => {
    const dx = x - cx, dz = z - cz, r = Math.hypot(dx, dz), d = Math.abs(y - cy); if (r > R) return 0;
    if (r < 0.36) return d < half + 0.24 ? (r < 0.16 ? "#16181e" : r < 0.28 ? IRON : IRONLIT) : 0;
    if (r > R - 0.36) return d < half && !(r > R - 0.12 && d < half * 0.5) ? (r > R - 0.1 || r < R - 0.29 ? { c: "#ffc777", metal: true, rough: 0.45 } : { c: "#c67a3e", metal: true, rough: 0.5 }) : 0;
    const t = mod(Math.atan2(dz, dx) + 0.2, (Math.PI * 2) / spokes); return d < half * 0.55 && Math.min(t, (Math.PI * 2) / spokes - t) * r < 0.125 ? { c: "#eeb068", metal: true, rough: 0.45 } : 0;
  });
}
const CANVAS = ["#b39b74", "#c9b38c", "#d9c6a2", "#e6d6b6", "#efe3c8"];
/** A ridge tent, 4 long and 3 wide, open toward +x, glowing from the lamp inside. */
const tent = () => model("tent", (c) => {
  const L = 3.7, half = 1.65, H = 2.45;
  c.part([0, -half - 0.1, 0], [L, half + 0.1, H + 0.1], (x, y, z) => {
    const sag = 0.08 * Math.sin((x / L) * Math.PI), edge = (half * (H - z - sag)) / H, d = edge - Math.abs(y); if (z > H - sag) return 0;
    const seam = mod(x + 0.02, 0.92) < 0.06, glow = lim(1 - Math.hypot(x - 2, z - 0.9) / 2.6, 0, 1), patch = y > 0 && Math.abs(x - 1.1) < 0.24 && Math.abs(z - 1.1) < 0.24, c0 = patch ? "#b5533c" : CANVAS[lim(Math.floor(1 + smoothNoise(x * 2, z * 3 + (y > 0 ? 9 : 0), 5) * 3) - (seam ? 1 : 0), 0, 4)];
    if (d >= 0 && d < 0.1) return { c: c0, glow: Math.round(glow * 6) / 22, glowColour: "#ffb868" };
    if (x < 0.08 && d >= 0) return c0;
    if (x > L - 0.08 && d >= 0 && d < 0.55 - z * 0.12) return c0;
    return 0;
  });
  c.bar([-0.1, 0, H], [L + 0.25, 0, H], 0.06, wood(PINE, 4, 0.06)); c.bar([L - 0.02, 0, 0], [L - 0.02, 0, H + 0.12], 0.06, wood(PINE, 5, 0.06));
  for (const s of [-1, 1]) for (const x of [0.5, 3.2]) { c.bar([x, s * 1.35, 0.42], [x, s * 2.05, 0.02], 0.03, "#c9b38c"); c.bar([x, s * 2.05, 0], [x, s * 2.1, 0.2], 0.05, PINE[2]); }
  c.part([0.4, -1.2, 0], [2.4, -0.4, 0.3], (x, y, z) => (x < 0.8 ? "#e6dcc3" : z > 0.25 && mod(x, 0.5) < 0.2 ? "#c9553c" : "#a8322f"));
});
/** A tall cactus with arms. */
const saguaro = (key, tall, arms) => model(`cactus-${key}`, (c) => {
  const limb = (p, q, r) => { const d = q.map((v, i) => v - p[i]), n = d[0] ** 2 + d[1] ** 2 + d[2] ** 2; c.part(p.map((v, i) => Math.min(v, q[i]) - r), p.map((v, i) => Math.max(v, q[i]) + r), (x, y, z) => { if (z < 0) return 0; const t = lim(((x - p[0]) * d[0] + (y - p[1]) * d[1] + (z - p[2]) * d[2]) / n, 0, 1), a = x - p[0] - d[0] * t, b = y - p[1] - d[1] * t, e = z - p[2] - d[2] * t, m = Math.hypot(a, b, e); if (m > r) return 0; const rib = Math.abs(Math.sin(Math.atan2(b, a + e * 0.01) * 4)); return m > r - 0.09 && rib < 0.28 ? "#b4d07c" : ["#33683f", "#3f7a48", "#4d8c54"][Math.floor(hash(Math.floor(x * 16), Math.floor(y * 16), Math.floor(z * 16), 3) * 1.4 + rib * 1.5)]; }); };
  limb([0.5, 0.5, 0], [0.5, 0.5, tall], 0.42); for (const [dx, dy, z, up] of arms) { limb([0.5, 0.5, z], [0.5 + dx, 0.5 + dy, z], 0.27); limb([0.5 + dx, 0.5 + dy, z], [0.5 + dx, 0.5 + dy, z + up], 0.29); }
  c.part([0.3, 0.3, tall + 0.36], [0.7, 0.7, tall + 0.56], (x, y, z) => (Math.hypot(x - 0.5, y - 0.5) < 0.17 ? (z > tall + 0.47 ? "#ffd86a" : "#e2577a") : 0));
});
/** Timber sets in the tunnel mouth, one behind the other; the mouth is 3 wide (y 0 to 3) and 3 high and faces +x at x = 5. */
const tunnel = () => model("tunnel", (c) => {
  for (const [x, r] of [[4.86, 0.2], [2.7, 0.16], [0.9, 0.16]]) { for (const y of [0.2, 2.8]) c.bar([x, y, 0], [x, y, 2.75], r, wood(OAK, x + y, r)); c.bar([x, -0.15, 2.8], [x, 3.15, 2.8], r + 0.03, wood(OAK, x + 7, r)); for (const s of [-1, 1]) c.bar([x, 1.5 + s * 1.25, 2.05], [x, 1.5 + s * 0.62, 2.75], 0.09, wood(PINE, x + s, 0.09)); }
  c.bar([5.0, -0.7, 3.2], [5.0, 3.7, 3.2], 0.24, wood(OAK, 3, 0.24)); for (const y of [-0.45, 3.45]) c.bar([5.02, y, 0], [5.02, y, 3], 0.22, wood(OAK, y + 9, 0.22));
});
/** Where the line runs out over the edge: bearers, struts down to the rock and a stop with a lamp. */
const tipple = () => model("tipple", (c) => {
  for (const y of [0.2, 0.8]) { c.bar([-0.9, y, -0.12], [2.3, y, -0.12], 0.12, wood(OAK, y, 0.12)); c.bar([1.9, y, -0.2], [-0.1, y, -2.6], 0.1, wood(OAK, y + 3, 0.1)); c.bar([2.12, y, 0], [2.12, y, 0.75], 0.09, wood(OAK, y + 5, 0.09)); }
  for (const x of [0.2, 0.8, 1.4, 2]) c.bar([x, -0.15, -0.3], [x, 1.9, -0.3], 0.07, wood(PINE, x, 0.07)); c.bar([2.12, 0, 0.62], [2.12, 1, 0.62], 0.12, wood(PINE, 7, 0.12));
  c.part([0, 1.02, -0.24], [2.3, 1.95, -0.02], (x, y, z) => (mod(x, 0.33) < 0.05 ? PINE[0] : wood(OAK, 4)(y, Math.floor(x / 0.33) * 0.3, 0)));
});
/** Two decks of scaffolding against a rock face behind it (toward -y), with a ladder. */
const scaffold = () => model("scaffold", (c) => {
  for (const x of [0.12, 2.0, 3.88]) for (const y of [0.15, 1.25]) c.bar([x, y, 0], [x, y, y > 1 ? 5.3 : 4.6], 0.08, wood(OAK, x + y, 0.08));
  for (const z of [2.1, 4.2]) { c.part([-0.05, 0, z], [4.05, 1.4, z + 0.12], (x, y) => (mod(y, 0.35) < 0.05 ? PINE[0] : wood(OAK, 3)(x, Math.floor(y / 0.35) * 0.3, z))); c.bar([0.1, 1.3, z + 0.75], [3.9, 1.3, z + 0.75], 0.05, wood(PINE, z, 0.05)); }
  c.bar([0.12, 1.25, 0.1], [2, 1.25, 2.1], 0.05, wood(PINE, 1, 0.05)); c.bar([3.88, 1.25, 2.1], [2, 1.25, 4.2], 0.05, wood(PINE, 2, 0.05)); c.bar([2, 1.25, 2.1], [0.12, 1.25, 4.2], 0.05, wood(PINE, 5, 0.05));
  for (const x of [2.75, 3.25]) c.bar([x, 1.75, 0], [x, 1.42, 2.75], 0.05, wood(OAK, x, 0.05)); for (let z = 0.3; z < 2.6; z += 0.34) c.bar([2.75, 1.75 - 0.12 * z, z], [3.25, 1.75 - 0.12 * z, z], 0.035, OAK[3]);
});
/** A plank bridge with rope rails, from x = 0 to `long`. */
const ropebridge = (long) => model(`ropebridge-${long}`, (c) => {
  const dip = (x) => -0.28 * Math.sin((x / long) * Math.PI);
  c.part([-0.2, -0.55, -0.4], [long + 0.2, 0.55, 0.2], (x, y, z) => (Math.abs(z - 0.1 - dip(x)) < 0.07 && mod(x, 0.36) > 0.07 ? wood(OAK, 9)(y, Math.floor(x / 0.36), 0) : 0));
  for (const s of [-1, 1]) { for (let x = 0; x <= long; x += 0.03) { c.dot(x * 16, s * 0.52 * 16, (0.85 + dip(x) * 1.5) * 16, "#b8a070"); } for (let x = 0.1; x <= long; x += 0.36) for (let z = 0.15; z < 0.85; z += 0.06) c.dot(x * 16, s * 0.52 * 16, (z * (0.85 + dip(x) * 0.5) / 0.85 + dip(x)) * 16, "#8c784f"); for (const x of [-0.12, long + 0.12]) c.bar([x, s * 0.52, 0], [x, s * 0.52, 1.0], 0.07, wood(PINE, x + s, 0.07)); }
});
/** Three poles over the fire with a pot hung between them. */
const tripod = (c) => {
  for (const a of [0.4, 2.5, 4.6]) c.bar([0.5 + Math.cos(a) * 0.85, 0.5 + Math.sin(a) * 0.85, 0], [0.5 - Math.cos(a) * 0.1, 0.5 - Math.sin(a) * 0.1, 2.05], 0.05, wood(PINE, a, 0.05));
  c.bar([0.5, 0.5, 1.4], [0.5, 0.5, 1.95], 0.03, "#23262f"); c.part([0.1, 0.1, 1.02], [0.9, 0.9, 1.45], (x, y, z) => { const r = Math.hypot(x - 0.5, y - 0.5); return r < 0.3 - Math.max(0, 1.14 - z) * 0.9 ? (z > 1.38 && r < 0.25 ? "#c98a4a" : IRON) : 0; });
};
const BEDS = { red: ["#6f321d", "#8a4326", "#9d5030", "#b0603a", "#c6774c"], orange: ["#8f4f26", "#b06833", "#c27a3f", "#d48d4e", "#e4a566"], cream: ["#a98659", "#cba97c", "#dabb8f", "#e6cda5", "#f0debc"], brown: ["#3d241a", "#523224", "#633e2c", "#754b36", "#8a5d45"], rose: ["#7a3c30", "#9a5240", "#ad614c", "#bf735b", "#d18b70"] };
/** Layered desert rock: beds of uneven thickness with worn, broken seams that sit at the same heights in every block, so a cliff reads as one face. */
const bedded = (tone, v) => defineBlock(`frontier-bed-${tone}-${v}`, {
  side: (x, y) => {
    const c = BEDS[tone], calm = Math.sin((x / 15) * Math.PI), yy = y + Math.round((smoothNoise(x / 3.2, v * 5 + 1, 14) - 0.5) * 3.2 * calm), rows = [5, 7, 13, 16], r = Math.max(0, rows.findIndex((e) => yy < e)), top = r ? rows[r - 1] : 0;
    const seam = yy === rows[r] - 1 && smoothNoise(x / 2.5 + v * 7, r * 3, 15) > (r === 1 ? 0.62 : 0.3), split = r !== 1 && hash(v, r, 2, 3) < 0.4 && x === 2 + Math.floor(hash(v, r, 4, 3) * 11) + (hash(yy, v, 1, 3) < 0.4 ? 1 : 0);
    if (seam || split) return { p: tint(c[0], 1.02), h: -1.7 };
    const n = smoothNoise((x + v * 16) / 3.4, yy / 1.6, 6) * 0.55 + hash(x, y, v, 3) * 0.45, k = lim(Math.floor(0.7 + n * 2.7 + (yy <= top ? 1 : 0) + (r === 1 ? -0.6 : 0)), 0, 4); return { p: c[k], h: n * 1.3 - (r === 1 ? 0.9 : 0) };
  },
  top: (x, y) => { const c = BEDS[tone], n = smoothNoise((x + v * 9) / 4.5, y / 4.5, 8) * 0.62 + hash(x, y, v, 9) * 0.38, crack = Math.abs(smoothNoise(x / 6 + v * 3, y / 6, 12) - 0.5) < 0.028; return crack ? { p: tint(c[0], 1.1), h: -1.4 } : { p: c[lim(1 + Math.floor(n * 3.4), 1, 4)], h: n }; },
});
BEDS.loam = ["#3a281b", "#553b28", "#6a4b33", "#7f5c40", "#987353"]; BEDS.clay = ["#5a3526", "#7b4a34", "#925b41", "#a86e50", "#c08867"]; BEDS.slate = ["#333c46", "#4a5661", "#5d6a76", "#707e8b", "#8998a5"];
/** Farm country underfoot: loam, a seam of clay, then slate. */
const earth = (x, y, z) => { const k = z + (smoothNoise(x / 5 + 2, y / 5, 8) > 0.55 ? 1 : 0); return bedded(k >= -1 ? "loam" : k === -2 ? "clay" : k === -3 ? "loam" : "slate", Math.floor(hash(x, y, z, 4) * 4)); };
/** Red rock with a seam of something worth digging. */
const redOre = (key, tone, glow = 0) => defineBlock(`frontier-ore-${key}`, { all: (x, y) => { const spots = [[4, 4], [11, 3], [7, 9], [13, 11], [3, 13]], d = Math.min(...spots.map(([a, b]) => Math.abs(x - a) * 0.9 + Math.abs(y - b))); return d < 2.1 ? { p: { c: d < 1 ? mix(tone, "#ffffff", 0.35) : tone, gloss: 0.35, rough: 0.15, glow: glow * (d < 1 ? 1.4 : 1), glowColour: tone, group: 0 }, h: 1.4 } : { p: BEDS.red[Math.floor(hash(x >> 1, y, 1, 7) * 3) + 1], h: hash(x, y, 2, 7) - 0.5 }; } });
/** An ore tub on wheels, heaped up. It runs along x. */
const tub = (key, tones, glow = 0) => model(`tub-${key}`, (c) => {
  for (let x = 0; x < 16; x++) for (let y = 2; y < 14; y++) { if (x % 4 < 2) c.dot(x, y, 0, x % 4 ? "#5c4327" : "#6b5030"); if (y === 4 || y === 11) c.dot(x, y, 1, { c: "#a3abb8", metal: true, rough: 0.3 }); }
  for (const x of [0.24, 0.76]) for (const y of [0.17, 0.83]) c.part([x - 0.17, y - 0.07, 0.06], [x + 0.17, y + 0.07, 0.4], (a, b, z) => { const r = Math.hypot(a - x, z - 0.23); return r < 0.165 ? (r < 0.05 ? "#16181e" : r > 0.11 ? IRONLIT : IRON) : 0; });
  c.part([-0.06, 0.06, 0.26], [1.06, 0.94, 0.95], (x, y, z) => {
    const out = (z - 0.26) * 0.16, hx = 0.4 + out, hy = 0.3 + out * 0.8, dx = Math.abs(x - 0.5), dy = Math.abs(y - 0.5); if (dx > hx || dy > hy) return 0; const skin = dx > hx - 0.075 || dy > hy - 0.075 || z < 0.33;
    if (!skin) return z < 0.86 ? tones[0] : 0; if (z > 0.86) return { c: "#8d95a5", metal: true, rough: 0.38 }; const strap = Math.abs(dx - 0.24) < 0.045 || (dy > hy - 0.075 && dx > hx - 0.09); return strap ? { c: "#767e8f", metal: true, rough: 0.42 } : ["#5a4632", "#6b543b", "#7b6246"][(Math.floor(z * 5.4) + Math.floor(hash(Math.floor(x * 16), Math.floor(z * 16), Math.floor(y * 4), 2) * 1.4)) % 3];
  });
  for (let i = 0; i < 15; i++) { const px = 0.5 + (hash(i, 1, 1, 7) - 0.5) * 0.72, py = 0.5 + (hash(i, 2, 1, 7) - 0.5) * 0.46, h = 0.84 + (0.36 - Math.hypot(px - 0.5, (py - 0.5) * 1.4)) * 0.75, r = 0.09 + hash(i, 3, 1, 7) * 0.07; c.part([px - r, py - r, h - r], [px + r, py + r, h + r], (x, y, z) => (Math.abs(x - px) + Math.abs(y - py) + Math.abs(z - h) * 0.9 < r * 1.45 ? { c: tones[Math.min(tones.length - 1, Math.floor((z - h + r) / r * 1.1 + hash(i, 4, 1, 7) * 1.4))], gloss: 0.4, rough: 0.12, glow: glow * (z > h ? 1 : 0.6), glowColour: tones[1], group: 0 } : 0)); }
});
const TEALORE = ["#1f7f86", "#4fd6d2", "#b9fff4"], GOLDORE = ["#a8701e", "#eeb040", "#ffe39a"];

export const minecamp = {
  title: "Mining camp in red mesa rock",
  seed: 31,
  build(w) {
    const BANDS = ["brown", "red", "red", "orange", "red", "cream", "rose", "red", "orange", "rose", "red", "brown"], bed = (tone, x, y, z) => bedded(tone, Math.floor(hash(x, y, z, 4) * 4));
    const strata = (x, y, z) => bed(BANDS[mod(z + 12 + (smoothNoise(x / 9 + 3, y / 9 + 8, 5) > 0.5 ? 1 : 0), BANDS.length)], x, y, z);
    const g = land(w, { a: 14.1, b: 9.9, hills: 0.3, depth: 5, ragged: 0.36, top: (x, y, z) => bed(smoothNoise(x / 2.7, y / 2.7, 77) > 0.6 ? "orange" : "red", x, y, z), under: strata, core: strata, soil: 0, flat: [{ x: 3, y: -5, r: 4.4 }, { x: 0, y: -1, r: 3 }, { x: 5, y: -1, r: 3.4 }, { x: -1, y: 5, r: 3.4 }, { x: 8, y: -5, r: 1.5 }, { x: -5, y: 8, r: 2.4 }] });
    const rock = (x, y, z) => {
      const n = (smoothNoise(x / 2.1 + 5, y / 2.1, 41) - 0.5) * 0.42, main = ((Math.abs(x + 6.2) / 5.1) ** 4 + (Math.abs(y + 3.6) / 5.8) ** 4) ** 0.25 + n, shelf = Math.hypot((x + 7.9) / 3.1, (y - 3.2) / 2.9) + n, crag = Math.hypot((x + 8.2) / 2.7, (y + 4.2) / 3) + n * 0.8;
      return (z <= 7 && main < (z <= 1 ? 1.1 : z <= 3 ? 1 : z <= 6 ? 0.92 : 0.98)) || (z <= 4 && shelf < (z <= 1 ? 1.12 : z <= 3 ? 0.98 : 1.02)) || (z <= 11 && crag < (z <= 8 ? 1 : z === 9 ? 0.82 : z === 10 ? 0.78 : 1.0));
    };
    for (const { x, y, z } of g.cells()) for (let k = z; k <= 11; k++) if (rock(x, y, k)) w.set(x, y, k, rock(x, y, k + 1) ? strata : bed(k > 9 ? "brown" : "orange", x, y, k));
    let face = -8; while (rock(face + 1, -1, 2)) face++;
    // The tunnel, timbered, with lamps going in; ore glints in the rock round it
    w.box(face - 5, -2, 1, face, 0, 3, null); put(w, tunnel(), face - 4, -2, 1);
    w.lantern(face - 1, 0, 3, { hang: true }); w.lantern(face - 3, -2, 3, { hang: true }); w.light(face + 1.7, -0.5, 2.2, { power: 5 });
    const teal = redOre("teal", "#5fe0dc", 0.55), gold = redOre("gold", "#f0b444", 0.12);
    for (const { x, y } of g.cells()) for (let k = 1; k <= 7; k++) if (/^frontier-bed/.test(w.get(x, y, k) ?? "") && (!w.has(x + 1, y, k) || !w.has(x, y + 1, k))) { const vein = smoothNoise3(x / 1.7, y / 1.7, k / 1.3, 63); if (vein > 0.76) w.set(x, y, k, (x + y) % 2 ? teal : gold); }
    let end = face; while (g(end + 1, -1) !== null) end++;
    for (let x = face - 4; x <= end + 2; x++) { if (x > face && x <= end) w.set(x, -1, 0, "gravel"); w.set(x, -1, 1, "railX"); } put(w, tipple(), end + 1, -1, 1, { keep: true }); w.lantern(end + 2, 0, 1);
    for (const [x, key, tones, glow] of [[face + 4, "teal", TEALORE, 0.6], [end - 1, "gold", GOLDORE, 0.15], [end, "teal", TEALORE, 0.6]]) put(w, tub(key, tones, glow), x, -1, 1); // they stand over the rails
    // The headframe over its shaft
    w.box(1, -6, 0, 2, -5, 0, null); w.box(1, -6, -1, 2, -5, -1, null); w.light(2, -5, -0.4, { power: 2.5 }); put(w, headframe(), 3, -5, 1); w.lantern(3, -5, 7, { hang: true }); w.lantern(4, -4, 8);
    // Up on the mesa: the shack, and a plank bridge across to the winding deck
    w.box(-5, -7, 8, -3, -5, 9, "oakPlanks"); for (const [x, y] of [[-5, -5], [-3, -5], [-3, -7]]) w.box(x, y, 8, x, y, 9, "oakLog"); w.set(-4, -5, 9, "window"); w.set(-3, -6, 9, "window"); w.light(-1.6, -5.4, 9.4, { power: 3 }); w.light(-3.5, -3.6, 9.4, { power: 3 });
    w.box(-6, -8, 10, -2, -4, 10, (x, y) => slope("shingles", "n", 13 - (y + 8) * 2.4, 13 - (y + 8) * 2.4 + 2.4)); w.box(-5, -7, 10, -3, -5, 10, "shingles"); w.box(-6, -4, 10, -2, -4, 10, slab("shingles")); w.set(-5, -7, 11, "pipeZ"); w.set(-2, -7, 8, "barrel"); w.set(-2, -4, 8, "crate");
    put(w, ropebridge(2.4), -1, -4.5 + 0, 8);
    // The camp below
    put(w, scaffold(), -6, 3, 1); w.lantern(-4, 3, 4);
    put(w, tent(), -2, 7, 1); w.light(0.5, 7, 2, { power: 5 }); put(w, tent(), -8, 9, 1); w.light(-5.2, 9, 1.9, { power: 3.5 });
    w.set(4, 4, 1, "campfire"); put(w, hearth("camp", [[[-0.9, 2.3, 0.25], [1.3, 2.5, 0.25], 0.26], [[2.5, -0.5, 0.25], [2.2, 1.2, 0.25], 0.26]], tripod), 4, 4, 1, { keep: true });
    w.set(5, -2, 1, "crate"); w.set(1, 2, 1, "barrel"); w.set(0, 2, 1, "crate"); w.set(9, -6, 1, "crate"); w.set(9, -7, 1, "barrel");
    put(w, saguaro("a", 3.2, [[0.85, 0, 1.3, 1.1], [0, 0.85, 1.8, 0.9]]), 8, 4, g(8, 4) ?? 1); put(w, saguaro("b", 2.3, [[0, 0.8, 1.0, 0.8]]), -9, 4, 5); put(w, saguaro("c", 1.4, []), 7, 6, g(7, 6) ?? 1);
    w.lamppost(5, 1, 1, 2);
    for (const { x, y, z } of g.cells()) if (z <= 2 && !w.has(x, y, z) && /^frontier-bed-(red|orange)/.test(w.get(x, y, z - 1) ?? "") && hash(x, y, 9, 31) < 0.1) put(w, tuft(`dry${Math.floor(hash(x, y, 8, 31) * 3)}`, { seed: Math.floor(hash(x, y, 8, 31) * 3) + 21, blades: 24, tall: 0.8, spread: 0.5, pal: ["#6b5528", "#94793a", "#c0a255", "#e6cf86"] }), x, y, z);
  },
};

/* ── 2. Watermill ──────────────────────────────────────────────────────── */

/** The great wheel: two rims, paddles between them, spokes and an iron-bound hub. It stands across y and turns about (0, 0, 0). */
const millwheel = () => model("millwheel", (c) => {
  const R = 3.6, half = 0.78, buckets = 20;
  c.part([-R - 0.3, -half - 0.1, -R - 0.3], [R + 0.3, half + 0.1, R + 0.3], (x, y, z) => {
    const r = Math.hypot(x, z), a = Math.atan2(z, x), d = Math.abs(y); if (r > R + 0.27) return 0;
    const grit = hash(Math.floor(x * 16), Math.floor(y * 16), Math.floor(z * 16), 4), grain = (p, lift = 0) => WET[lim(1 + lift + Math.floor(smoothNoise(p * 5, y * 14 + r * 6, 6) * 2.2 + grit * 1.1), 0, 4)];
    const step = (Math.PI * 2) / buckets, t = mod(a, step) - step / 2;
    if (r > R - 0.72 && r <= R + 0.27 && Math.abs(t * r + (r - R) * 0.35) < 0.07 && d < half) return r > R + 0.2 ? OAK[3] : grain(a * 3, 1);
    if (d > half - 0.2 && d < half + 0.02 && r > R - 0.55 && r < R) return r > R - 0.09 || r < R - 0.46 ? OAK[2] : Math.abs(mod(a, step * 2) - step) * r < 0.05 ? WET[0] : Math.abs(mod(a + step * 0.25, step * 2) - step) * r < 0.05 && Math.abs(r - R + 0.27) < 0.05 ? IRONLIT : grain(a * 6, 1);
    if (r > R - 0.72 && r < R - 0.62 && d < half) return WET[1];
    const s = (Math.PI * 2) / 8, q = mod(a + 0.2, s) - s / 2; if (d > half - 0.22 && d < half - 0.03 && r > 0.4 && r < R - 0.5 && Math.abs(q) * r < 0.14) return Math.abs(q) * r > 0.09 ? OAK[3] : grain(a, 1);
    if (d > half - 0.2 && d < half - 0.05 && Math.abs(r - 1.75) < 0.1) return OAK[1];
    if (r < 0.58) return d < half + 0.09 ? (r > 0.44 ? IRONLIT : r < 0.3 ? IRON : OAK[1]) : 0;
    return 0;
  });
  c.part([-0.3, -2.6, -0.3], [0.3, 1.2, 0.3], (x, y, z) => (Math.hypot(x, z) < 0.24 ? (mod(y, 0.5) < 0.1 ? IRON : WET[3]) : 0));
});
const GILT = { c: "#cf9f48", metal: true, rough: 0.42 };
const WILLOW = ["#48682a", "#638638", "#80a048", "#9fbd5d", "#c4da7e"];
/** A weeping tree: a leaning, forking trunk and a crown of long hanging switches that end at uneven heights. */
const weeper = (key, { tall = 4.6, spread = 3.1, drop = 4.2, strands = 150, pal = WILLOW, bark = ["#33271c", "#46372a", "#5a4838", "#6f5b48"], seed = 1, leaf = 1, lantern = null } = {}) => model(`weeper-${key}`, (c) => {
  if (lantern) hung(c, ...lantern, { rope: tall - lantern[2] + 0.4, power: 9 });
  const rnd = (i, k) => hash(i, k, 5, seed), limb = (p, q, r0, r1) => { const n = Math.ceil(Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) * 18); for (let i = 0; i <= n; i++) { const t = i / n, r = (r0 + (r1 - r0) * t) * 16, x = (p[0] + (q[0] - p[0]) * t) * 16, y = (p[1] + (q[1] - p[1]) * t) * 16, z = (p[2] + (q[2] - p[2]) * t) * 16; for (let a = -Math.ceil(r); a <= r; a++) for (let b = -Math.ceil(r); b <= r; b++) if (Math.hypot(a, b) <= r) c.dot(x + a, y + b, z, bark[lim(Math.floor(smoothNoise((a + b * 1.7) * 0.7, z * 0.13, seed) * 3 + hash(Math.floor(x + a), Math.floor(y + b), Math.floor(z), 4) * 1.4), 0, 3)]); } };
  limb([0.5, 0.5, 0], [0.62, 0.42, tall * 0.55], 0.46, 0.3); for (let i = 0; i < 5; i++) { const a = i * 1.26 + 0.4; limb([0.6, 0.43, tall * 0.5], [0.5 + Math.cos(a) * spread * 0.5, 0.5 + Math.sin(a) * spread * 0.5, tall * 0.98], 0.2, 0.09); }
  for (let i = 0; i < 7; i++) { const a = i * 0.9; limb([0.5 + Math.cos(a) * 0.3, 0.5 + Math.sin(a) * 0.3, 0.35], [0.5 + Math.cos(a) * 0.85, 0.5 + Math.sin(a) * 0.85, 0], 0.16, 0.08); }
  for (let i = 0; i < strands; i++) {
    const a = i * 2.39996 + rnd(i, 1) * 0.5, f = Math.sqrt((i + 0.6) / strands), r = spread * f * (0.88 + rnd(i, 2) * 0.24), crown = tall + 1.5 * (1 - f * f) + (rnd(i, 3) - 0.5) * 0.35, len = drop * (0.24 + 0.76 * f) * (0.62 + rnd(i, 4) * 0.5), bx = 0.5 + Math.cos(a) * r, by = 0.5 + Math.sin(a) * r, sx = Math.cos(a) * 0.32, sy = Math.sin(a) * 0.32, n = Math.floor(len * 16);
    for (let k = -Math.floor(f * 7); k < n; k++) {
      const t = Math.max(0, k) / n, up = k < 0 ? -k : 0, x = (bx + sx * soft(t * 2) - Math.cos(a) * up * 0.05 + Math.sin(k * 0.2 + i) * 0.03) * 16, y = (by + sy * soft(t * 2) - Math.sin(a) * up * 0.05) * 16, z = (crown * 16 - k * (k < 0 ? 0.4 : 1)), tone = lim(Math.floor(3.4 - t * 2.1 + rnd(i, 6) * 1.3 - 0.5 + (hash(i, k, 1, seed) - 0.5) * 1.6), 0, 4), w = k < n * 0.3 ? 2 : k < n * 0.75 ? 1.5 : 1;
      c.dot(x, y, z, pal[tone]); if (hash(i, k, 2, seed) < 0.75 * leaf) c.dot(x + (k % 2 ? w : -w), y + (k % 3 === 0 ? 1 : 0), z, pal[Math.min(4, tone + 1)]); if (hash(i, k, 3, seed) < 0.6 * leaf) c.dot(x + (k % 3 === 1 ? 1 : 0), y + (k % 2 ? -w : w), z, pal[Math.max(0, tone - (k % 4 === 0 ? 1 : 0))]);
    }
  }
});
/** Water that mirrors: quick water with its ripples drawn out along x, or the still water of the pool. */
const race = (v) => defineBlock(`frontier-race-${v}`, { side: () => "#2f6f8c", top: (x, y) => ({ p: { c: "#b6dde6", metal: true, rough: 0, glow: 0.06, glowColour: "#4fa6d8", group: 0 }, h: smoothNoise(x / 6 + v * 5, y / 2.1, 71) * 1.6 }) });
const stillwater = (v) => defineBlock(`frontier-still-${v}`, { side: () => "#2f6f8c", top: (x, y) => ({ p: { c: "#a4dbf0", metal: true, rough: 0, glow: 0.06, glowColour: "#4fa6d8", group: 0 }, h: smoothNoise(x / 7 + v * 5, y / 5, 72) * 0.28 }) });
const FOAM = ["#8fc0d8", "#b9dcea", "#dcf0f7", "#ffffff"];
/** The race going over the rim: `wide` blocks across y, bending out from its lip and coming apart in strands as it drops. */
const cascade = (wide, tall = 7) => model(`cascade-${wide}-${tall}`, (c) => {
  const TONE = ["#3b82a6", "#5fa6c6", "#93c9de", "#cfeaf5", "#ffffff"];
  for (let j = 0; j < wide * 16; j++) for (let k = 0; k < tall * 16; k++) {
    const y = j / 16, h = k / 16, strand = smoothNoise(y * 3.4, h * 0.22, 91), fine = smoothNoise(y * 9, h * 0.42, 92), thin = h / tall, edge = Math.min(y, wide - y); if (strand * 0.7 + fine * 0.3 < thin ** 1.7 * 0.78 + (edge < 0.22 ? 0.1 + thin * 0.35 : 0)) continue;
    const x = 0.7 * Math.sqrt(h * 0.55) + (strand - 0.5) * 0.3, deep = Math.max(1, Math.round((0.36 - thin * 0.24) * 16)), tone = lim(Math.floor(fine * 3.6 + strand * 1.4 + thin * 1.2 - 1.15 + (h < 0.25 ? 1 : 0) + (hash(j, k >> 2, 1, 93) - 0.5) * 0.7), 0, 4);
    for (let i = 0; i < deep; i++) c.dot(x * 16 - i, j, (tall - h) * 16 - 3, { c: TONE[tone], gloss: 0.2, rough: 0.15 });
    if (h < 0.7) for (let i = 0; i < x * 16 - deep; i++) c.dot(i, j, (tall - h) * 16 - 3, TONE[0]);
  }
  for (let i = 0; i < 150; i++) { const x = 0.6 + hash(i, 1, 1, 9) * 1.4, y = -0.2 + hash(i, 2, 1, 9) * (wide + 0.4), z = hash(i, 3, 1, 9) ** 2 * 3; c.dot(x * 16, y * 16, z * 16, FOAM[1 + Math.floor(hash(i, 4, 1, 9) * 3)]); }
});
/** The whole stream, sunk a little below its banks: pebbles along the edges, foam where it works, lily pads where it rests. */
const river = (cells, ground, froth, pads) => model("river", (c) => {
  const id = (x, y) => (x + 50) * 200 + y + 50, water = new Set(cells.map(([x, y]) => id(x, y))), H = 13;
  for (const [cx, cy] of cells) for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
    const x = cx + (i + 0.5) / 16, y = cy + (j + 0.5) / 16; let d = 9; for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) if (!water.has(id(cx + p, cy + q)) && ground(cx + p, cy + q) !== null) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(x - cx - p - 0.5) - 0.5), Math.max(0, Math.abs(y - cy - q - 0.5) - 0.5)));
    for (let k = 0; k < H; k++) c.dot(cx * 16 + i, cy * 16 + j, k, true);
    const px = x * 3.1 + smoothNoise(x * 2, y * 2, 81), py = y * 3.1, u = px - Math.floor(px) - 0.5, v = py - Math.floor(py) - 0.5, size = hash(Math.floor(px), Math.floor(py), 1, 82), stone = d < 0.4 && size > 0.35 && Math.hypot(u, v) < 0.28 + size * 0.2; if (stone) { const h = Math.round((1 - Math.hypot(u, v) * 1.7) * (1.5 + size * 4)); for (let k = 0; k < h; k++) c.dot(cx * 16 + i, cy * 16 + j, H + k, GREYROCK[lim(Math.floor(size * 3 + (k === h - 1 ? 1 : 0)), 0, 4)]); continue; }
    const n = smoothNoise(x * 1.25, y * 6.2, 83) * 0.65 + smoothNoise(x * 4, y * 8, 84) * 0.35, t = froth(x, y); if (n < t) c.dot(cx * 16 + i, cy * 16 + j, H, FOAM[lim(Math.floor((t - n) * 13 + hash(i, j, cx, 85) * 1.3), 0, 3)]);
  }
  pads.forEach(([x, y, r, flower], n) => { c.part([x - r, y - r, H / 16], [x + r, y + r, H / 16 + 0.06], (p, q) => { const m = Math.hypot(p - x, q - y), a = mod(Math.atan2(q - y, p - x) + n * 1.7, 6.283); return m < r && a > 0.55 ? (m > r - 0.07 ? "#7fb35a" : ["#3f7a45", "#4a8a4e"][Math.floor(a * 3) & 1]) : 0; }); if (flower) c.part([x - 0.16, y - 0.16, H / 16 + 0.06], [x + 0.16, y + 0.16, H / 16 + 0.3], (p, q, z) => { const m = Math.hypot(p - x, q - y), h = z - H / 16; return m < 0.07 && h < 0.24 ? "#ffd86a" : m < 0.05 + h * 0.55 ? (m > h * 0.35 ? "#ffd3e4" : "#ff9cc0") : 0; }); });
}, { like: (x, y) => (x > 4 ? stillwater(Math.floor(hash(x, y, 1, 5) * 4)) : race(Math.floor(hash(x, y, 1, 5) * 4))) });
/** A handful of fireflies. */
const fireflies = (n) => model(`fireflies-${n}`, (c) => { for (let i = 0; i < 3; i++) c.dot(1 + hash(n, i, 1, 9) * 14, 1 + hash(n, i, 2, 9) * 14, 1 + hash(n, i, 3, 9) * 14, { c: "#c8d870", glow: 7, glowColour: "#dcff7a", lamp: true }); });
/** Three straw hives on a bench. */
const hives = () => model("hives", (c) => { c.part([-0.1, 0.1, 0.42], [1.05, 3.0, 0.54], (x, y, z) => wood(OAK, 6)(y, Math.floor(x * 3) * 0.3, z)); for (const y of [0.35, 2.75]) for (const x of [0.1, 0.85]) c.bar([x, y, 0], [x, y, 0.44], 0.07, wood(OAK, y, 0.07)); [0.58, 1.55, 2.52].forEach((m, i) => c.part([0, m - 0.44, 0.54], [0.95, m + 0.44, 1.4], (x, y, z) => { const h = z - 0.54, r = Math.hypot(x - 0.48, y - m), R = 0.42 * Math.sqrt(lim(1 - (h / (0.74 + i % 2 * 0.1)) ** 2.4, 0, 1)) + 0.02 * Math.sin(h * 50); return r > R ? 0 : x > 0.7 && Math.abs(y - m) < 0.09 && h > 0.08 && h < 0.24 ? "#2a1a10" : mod(h, 0.125) < 0.04 ? THATCH[1] : THATCH[3 + (hash(Math.floor(y * 16), Math.floor(h * 8), i, 3) < 0.4 ? 1 : 0)]; })); });
/** An iron vane over the gable: a post, an arrow, a little sun. */
const vane = () => model("vane", (c) => { c.part([0, 0, -1], [1, 1, -0.5], () => true); c.bar([0.5, 0.5, -0.5], [0.5, 0.5, 1.9], 0.05, IRON); c.bar([0.5, -0.45, 1.25], [0.5, 1.45, 1.25], 0.045, GILT); c.part([0.42, 1.2, 1.0], [0.58, 1.75, 1.5], (x, y, z) => (Math.abs(z - 1.25) < (1.72 - y) * 0.5 ? GILT : 0)); c.part([0.42, -0.6, 1.0], [0.58, -0.2, 1.5], (x, y, z) => (Math.abs(z - 1.25) < 0.2 && Math.abs(z - 1.25) > (y + 0.25) * 0.8 ? GILT : 0)); c.part([0.4, 0.2, 1.65], [0.6, 0.8, 2.25], (x, y, z) => { const r = Math.hypot(y - 0.5, z - 1.95), a = Math.atan2(z - 1.95, y - 0.5); return r < 0.15 || (r < 0.28 && Math.cos(a * 8) > 0.2) ? GILT : 0; }); }, { like: "tealTiles" });
/** A humpbacked stone bridge along y, from 0 to 6 and 2 wide; the water under it is 3 wide, from 1.5 to 4.5. */
const humpback = () => model("humpback", (c) => {
  const mid = 3, top = (y) => 0.12 + 1.12 * Math.max(0, Math.cos(lim((y - mid) / 2.9, -1, 1) * Math.PI / 2)) ** 1.15, arch = (y) => { const q = Math.abs(y - mid) / 1.48; return q < 1 ? 0.92 * Math.sqrt(1 - q * q) - 0.05 : -1; };
  c.part([0, 0, 0], [2, 6, 2.1], (x, y, z) => {
    const t = top(y), side = Math.min(x, 2 - x), wallTop = t + 0.4, face = side < 0.24, a = arch(y); if (z < a) return 0; if (z > (face ? wallTop : t)) return 0;
    if (face && z > wallTop - 0.12) return DRYSTONE[4]; const ring = Math.hypot(y - mid, (z + 0.05) * 1.6) ; if (face && ring > 1.46 && ring < 1.8 && z < t - 0.05) return mod(Math.atan2(z * 1.6, y - mid), 0.24) < 0.035 ? DRYSTONE[0] : DRYSTONE[3 + (Math.floor(Math.atan2(z * 1.6, y - mid) / 0.24) & 1)];
    if (!face && z > t - 0.1) return hash(Math.floor(x * 8), Math.floor(y * 8), 1, 4) < 0.2 ? DRYSTONE[1] : DRYSTONE[2 + (hash(Math.floor(x * 5), Math.floor(y * 5), 2, 4) < 0.5 ? 1 : 0)];
    return drystone(y + (x > 1 ? 7 : 0), z);
  });
});
/** Plaster between timbers: `kind` is "/", "\\", "x" or "|". */
const framed = (kind) => defineBlock(`frontier-framed-${{ "/": "up", "\\": "down", x: "cross", "|": "plain" }[kind]}`, { side: (x, y) => { const beam = y < 2 || y > 13 || x < 1 || x > 14, d1 = Math.abs(x + y - 15), d2 = Math.abs(x - y), on = beam || ((kind === "/" || kind === "x") && d1 < 2) || ((kind === "\\" || kind === "x") && d2 < 2); return on ? { p: PINE[1 + Math.floor(hash(x >> (beam && y < 2 ? 2 : 0), y, 1, 3) * 2.4)], h: 1.4 } : { p: ["#c9bba4", "#d6c9b3", "#e2d7c3"][Math.floor(smoothNoise(x / 3, y / 3, 5) * 1.8 + hash(x, y, 2, 3) * 1.2)], h: 0 }; }, top: () => PINE[2] });
/** Shutters and a flower box for a window behind it. `side` is the way the wall faces: "e" or "s". */
const sill = (side) => model(`sill-${side}`, (c) => { const put1 = (a, d, z, v) => (side === "e" ? c.dot(d, a, z, v) : c.dot(a, d, z, v)); for (let z = 1; z < 16; z++) for (const s of [0, 1]) for (let a = 0; a < 3; a++) put1(s ? 18 - a : a - 3, 0, z, z % 5 === 0 ? "#1d5a60" : ["#276f74", "#348587"][a & 1]); for (let a = 0; a < 16; a++) for (let d = 0; d < 5; d++) for (let z = -3; z < 1; z++) if (d === 0 || d === 4 || a === 0 || a === 15 || z < 0) put1(a, d, z, OAK[1 + ((a >> 2) & 1)]); for (let i = 0; i < 26; i++) { const a = 1 + Math.floor(hash(i, 1, 1, 6) * 14), d = 1 + Math.floor(hash(i, 2, 1, 6) * 4), h = 1 + Math.floor(hash(i, 3, 1, 6) * 3); for (let z = 0; z < h; z++) put1(a, d, z, "#4d8038"); put1(a, d, h, ["#e2574a", "#f3b6c8", "#ffd45a"][i % 3]); } });
const sack = (c, x0, y0, z0, k = 1, seed = 1) => c.part([x0 - 0.4 * k, y0 - 0.4 * k, z0], [x0 + 0.4 * k, y0 + 0.4 * k, z0 + 0.95 * k], (x, y, z) => { const h = (z - z0) / k, r = Math.hypot(x - x0, y - y0) / k, R = h < 0.1 ? 0.28 + h : h < 0.62 ? 0.36 - (h - 0.3) ** 2 * 0.35 : h < 0.72 ? 0.12 : 0.12 + (h - 0.72) * 0.6; return r < R ? (h > 0.6 && h < 0.72 ? "#7d5b34" : CANVAS[lim(Math.floor(hash(Math.floor(x * 16), Math.floor(y * 16), Math.floor(z * 16), seed) * 2 + 0.6 + h * 2), 0, 4)]) : 0; });
/** A beam out of the gable with a sack on its rope. */
const hoist = () => model("hoist", (c) => { c.bar([-0.5, 0.5, 0.5], [1.7, 0.5, 0.5], 0.13, wood(PINE, 3, 0.13)); c.bar([-0.05, 0.5, -0.35], [0.8, 0.5, 0.42], 0.08, wood(PINE, 4, 0.08)); c.part([1.2, 0.36, 0.02], [1.6, 0.64, 0.42], (x, y, z) => (Math.hypot(x - 1.4, z - 0.22) < 0.17 ? IRONLIT : 0)); c.bar([1.4, 0.5, -1.9], [1.4, 0.5, 0.2], 0.035, "#b8a070"); sack(c, 1.4, 0.5, -2.75, 1, 3); });
/** A two-wheeled hand cart of flour sacks, standing along y. */
const handcart = () => model("handcart", (c) => {
  for (const x of [0.05, 1.15]) c.part([x - 0.07, 0.35, 0], [x + 0.07, 1.65, 1.3], (a, y, z) => { const r = Math.hypot(y - 1, z - 0.62), t = mod(Math.atan2(z - 0.62, y - 1), Math.PI / 4); return r > 0.62 ? 0 : r > 0.5 || r < 0.12 ? (r > 0.57 ? IRON : OAK[2]) : Math.min(t, Math.PI / 4 - t) * r < 0.05 ? OAK[3] : 0; });
  c.part([0.12, 0.1, 0.62], [1.08, 2.0, 1.02], (x, y, z) => (z < 0.72 || x < 0.2 || x > 1 || y < 0.18 ? wood(OAK, 4)(y, Math.floor(z * 8) * 0.2, x) : 0)); for (const x of [0.2, 1]) c.bar([x, 1.9, 0.68], [x, 3.1, 0.42], 0.05, wood(PINE, x, 0.05)); c.bar([0.2, 3.05, 0.44], [1, 3.05, 0.44], 0.05, wood(PINE, 7, 0.05));
  sack(c, 0.42, 0.62, 0.72, 0.92, 4); sack(c, 0.8, 1.2, 0.72, 0.9, 5); sack(c, 0.44, 1.56, 0.72, 0.8, 6); sack(c, 0.62, 0.95, 1.3, 0.8, 7);
});
const millstone = () => model("millstone", (c) => c.part([0, 0, 0], [0.55, 1.5, 1.45], (x, y, z) => { const lean = (1.4 - z) * 0.2, r = Math.hypot(y - 0.75, z - 0.7); return x > lean && x < lean + 0.22 && r < 0.7 && r > 0.14 ? (mod(Math.atan2(z - 0.7, y - 0.75) * 6, 1) < 0.16 && r > 0.2 ? DRYSTONE[1] : DRYSTONE[3 + (hash(Math.floor(y * 16), Math.floor(z * 16), 1, 3) < 0.4 ? 1 : 0)]) : 0; }));

export const watermill = {
  title: "Watermill on a mill race",
  seed: 8,
  build(w) {
    const LIP = 9, pool = (x, y) => ((x - 6.7) / 3.3) ** 2 + ((y - 4.7) / 3.2) ** 2 + (smoothNoise(x / 1.7, y / 1.7, 88) - 0.5) * 0.35 < 1, wet = (x, y) => (x <= 5 && x >= -9 && Math.abs(y - 4) <= 1.5) || (x > 4 && x <= LIP && pool(x, y)) || (x >= LIP - 1 && x <= LIP && y >= 3 && y <= 6);
    const g = land(w, { a: 14.6, b: 10.1, hills: 0.5, depth: 5, ragged: 0.36, under: earth, core: earth, soil: 0, flat: [{ x: -3, y: -2, r: 5.5 }, { x: 3, y: 2, r: 5 }, { x: -6, y: 4, r: 4 }, { x: 0, y: 7, r: 2.5 }, { x: 6, y: 4, r: 4.4 }], bite: (x, y, s) => (x > LIP && y > 1.5 && y < 8 ? -1 : wet(x, y) ? Math.max(s, 0.1) : s) });
    const stream = [], rows = []; for (const { x, y } of g.cells()) if (wet(x, y)) { for (let z = 0; z < g(x, y); z++) w.set(x, y, z, null); stream.push([x, y]); if (x === LIP) rows.push(y); }
    const froth = (x, y) => (x < 3.5 ? (x < -3.6 ? 0.2 : 0.5 - Math.max(0, x + 1) * 0.055) : 0.1 + Math.max(0, x - 7.4) * 0.17) - Math.max(0, Math.abs(y - (x < 4 ? 4.5 : 4.9)) - 1.4) * 0.1;
    put(w, river(stream, g, froth, [[5.5, 6.4, 0.34, true], [6.3, 7.0, 0.28, false], [6.2, 6.3, 0.24, false], [7.0, 2.6, 0.3, true], [6.3, 2.5, 0.22, false], [7.3, 3.3, 0.24, false], [8.1, 6.8, 0.26, false]]));
    const y0 = Math.min(...rows); put(w, cascade(rows.length, 5), LIP + 1, y0, -4);
    const MOSS = ["#46663a", "#567a45", "#6b9152", "#86aa66"]; put(w, boulder("lipA", 0.95, 0.9, 1.0, { seed: 12, cap: MOSS }), LIP, y0 - 1, 1, { keep: true }); put(w, boulder("lipB", 0.8, 0.8, 0.7, { seed: 15, cap: MOSS }), LIP - 1, y0 + rows.length + 1, 1, { keep: true });
    // The mill: stone below, a timbered floor leaning out over the yard, a teal roof
    const stone = (x, y, z) => (z === 1 || hash(x, y, z, 6) < 0.2 ? "warmHewnMossy" : "warmHewn");
    w.box(-6, -5, 1, 0, 2, 3, stone); w.box(-6, -5, 4, 1, 1, 6, "clayWhite"); w.box(-6, 2, 1, 0, 2, 1, "warmHewnPlate"); w.box(-6, 2, 2, 0, 2, 3, null);
    for (let y = -5; y <= 1; y++) { w.set(1, y, 4, framed(["\\", "|", "x", "|", "x", "|", "/"][y + 5])); w.set(1, y, 6, framed("|")); w.set(1, y, 5, framed("|")); } for (let x = -6; x <= 1; x++) { w.set(x, 1, 4, framed(x % 2 ? "x" : "|")); w.set(x, 1, 5, framed("|")); w.set(x, 1, 6, framed(x % 2 ? "|" : "x")); }
    for (const [x, y] of [[1, -5], [1, 1], [-6, 1]]) w.box(x, y, 4, x, y, 6, "pineLog"); for (const y of [-5, -3, -1, 1]) w.set(1, y, 3, stairs("oakPlanks", "w", { top: true }));
    w.gableRoof(-6, -5, 1, 1, 7, { material: "tealTiles", ridge: "x", gable: "clayWhite" }); for (let y = -4; y <= 0; y++) for (let z = 7; z <= 9; z++) if (/clayWhite/.test(w.get(1, y, z) ?? "")) w.set(1, y, z, framed(z === 7 ? (y === -2 ? "|" : y < -2 ? "/" : "\\") : "|"));
    for (const y of [-4, 0]) { w.set(1, y, 5, "window"); put(w, sill("e"), 2, y, 5); } w.set(1, -2, 7, "window"); w.set(1, -2, 5, "window"); put(w, hoist(), 2, -2, 8); w.set(0, -4, 2, "window"); w.set(0, 1, 2, "window");
    for (const x of [-5, 0]) w.set(x, 1, 5, "window"); w.light(3.6, -1.5, 5.6, { power: 6 }); w.light(2.2, 0.6, 2.4, { power: 4 }); w.light(-0.5, 3.4, 5.6, { power: 3 });
    w.set(0, -2, 1, "door:e"); w.set(0, -2, 2, "door:e"); w.set(1, -2, 1, stairs("warmHewn", "w")); w.lantern(1, -1, 2, { hang: true }); w.set(1, -4, 1, "barrel"); w.set(1, 0, 1, "crate");
    w.box(-4, -3, 7, -4, -3, 10, "brick"); w.set(-4, -3, 11, slab("darkHewn")); put(w, vane(), 1, -2, 11);
    w.set(-3, 1, 8, "window"); w.set(-4, 1, 8, stairs("tealTiles", "e")); w.set(-2, 1, 8, stairs("tealTiles", "w")); for (const y of [0, 1]) w.set(-3, y, 9, slab("tealTiles")); w.light(-2.5, 2.8, 8.6, { power: 2.5 });
    put(w, millwheel(), -3, 4, 3, { keep: false }); w.light(-3, 6.2, 4.6, { power: 3 });
    for (const [x, y] of [[-6, 2], [0, 2]]) w.set(x, y, 2, "cobble"); w.lantern(0, 2, 3);
    // The bridge, the lamps, the willows
    put(w, humpback(), 3, 1, 1); w.path(g, [[1, -1], [3, -1], [3, 0], [4, 0]], "path"); w.path(g, [[3, 7], [4, 7], [4, 11]], "path"); w.lamppost(2, 7, 1, 1); w.lamppost(5, 0, 1, 1); w.lamppost(-5, 6, 1, 1);
    put(w, weeper("right", { seed: 4, lantern: [1.6, 1.3, 2.4] }), 7, -7, g(7, -7) ?? 1); put(w, weeper("left", { tall: 5.2, spread: 3.2, drop: 4.6, seed: 9 }), -10, 1, g(-10, 1) ?? 1);
    for (const { x, y } of g.cells()) if (wet(x, y) && x < 0 && g(x - 1, y) === null) { w.set(x, y, 0, "mossCobble"); w.set(x, y, 1, hash(x, y, 1, 3) < 0.5 ? slab("mossCobble") : "mossCobble"); }
    for (let y = 6; y <= 10; y++) if (g(-6, y) !== null) w.set(-6, y, g(-6, y), fence("pinePlanks"));
    put(w, handcart(), 3, -5, 1); put(w, hives(), 8, -3, g(8, -3) ?? 1, { keep: true }); put(w, millstone(), 1, -6.0 + 0, 1, { keep: true });
    for (let x = -10; x <= -7; x++) for (let y = 7; y <= 9; y++) if (g(x, y) !== null) { w.set(x, y, g(x, y) - 1, "farmland"); w.set(x, y, g(x, y), "wheat"); }
    for (const { x, y, z } of g.cells()) if (x < LIP && !wet(x, y) && !w.has(x, y, z) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => wet(x + a, y + b) && g(x + a, y + b) !== null) && hash(x, y, 3, 8) < 0.36) { w.set(x, y, z, "reeds"); if (hash(x, y, 4, 8) < 0.6) put(w, fireflies(Math.floor(hash(x, y, 5, 8) * 6)), x, y, z + 1, { keep: true }); }
    w.scatter(g, ["grass", "grass", "grass", "flowerYellow", "flowerWhite", "flowerPink", "flowerBlue"], 0.36); w.hangings(g, 0.3); for (let x = LIP + 1; x <= LIP + 3; x++) for (let y = y0; y <= y0 + rows.length; y++) for (let z = -5; z <= 1; z++) if (/^vine/.test(w.get(x, y, z) ?? "")) w.set(x, y, z, null);
  },
};

/* ── 3. Rice terraces ──────────────────────────────────────────────────── */

const paddy = (v) => defineBlock(`frontier-paddy-${v}`, { side: (x, y) => ["#4a3a28", "#5a4632"][(x + y) & 1], top: (x, y) => ({ p: { c: "#bcd6e6", metal: true, rough: 0, glow: 0.075, glowColour: "#5b9be0", group: 0 }, h: smoothNoise(x / 5, y / 3, 60 + v) * 0.3 }) });
const TURF = ["#4a6b36", "#567a3e", "#648a47", "#739a52", "#88ae63", "#a3c97a"], DRYSTONE = ["#3d3a38", "#5d5852", "#726c62", "#878073", "#9c9484"];
/** The hill: how far each terrace reaches from the top, and how high its water stands. */
const HILL = (() => {
  const S2 = Math.SQRT2, ends = [6.2, 9.3, 12.5, 15.9, 99], tops = [7, 5, 4, 3, 2];
  const far = (x, y) => Math.hypot(((x - y) / S2) * 0.55, (x + y) / S2 + 10) + (smoothNoise(x / 4.4 + 3, y / 4.4, 12) - 0.5) * 2.4;
  const turn = (x, y) => Math.atan2(((x - y) / S2) * 0.55, (x + y) / S2 + 10), way = (d) => -0.3 + 0.16 * Math.sin(d * 0.55 + 0.4);
  const spot = (d, a) => { const u = (d * Math.sin(a)) / 0.55, v = d * Math.cos(a) - 10; return [(v + u) / S2, (v - u) / S2]; };
  /** The place on the edge of terrace k at that angle, and the way downhill from it. */
  const edge = (k, a) => { let lo = ends[k] - 3, hi = ends[k] + 3; for (let i = 0; i < 18; i++) { const m = (lo + hi) / 2; if (far(...spot(m, a)) < ends[k]) lo = m; else hi = m; } const p = spot(lo, a), q = spot(lo + 0.3, a), n = Math.hypot(q[0] - p[0], q[1] - p[1]); return { x: p[0], y: p[1], nx: (q[0] - p[0]) / n, ny: (q[1] - p[1]) / n }; };
  const step = (d) => ends.findIndex((e) => d < e);
  return { ends, tops, far, turn, way, spot, edge, step };
})();
const drystone = (along, z) => { const row = Math.floor(z * 3.4 + 0.25 * smoothNoise(along * 0.9, 1, 3)), f = mod(z * 3.4 + 0.25 * smoothNoise(along * 0.9, 1, 3), 1), l = along * 2.1 + hash(row, 1, 1, 6) * 3, i = Math.floor(l), g = l - i; if (f < 0.17 || g < 0.11) return DRYSTONE[0]; const t = hash(i, row, 2, 6); return t > 0.86 ? TURF[1 + (f > 0.5 ? 1 : 0)] : DRYSTONE[1 + Math.floor(t * 2.9) + (f > 0.8 ? 1 : 0)]; };

/** Carves banks, dry-stone walls, the winding path, rice shoots and lanterns in quarter-block steps; open water stays a plain mirror block. */
function terrace(w, g) {
  const { ends, tops, far, turn, way, step } = HILL, on = (x, y) => g(x, y) !== null, kept = new Map(), cells = g.cells();
  // One quarter-block square: its terrace (null off the island), whether the path crosses it, and its height
  const bit = (p, q) => {
    const key = p * 4096 + q; let v = kept.get(key); if (v !== undefined) return v; const x = (p + 0.5) / 4, y = (q + 0.5) / 4;
    if (!on(Math.floor(x), Math.floor(y))) v = null;
    else {
      const d = far(x, y), k = step(far(((p >> 1) + 0.5) / 2, ((q >> 1) + 0.5) / 2)), walk = Math.abs(turn(x, y) - way(d)) * d / 0.72 < 0.62, up = k ? tops[k - 1] - tops[k] : 0, run = 0.35 + up * 1.05, outer = k ? Math.max(0, d - ends[k - 1]) : 99;
      v = { d, k, walk, h: walk ? tops[k] + 0.125 + (outer < run ? Math.min(up, Math.ceil((1 - outer / run) * up * 4) / 4) : 0) : tops[k] };
    }
    kept.set(key, v); return v;
  };
  const around = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]], banks = new Map();
  const kind = (p, q) => { const b = bit(p, q); if (!b) return 9; if (b.walk) return 2; if (b.k === 0) return 1; const key = p * 4096 + q; let v = banks.get(key); if (v === undefined) banks.set(key, (v = around.some(([i, j]) => { const n = bit(p + i, q + j); return !n || n.k > b.k; }) ? 1 : 0)); return v; };
  const open = (cx, cy) => { for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (kind(cx * 4 + i, cy * 4 + j) !== 0) return false; return true; };
  const lowest = (cx, cy) => { let lo = 99; if (!on(cx, cy)) return 99; for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) lo = Math.min(lo, tops[bit(cx * 4 + i, cy * 4 + j).k]); return lo; };
  const blocks = model("terraces", (c) => {
    for (const { x: cx, y: cy } of cells) {
      const own = lowest(cx, cy), low = Math.min(own, lowest(cx + 1, cy), lowest(cx, cy + 1), lowest(cx - 1, cy), lowest(cx, cy - 1));
      if (open(cx, cy) && low >= own) continue; if (low >= tops[0] && [[1, 0], [0, 1], [-1, 0], [0, -1]].every(([i, j]) => on(cx + i, cy + j)) && !Array.from({ length: 16 }, (_, i) => bit(cx * 4 + (i & 3), cy * 4 + (i >> 2)).walk).some(Boolean)) continue;
      const base = Math.min(own, low) * 16 - 16;
      for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
        const p = cx * 4 + (i >> 2), q = cy * 4 + (j >> 2), b = bit(p, q), what = kind(p, q), x = cx * 16 + i, y = cy * 16 + j, along = turn(x / 16, y / 16) * b.d * 1.45;
        const tuft = what === 1 && hash(p, q, 3, 9) < (b.k ? 0.22 : 0.05) && hash(x, y, 4, 9) < 0.3 ? 2 + Math.floor(hash(x, y, 5, 9) * 4) : 0, h = Math.round(b.h * 16) + (what === 1 && b.k ? 3 : 0), sod = 3 + Math.floor(hash(p, q, 6, 9) * 2.4);
        for (let k = base; k < h + tuft; k++) c.dot(x, y, k, k >= h ? TURF[4 + (k & 1)] : what === 0 && k === h - 1 ? true : what === 1 && k >= h - sod ? TURF[lim(Math.floor(smoothNoise(x / 6, y / 6, 5) * 2.6 + hash(x, y, k, 9) * 1.5 + (k === h - 1 ? 0.7 : -0.6)), 0, 4)] : what === 2 && k >= h - 2 ? (hash(x, y, 1, 9) < 0.16 || (mod(along, 0.75) < 0.07) ? DRYSTONE[2] : DRYSTONE[3 + (hash(p, q, 1, 9) < 0.45 ? 1 : 0)]) : drystone(along, k / 16));
      }
    }
    // Rice in rows that follow the banks, leaving open water at the foot of each wall: tufts of blades that bend outward
    for (let k = 1; k < 5; k++) for (let d = ends[k - 1] + (k % 2 ? 1.75 : 1.3); d < Math.min(ends[k], 21); d += 0.5) for (let a = -1.35; a < 1.35; a += 0.36 / d) {
      const [x, y] = HILL.spot(d, a), i = Math.floor(x * 16), j = Math.floor(y * 16), b = bit(i >> 2, j >> 2); if (!b || b.k !== k || kind(i >> 2, j >> 2) !== 0 || b.d - ends[k - 1] < (k % 2 ? 1.55 : 1.1) || smoothNoise(x / 2.6, y / 2.6, 31) < 0.5 || hash(i, j, 5, 3) < 0.1) continue;
      const z = tops[k] * 16, turnBy = hash(i, j, 7, 3) * 6.28; for (let f = 0; f < 6; f++) { const an = turnBy + f * 1.05, tall = 6 + Math.floor(hash(i, j, 8 + f, 3) * 5), out = 1.6 + hash(i, j, 20 + f, 3) * 2.2; for (let n = 0; n < tall; n++) { const t = n / tall, r = 0.4 + out * t ** 1.5; c.dot(i + Math.round(Math.cos(an) * r), j + Math.round(Math.sin(an) * r), z + n - (t > 0.85 ? 1 : 0), ["#3f7a34", "#5c9c40", "#84c456", "#b9e27c"][Math.min(3, Math.floor(t * 4.2))]); } }
    }
    // Water let down from one terrace to the next through notches in the banks
    for (const [k, a] of [[0, 0.5], [1, -0.92], [1, 0.86], [2, 0.38], [3, 0.72], [3, -0.86]]) {
      const e = HILL.edge(k, a); for (let j = Math.floor((e.y - 1.4) * 16); j < (e.y + 1.4) * 16; j++) for (let i = Math.floor((e.x - 1.4) * 16); i < (e.x + 1.4) * 16; i++) {
        const x = (i + 0.5) / 16 - e.x, y = (j + 0.5) / 16 - e.y, s = x * -e.ny + y * e.nx, d = x * e.nx + y * e.ny, b = bit(i >> 2, j >> 2); if (!b || b.walk || Math.abs(s) > 0.62 || Math.abs(d) > 1.2) continue; const hi = tops[k] * 16, lo = tops[k + 1] * 16, n = smoothNoise(s * 9 + k * 7, 1, 66);
        if (b.k === k) { if (Math.abs(s) < 0.3 && kind(i >> 2, j >> 2) === 1) { for (let z = hi; z < hi + 10; z++) c.dot(i, j, z, 0); for (let z = hi - 3; z < hi; z++) c.dot(i, j, z, { c: FOAM[n > 0.55 ? 1 : 0], gloss: 0.3, rough: 0.1 }); } }
        else if (b.k === k + 1) { const back = [1, 2, 3].some((q) => { const u = bit(Math.floor(i - e.nx * q) >> 2, Math.floor(j - e.ny * q) >> 2); return u && u.k === k; }); if (back && Math.abs(s) < 0.3) { for (let z = lo; z < hi; z++) if (smoothNoise(s * 10 + k * 5, z * 0.11, 67) > 0.22) c.dot(i, j, z, { c: FOAM[lim(Math.floor(smoothNoise(s * 14, z * 0.2, 68) * 3.4 + 0.3), 0, 3)], gloss: 0.3, rough: 0.1 }); } else if (d < 0.35 + smoothNoise(x * 6, y * 6, 69) * 0.75 && smoothNoise(x * 9, y * 9, 70) > 0.42 && kind(i >> 2, j >> 2) === 0) c.dot(i, j, lo, FOAM[1 + Math.floor(hash(i, j, 3, 5) * 3)]); }
      }
    }
    // Paper lanterns on bent bamboo, out over the water at the foot of each wall
    let n = 0;
    for (const [k, gap, from] of [[0, 3.5, -1.22], [1, 4.6, -1.0], [2, 5.2, -0.93], [3, 5.6, -0.6]]) for (let a = from; a < 1.25; a += gap / Math.hypot((ends[k] * Math.cos(a)) / 0.55, ends[k] * Math.sin(a))) {
      const e = HILL.edge(k, a), snap = (v) => Math.floor(v) + lim(v - Math.floor(v), 0.35, 0.65), lx = snap(e.x + e.nx * 0.66), ly = snap(e.y + e.ny * 0.66), lz = tops[k + 1] + (k ? 0.64 : 1.56), top = tops[k] + 0.15, bx = e.x - e.nx * 0.12, by = e.y - e.ny * 0.12, mine = bit(Math.floor(lx * 4), Math.floor(ly * 4));
      if (!mine || !bit(Math.floor(bx * 4), Math.floor(by * 4)) || kind(Math.floor(lx * 4), Math.floor(ly * 4)) !== 0 || Math.abs(a - way(ends[k])) * ends[k] / 0.72 < 1.25) continue;
      for (let t = 0; t <= 1; t += 0.02) { const q = soft(t), x = bx + (lx - bx) * q * q, y = by + (ly - by) * q * q, z = top + (lz + 0.62 - top) * Math.sin((t * Math.PI) / 2) + 0.18 * Math.sin(t * Math.PI); for (const o of [0, 1]) c.dot(x * 16 + o, y * 16, z * 16, mod(t, 0.25) < 0.04 ? "#d8c67e" : "#9a8648"); c.dot(x * 16, y * 16, z * 16 - 1, "#7d6b38"); }
      const red = n++ % 2 === 0, tone = red ? "#e2452f" : "#f2ad3a";
      c.part([lx - 0.34, ly - 0.34, lz - 0.42], [lx + 0.34, ly + 0.34, lz + 0.62], (x, y, z) => { const r = Math.hypot(x - lx, y - ly), h = z - lz; if (h > 0.38) return r < 0.05 ? "#4d3b26" : 0; if (Math.abs(h) > 0.32) return r < 0.14 ? "#3a2a1a" : 0; const R = 0.32 - Math.max(0, Math.abs(h) - 0.15) * 0.95; return r < R ? { c: tint(tone, 0.7), glow: mod(h, 0.125) < 0.045 ? 1.15 : Math.round((1.9 - Math.abs(h) * 1.4) * 10) / 10, glowColour: tone, lamp: true } : 0; });
      c.lamp(lx, ly, lz, { power: 8, radius: 0.27, colour: red ? "#ff8a5c" : "#ffc266" });
    }
  }, { like: (x, y) => paddy((x + y) & 1) });
  for (const { x, y } of cells) { const own = lowest(x, y); for (let z = own; z < 10; z++) w.set(x, y, z, null); if (own < tops[0]) w.set(x, y, own - 1, paddy((x + y) & 1)); }
  put(w, blocks);
}
const THATCH = ["#7c5f30", "#977540", "#b08c50", "#c8a566", "#dcbd80"];
const thatch = () => model("thatch", (c) => {
  const L = 7.6, half = 3.6, H = 4.3; // from (-.8, y0) over a house 6 by 5
  c.part([-0.8, -half, 0], [L - 0.8, half, H + 0.5], (x, y, z) => {
    const run = Math.abs(y), high = H * (1 - run / half) + 0.12 * Math.sin((x + 0.8) / L * Math.PI * 2 + 1.5), thick = 0.5; if (z > high + (hash(Math.floor(x * 16), Math.floor(y * 16), 1, 2) - 0.5) * 0.12) return 0;
    if (z < high - thick * 1.5 - (hash(Math.floor(x * 16), y > 0 ? 1 : 0, 2, 2)) * 0.15) return 0;
    const course = mod(high - z + run * 1.2 + hash(Math.floor(x * 16), 0, 4, 2) * 0.1, 0.8); return THATCH[lim(Math.floor(hash(Math.floor(x * 16), Math.floor((run + z) * 3), 3, 2) * 1.7 + smoothNoise(x * 5, (run + z) * 0.9, 4) * 1.6 + (course < 0.12 ? -0.8 : 0.5)), 0, 4)];
  });
  c.part([-0.95, -0.4, H - 0.25], [L - 0.65, 0.4, H + 0.4], (x, y, z) => (Math.abs(y) < 0.36 - (z - H) * 0.5 ? (mod(x, 0.9) < 0.18 ? "#4a3525" : THATCH[Math.floor(hash(Math.floor(x * 16), Math.floor(y * 16), 7, 1) * 2)]) : 0));
});
const bamboo = () => model("bamboo", (c) => {
  for (let i = 0; i < 11; i++) {
    const x0 = 4 + hash(i, 1, 1, 6) * 38, y0 = 4 + hash(i, 2, 1, 6) * 38, h = 74 + hash(i, 3, 1, 6) * 44, lx = (hash(i, 4, 1, 6) - 0.4) * 16, ly = (hash(i, 5, 1, 6) - 0.4) * 16;
    for (let z = 0; z < h; z++) { const t = z / h, x = x0 + lx * t * t, y = y0 + ly * t * t, node = z % 11 === 0; for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1]]) c.dot(x + a, y + b, z, node ? "#c3d48a" : ["#4f7a35", "#5f8f3f", "#78a650"][(a + b + (z % 7 ? 0 : 1)) % 3]);
      if (t > 0.42 && hash(i, z, 7, 6) < 0.6) { const an = hash(i, z, 8, 6) * 6.28, n = 5 + hash(i, z, 9, 6) * 7; for (let k = 1; k < n; k++) for (const o of [0, 1]) c.dot(x + Math.cos(an) * k, y + Math.sin(an) * k + (k > 2 && k < n - 2 ? o : 0), z + 2 - (k * k) / 22, ["#4a7a30", "#639a40", "#86bb58"][Math.floor(hash(i, z, k, 6) * 3)]); } }
  }
});
const scarecrow = () => model("scarecrow", (c) => {
  const grit = (x, y, z, n) => Math.floor(hash(Math.floor(x * 16), Math.floor(y * 16), Math.floor(z * 16), 5) * n);
  c.bar([0.5, 0.5, 0], [0.5, 0.5, 2.9], 0.07, wood(PINE, 3, 0.07)); c.bar([-0.72, 1.72, 2.06], [1.72, -0.72, 2.16], 0.06, wood(PINE, 4, 0.06));
  c.part([-0.8, -0.8, 0.7], [1.8, 1.8, 2.4], (x, y, z) => {
    const s = (x - y) / Math.SQRT2, d = (x + y - 1) / Math.SQRT2, rag = hash(Math.floor((s + 4) * 9), 1, 1, 3) * 0.34, body = Math.abs(s) < 0.34 + (2.3 - z) * 0.17 && Math.abs(d) < 0.26 - (z - 1) * 0.04 && z > 0.78 + rag && z < 2.32, arm = Math.abs(s) < 1.36 && Math.abs(d) < 0.17 && z < 2.33 && z > 1.92 - rag * (Math.abs(s) > 0.5 ? 0.9 : 0);
    if (!body && !arm) return 0; if (Math.abs(z - 1.52) < 0.05 && body) return "#d9b45a"; if (Math.abs(s - 0.2) < 0.13 && Math.abs(z - 1.2) < 0.12) return "#c9553c"; return Math.abs(mod(s + 0.1, 0.34) - 0.17) < 0.03 ? "#dfe8f2" : ["#4b78b4", "#5a8ac8", "#74a2dc"][grit(x, y, z, 3)];
  });
  for (const e of [-1, 1]) for (let i = 0; i < 9; i++) { const s = e * 1.36 / Math.SQRT2; for (let t = 0; t < 1; t += 0.12) c.dot((0.5 + s + e * t * 0.16 + (hash(i, 1, 1, 2) - 0.5) * 0.2) * 16, (0.5 - s - e * t * 0.16 + (hash(i, 2, 1, 2) - 0.5) * 0.2) * 16, (2.12 - t * 0.3 + (hash(i, 3, 1, 2) - 0.5) * 0.24) * 16, THATCH[3 + (i & 1)]); }
  c.part([0.1, 0.1, 2.2], [0.9, 0.9, 2.42], (x, y) => (Math.hypot(x - 0.5, y - 0.5) < 0.36 ? "#d14a3a" : 0));
  { const X = 1.42, Y = -0.42; c.part([X - 0.25, Y - 0.25, 2.2], [X + 0.25, Y + 0.25, 2.62], (x, y, z) => (Math.hypot((x - X) * 1.4, (y - Y) * 1.1, (z - 2.34) * 1.2) < 0.18 || Math.hypot(x - X + 0.02, y - Y - 0.13, z - 2.5) < 0.1 ? "#20242e" : 0)); c.dot(X * 16, (Y + 0.25) * 16, 2.5 * 16, "#f0a83c"); }
  c.part([-0.6, -0.6, 2.25], [1.6, 1.6, 3.6], (x, y, z) => { const r = Math.hypot(x - 0.5, y - 0.5); if (Math.hypot(r, (z - 2.62) * 0.9) < 0.32) return grit(x, y, z, 4) ? "#dcc38a" : "#c2a468"; const hat = z < 2.86 ? 0 : z < 2.94 ? 0.92 : 0.5 - (z - 2.94) * 0.72; return r < hat ? (z > 2.94 && z < 3.04 ? "#a8322f" : THATCH[2 + grit(x, y, z, 3)]) : 0; });
});
/** Sliding paper screens, lit from the room behind. */
const shoji = () => defineBlock("frontier-shoji", { side: (x, y) => (x === 0 || x === 15 || y === 0 || y > 12 ? { p: "#3b2a1c", h: 1 } : x % 5 === 0 || y % 4 === 0 ? { p: { c: "#5b432f", glow: 0.2, glowColour: "#ff9d42" }, h: 0.6 } : { p: { c: "#cdb88f", glow: 1.0 + 0.35 * (1 - Math.abs(y - 7) / 8), glowColour: "#ffbe6b" }, h: -0.6 }), top: () => PINE[2] });
/** Sheaves of cut rice hung over a rail to dry. */
const sheaves = () => model("sheaves", (c) => {
  for (const y of [0.15, 3.85]) { c.bar([0.15, y, 0], [0.55, y, 1.75], 0.06, wood(PINE, y, 0.06)); c.bar([0.95, y, 0], [0.5, y, 1.75], 0.06, wood(PINE, y + 1, 0.06)); } c.bar([0.52, -0.1, 1.62], [0.52, 4.1, 1.62], 0.06, wood(OAK, 3, 0.06));
  c.part([0, 0.25, 0.3], [1.05, 3.75, 1.85], (x, y, z) => { const i = Math.floor((y - 0.25) / 0.5), f = mod(y - 0.25, 0.5) - 0.25, down = 1.72 - z, wide = 0.1 + down * 0.24, low = 0.42 + hash(Math.floor(y * 16), i, x > 0.52 ? 1 : 2, 4) * 0.22; return z > low && Math.abs(f) < 0.21 + Math.min(0.03, down * 0.05) && Math.abs(x - 0.52) < wide && (Math.abs(x - 0.52) > wide - 0.18 || down < 0.2) ? (Math.abs(down - 0.42) < 0.05 ? "#8f3b2a" : THATCH[1 + Math.floor(hash(Math.floor(y * 16), Math.floor(z * 5), i, 4) * 3.9)]) : 0; });
});

export const terraces = {
  title: "Rice terraces by lantern light",
  seed: 19,
  build(w) {
    const { far, step, tops } = HILL, level = (x, y) => Math.min(...[[0.5, 0.5], [0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => tops[step(far(x + a, y + b))])) - 1;
    const g = land(w, { a: 14.2, b: 10.1, depth: 4.5, ragged: 0.3, top: "turf", under: earth, core: earth, soil: 0, rise: (x, y) => level(x, y) });
    terrace(w, g);
    // The farmhouse: a raised floor with a veranda, paper screens, a deep thatched roof
    const z = 7, P = "pineLog"; w.box(-8, -7, z, -2, -2, z, "warmHewn"); w.box(-8, -2, z, -2, -2, z, slab("oakPlanks")); w.box(-2, -7, z, -2, -2, z, slab("oakPlanks"));
    w.box(-8, -7, z + 1, -3, -3, z + 2, "clayWhite"); for (const [x, y] of [[-8, -3], [-3, -3], [-3, -7], [-5, -3], [-3, -5]]) w.box(x, y, z, x, y, z + 2, P);
    for (const x of [-7, -6, -4]) w.box(x, -3, z + 1, x, -3, z + 1, shoji()); for (const y of [-4, -6]) w.set(-3, y, z + 1, shoji()); w.box(-3, -7, z + 2, -3, -3, z + 2, "pineLogY"); w.box(-8, -3, z + 2, -3, -3, z + 2, "pineLogX");
    for (const [x, y] of [[-8, -2], [-5, -2], [-2, -2], [-2, -5], [-2, -7]]) { w.set(x, y, z, "oakPlanks"); w.box(x, y, z + 1, x, y, z + 2, post(P, 2)); }
    w.light(-5.2, -1.2, z + 1.4, { power: 6 }); w.light(-0.8, -4.6, z + 1.4, { power: 6 });
    for (let i = 0; i < 3; i++) w.box(-3, -7 + i, z + 3 + i, -3, -3 - i, z + 3 + i, i === 1 ? (x, y) => (y === -5 ? shoji() : "clayWhite") : "clayWhite"); w.light(-1.7, -4.5, z + 4.6, { power: 2.5 });
    put(w, thatch(), -8, -4, z + 2);
    put(w, bamboo(), 2, -11, z); w.tree(-10, 0, z, { kind: "gold", tall: 4 }); put(w, sheaves(), 0, -10, z);
    put(w, scarecrow(), 5, 0, tops[3], { keep: true });
    w.hangings(g, 0.25);
  },
};

/* ── 4. Ice palace ─────────────────────────────────────────────────────── */

const FROST = ["#2f6ea8", "#4f97cd", "#7fbde6", "#b2dcf4", "#e8f7ff"], VIOLETICE = ["#46368e", "#6a55bb", "#927cdb", "#bca8f2", "#eee6ff"], SNOW = ["#bccede", "#cfdde9", "#dde8f1", "#e9f1f7", "#f6fafd"], MARBLE = ["#767a8c", "#999cab", "#b0b3bf", "#c5c8d1", "#dcdee5"];
const pick3 = (name, make) => (x, y, z) => { const v = Math.floor(hash(x, y, z, 11) * 3); return defineBlock(`frontier-${name}-${v}`, make(v)); };
const snowTop = (v) => (x, y) => { const n = smoothNoise((x + v * 16) / 5, y / 5, 31) * 0.7 + hash(x, y, v, 31) * 0.3; return { p: SNOW[lim(1 + Math.floor(n * 3.6), 1, 4)], h: n * 1.4 }; };
const firnSide = (tones) => (v) => (x, y) => { const n = smoothNoise((x + v * 16) / 7, y / 1.7, 33) * 0.7 + hash(x, y, v, 33) * 0.3, crack = Math.abs(smoothNoise((x + v * 16) / 5, y / 7, 35) - 0.5) < 0.03; return { p: { c: crack ? tones[4] : tones[lim(Math.floor(n * 4.2), 0, 3)], gloss: 0.18, rough: 0.2 }, h: n * 1.6 }; };
const FIRN = ["#6f9abd", "#86aecd", "#9dc1db", "#b4d2e7", "#dcedf7"], DEEPICE = ["#2b557f", "#396a97", "#4a80ae", "#6098c4", "#a5d3ec"];
const snow = pick3("snow", (v) => ({ top: snowTop(v), side: (x, y) => { const edge = 6 + Math.floor(smoothNoise((x + v * 5) / 2.4, v, 37) * 5); return y < edge ? { p: SNOW[lim(4 - Math.floor(y / 3) + (y === edge - 1 ? -1 : 0), 0, 4)], h: 1.6 } : firnSide(FIRN)(v)(x, y); } }));
const firn = pick3("firn", (v) => ({ all: firnSide(FIRN)(v) })), deepice = pick3("deepice", (v) => ({ all: firnSide(DEEPICE)(v) }));
const pondice = pick3("pondice", (v) => ({ side: () => FIRN[1], top: (x, y) => { const n = Math.abs(smoothNoise((x + v * 16) / 6, y / 6, 39) - 0.5); return n < 0.012 ? { c: "#d5ecf8" } : { p: { c: "#a7d3ea", metal: true, rough: 0 }, h: 0 }; } }));
/** Dressed pale stone, with ice creeping up from the ground. */
const marble = (l, z, seed = 1, ice = 0) => {
  if (ice > 0 && smoothNoise(l * 1.1 + seed, z * 0.8, 43) * 0.7 + smoothNoise(l * 3.4, z * 2.6, 44) * 0.3 < ice) { const n = smoothNoise(l * 4, z * 2, 45); return { c: FROST[lim(1 + Math.floor(n * 3.6), 1, 4)], gloss: 0.35, rough: 0.12, glow: 0.1, glowColour: "#4fb2ff" }; }
  const row = Math.floor(z * 2.2), f = z * 2.2 - row, q = l * 1.15 + (row & 1) * 0.5, i = Math.floor(q); if (f < 0.12 || q - i < 0.065) return MARBLE[0]; return MARBLE[1 + Math.floor(hash(i, row, 1, seed) * 1.8 + (f > 0.86 ? 0.8 : 0) + hash(Math.floor(l * 16), Math.floor(z * 16), 2, seed) * 0.7)];
};
/** Inside a pointed opening of this half width whose straight sides are `spring` high? */
const lancet = (l, z, half, spring) => z > 0 && Math.abs(l) < half && (z < spring || Math.hypot(Math.abs(l) + half * 0.9, z - spring) < half * 1.9);
const iceglass = (l, z, half, high) => (Math.abs(l) < 0.035 || mod(z + Math.abs(l) * 0.9, 0.5) < 0.055 ? "#26344f" : { c: "#2c5f8f", glow: Math.round((0.75 + 0.7 * lim(1 - z / high, 0, 1) + 0.25 * hash(Math.floor((l + 4) * 5), Math.floor(z * 4), 1, 3)) * 10) / 10, glowColour: hash(Math.floor((l + 4) * 4), Math.floor((z + Math.abs(l)) * 2), 2, 5) < 0.24 ? "#a78bff" : "#58b9ff", gloss: 0.12, rough: 0.1 });
const icicle = (l, seed, longest) => { const i = Math.floor(l * 5.2), f = mod(l * 5.2, 1) - 0.5, len = longest * (0.25 + 0.75 * hash(i, seed, 1, 6)); return (d) => hash(i, seed, 2, 6) > 0.18 && d < len && Math.abs(f) < 0.5 * (1 - d / len) + 0.04; };
/** A stretch of wall with tall lit windows, a string course dripping icicles and a crest of snow. It is `long` blocks and faces e or s. */
const icewall = (side, long, bays) => model(`icewall-${side}-${long}`, (c) => {
  const at = (l, d, z) => {
    if (d < 0) return 0; const bay = long / bays, m = mod(l, bay) - bay / 2, zz = z - 1.05, seed = side === "e" ? 3 : 8;
    if (z > 4.12) { const p = mod(l, 0.84) - 0.42, up = z - 4.12; return d > 0.35 && d < 1.06 && Math.abs(p) < 0.25 - Math.max(0, up - 0.45) * 0.55 && up < 0.86 ? (up > 0.55 || Math.abs(p) < 0.25 && up > 0.5 ? SNOW[4] : marble(l, z, seed)) : z < 4.24 && d < 1.12 ? SNOW[3 + (hash(Math.floor(l * 16), Math.floor(d * 16), 1, 3) < 0.5 ? 1 : 0)] : 0; }
    if (z > 3.86) return d < 1.18 ? MARBLE[z > 4.02 ? 4 : 3] : 0;
    if (d > 1 && d < 1.12 && z > 2.9 && icicle(l, seed, 0.75)(3.86 - z)) return { c: FROST[3 + (hash(Math.floor(l * 16), 1, 1, 2) < 0.5 ? 1 : 0)], gloss: 0.4, rough: 0.1, glow: 0.15, glowColour: "#6fc4ff" };
    if (z < 0.5) return d < 1.16 ? marble(l, z, seed, 0.55) : 0;
    if (lancet(m, zz, 0.34, 1.35)) return d < 0.55 ? iceglass(m, zz, 0.34, 2) : 0;
    if (lancet(m, zz + 0.1, 0.46, 1.4)) return d < 1.08 ? MARBLE[4] : 0;
    const rib = Math.abs(Math.abs(m) - bay / 2) < 0.16; return d < (rib ? 1.14 : 1) ? marble(l, z, seed, 0.52 - z * 0.13) : 0;
  };
  if (side === "e") c.part([0, 0, 0], [1.3, long, 5.1], (x, y, z) => at(y, x, z)); else c.part([0, 0, 0], [long, 1.3, 5.1], (x, y, z) => at(x, y, z));
});
/** A round tower of pale stone with windows looking out toward the viewer; it carries a spire. */
const drum = (key, r, h, windows, z0, crown) => model(`drum-${key}`, (c) => { crown(c, h); c.part([-r - 0.4, -r - 0.4, 0], [r + 0.4, r + 0.4, h + 0.62], (x, y, z) => {
  const q = Math.hypot(x, y), a = Math.atan2(y, x), R = r + (z < 0.5 ? 0.14 : z > h - 0.4 ? 0.24 : z > h - 0.62 ? 0.12 : 0); if (q > R) return 0; if (q < r - 0.75) return z > h - 0.12 && z < h + 0.12 && !c.at(x, y, z) ? SNOW[3] : 0; const l = a * r;
  if (z > h) return q > R - 0.36 && mod((a * R) / 0.62, 1) < 0.56 && z < h + 0.5 ? (z > h + 0.36 ? SNOW[4] : MARBLE[2]) : z < h + 0.1 ? SNOW[3] : 0;
  if (z > h - 0.4) return MARBLE[z > h - 0.1 ? 4 : 3]; if (z > h - 1.3 && z < h - 0.6 && q > r - 0.02 && icicle(l, key.length, 0.7)(h - 0.6 - z)) return { c: FROST[4], gloss: 0.4, rough: 0.1 };
  for (const w of windows) { const m = (mod(a - w + Math.PI, Math.PI * 2) - Math.PI) * r; if (lancet(m, z - z0, 0.27, h * 0.24)) return q < r - 0.3 ? iceglass(m, z - z0, 0.27, h * 0.4) : 0; if (lancet(m, z - z0 + 0.09, 0.38, h * 0.24 + 0.05)) return q < r + 0.07 ? MARBLE[4] : 0; }
  return q > r ? (z < 0.5 ? marble(l, z, 5, 0.6) : 0) : marble(l, z, 5, 0.5 - z * 0.12);
}); });
/** A six-sided shaft of ice with a light deep inside it: brightest low down in the middle of each face, frosted white along the edges. */
const icespire = (key, r, h, options) => model(`ice-${key}`, (c) => shaft(c, 0, 0, 0, r, h, options));
function shaft(c, cx, cy, cz, r, h, { sides = 6, turn = 0.3, glow = "#3aa2ff", body = FROST, shoulder = 0.45, power = 1.3, lean = [0, 0] } = {}) {
  const step = (Math.PI * 2) / sides, reach = r + Math.max(Math.abs(lean[0]), Math.abs(lean[1])) + 0.1;
  c.part([cx - reach, cy - reach, cz], [cx + reach, cy + reach, cz + h], (px, py, pz) => { const x0 = px - cx, y0 = py - cy, z = pz - cz;
    const t = Math.max(0, z / h), x = x0 - lean[0] * t, y = y0 - lean[1] * t, a = mod(Math.atan2(y, x) + turn, step) - step / 2, face = Math.floor(mod(Math.atan2(y, x) + turn, Math.PI * 2) / step), d = Math.hypot(x, y) * Math.cos(a);
    const w = (face % 3) * 0.045, R = r * (t < shoulder + w ? 0.9 + 0.1 * (t / shoulder) : 1 - (t - shoulder - w) / (1 - shoulder - w)); if (d > R || R < 0.02) return 0; if (d < R - 0.3) return body[1];
    const wide = Math.max(0.05, R * Math.tan(step / 2)), across = (Math.abs(Math.tan(a)) * d) / wide, edge = (1 - across) * wide < 0.07;
    if (edge) return { c: body[4], gloss: 0.3, rough: 0.15, glow: 0.12, glowColour: glow };
    const vein = Math.abs(smoothNoise(face * 7 + across * 1.6 + z * 0.35, z * 0.9, 21) - 0.5) < 0.028, deep = lim((1 - across * 0.75) * (1 - Math.abs(t - 0.22) * 1.35), 0, 1), k = lim(Math.floor(0.6 + t * 2.4 + (face % 2) * 0.7 + smoothNoise(z * 1.5, face * 5 + across, 7) * 1.2), 0, 4);
    return { c: vein ? body[4] : body[k], gloss: 0.35, rough: 0.12, glow: Math.round(deep ** 1.6 * power * 12) / 12 + (vein ? 0.2 : 0), glowColour: glow };
  });
}
const crystalbush = (key, glow, body, seed, k = 1) => model(`bush-${key}`, (c) => {
  for (let i = 0; i < 8; i++) {
    const an = i * 0.86 + hash(i, seed, 1, 2), out = i === 0 ? 0 : 0.4 + hash(i, seed, 2, 2) * 0.5, h = (i === 0 ? 2.7 : 0.9 + hash(i, seed, 3, 2) * 1.3) * k, r = (i === 0 ? 0.38 : 0.2 + hash(i, seed, 4, 2) * 0.12) * k, bx = Math.cos(an) * out * 0.5, by = Math.sin(an) * out * 0.5, lx = Math.cos(an) * out * 1.3 * k, ly = Math.sin(an) * out * 1.3 * k;
    c.part([Math.min(bx, bx + lx) - r, Math.min(by, by + ly) - r, 0], [Math.max(bx, bx + lx) + r, Math.max(by, by + ly) + r, h], (x, y, z) => { const t = z / h, a = x - bx - lx * t, b = y - by - ly * t, s = Math.max(Math.abs(a), Math.abs(b) * 0.87 + Math.abs(a) * 0.5), R = r * (t < 0.7 ? 1 : (1 - t) / 0.3); if (s > R) return 0; const e = Math.abs(a) < 0.05 || s > R - 0.02 && t > 0.7; return { c: body[lim(Math.floor(0.6 + t * 3 + (e ? 1 : 0)), 0, 4)], gloss: 0.35, rough: 0.12, glow: Math.round((1 - t) * 10) / 10, glowColour: glow }; });
  }
});
/** The gate: three arches one inside the other, a six-pointed star of light in the gable, and a bright hall behind. It faces the viewer. */
const icegate = () => model("icegate", (c) => {
  c.part([-2.4, -2.4, 0], [2.5, 2.5, 7.2], (x, y, z) => {
    const s = (x - y) / Math.SQRT2, d = (x + y) / Math.SQRT2, side = Math.abs(s); if (d > 1.12 || d < -1.1 || side > 2.05) return 0;
    const pier = side > 1.55, top = pier ? 4.9 : 6.8 - side * 1.5; if (z > top + (pier ? 0.9 - (side - 1.8) ** 2 * 14 - Math.abs(d - 0.75) * 1.6 : 0)) return 0; if (pier && z > 4.9) return d > 0.35 ? { c: FROST[3], gloss: 0.35, rough: 0.12, glow: 0.3, glowColour: "#4fb2ff" } : 0;
    const zz = z - 0.05, W = 0.86, H = 2.0; if (z < 0.07 && side < W && d > -0.8) return { c: "#bfe4f8", gloss: 0.45, rough: 0.08, glow: Math.round(lim(0.75 - d * 0.5, 0.1, 0.9) * 10) / 10, glowColour: "#7cc8ff" };
    if (lancet(s, zz, W, H)) { if (d > -0.75) return 0; const rib = mod(side + 0.05, 0.42) < 0.07, k = Math.round(lim(1.25 - z * 0.26 - side * 0.35, 0.15, 1.3) * 12) / 12; return rib ? { c: "#e9f7ff", glow: k * 0.6, glowColour: "#bfe6ff" } : { c: "#8cc8ee", glow: k, glowColour: z > 2.4 ? "#4a9dff" : "#86ceff" }; }
    if (lancet(s, zz, W + 0.17, H + 0.02)) return d < 0.3 ? { c: FROST[4], gloss: 0.3, rough: 0.15, glow: 0.35, glowColour: "#6cc2ff" } : 0;
    if (lancet(s, zz, W + 0.36, H + 0.05)) return d < 0.68 ? MARBLE[d > 0.6 ? 4 : 2] : 0;
    if (lancet(s, zz, W + 0.56, H + 0.08)) return d < 0.98 ? { c: FROST[d > 0.9 ? 3 : 1], gloss: 0.35, rough: 0.12, glow: 0.22, glowColour: "#4fb2ff" } : 0;
    const zc = 4.78, q = Math.hypot(s, z - zc), a = Math.atan2(z - zc, s) - Math.PI / 2, t = mod(a + Math.PI / 6, Math.PI / 3) - Math.PI / 6, off = Math.abs(q * Math.sin(t)), run = q * Math.cos(t), star = (off < 0.05 && run < 0.6) || (off < 0.2 && Math.abs(run - off * 0.75 - 0.3) < 0.05) || (off < 0.13 && Math.abs(run - off * 0.75 - 0.46) < 0.045); if (q < 0.66) return d < 0.86 ? (star ? { c: "#e8f7ff", glow: 1.7, glowColour: "#b4e2ff" } : { c: "#16385f", glow: 0.12, glowColour: "#3f8fe0" }) : 0; if (q < 0.78) return d < 1.08 ? MARBLE[4] : 0;
    if (!pier && z > top - 0.2) return d < 1.1 ? SNOW[4] : 0; return d < (pier ? 1.1 : 0.98) ? marble(s + 9, z, 7, 0.5 - z * 0.12) : 0;
  });
});
/** A fan of ice steps round (0, 0), rising from 0 to 2 toward it, lit from within. Open to +x and +y. */
const icestair = () => model("icestair", (c) => c.part([-2.6, -2.6, 0], [6.4, 6.4, 2], (x, y, z) => {
  if (x < 1.4 && y < 1.4) return 0; const r = Math.hypot(x, y), a = Math.atan2(y, x), off = Math.abs(a - Math.PI / 4), i = Math.floor((r - 1.9) / 0.52), h = r < 1.9 ? 2 : 2 - (i + 1) * 0.25 + (off > 0.98 && r < 5.9 ? 0.32 : 0); if (off > 1.12 || h <= 0 || z > h || r > 6.1) return 0;
  const rail = off > 0.98; if (z > h - 0.07) return rail ? SNOW[4] : { c: mod((r - 1.9) / 0.52, 1) > 0.84 ? "#f2fbff" : hash(Math.floor(x * 16), Math.floor(y * 16), 1, 6) < 0.24 ? "#a9d7f0" : "#c3e5f6", gloss: 0.4, rough: 0.1 };
  return { c: FROST[lim(1 + Math.floor(smoothNoise(a * 9, z * 5, 8) * 2.6), 1, 3)], gloss: 0.3, rough: 0.15, glow: rail ? 0.15 : Math.round((0.4 + 0.45 * smoothNoise(a * 5, r, 9)) * 12) / 12, glowColour: off > 0.55 ? "#8d78ff" : "#3fa8ff" };
}));
const drips = (side, v) => model(`drips-${side}-${v}`, (c) => { for (let l = 0; l < 16; l++) for (let k = 0; k < 16; k++) for (let d = 0; d < 2; d++) if (icicle(l / 16 + v * 3, v + 2, 0.95)(k / 16 + d * 0.12)) c.dot(side === "e" ? d : l, side === "e" ? l : d, 15 - k, { c: FROST[4 - (d + (k > 9 ? 1 : 0))], gloss: 0.4, rough: 0.1 }); });

export const icepalace = {
  title: "Palace of ice and pale stone",
  seed: 23,
  build(w) {
    const g = land(w, { a: 15.2, b: 10.2, hills: 0.7, depth: 5.2, ragged: 0.34, top: snow, under: firn, soil: 1, core: (x, y, z) => (z > -4 || smoothNoise3(x / 2.2, y / 2.2, z / 2.2, 9) > 0.55 ? deepice(x, y, z) : "deep"), flat: [{ x: -2, y: -2, r: 7.6 }, { x: 3, y: 3, r: 4.4 }, { x: -3, y: 8, r: 3.4 }] });
    // A frozen pool on the left
    for (const [x, y, z] of w.pond(g, -3, 8, 3.1, { depth: 1, floor: "ice" })) w.set(x, y, z, pondice);
    // The platform, the frozen stair and the walls
    w.box(-7, -7, 1, 2, 2, 2, "hewn"); w.box(-7, -7, 2, 2, 2, 2, "hewnPlate"); for (let i = -7; i <= 1; i++) for (const [x, y, side] of [[3, i, "e"], [i, 3, "s"]]) if (hash(x, y, 1, 6) < 0.8) put(w, drips(side, Math.floor(hash(x, y, 2, 6) * 4)), x, y, 2, { keep: true });
    put(w, icestair(), 1.0 + 1, 2, 1); put(w, icewall("e", 5, 3), 1, -5, 3); put(w, icewall("s", 5, 3), -5, 1, 3); w.box(-5, -5, 3, 0, 0, 6, "hewn"); w.box(-5, -5, 7, 0, 0, 7, snow);
    // Round towers with their spires: one great one in a collar of lesser ones, a blue pair, and a violet pair behind the walls
    put(w, drum("main", 2.5, 6.2, [Math.PI / 4, 0.02, Math.PI / 2 - 0.02], 4.6, (c, h) => { shaft(c, 0, 0, h, 1.72, 6.6, { power: 1.35 }); [0.05, 0.78, 1.52, 2.4, -0.8].forEach((a, i) => shaft(c, Math.cos(a) * 1.72, Math.sin(a) * 1.72, h, 0.42, i === 1 ? 2.1 : 2.8, { lean: [Math.cos(a) * 0.5, Math.sin(a) * 0.5], glow: i % 2 ? "#3aa2ff" : "#7f5cff", body: i % 2 ? FROST : VIOLETICE, power: 1.1 })); }), -2, -2, 3);
    for (const [x, y, k] of [[2, -6, "r"], [-6, 2, "l"]]) put(w, drum(`outer-${k}`, 1.42, 5, [Math.PI / 4], 1.2, (c, h) => shaft(c, 0, 0, h, 1.06, 5, { turn: k === "r" ? 0.1 : 0.6 })), x, y, 3);
    for (const [x, y, k] of [[1, -4, "r"], [-4, 1, "l"]]) put(w, icespire(`inner-${k}`, 0.95, 5.2, { glow: "#7f5cff", body: VIOLETICE, turn: k === "r" ? 0.3 : 0.8 }), x, y, 7, { keep: true });
    put(w, icegate(), 2, 2, 3);
    w.light(3.3, 3.3, 5.2, { power: 6, colour: "#8fd0ff" }); w.light(3.4, -2.5, 5, { power: 3.5, colour: "#6fb2ff" }); w.light(-2.5, 3.4, 5, { power: 3.5, colour: "#6fb2ff" });
    // Crystals, some of them lamps at the foot of the stair
    const bush = (key, x, y, blue, seed, k, power) => { const z = g(x, y); if (z === null) return; put(w, crystalbush(key, blue ? "#3aa2ff" : "#8a5cff", blue ? FROST : VIOLETICE, seed, k), x, y, z, { keep: true }); w.light(x + 1.2, y + 1.2, z + 1.3, { power, colour: blue ? "#6fc0ff" : "#a07bff" }); };
    bush("lampR", 8, 2, false, 8, 0.95, 3); bush("lampL", 1, 9, true, 11, 0.95, 3); bush("farR", 8, -5, true, 3, 1.3, 3.5); bush("farL", -7, 6, false, 5, 1.2, 3.5);
    for (const [x, y, tall] of [[7, -11, 6], [10, -8, 4], [-11, 6, 6], [-9, 9, 4]]) if (g(x, y) !== null) w.tree(x, y, g(x, y), { kind: "frost", tall });
    drifts(w, g, defineBlock("frontier-drift", { all: snowTop(1) }), { over: (x, y, on) => on.startsWith("frontier-snow") });
    for (const { x, y, z } of g.cells()) { for (const [a, b, side] of [[1, 0, "e"], [0, 1, "s"]]) if (g(x + a, y + b) === null && hash(x, y, 7, 6) < 0.7) put(w, drips(side, Math.floor(hash(x, y, 8, 6) * 4)), x + a, y + b, z - 2, { keep: true }); }
  },
};

/* ── 5. Shipwreck ──────────────────────────────────────────────────────── */

const grain3 = (x, y, z, s = 1) => hash(Math.floor(x * 16), Math.floor(y * 16), Math.floor(z * 16), s);
/** Small goods, each given as paint at (across, deep, up) from the middle of its foot. */
const kegAt = (r, high) => (a, b, h) => { const q = Math.hypot(a, b), t = h / high, R = r * (0.82 + 0.18 * Math.sin(t * Math.PI)); if (q > R || h < 0 || h > high) return 0; if (h > high - 0.08 && q < R - 0.07) return OAK[1 + (mod(a, 0.25) < 0.06 ? -1 : 0)]; return Math.abs(t - 0.2) < 0.055 || Math.abs(t - 0.8) < 0.055 ? IRONLIT : mod((Math.atan2(b, a) * 7) / Math.PI, 1) < 0.14 ? OAK[0] : OAK[1 + Math.floor(grain3(a + 5, b + 5, h, 3) * 2.2)]; };
const boxAt = (half, high = half * 2) => (a, b, h) => { if (Math.abs(a) > half || Math.abs(b) > half || h < 0 || h > high) return 0; const ea = half - Math.abs(a), eb = half - Math.abs(b), eh = Math.min(h, high - h), rim = (ea < 0.09 ? 1 : 0) + (eb < 0.09 ? 1 : 0) + (eh < 0.09 ? 1 : 0); return rim >= 2 ? OAK[3] : mod(h, 0.2) < 0.05 ? OAK[0] : OAK[1 + Math.floor(grain3(a + 5, b + 5, h, 4) * 1.8)]; };
const GOLDHEAP = { c: "#f2b93e", metal: true, rough: 0.28, glow: 0.35, glowColour: "#ffc24a" };
/** A sea chest 0.9 long whose front faces b; an open one shows what is in it. */
const chestAt = (open) => (a, b, h) => {
  const A = Math.abs(a); if (A > 0.47 || h < 0) return 0; const strap = Math.abs(A - 0.3) < 0.05 || A > 0.41, brass = { c: "#d9b45a", metal: true, rough: 0.3 }, plank = ["#6b3f22", "#7d4c2a", "#8f5a33"][Math.floor(grain3(a + 5, b + 5, h, 5) * 3)];
  if (h < 0.44) return Math.abs(b) > 0.32 ? (Math.abs(a) < 0.08 && b > 0.32 && b < 0.38 && h > 0.26 ? brass : 0) : h > 0.38 || strap ? brass : !open || Math.abs(b) > 0.25 || A > 0.4 || h < 0.1 ? plank : GOLDHEAP;
  if (!open) return Math.hypot(b, (h - 0.44) * 1.15) < 0.32 ? (strap || Math.hypot(b, (h - 0.44) * 1.15) > 0.29 && h < 0.5 ? brass : plank) : 0;
  if (h < 0.44 + 0.24 * (1 - (a / 0.42) ** 2) * (1 - (b / 0.3) ** 2) && Math.abs(b) < 0.27) return grain3(a + 5, b + 5, h, 6) < 0.14 ? { c: ["#ff6f7f", "#5fe0dc", "#ffffff"][Math.floor(grain3(a + 5, h, b + 5, 7) * 3)], gloss: 0.6, rough: 0.08, glow: 0.6 } : GOLDHEAP;
  const lean = b + 0.36 + (h - 0.44) * 0.28; return h < 1.02 && lean > -0.16 && lean < (Math.abs(h - 0.73) > 0.24 || A > 0.41 ? 0.05 : -0.1) ? (strap || h > 0.96 ? brass : plank) : 0;
};
/** Sets such goods into a model; `face` is the way their front looks: "s" (+y) or "e" (+x). */
const goods = (c, x, y, z, reach, high, at, face = "s") => c.part([x - reach, y - reach, z], [x + reach, y + reach, z + high], (p, q, h) => (face === "s" ? at(p - x, q - y, h - z) : at(q - y, p - x, h - z)));
/** Thin blades bending outward from one root. */
const tuft = (key, { pal = ["#5d6b34", "#7d8a44", "#a3a95c", "#c9c884"], blades = 20, tall = 0.95, spread = 0.5, seed = 1, plume = null } = {}) => model(`tuft-${key}`, (c) => {
  for (let i = 0; i < blades; i++) { const an = hash(i, 1, 3, seed) * 6.283, r = hash(i, 2, 3, seed) * 0.16, lean = spread * (0.25 + 0.75 * hash(i, 3, 3, seed)), h = tall * (0.55 + 0.45 * hash(i, 4, 3, seed)), n = Math.ceil(h * 20); for (let k = 0; k <= n; k++) { const t = k / n, d = r + lean * t * t, x = (0.5 + Math.cos(an) * d) * 16, y = (0.5 + Math.sin(an) * d) * 16, z = h * t * (1 - 0.2 * t * t) * 16; c.dot(x, y, z, pal[lim(Math.floor(t * pal.length + hash(i, k, 5, seed) * 0.8 - 0.3), 0, pal.length - 1)]); if (plume && t > 0.72) c.dot(x + (k & 1), y, z + 0.4, plume); } }
});

/** The bay: how far inside the water a place lies (0 at the shore, more toward the middle). */
const BAY = (() => { const S = Math.SQRT2, edge = (x, y) => { const u = (x - y) / S, v = (x + y) / S; return 1 - Math.hypot((u - 6.6) / 8.4, (v - 9.4) / 6.1) + (smoothNoise(x / 2.6 + 11, y / 2.6, 47) - 0.5) * 0.14; }; return { edge, wet: (x, y) => edge(x + 0.5, y + 0.5) > 0 }; })();
const SAND = ["#ad8a54", "#c8a56a", "#dbb97e", "#eacd94", "#f7e0b0"], WETSAND = ["#5f4f3b", "#726048", "#836f54", "#947f61", "#a69071"];
BEDS.sand = ["#98774a", "#bd9a62", "#cfac73", "#dfbe86", "#efd3a0"]; BEDS.sandlow = ["#57462f", "#776145", "#8b7454", "#9e8664", "#b29a77"]; BEDS.reef = ["#3a3f49", "#525966", "#646c7a", "#78808d", "#8d95a1"];
/** Wind-rippled sand; the ripples run on from block to block. */
const beach = (pal, name, shine) => (x, y) => { const tx = mod(x, 4), ty = mod(y, 4); return defineBlock(`frontier-${name}-${tx}-${ty}`, {
  side: (a, b) => { const n = smoothNoise((a + tx * 16) / 7, b / 1.8, 53) * 0.6 + hash(a, b, tx, 53) * 0.4; return { p: hash(a, b, ty, 57) < 0.012 ? "#f6ead2" : pal[lim(Math.floor(0.6 + n * 3.2 + (b < 1 ? 1 : 0)), 0, 4)], h: n }; },
  top: (a, b) => { const X = tx * 16 + a, Y = ty * 16 + b, T = 6.2832 / 64, wave = Math.sin(T * (3 * X + 11 * Y) + 1.7 * Math.sin(T * X + 1) + 1.2 * Math.sin(T * (2 * X + Y))), n = hash(X, Y, 1, 58); return n < 0.006 ? { p: "#f7ecd6", h: 2 } : { p: { c: pal[lim(Math.floor(2.05 + wave * 0.72 + (n - 0.5) * 1.5), 0, 4)], ...shine }, h: wave * 1.3 }; },
}); };
const drysand = beach(SAND, "beach", {}), dampsand = beach(WETSAND, "damp", { gloss: 0.5, rough: 0.18 });
/** Foam along the shore: a ragged line on the sand and thin broken waves outside it. */
const surf = (sea, ground) => model("surf", (c) => {
  const id = (x, y) => (x + 50) * 200 + y + 50, water = new Set(sea.map(([x, y]) => id(x, y))), done = new Set();
  for (const [sx, sy] of sea) for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    const cx = sx + a, cy = sy + b; if (done.has(id(cx, cy)) || ground(cx, cy) === null) continue; done.add(id(cx, cy)); const here = water.has(id(cx, cy)), others = []; for (let p = -2; p <= 2; p++) for (let q = -2; q <= 2; q++) if (water.has(id(cx + p, cy + q)) !== here && (!here || BAY.edge(cx + p + 0.5, cy + q + 0.5) <= 0)) others.push([cx + p + 0.5, cy + q + 0.5]); if (!others.length) continue;
    for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++) {
      const x = cx + (i + 0.5) / 16, y = cy + (j + 0.5) / 16; let d = 9; for (const [p, q] of others) d = Math.min(d, Math.hypot(Math.max(0, Math.abs(x - p) - 0.5), Math.max(0, Math.abs(y - q) - 0.5)));
      const n = smoothNoise(x * 1.5, y * 1.5, 51) * 0.55 + smoothNoise(x * 5, y * 5, 52) * 0.45; if (here ? d < 0.1 + n * 0.42 || (Math.abs(d - 0.95 + (n - 0.5) * 0.9) < 0.055 && n > 0.42) : d < n * 0.62 - 0.1) c.dot(cx * 16 + i, cy * 16 + j, 0, FOAM[lim(Math.floor(1.1 + hash(i, j, cx * 9 + cy, 5) * 2.4 - (here ? 0 : 0.5)), 0, 3)]);
    }
  }
});
const CORAL = [["#c2405f", "#ff6f8f", "#ffc1cd"], ["#c96a24", "#ff9a45", "#ffe0a8"], ["#7b45c9", "#b47dff", "#ead6ff"], ["#b99a2a", "#ffd94f", "#fff4b8"], ["#1f9a86", "#4fe6c4", "#d2fff2"]];
/** Things that grow on the sea bed: branches, fans, tubes and domes, a little brighter at the tips. */
function coral(c, x, y, z, kind, [low, mid, high], seed) {
  const lit = (t, k = 1) => ({ c: t < 0.45 ? low : t < 0.8 ? mid : high, glow: Math.round((0.25 + t * 0.95) * k * 6) / 6, glowColour: mid });
  if (kind === "branch") for (let i = 0; i < 9; i++) { const an = i * 2.4 + hash(i, seed, 1, 3), out = 0.16 + hash(i, seed, 2, 3) * 0.5, h = 0.8 + hash(i, seed, 3, 3) * 0.8, n = 28; for (let k = 0; k <= n; k++) { const t = k / n, r = 1.9 - t * 0.8, px = (x + Math.cos(an) * out * Math.sqrt(t)) * 16, py = (y + Math.sin(an) * out * Math.sqrt(t)) * 16, pz = (z + h * t) * 16; for (let a = -2; a <= 1; a++) for (let b = -2; b <= 1; b++) if (Math.hypot(a + 0.5, b + 0.5) < r) c.dot(px + a, py + b, pz, lit(t)); if (t > 0.5 && k % 6 === 0) for (let q = 1; q < 4; q++) c.dot(px + Math.cos(an + 1.5) * q, py + Math.sin(an + 1.5) * q, pz + q, lit(1)); } }
  else if (kind === "fan") c.part([x - 0.75, y - 0.75, z], [x + 0.75, y + 0.75, z + 1.25], (p, q, h) => { const s = (p - x - (q - y)) / Math.SQRT2, d = (p - x + q - y) / Math.SQRT2 + s * s * 0.25, r = Math.hypot(s, h - z), an = Math.atan2(h - z, s); if (Math.abs(d) > 0.05 || r > 0.98 + 0.12 * Math.sin(an * 9 + seed) || an < 0.35 || an > 2.8) return 0; return r < 0.16 || mod(an * 7 + Math.sin(r * 9) * 0.35, 1) < 0.34 || mod(r * 6, 1) < 0.26 ? lit(r, 0.9) : 0; });
  else if (kind === "tube") for (let i = 0; i < 6; i++) { const px = x + (hash(i, seed, 1, 4) - 0.5) * 0.75, py = y + (hash(i, seed, 2, 4) - 0.5) * 0.75, h = 0.45 + hash(i, seed, 3, 4) * 0.75; c.part([px - 0.16, py - 0.16, z], [px + 0.16, py + 0.16, z + h], (p, q, k) => { const r = Math.hypot(p - px, q - py), t = (k - z) / h; return r < 0.15 && (r > 0.07 || t < 0.8) ? lit(t) : 0; }); }
  else c.part([x - 0.5, y - 0.5, z], [x + 0.5, y + 0.5, z + 0.5], (p, q, h) => { const r = Math.hypot(p - x, q - y, (h - z) * 1.2); return r > 0.5 ? 0 : lit(Math.abs(smoothNoise3(p * 7, q * 7, h * 7, seed) - 0.5) < 0.1 ? 0.2 : 0.7, 0.8); });
}
const reef = (spots, wreckage) => model("reef", (c) => {
  spots.forEach(([x, y, z], i) => coral(c, x + 0.5, y + 0.5, z, ["branch", "fan", "tube", "branch", "dome", "fan"][i % 6], CORAL[(i * 2 + (i >> 2)) % 5], i + 3));
  if (wreckage) goods(c, wreckage[0] + 0.5, wreckage[1] + 0.5, wreckage[2], 0.5, 1, chestAt(true), "e");
});
const FISH = [["#ff8a3c", "#fff1dc"], ["#ffd94f", "#3a6bd6"], ["#ff6f8f", "#ffe3ea"], ["#6fd0ff", "#1f56b8"]];
const fishes = (n) => model(`fish-${n}`, (c) => { for (let i = 0; i < 3; i++) { const [body, mark] = FISH[(n + i) % 4], x = 3 + Math.floor(hash(n, i, 1, 8) * 8), y = 3 + Math.floor(hash(n, i, 2, 8) * 8), z = 2 + i * 4 + Math.floor(hash(n, i, 3, 8) * 2), way = i & 1; for (let k = 0; k < 6; k++) { const tall = [1, 2, 3, 2, 1, 2][k]; for (let h = 0; h < tall; h++) { const a = way ? k : 0, b = way ? 0 : k; c.dot(x + a - (way ? 2 : 0), y + b - (way ? 0 : 2), z + h - (tall >> 1), { c: k === 3 || k === 5 ? mark : body, glow: 0.7, glowColour: k === 3 ? mark : body }); } } } });

const SHIP = (() => {
  const pitch = 0.085, roll = 0.075, at = [6.5, -3.9, -0.55], [cp, sp, cr, sr] = [Math.cos(pitch), Math.sin(pitch), Math.cos(roll), Math.sin(roll)], e1 = [-cp, 0, sp], e2 = [-sr * sp, cr, -sr * cp], e3 = [cr * sp, sr, cr * cp];
  const into = (x, y, z) => { const a = x - at[0], b = y - at[1], c = z - at[2]; return [a * e1[0] + b * e1[1] + c * e1[2], a * e2[0] + b * e2[1] + c * e2[2], a * e3[0] + b * e3[1] + c * e3[2]]; };
  const out = (X, T, H) => [0, 1, 2].map((i) => at[i] + X * e1[i] + T * e2[i] + H * e3[i]);
  const rail = (X) => 4.4 + 0.02 * (X - 6.5) ** 2 + (X < 4.4 ? 2 : 0) + (X > 10.8 ? 0.7 : 0), deck = (X) => (X < 4.4 ? rail(X) - 0.7 : X > 10.8 ? rail(X) - 0.6 : 3.6);
  const breadth = (X, H) => { if (X < 0 || H < 0) return -1; const Lh = 14 - 3.6 * (1 - lim(H / 4.6, 0, 1)) ** 1.6; if (X > Lh) return -1; return 2.6 * (X < 5 ? 0.76 + 0.24 * soft(X / 5) : 1 - ((X - 5) / (Lh - 5)) ** 2.5) * (H < 2.4 ? (H / 2.4) ** 0.45 : 1 - 0.028 * (H - 2.4) ** 1.2); };
  /** Is the planking gone here? The wound is widest at the rail and narrows to a doorway. */
  const torn = (X, T, H) => { if (T < 0 || H < FLOOR) return false; const i = Math.floor(H / 0.42), f = Math.abs(mod(H, 0.42) / 0.42 - 0.5), up = lim((H - FLOOR) / 2.6, 0, 1); return X > 6.6 - 1.15 * up + (hash(i, 1, 7, 4) - 0.5) * 0.8 + f * 0.25 && X < 9.9 + 1.0 * up + (hash(i, 2, 7, 4) - 0.5) * 0.9 - f * 0.25; };
  const tornDeck = (X, T) => { const i = Math.floor((T + 9) / 0.3); return T > -1.65 && X > 5.5 + hash(i, 1, 8, 4) * 0.8 && X < 10.75 - hash(i, 2, 8, 4) * 0.9; };
  return { at, into, out, rail, deck, breadth, torn, tornDeck };
})();
const FLOOR = 1.4, HULL = ["#2a1d15", "#46311f", "#5c4229", "#735335", "#8c6943"];
const PANE = { c: "#6a4a28", glow: 1.7, glowColour: "#ffb255" };
const ship = () => model("ship", (c) => {
  const { into, rail, deck, breadth, out, torn, tornDeck } = SHIP;
  const chunk = (lo, hi, at) => { const cs = []; for (const X of [lo[0], hi[0]]) for (const T of [lo[1], hi[1]]) for (const H of [lo[2], hi[2]]) cs.push(out(X, T, H)); c.part([0, 1, 2].map((i) => Math.min(...cs.map((p) => p[i]))), [0, 1, 2].map((i) => Math.max(...cs.map((p) => p[i]))), (x, y, z) => { const [X, T, H] = into(x, y, z); return X < lo[0] || X > hi[0] || T < lo[1] || T > hi[1] || H < lo[2] || H > hi[2] ? 0 : at(X, T, H); }); };
  const plank = (l, i, seed) => { const j = mod(l + hash(i, seed, 1, 4) * 3, 2.7), n = Math.floor((l + hash(i, seed, 1, 4) * 3) / 2.7); return j < 0.07 ? 0 : 1 + Math.floor(hash(i, n, seed, 9) * 2.3 + smoothNoise(l * 2.6, i * 3.1 + seed, 3) * 1.1); };
  c.part([-9, -7.6, 1], [7.6, -0.3, 8.6], (x, y, z) => {
    const [X, T, H] = into(x, y, z); if (X < -0.1 || X > 14.4 || H < 0) return 0; const b = breadth(X, H), top = X < 0.3 ? rail(0) + 0.8 * (1 - (T / 1.95) ** 2) : rail(X); if (b < 0 || H > top) return 0; const d = b - Math.abs(T); if (d < -0.09) return 0;
    const strake = Math.floor(H / 0.42), f = mod(H, 0.42) / 0.42, gone = torn(X, T, H), ribN = Math.floor(X / 1.1);
    const wale = (H > 2.35 && H < 2.62) || (H > 3.72 && H < 3.9), skin = d < 0.2 || X < 0.24 || breadth(X + 0.28, H) < Math.abs(T);
    if (H > top - 0.17 && d < 0.36 && X > 0.25 && !gone) return HULL[3 + (grain3(x, 0, z, 4) < 0.4 ? 1 : 0)];
    if (skin && !gone) {
      if (d < 0 && !wale) return 0; if (d > 0.125 && X > 0.24 && H < 3.6) return f < 0.13 ? OAK[0] : OAK[lim(plank(X, strake, 6), 0, 3)];
      if (X < 0.24) {
        for (const [h0, h1, ts] of [[3.2, 4.4, [-1.35, -0.45, 0.45, 1.35]], [5.0, 6.0, [-0.95, 0, 0.95]]]) for (const t of ts) { const q = Math.abs(T - t), m = Math.min(H - h0, h1 - H); if (q < 0.4 && m > -0.08) return q > 0.32 || m < 0 ? GILT : mod(T - t + 0.02, 0.32) < 0.06 || mod(H - h0, 0.4) < 0.06 ? "#3a2a1a" : PANE; }
        if (X < 0.06 && (Math.abs(H - 4.66) < 0.1 || Math.abs(H - 2.95) < 0.08 || (H > 6.2 && H < 6.36))) return GILT; if (X < 0.02 && Math.abs(H - 4.66) < 0.24 && mod(T + 0.2, 0.4) < 0.18) return GILT;
      }
      if (T > 0 && X < 4.2 && X > 0.3) for (const t of [1.3, 3.0]) { const q = Math.abs(X - t), m = Math.min(H - 4.95, 5.95 - H); if (q < 0.46 && m > -0.08) return q > 0.38 || m < 0 ? GILT : mod(X - t + 0.02, 0.38) < 0.06 || mod(H - 4.95, 0.5) < 0.06 ? "#3a2a1a" : PANE; }
      if (wale) return X < 4.4 && H > 3.7 ? GILT : "#93382d"; if (f < 0.13) return HULL[0];
      const tone = lim(plank(X, strake, 1), 0, 4); return H > 4.4 && X < 4.4 ? mix(HULL[Math.max(1, tone)], "#85322a", 0.6) : H < 1.5 ? mix(HULL[tone], "#47664f", 0.4) : HULL[tone];
    }
    if (mod(X, 1.1) < 0.2 && d > 0.17 && d < 0.5 && H < (T > 0 && ribN > 5 && ribN < 10 ? [2.7, 1.5, 2.15, 4.9][ribN - 6] - (d - 0.17) : top - 0.1)) return gone || T > 0 ? OAK[1 + Math.floor(grain3(x, y, z, 2) * 2)] : HULL[2];
    const D = deck(X); if (H > D - 0.17 && H < D && !(X > 4.4 && X < 10.8 && tornDeck(X, T))) return mod(T, 0.3) < 0.045 ? HULL[0] : HULL[lim(1 + plank(X, Math.floor((T + 9) / 0.3), 2), 1, 4)];
    if (H > FLOOR - 0.16 && H < FLOOR) { const u = (X - 8.05) / 1.35, v = (T + 0.35) / 1.0, e = Math.max(Math.abs(u), Math.abs(v)); if (e < 1) return e > 0.88 ? "#d9a441" : e > 0.78 ? "#8f2530" : Math.abs(mod(u * 3 + v * 2.2, 1) - 0.5) + Math.abs(mod(u * 3 - v * 2.2, 1) - 0.5) < 0.3 ? "#e8c06a" : "#a83038"; return mod(T, 0.3) < 0.045 ? OAK[0] : OAK[lim(1 + plank(X, Math.floor((T + 9) / 0.3), 5), 1, 4)]; }
    if (((X > 4.25 && X < 4.4) || (X > 11.3 && X < 11.45)) && H > FLOOR) return mod(T, 0.35) < 0.045 ? HULL[0] : H > 3.6 ? HULL[2] : OAK[2];
    return 0;
  }, { skip: (x, y, z) => { const [X, T, H] = into(x, y, z); return X < -1.1 || X > 15.2 || Math.abs(T) > 3.6 || H < -1; } });
  const tw = (p, q, r, seed, pal = PINE) => c.bar(out(...p), out(...q), r, wood(pal, seed, r)), rope = (p, q, r = 0.035, look = "#2a2420") => c.bar(out(...p), out(...q), r, look);
  // Masts, spars and rigging
  tw([13.4, 0, 5.3], [17, 0, 7.3], 0.15, 3); tw([7, -0.25, FLOOR], [7, -0.25, 13.7], 0.2, 4, HULL); tw([7.2, -0.2, 10.4], [1.2, -0.2, 13.2], 0.1, 5); tw([7.2, -0.2, 6.05], [0.3, -0.2, 7.85], 0.11, 6); tw([11.6, 0, 3.6], [11.75, 0.1, 7.7], 0.19, 7, HULL); chunk([11.4, -0.2, 7.6], [12, 0.35, 8.2], (X, T, H) => (H < 7.7 + hash(Math.floor(X * 9), Math.floor(T * 9), 1, 4) * 0.45 && Math.hypot(X - 11.75, T - 0.1) < 0.2 ? OAK[3] : 0));
  rope([7, -0.25, 13.2], [16.8, 0, 7.2]); rope([7, -0.25, 13.4], [0.2, 0, 7.2]); rope([1.3, -0.2, 13.1], [7, -0.25, 13.5]);
  for (const X of [5.6, 6.5, 7.4, 8.3]) rope([X, -2.5, 4.4], [7, -0.4, 11.1]); for (let k = 1; k < 13; k++) { const t = k / 14; rope([5.6 + 1.4 * t, -2.5 + 2.1 * t, 4.4 + 6.7 * t], [8.3 - 1.3 * t, -2.5 + 2.1 * t, 4.4 + 6.7 * t], 0.03); }
  // The lookout and the pennant
  chunk([6.2, -1.05, 11], [7.8, 0.55, 12], (X, T, H) => { const r = Math.hypot(X - 7, T + 0.25), R = 0.5 + (H - 11) * 0.22; return r > R ? 0 : H < 11.12 || r > R - 0.1 ? (Math.abs(H - 11.2) < 0.06 || H > 11.88 ? IRONLIT : mod(Math.atan2(T + 0.25, X - 7) * 3.2, 1) < 0.12 ? OAK[0] : OAK[2]) : 0; });
  { const [mx, my, mz] = out(7, -0.25, 13.6); for (let t = 0; t < 1; t += 0.008) for (let h = 0; h < 0.62 * (1 - t) + 0.06; h += 0.05) { const q = t * 1.7, sway = Math.sin(t * 7) * 0.13; c.dot((mx + q + sway) * 16, (my - q + sway) * 16, (mz - 0.12 - h - t * 0.18) * 16, h < 0.14 || t < 0.05 ? "#8f2530" : "#c43c3a"); } }
  // Living below: a table with a chart, a hammock, bottles, a chest, a stove pipe through the deck
  chunk([8.35, -1.05, FLOOR], [9.55, 0.15, 2.2], (X, T, H) => { const r = Math.hypot(X - 8.95, T + 0.45); return H > 2.04 ? (r < 0.58 ? (H > 2.14 && Math.abs(X - 9.1) < 0.33 && Math.abs(T + 0.25) < 0.24 ? (mod(X * 5 + T * 3, 1) < 0.14 ? "#a8322f" : "#efe0bb") : OAK[r > 0.5 ? 3 : 2]) : 0) : r < 0.13 || (H < FLOOR + 0.1 && r < 0.34) ? OAK[1] : 0; });
  for (let t = 0; t <= 1; t += 0.006) for (let v = -1; v <= 1; v += 0.06) { const sag = Math.sin(t * Math.PI), p = out(7.15 + 3.4 * t, -1.35 - 0.35 * t + v * 0.42 * Math.min(1, sag * 1.6), 2.85 - 0.75 * sag + v * v * 0.16); c.dot(p[0] * 16, p[1] * 16, p[2] * 16, t < 0.1 || t > 0.9 ? "#c9b38c" : mod(t * 11, 1) < 0.5 ? "#2f8f8a" : "#efe3c8"); }
  chunk([7.6, -2.3, 2.3], [10, -1.95, 2.72], (X, T, H) => { const b = mod(X, 0.26) - 0.13, r = Math.hypot(b, T + 2.08), i = Math.floor(X / 0.26); return H < 2.37 ? OAK[2] : r < (H < 2.57 ? 0.09 : 0.045) && hash(i, 1, 1, 6) > 0.2 ? { c: ["#3aa88c", "#e0913a", "#c9506a", "#5f8fd6"][i % 4], glow: 0.35, gloss: 0.5, rough: 0.1 } : 0; });
  const near = (X, T, H, reach, high, at, front = 1) => chunk([X - reach, T - reach, H], [X + reach, T + reach, H + high], (p, q, h) => at(p - X, (q - T) * front, h - H));
  near(9.95, 0.75, FLOOR, 0.5, 1, chestAt(false)); near(6.05, -0.6, FLOOR, 0.45, 0.9, kegAt(0.38, 0.82)); near(6.15, -1.5, FLOOR, 0.45, 0.9, boxAt(0.36));
  chunk([10.3, -1.6, 3.6], [10.7, -1.2, 6.1], (X, T, H) => { const r = Math.hypot(X - 10.5, T + 1.4); return H > 5.75 ? (r < 0.3 - (H - 5.75) * 0.7 ? IRON : 0) : r < 0.12 ? (mod(H, 0.6) < 0.08 ? IRONLIT : IRON) : 0; });
  // On deck: the helm, a lit skylight, goods, washing on a line
  chunk([3.9, -0.8, 6.0], [4.2, 0.8, 7.7], (X, T, H) => { const r = Math.hypot(T, H - 6.9), a = Math.atan2(H - 6.9, T), s = mod(a, Math.PI / 4); return r < 0.1 || (Math.abs(r - 0.48) < 0.06) || (r < 0.72 && Math.min(s, Math.PI / 4 - s) * r < 0.045) ? OAK[r > 0.54 ? 3 : 2] : H < 6.7 && Math.abs(T) < 0.1 ? OAK[1] : 0; });
  chunk([1.5, -0.6, 6.0], [2.9, 0.6, 6.75], (X, T, H) => { const h = H - deck(X), t = 0.62 - Math.abs(T) * 0.55; return h < 0 || h > t ? 0 : h > t - 0.1 ? (mod(X, 0.35) < 0.07 || Math.abs(T) < 0.05 || Math.abs(T) > 0.54 ? OAK[2] : { c: "#8a6232", glow: 1.5, glowColour: "#ffb255" }) : Math.abs(T) > 0.5 || X < 1.6 || X > 2.8 ? OAK[1] : 0; });
  near(0.85, 1.2, rail(1) - 0.7, 0.4, 0.8, kegAt(0.33, 0.72)); near(5.0, -1.5, 3.6, 0.45, 0.9, kegAt(0.36, 0.8)); near(12.4, 0.1, deck(12.4), 0.45, 0.8, boxAt(0.33)); near(11.6, -1.1, deck(11.6), 0.4, 0.8, kegAt(0.32, 0.7));
  rope([7.1, 0, 6.5], [11.7, 0.1, 6.4], 0.03, "#cdb88f"); for (const [at, wide, long, tone] of [[7.7, 0.62, 0.95, "#c9503f"], [8.6, 0.5, 1.15, "#efe3c8"], [9.45, 0.55, 0.9, "#3f78a8"], [10.4, 0.7, 1.05, "#e2b04a"]]) chunk([at - wide, -0.12, 5.2], [at + wide, 0.24, 6.46], (X, T, H) => { const a = Math.abs(X - at), top = 6.44 - 0.08 * Math.sin((X - 7.1) / 4.6 * Math.PI), h = top - H, off = T - 0.05 - 0.09 * Math.sin(X * 5 + H * 3); return h < 0 || h > long || Math.abs(off) > 0.045 || a > wide * (h < 0.32 ? 0.98 : 0.62) ? 0 : tint(tone, mod(X * 3 + H, 1) < 0.2 ? 0.86 : 1); });
  // Rudder, lanterns
  chunk([-0.42, -0.1, 0.4], [-0.02, 0.1, 3.0], (X, T, H) => (mod(H, 0.9) < 0.1 ? IRONLIT : HULL[2]));
  for (const [X, T, H, o] of [[9.95, -0.55, 3.0, { rope: 0.5, power: 15 }], [8.75, -0.62, 2.42, { power: 13 }], [6.35, 0.3, 5.5, { power: 11 }], [0.15, 0, 7.75, { power: 11, size: 1.35 }]]) hung(c, ...out(X, T, H), o); rope([6.9, 0.1, 6.05], [6.35, 0.3, 5.95], 0.04); tw([9.3, -0.55, 3.52], [10.9, -0.55, 3.52], 0.07, 8, OAK);
});
/** Torn canvas on the gaff, and a rag of the jib. */
const sail = () => model("sail", (c) => {
  const { out } = SHIP, cloth = (key, corner, holes, patches) => { for (let s = 0; s <= 1; s += 0.0045) for (let t = 0; t <= 1; t += 0.0045) {
    const torn = 0.97 - Math.max(0, smoothNoise(s * 8 + key, 1, 4) - 0.35) * 0.5, side = 0.99 - Math.max(0, smoothNoise(t * 9, key, 14) - 0.4) * 0.22; if (t > torn || s > side || holes.some(([a, b, r]) => Math.hypot((s - a) * 1.1, t - b) < r * (0.7 + smoothNoise(s * 16, t * 16, 5) * 0.8))) continue;
    const mix2 = (i) => (corner[0][i] * (1 - s) + corner[1][i] * s) * (1 - t) + (corner[3][i] * (1 - s) + corner[2][i] * s) * t, p = out(mix2(0), mix2(1) + 0.75 * Math.sin(t * Math.PI * 0.85 + 0.2) * Math.sin(s * Math.PI * 0.9 + 0.15), mix2(2)), patch = patches.find(([a, b, w, h]) => Math.abs(s - a) < w && Math.abs(t - b) < h);
    const seam = mod(t * 6, 1) < 0.05, k = lim(Math.floor(1.7 + smoothNoise(s * 5, t * 4, 8) * 2.6 - (seam ? 2 : 0) + (hash(Math.floor(s * 90), Math.floor(t * 90), 1, 3) - 0.5)), 0, 4), v = patch ? (Math.abs(Math.abs(s - patch[0]) - patch[2]) < 0.012 || Math.abs(Math.abs(t - patch[1]) - patch[3]) < 0.012 ? "#6b2a26" : patch[4]) : CANVAS[k]; c.dot(p[0] * 16, p[1] * 16, p[2] * 16, v);
  } };
  cloth(0, [[6.75, -0.1, 10.3], [1.5, -0.1, 12.95], [0.75, -0.1, 7.95], [6.75, -0.1, 6.35]], [[0.42, 0.7, 0.085], [0.78, 0.36, 0.05], [0.2, 0.3, 0.035]], [[0.68, 0.66, 0.075, 0.09, "#b23a34"], [0.3, 0.42, 0.055, 0.07, "#7f9a94"]]);
  cloth(5, [[9.0, 0, 11.6], [14.2, 0, 8.7], [12.3, 0, 7.3], [9.4, 0, 8.4]], [[0.5, 0.6, 0.12]], []);
});
/** A palm that leans: ringed trunk, eleven drooping fronds, a few nuts. */
const palm = (key, tall, lx, ly, seed) => model(`palm-${key}`, (c) => {
  const at = (t) => [0.5 + lx * t * t, 0.5 + ly * t * t, tall * t];
  for (let t = 0; t < 1; t += 0.004) { const [x, y, z] = at(t), r = 0.29 - 0.12 * t + 0.16 * Math.max(0, 0.1 - t) * 6, ring = mod(z, 0.32) < 0.07; for (let a = -7; a <= 7; a++) for (let b = -7; b <= 7; b++) if (Math.hypot(a, b) / 16 < r + (ring ? 0.03 : 0)) c.dot(x * 16 + a, y * 16 + b, z * 16, ring ? "#4d3b26" : ["#7d6240", "#8f7350", "#a38761"][Math.floor(hash(Math.floor(x * 16 + a), Math.floor(y * 16 + b), Math.floor(z * 8), 3) * 3)]); }
  const [tx, ty, tz] = at(1);
  for (let i = 0; i < 11; i++) {
    const an = (i / 11) * Math.PI * 2 + hash(i, seed, 1, 3) * 0.4, len = 2.7 + hash(i, seed, 2, 3) * 0.8, rise = 0.45 + hash(i, seed, 3, 3) * 0.85, dx = Math.cos(an), dy = Math.sin(an);
    for (let t = 0; t < 1; t += 0.006) { const out = len * t * (1 - 0.12 * t), z = tz + rise * Math.sin(t * 2.2) - 2.1 * t * t, px = tx + dx * out, py = ty + dy * out, wide = Math.sin(lim(t * 1.05 + 0.06, 0, 1) * Math.PI) * 0.6; for (let s = -wide; s <= wide; s += 0.05) { if (Math.abs(s) > 0.07 && mod(t * len * 5 + Math.abs(s) * 2, 1) < 0.34) continue; const k = lim(Math.floor(1 + (1 - Math.abs(s) / 0.62) * 1.6 + hash(Math.floor(t * 40), Math.floor(s * 20), i, 3) * 1.5), 0, 4); c.dot((px - dy * s) * 16, (py + dx * s) * 16, (z - Math.abs(s) * 0.6) * 16, Math.abs(s) < 0.06 ? "#a9b864" : ["#1f4c37", "#2b6545", "#3c7f50", "#579a5a", "#80ba6a"][k]); } }
  }
  for (const [a, b] of [[0.28, 0.12], [-0.2, 0.24], [0.05, -0.28], [0.2, 0.3]]) c.part([tx + a - 0.2, ty + b - 0.2, tz - 0.5], [tx + a + 0.2, ty + b + 0.2, tz - 0.06], (x, y, z) => (Math.hypot(x - tx - a, y - ty - b, z - tz + 0.27) < 0.18 ? (z > tz - 0.2 ? "#7d5d36" : "#5d4427") : 0));
});
/** The landing beside the quarter: a plank stage, a striped awning on two poles, goods and a lantern. World places. */
const landing = () => model("landing", (c) => {
  const A = SHIP.out(3.5, 2.3, 4.25), B = SHIP.out(0.35, 2.05, 4.25), C = [2.9, 1.95, 3.15], D = [6.35, 1.95, 3.05];
  c.part([2.6, -1.6, 1], [6.7, 2.3, 1.22], (x, y, z) => (mod(x, 0.41) < 0.06 || y > 2.25 - hash(Math.floor(x / 0.41), 1, 1, 6) * 0.25 ? (z < 1.06 ? PINE[0] : 0) : wood(OAK, Math.floor(x / 0.41) * 1.7)(y, Math.floor(x / 0.41) * 0.3, z)));
  for (let s = 0; s <= 1; s += 0.006) for (let t = 0; t <= 1.13; t += 0.007) { const e = Math.min(t, 1), p = [0, 1, 2].map((i) => (A[i] + (B[i] - A[i]) * s) * (1 - e) + (C[i] + (D[i] - C[i]) * s) * e), sag = 0.4 * Math.sin(e * Math.PI) + 0.1 * Math.sin(s * Math.PI * 2) ** 2 * e; if (t > 1) { p[2] -= (t - 1) * 3.2; if (t > 1.05 + 0.07 * Math.abs(Math.sin(s * Math.PI * 8))) continue; } c.dot(p[0] * 16, p[1] * 16, (p[2] - sag) * 16, mod(s * 8, 2) < 1 ? ["#ab332f", "#bd3e37"][Math.floor(hash(Math.floor(s * 99), Math.floor(t * 60), 1, 3) * 2)] : ["#e6d9ba", "#f2e9cf"][Math.floor(hash(Math.floor(s * 99), Math.floor(t * 60), 1, 3) * 2)]); }
  for (const p of [C, D]) c.bar([p[0], p[1], 1.1], [p[0], p[1], p[2] + 0.4], 0.08, wood(PINE, p[0], 0.08));
  goods(c, 3.5, 0.75, 1.22, 0.45, 0.9, kegAt(0.36, 0.8)); goods(c, 4.35, 0.55, 1.22, 0.45, 0.9, boxAt(0.36)); goods(c, 5.3, 1.3, 1.22, 0.4, 0.6, boxAt(0.36, 0.42)); for (let i = 0; i < 14; i++) { const x = 5.3 + (hash(i, 1, 1, 5) - 0.5) * 0.5, y = 1.3 + (hash(i, 2, 1, 5) - 0.5) * 0.5; c.part([x - 0.1, y - 0.1, 1.55], [x + 0.1, y + 0.1, 1.8], (a, b, h) => (Math.hypot(a - x, b - y, h - 1.67) < 0.1 ? ["#f0a33c", "#e2574a", "#9cc24f"][i % 3] : 0)); }
  hung(c, 4.4, 1.62, 2.32, { rope: 0.55, power: 12 }); hung(c, 6.42, 2.05, 2.05, { power: 7, size: 0.9 }); c.bar([6.42, 2.05, 1.1], [6.42, 2.05, 1.75], 0.09, wood(PINE, 8, 0.09));
});
/** A clinker rowing boat, 3.6 long, bow toward +x, with an oar over the side. */
const dinghy = () => model("dinghy", (c) => {
  const L = 3.6; c.part([0, -0.85, 0], [L, 0.85, 1.15], (x, y, z) => { const t = x / L, half = 0.72 * (t < 0.3 ? 0.8 + 0.2 * soft(t / 0.3) : 1 - ((t - 0.3) / 0.7) ** 2.6), top = 0.62 + 0.42 * Math.max(0, t - 0.35) ** 1.5 + (t < 0.05 ? 0.06 : 0), at = half * (0.55 + 0.45 * soft(z / 0.55)), d = at - Math.abs(y); if (d < 0 || z > top || half <= 0) return 0; if (z > top - 0.08 && d < 0.14) return "#e6d9ba"; if (d < 0.1 || z < 0.1 || x < 0.1) return z > top - 0.24 ? "#b8433a" : mod(z, 0.17) < 0.05 ? "#1f5a5e" : "#2f7f82"; return [0.32, 0.6].some((q) => Math.abs(t - q) < 0.045) && z > 0.36 && z < 0.44 ? OAK[3] : z < 0.16 ? OAK[1] : 0; });
  c.bar([0.7, 0.2, 0.62], [2.5, 1.25, 0.72], 0.04, wood(OAK, 3, 0.04)); c.bar([2.35, 1.16, 0.71], [2.95, 1.5, 0.74], 0.13, wood(OAK, 4, 0.1), 0.035); hung(c, 3.1, 0, 1.28, { power: 7, size: 0.85 });
});
/** An old anchor, half sunk, leaning back. */
const anchor = () => model("anchor", (c) => {
  const rust = (l, a, b) => ({ c: ["#4a4d57", "#5f626d", "#7d5a45"][Math.floor(hash(Math.floor(l * 9), Math.floor(a * 16), Math.floor(b * 16), 3) * 2.5)], metal: true, rough: 0.5 }), P = (u, h) => [0.5 + u * 0.707 - h * 0.12, 0.5 - u * 0.707 - h * 0.12, h];
  c.bar(P(0, 0.2), P(0, 2.7), 0.11, rust); c.bar(P(-0.62, 2.35), P(0.62, 2.35), 0.1, wood(OAK, 5, 0.1)); for (let a = 0; a < 6.3; a += 0.05) { const [x, y, z] = P(Math.cos(a) * 0.22, 2.95 + Math.sin(a) * 0.22); for (const o of [0, 1]) c.dot(x * 16 + o, y * 16, z * 16, IRONLIT); }
  for (let a = -1.35; a <= 1.35; a += 0.03) { const [x, y, z] = P(Math.sin(a) * 1.05, 1.28 - Math.cos(a) * 1.05); for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -1; k <= 1; k++) if (Math.hypot(i, j, k) < 2.2) c.dot(x * 16 + i, y * 16 + j, z * 16 + k, rust(a, i / 16, j / 16)); }
  for (const e of [-1, 1]) for (let k = 0; k < 9; k++) for (let i = -4; i <= 4; i++) if (Math.abs(i) <= 4 - k * 0.45) { const [x, y, z] = P(e * (1.1 - k * 0.035), 0.92 + k * 0.06); c.dot(x * 16 + i * 0.7, y * 16 + i * 0.7, z * 16, IRONLIT); }
  for (let t = 0; t < 1; t += 0.012) { const a = t * 11, r = 0.5 + t * 0.35; if (t < 0.8) for (const o of [0, 1]) c.dot((1.5 + Math.cos(a) * r) * 16 + o, (1.1 + Math.sin(a) * r) * 16, 1 + (t > 0.5 ? 1 : 0), ["#a98f5f", "#c4aa76"][Math.floor(t * 90) & 1]); }
});
const BARK = ["#8d8475", "#a59b89", "#bdb3a0", "#d3cab8"];
/** Stones round a fire (the fire itself stands in the middle), with two bleached logs to sit on. */
const hearth = (key, logs, more = () => {}) => model(`hearth-${key}`, (c) => {
  more(c);
  for (let i = 0; i < 11; i++) { const a = i * 0.571, x = 0.5 + Math.cos(a) * 0.86, y = 0.5 + Math.sin(a) * 0.86, r = 0.17 + hash(i, 1, 1, 4) * 0.06; if (Math.abs(x - 0.5) < 0.62 && Math.abs(y - 0.5) < 0.62) continue; c.part([x - r, y - r, 0], [x + r, y + r, r * 1.5], (p, q, z) => (Math.hypot(p - x, q - y, z * 0.75) < r ? GREYROCK[1 + (i % 3) + (z > r * 0.9 ? 1 : 0)] : 0)); }
  const log = (p, q, r, s) => { const d = q.map((v, i) => v - p[i]), n = d.reduce((k, v) => k + v * v, 0); c.part(p.map((v, i) => Math.min(v, q[i]) - r), p.map((v, i) => Math.max(v, q[i]) + r), (x, y, z) => { const t = lim(((x - p[0]) * d[0] + (y - p[1]) * d[1] + (z - p[2]) * d[2]) / n, 0, 1), m = Math.hypot(x - p[0] - d[0] * t, y - p[1] - d[1] * t, z - p[2] - d[2] * t); return z < 0 || m > r * (1 + 0.15 * Math.sin(t * 9 + s)) ? 0 : BARK[lim(Math.floor(smoothNoise(t * 14, Math.atan2(z - p[2], y - p[1] + x - p[0]) * 2, s) * 3 + grain3(x, y, z, 5) * 1.3), 0, 3)]; }); };
  logs.forEach(([p, q, r], i) => log(p, q, r, i * 3 + 2));
});
/** Shells and starfish lying about. */
const washed = (n) => model(`washed-${n}`, (c) => { const x0 = 5 + hash(n, 1, 1, 7) * 6, y0 = 5 + hash(n, 2, 1, 7) * 6; if (n % 2) for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) { const r = Math.hypot(i, j), a = Math.atan2(j, i) + n; if (r < 1.8 + 3.4 * Math.max(0, Math.cos(a * 5)) ** 1.5) { c.dot(x0 + i, y0 + j, 0, ["#e2733a", "#f08f4e"][(i + j) & 1]); if (r < 2.4) c.dot(x0 + i, y0 + j, 1, "#ffb884"); } } else for (let i = -3; i <= 3; i++) for (let j = 0; j <= 4; j++) if (Math.hypot(i, j - 0.5) < 3.9) for (let k = 0; k < 3 - (j >> 1); k++) c.dot(x0 + i, y0 + j, k, i & 1 ? "#f2c9c0" : "#fff3ea"); });

export const shipwreck = {
  title: "Beach camp in a wrecked ship",
  seed: 41,
  build(w) {
    const { wet, edge } = BAY, bed = (tone) => (x, y, z) => bedded(tone, Math.floor(hash(x, y, z, 4) * 4)), layers = (x, y, z) => bed(z > -2 ? "sand" : z === -2 ? "sandlow" : z === -3 ? "sand" : z === -4 ? "sandlow" : "reef")(x, y, z);
    const g = land(w, { a: 13.9, b: 10.2, hills: 1.3, depth: 5.5, ragged: 0.32, top: drysand, under: layers, core: layers, soil: 0, flat: [{ x: 0, y: -2, r: 6 }, { x: -3, y: 4, r: 4.4 }], rise: (x, y, up) => (edge(x + 0.5, y + 0.5) > -0.2 ? 0 : Math.max(0, up)) });
    // The bay, cut open at the rim so that the reef can be seen from the side
    const sea = []; for (const { x, y } of g.cells()) if (wet(x, y)) { const e = edge(x + 0.5, y + 0.5), deep = e < 0.08 ? 1 : e < 0.17 ? 2 : 3; for (let z = 0; z > -deep; z--) w.set(x, y, z, "water"); w.set(x, y, -deep, drysand); for (let z = -deep - 1; z > -deep - 2 - Math.floor(hash(x, y, 2, 4) * 2.4); z--) w.set(x, y, z, layers(x, y, z)); sea.push([x, y, deep]); }
    const sunk = new Map(sea.map(([x, y, d]) => [`${x}_${y}`, d])), inner = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => g(x + a, y + b) !== null), deepIn = sea.filter(([x, y, d]) => d === 3 && inner(x, y));
    for (const { x, y } of g.cells()) if (!wet(x, y) && [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => sunk.has(`${x + a}_${y + b}`))) w.set(x, y, 0, dampsand);
    const spots = [], chestAtSea = deepIn.reduce((best, p) => (p[0] + p[1] > (best ? best[0] + best[1] : -99) + 0.5 && p[0] - p[1] > 2 ? p : best), null);
    for (const [x, y] of [...deepIn].sort((p, q) => hash(p[0], p[1], 6, 4) - hash(q[0], q[1], 6, 4))) if (!spots.some(([p, q]) => Math.abs(p - x) + Math.abs(q - y) < 2) && !(chestAtSea && Math.hypot(chestAtSea[0] - x, chestAtSea[1] - y) < 1.5) && spots.length < 14) spots.push([x, y, -2]);
    for (const [x, y, z, name] of reef(spots, chestAtSea && [chestAtSea[0], chestAtSea[1], -2])) if (z < 0 && w.get(x, y, z) === "water" && inner(x, y)) w.set(x, y, z, name);
    deepIn.forEach(([x, y], i) => { if (hash(x, y, 7, 4) < 0.34 && w.get(x, y, -1) === "water") put(w, fishes(i), x, y, -1); });
    for (const [u, v] of [[3.2, 7.4], [6.8, 6.2], [9.8, 5]]) { const x = (u + v) / Math.SQRT2, y = (v - u) / Math.SQRT2; if (sunk.get(`${Math.floor(x)}_${Math.floor(y)}`) >= 2) w.light(x, y, -0.35, { power: 7, colour: "#3fe8d2" }); }
    put(w, surf(sea, g), 0, 0, 1, { keep: true });
    // The ship and the landing beside it
    put(w, landing(), 0, 0, 0, { from: 1 }); put(w, ship(), 0, 0, 0, { from: 1 }); put(w, sail(), 0, 0, 0, { keep: true });
    w.light(...SHIP.out(-1.4, 0, 4.4), { power: 7 }); w.light(...SHIP.out(2.2, 3.4, 5.4), { power: 3 });
    put(w, dinghy(), 4, 5, 1, { keep: true });
    // The camp on the sand
    w.set(-3, 3, 1, "campfire"); put(w, hearth("beach", [[[-1.6, 0.9, 0.24], [-0.9, 2.6, 0.24], 0.25], [[-0.6, -1.4, 0.24], [1.5, -1.7, 0.24], 0.24], [[-1.2, 2.2, 0.35], [-1.9, 2.9, 0.75], 0.1]]), -3, 3, 1, { keep: true }); put(w, model("spit", (c) => { goods(c, 0.5, 0.5, 0, 0.6, 1.1, chestAt(true), "s"); }), -1, 5, 1, { keep: true }); put(w, model("stores", (c) => { goods(c, 0.5, 0.5, 0, 0.45, 0.9, kegAt(0.4, 0.88)); goods(c, 1.45, 0.4, 0, 0.45, 0.9, boxAt(0.4)); goods(c, 1.35, 0.5, 0.8, 0.4, 0.6, boxAt(0.26)); }), -7, 1, 1, { keep: true });
    put(w, anchor(), -1, 8, g(-1, 8) ?? 1, { keep: true });
    put(w, palm("a", 6.4, 1.6, 0.8, 3), -9, 4, g(-9, 4) ?? 1); put(w, palm("b", 5.0, -0.9, 1.2, 7), -8, 7, g(-8, 7) ?? 1); put(w, palm("c", 6.6, 0.8, -1.2, 9), 8, -9, g(8, -9) ?? 1);
    put(w, boulder("shore1", 1.1, 0.9, 0.9, { seed: 3, cap: ["#5d7a45", "#6f8c50", "#88a060"] }), 8, -5, 1, { keep: true }); put(w, boulder("shore2", 0.8, 1.1, 0.7, { seed: 6 }), -9, 1, g(-9, 1) ?? 1, { keep: true });
    for (const { x, y, z } of g.cells()) if (!wet(x, y) && !w.has(x, y, z) && /beach|damp/.test(w.get(x, y, z - 1) ?? "")) { const r = hash(x, y, 9, 4), dune = z > 1 || edge(x + 0.5, y + 0.5) < -0.75; if (dune && r < 0.24) put(w, tuft(`dune${Math.floor(r * 30) % 4}`, { seed: Math.floor(r * 30) % 4 + 2, blades: 26, pal: ["#4f5f30", "#6c7f3c", "#93a052", "#bdb872"] }), x, y, z); else if (r > 0.94) put(w, washed(Math.floor(hash(x, y, 10, 4) * 8)), x, y, z); }
  },
};

/* ── 6. Rose chapel ────────────────────────────────────────────────────── */

const STONE = ["#676174", "#8b8599", "#a19bae", "#b7b1c2", "#d6d0df"], LEAD = "#2f2839", SLATES = ["#432c78", "#4f378b", "#5d439f", "#6c52b2"], LILAC = ["#8467c6", "#a084dc"], GOLD = { c: "#d9a441", metal: true, rough: 0.35 };
const STAIN = { gold: "#ffb52e", rose: "#ff3d74", violet: "#9b45ff", blue: "#3a62ff", pink: "#ff78b4", amber: "#ff7f33" };
const stained = (tone, k = 1) => ({ c: tint(STAIN[tone], 0.42), glow: Math.round(k * 10) / 10, glowColour: STAIN[tone], gloss: 0.12, rough: 0.1 });
const masonry = (l, z, seed = 1) => { const row = Math.floor(z * 2.3), f = z * 2.3 - row, q = l * 1.15 + (row & 1) * 0.5, i = Math.floor(q); if (f < 0.12 || q - i < 0.065) return STONE[0]; return STONE[1 + Math.floor(hash(i, row, 1, seed) * 1.7 + (f > 0.86 ? 0.8 : 0) + hash(Math.floor(l * 16), Math.floor(z * 16), 2, seed) * 0.8)]; };
/** Scale tiles laid in a pattern of diamonds. plane(x, y, z) gives [along, down from the ridge, depth under the surface]. */
const tiled = (c, lo, hi, plane, { diamonds = true } = {}) => c.part(lo, hi, (x, y, z) => {
  const p = plane(x, y, z); if (!p) return 0; const [along, down, under] = p, H = 0.34, W = 0.28, j = Math.floor(down / H), i0 = along / W + (j & 1) * 0.5, i = Math.floor(i0), g = Math.abs(i0 - i - 0.5), f = down / H - j; if (under < -(f > 0.75 && g > 0.32 ? 0 : 0.01 + 0.09 * f) || under > 0.3) return 0; if (under > 0.14) return LEAD; if (g > 0.44 && f > 0.25) return tint(SLATES[0], 0.7);
  const u = (i + 0.5 - (j & 1) * 0.5) * W / 2.24, v = ((j + 0.5) * H) / 2.72, A = Math.abs(mod(u + v, 1) - 0.5), B = Math.abs(mod(u - v, 1) - 0.5), n = hash(i, j, 1, 8); if (diamonds && A < 0.075 && B < 0.075) return f > 0.7 ? "#eabf60" : "#cf9a3c"; if (diamonds && (A < 0.088 || B < 0.088)) return LILAC[f > 0.7 ? 1 : 0];
  return SLATES[lim(Math.floor(n * 2.6 + (f > 0.75 ? 1 : 0)), 0, 3)];
});
const ROSE = { R: 2.8, y: -2, z: 6.5 };
/** The rose window, measured from its middle: null outside, "ring", "lead", or a coloured glass. Gold heart, eight petals, sixteen lancets, sixteen eyes. */
function roseAt(u, v) {
  const r = Math.hypot(u, v), a = mod(Math.atan2(v, u), Math.PI * 2), T = Math.PI * 2, R = ROSE.R - 0.34; if (r > ROSE.R) return null; if (r > R) return "ring"; if (r > R - 0.05) return "lead";
  if (r < 0.42) return r < 0.2 ? stained("gold", 1.7) : mod((a * 8) / T, 1) < 0.1 ? "lead" : stained("amber", 1.3); if (r < 0.48) return "lead";
  const q8 = T / 8, k8 = Math.round(a / q8) % 8, t8 = a - Math.round(a / q8) * q8, s8 = Math.abs(Math.sin(t8) * r);
  if (r < 1.2) { const w = r < 0.92 ? 0.06 + (r - 0.48) * 0.58 : 0.315 * Math.sqrt(lim(1 - ((r - 0.92) / 0.27) ** 2, 0, 1)); return Math.abs(s8 - w) < 0.032 ? "lead" : s8 < w ? stained(k8 % 2 ? "rose" : "pink", 1.35 - r * 0.2) : stained("violet", 0.8); } if (r < 1.27) return "lead";
  const q = T / 16, k = Math.round(a / q) % 16, t = a - Math.round(a / q) * q, s = Math.abs(Math.sin(t) * r), t2 = mod(a, q) - q / 2, eye = Math.hypot(r * Math.cos(t2) - 2.2, r * Math.sin(t2)); if (eye < 0.2) return eye > 0.15 ? "lead" : stained(Math.floor(a / q) % 2 ? "gold" : "rose", 1.35);
  const w = r < 1.78 ? r * 0.195 - 0.02 : 0.327 * Math.sqrt(lim(1 - ((r - 1.78) / 0.5) ** 2, 0, 1)); if (Math.abs(s - w) < 0.034) return "lead"; if (s < w) return Math.abs(r - 1.6) < 0.03 ? "lead" : r < 1.6 ? stained(k % 2 ? "violet" : "rose", 1.2) : stained(k % 2 ? "blue" : "violet", 1.15); return stained("blue", 0.75);
}
const RIDGE = 11.8, PITCH = 1.35, roofplane = (x, y, z) => { const l = Math.abs(y + 2), S = Math.hypot(1, PITCH); return l > 4.95 ? null : [x + 30, (l + PITCH * (RIDGE - z)) / S, (RIDGE - l * PITCH - z) / S]; };
const ridgecap = (c, x0, x1) => c.part([x0, -2.25, RIDGE - 0.12], [x1, -1.75, RIDGE + 0.62], (x, y, z) => { const h = z - RIDGE, l = Math.abs(y + 2); if (h < 0.2) return Math.hypot(l, h * 0.9) < 0.21 ? LILAC[mod(x, 0.6) < 0.1 ? 0 : 1] : 0; const m = Math.abs(mod(x, 0.6) - 0.3); return l < 0.05 && (h < 0.27 || (m < 0.04 && h < 0.6) || Math.abs(Math.hypot(m, h - 0.42) - 0.11) < 0.04) ? GOLD : 0; });
/** The front: a gabled wall whose face stands at x = 3, with the rose, the portal under it, niches and a gold cross-flower on top. World places. */
const facade = () => model("facade", (c) => {
  c.part([2, -7, 1], [3.55, 3, 13], (x, y, z) => {
    const u = y - ROSE.y, l = Math.abs(u), top = RIDGE + 0.55 - l * PITCH; if (z > top || l > 4.55 || (x < 2.5 && z > RIDGE - l * PITCH - 0.2)) return 0; if (z > top - 0.42) return x < 3.32 ? STONE[z > top - 0.12 ? 4 : z < top - 0.34 ? 1 : 3] : 0;
    const v = z - ROSE.z, r = Math.hypot(u, v), pane = roseAt(u, v), zz = z - 1.05;
    if (pane) { if (pane === "ring") { const e = r - (ROSE.R - 0.36); return x < (e < 0.1 || e > 0.27 ? 3.34 : 3.18) ? (e < 0.1 || e > 0.27 ? STONE[4] : mod(Math.atan2(v, u) * 32 / Math.PI, 2) < 0.9 ? GOLD : STONE[1]) : 0; } return pane === "lead" ? (x < 2.94 ? LEAD : 0) : x < 2.88 ? pane : 0; }
    if (lancet(u, zz, 0.72, 0.95)) { if (x > 1.98 + 0.2) return z < 1.1 ? { c: "#d9b98a", glow: 0.5, glowColour: "#ffb25a" } : 0; const k = Math.round(lim(1.5 - zz * 0.42 - l * 0.5, 0.3, 1.5) * 8) / 8; return mod(l + 0.06, 0.36) < 0.05 ? { c: "#5a3a20", glow: 0.25, glowColour: "#ffa040" } : { c: "#a8763a", glow: k, glowColour: zz > 1.4 ? "#ff9a48" : "#ffc070" }; }
    if (lancet(u, zz, 0.86, 0.97)) return x < 2.55 ? STONE[4] : 0; if (lancet(u, zz, 1.02, 0.99)) return x < 2.85 ? STONE[2] : 0; if (lancet(u, zz, 1.16, 1.01)) return x < 3.12 ? GOLD : 0; if (lancet(u, zz, 1.36, 1.03)) return x < 3.36 ? STONE[z > 2.05 ? 4 : 3] : 0;
    for (const n of [-2.75, 2.75]) { if (lancet(u - n, z - 1.75, 0.42, 0.7)) return x < 2.6 ? "#5a5166" : 0; if (lancet(u - n, z - 1.65, 0.54, 0.76)) return x < 3.12 ? STONE[4] : 0; }
    const q = Math.hypot(u, z - 10.15), foil = Math.min(...[0, 1, 2, 3].map((i) => Math.hypot(u - 0.17 * Math.cos(i * 1.571), z - 10.15 - 0.17 * Math.sin(i * 1.571)))); if (q < 0.44) return foil < 0.17 ? (x < 2.75 ? stained("gold", 1.2) : 0) : x < 2.98 ? LEAD : 0; if (q < 0.55) return x < 3.12 ? STONE[4] : 0;
    if (z < 1.55) return x < 3.2 ? masonry(u + 20, z, 3) : 0; if (Math.abs(z - 3.62) < 0.09) return x < 3.16 ? STONE[4] : 0; return x < 3 ? masonry(u + 20, z, 3) : 0;
  });
  // Two oak doors, folded back
  for (const e of [-1, 1]) c.part([3.02, -2 + e * 0.8 - 0.07, 1.06], [3.8, -2 + e * 0.8 + 0.07, 3.4], (x, y, z) => { const l = 0.74 - (x - 3.04), zz = z - 1.05; if (l < 0 || !lancet(Math.max(0, l - 0.02), zz, 0.74, 0.95)) return 0; return Math.abs(zz - 0.45) < 0.06 || Math.abs(zz - 1.15) < 0.06 ? GOLD : mod(x - 3.04, 0.19) < 0.035 ? "#2e1c18" : ["#5a3324", "#6b3e2b", "#7c4a33"][Math.floor(grain3(x, y, z, 5) * 1.4 + hash(Math.floor((x - 3.04) / 0.19), e + 2, 1, 4) * 1.6)]; });
  tiled(c, [2, -7, 4.8], [2.5, 3, RIDGE + 0.2], roofplane); ridgecap(c, 2, 2.5);
  for (const e of [-1, 1]) for (let l = 0.62; l < 4.2; l += 0.6) { const z0 = RIDGE + 0.62 - l * PITCH, y0 = -2 + e * l; c.part([2.6, y0 - 0.2, z0 - 0.2], [3.2, y0 + 0.2, z0 + 0.25], (x, y, z) => (Math.hypot(x - 2.9, y - y0, (z - z0) * 0.85) < 0.18 ? STONE[4] : 0)); }
  c.bar([2.9, -2, RIDGE + 0.5], [2.9, -2, RIDGE + 1.5], 0.06, GOLD); c.part([2.7, -2.4, RIDGE + 0.95], [3.1, -1.6, RIDGE + 1.75], (x, y, z) => { const a = Math.atan2(z - RIDGE - 1.33, y + 2), r = Math.hypot(y + 2, z - RIDGE - 1.33); return Math.abs(x - 2.9) < 0.07 && r < 0.17 + 0.2 * Math.abs(Math.cos(a * 2)) ? GOLD : 0; });
});
/** An eight-sided turret with lit slits and a tiled cap. */
const turret = () => model("turret", (c) => {
  c.part([-1.05, -1.05, 0], [1.05, 1.05, 8.6], (x, y, z) => { const a = Math.atan2(y, x), st = Math.PI / 4, m = mod(a + st / 2, st) - st / 2, r = Math.hypot(x, y) * Math.cos(m), R = z < 0.55 ? 0.92 : z > 8.2 ? 0.98 : z > 7.9 ? 0.88 : Math.abs(z - 4.2) < 0.08 ? 0.86 : 0.76; if (r > R) return 0; const f = Math.round(a / st), l = Math.tan(m) * r; if (z > 7.9 || Math.abs(z - 4.2) < 0.08) return STONE[z > 8.45 ? 4 : 3]; if (f >= 0 && f <= 2 && lancet(l, z - 5.4, 0.13, 1.1)) return r < 0.55 ? stained("amber", 1.3) : 0; if (f >= 0 && f <= 2 && lancet(l, z - 5.3, 0.21, 1.15)) return STONE[4]; return Math.abs(l) > r * 0.36 ? STONE[3] : masonry(f * 3 + l + 9, z, 5); });
  c.part([-1.2, -1.2, 8.5], [1.2, 1.2, 12], (x, y, z) => { const a = Math.atan2(y, x), st = Math.PI / 4, m = mod(a + st / 2, st) - st / 2, r = Math.hypot(x, y) * Math.cos(m), h = z - 8.5, R = 1.08 * (1 - h / 3.4) + 0.05 * (1 - mod(h, 0.3) / 0.3); if (r > R || h > 3.35) return 0; if (Math.abs(Math.tan(m) * r) > R * 0.36) return LILAC[0]; const j = Math.floor(h / 0.3); return j % 4 === 1 ? LILAC[1] : SLATES[Math.floor(hash(j, Math.floor((Math.tan(m) * r + 2) * 5 + (j & 1) * 0.5), 1, 4) * 3.4)]; });
  c.part([-0.2, -0.2, 11.7], [0.2, 0.2, 12.6], (x, y, z) => (Math.hypot(x, y, (z - 11.95) * 1.1) < 0.18 || (Math.hypot(x, y) < 0.05 && z > 11.7) ? GOLD : 0));
});
/** The long side: stained windows in pairs, a plinth, and a table of little arches under the eaves. The face stands at y = 2. */
const naveside = () => model("naveside", (c) => c.part([-8, 1, 1], [2.1, 2.4, 5.3], (x, y, z) => {
  const bay = [-5.65, -2.55, 0.55].reduce((b, m) => (Math.abs(x - m) < Math.abs(x - b) ? m : b)), l = x - bay, zz = z - 1.95;
  if (z > 4.72) return y < (z > 5 ? 2.36 : 2.26) ? STONE[z > 5.1 ? 4 : 3] : 0; if (z > 4.42 && y > 2) return y < 2.2 && Math.hypot(mod(x, 0.42) - 0.21, z - 4.42) > 0.15 ? STONE[2] : 0;
  if (lancet(l, zz, 0.68, 1.2)) { const m = Math.abs(l), eye = Math.hypot(l, zz - 1.72); if (y > 1.72) return 0; if (m < 0.045 && zz < 1.5) return STONE[1]; if (eye < 0.24) return y > 1.6 ? 0 : eye > 0.19 ? LEAD : stained("gold", 1.2); if (zz > 1.42 && !lancet(m - 0.35, zz, 0.28, 1.05)) return LEAD; const p = Math.abs(mod(m * 3.2 + zz * 2.1, 1) - 0.5), q = Math.abs(mod(m * 3.2 - zz * 2.1, 1) - 0.5); return p < 0.07 || q < 0.07 ? LEAD : stained(["rose", "violet", "pink", "blue", "violet"][Math.floor(hash(Math.floor(m * 3.2 + zz * 2.1), Math.floor(m * 3.2 - zz * 2.1 + 40), 1, 6) * 5)], 1.1); }
  if (lancet(l, zz + 0.12, 0.84, 1.26)) return y < 2.14 ? STONE[4] : 0; if (z < 1.5) return y < 2.2 ? masonry(x + 30, z, 4) : 0; return y < 2 ? masonry(x + 30, z, 4) : 0;
}));
/** A flying buttress: a stepped pier out in the garden, a pinnacle on it, and an arch leaping to the wall. x = 0 is its middle, the wall stands at y = 0. */
const flyer = () => model("flyer", (c) => {
  c.part([-0.45, 0, 0], [0.45, 2.9, 5.6], (x, y, z) => {
    const l = Math.abs(x), low = z < 1.7 - lim(y - 2.35, 0, 1) * 1.1, outer = z < 0.4 ? 2.85 : low ? 2.7 : 2.3, half = z < 0.4 ? 0.42 : 0.32;
    if (y > 1.45 && y < outer && z < 3.7) return l < half ? (z < 1.72 && z > 1.55 - lim(y - 2.35, 0, 1) * 1.1 && y > 2.3 ? STONE[4] : masonry(y * 1.3 + x + 9, z, 6)) : 0;
    if (z >= 3.7 && z < 3.86) return l < 0.42 && y > 1.36 && y < 2.42 ? STONE[4] : 0; if (z >= 3.86) { const h = z - 3.86, d = Math.max(l, Math.abs(y - 1.89)), R = h < 0.35 ? 0.3 : 0.3 * (1 - (h - 0.35) / 1.15); if (d < R) return h < 0.35 ? STONE[2] : mod(h, 0.3) < 0.08 ? STONE[4] : STONE[3]; if (Math.hypot(x, y - 1.89, (h - 1.5)) < 0.12) return GOLD; }
    const t = (1.45 - y) / 1.45, crest = 3.15 + 0.85 * t, belly = 2.35 + 1.25 * Math.sqrt(lim(1 - (1 - t) ** 2, 0, 1)); return y <= 1.45 && l < 0.24 && z < crest && z > belly ? (z > crest - 0.13 ? STONE[4] : masonry(y * 1.6 + 3, z, 7)) : 0;
  });
});
const chapelroof = () => model("chapelroof", (c) => {
  tiled(c, [-8.6, -7, 4.8], [2, 3, RIDGE + 0.2], roofplane); ridgecap(c, -8.7, 2);
  c.part([-8.6, 2.75, 4.95], [2.1, 3.02, 5.32], (x, y, z) => (z < RIDGE - (y + 2) * PITCH + 0.05 ? STONE[z > 5.2 ? 4 : 2] : 0));
  // Dormers with lit windows, one over each bay
  for (const m of [-5.65, -2.55, 0.55]) c.part([m - 0.85, -1.4, 7.1], [m + 0.85, 1.3, 9.7], (x, y, z) => { const l = Math.abs(x - m), cap = 9.45 - l * 1.75; if (z > cap || z < RIDGE - (y + 2) * PITCH - 0.1) return 0; if (z > cap - 0.26 && y < 1.26) return y > 1.12 ? STONE[4] : (Math.floor((cap - z) * 9 + y * 3.4) & 1) ? SLATES[2] : SLATES[3]; if (l > 0.56 || y > 1.1) return 0; return lancet(x - m, z - 7.45, 0.27, 0.7) ? (y < 0.9 ? stained("gold", 1.3) : 0) : y > 0.86 ? (lancet(x - m, z - 7.36, 0.37, 0.74) ? STONE[4] : STONE[2]) : STONE[1]; });
  // The bell turret on the ridge
  const X = -3.6; c.part([X - 0.75, -2.75, RIDGE - 1], [X + 0.75, -1.25, RIDGE + 3.6], (x, y, z) => {
    const h = z - RIDGE, a = Math.abs(x - X), b = Math.abs(y + 2), d = Math.max(a, b); if (h < 0.45) return d < 0.62 ? STONE[h > 0.33 ? 4 : 2] : 0; if (h < 1.35) return d < 0.5 && Math.min(a, b) > 0.33 ? STONE[3] : Math.hypot(a, b) < 0.13 + 0.16 * lim(1.05 - h, 0, 0.4) * 2.4 && h > 0.62 && h < 1.08 ? GOLD : h > 1.2 && d < 0.5 && !lancet(Math.min(a, b), h - 0.45, 0.33, 0.42) ? STONE[3] : 0;
    if (h < 1.48) return d < 0.64 ? STONE[4] : 0; const R = 0.62 * (1 - (h - 1.48) / 1.75); return d < R ? (Math.min(a, b) > R - 0.09 ? LILAC[1] : mod(h, 0.5) < 0.14 ? LILAC[0] : SLATES[1 + Math.floor(hash(Math.floor(h * 5), Math.floor((a - b + 4) * 5), 1, 4) * 2.6)]) : Math.hypot(a, b) < 0.05 && h > 3 && h < 3.55 ? GOLD : 0;
  }); c.lamp(X, -2, RIDGE + 1.18, { power: 3, radius: 0.1 });
});
/** The covered walk: five pointed arches on slender columns, open toward +x, tiled above, lit from inside. Front at x = 2.4. */
const cloister = () => model("cloister", (c) => {
  const L = 7.6, bays = 5, W = L / bays;
  c.part([0, 0, 0], [2.75, L, 3.35], (x, y, z) => {
    const end = y > L - 0.3, m = mod(y, W) - W / 2; if (z < 0.22) return x < 2.72 ? (mod(x * 1.4, 1) < 0.05 || mod(y * 1.4 + Math.floor(x * 1.4) * 0.5, 1) < 0.05 ? STONE[0] : STONE[2 + (hash(Math.floor(x * 1.4), Math.floor(y * 1.4 + Math.floor(x * 1.4) * 0.5), 1, 5) < 0.5 ? 1 : 0)]) : 0;
    if (x < 0.3) return lancet(m, z - 0.5, 0.5, 1.2) ? (x < 0.16 ? "#57506a" : 0) : masonry(y + 40, z, 8);
    const arch = (l, d, half) => { if (z > 3.12) return STONE[4]; if (lancet(l, z - 0.22, half, 1.35)) return 0; if (z < 1.62) { const q = Math.hypot(Math.abs(l) - half - 0.11, d); return z < 0.4 ? (q < 0.19 ? STONE[3] : 0) : z > 1.44 ? (q < 0.2 ? STONE[4] : 0) : q < 0.1 ? STONE[4] : 0; } return Math.abs(d) < 0.16 ? (lancet(l, z - 0.22, half + 0.12, 1.4) && Math.abs(d) < 0.17 ? STONE[4] : masonry(l + 12, z, 9)) : 0; };
    if (x > 2.15 && x < 2.5) return arch(m, x - 2.33, W / 2 - 0.11); if (end && y < L - 0.02) return x < 2.5 ? arch(x - 1.3, y - L + 0.16, 0.86) : 0; return 0;
  });
  const S = Math.hypot(1, 0.62); tiled(c, [0, -0.1, 3], [2.95, L + 0.2, 5.4], (x, y, z) => [y + 60, (x + 0.62 * (5.1 - z)) / S, (5.1 - 0.62 * x - z) / S]); c.part([-0.02, -0.1, 3.3], [0.22, L + 0.2, 5.3], (x, y, z) => (z > 5.12 ? STONE[4] : masonry(y + 40, z, 8)));
  for (const y of [W * 1.5, W * 3.5]) hung(c, 1.3, y, 2.55, { rope: 0.75, power: 13 });
});
/** A well under its own little roof: ring, posts, windlass, bucket. The middle is at (0, 0). */
const well = () => model("well", (c) => {
  c.part([-1.2, -1.2, 0], [1.2, 1.2, 0.95], (x, y, z) => { const r = Math.hypot(x, y), a = Math.atan2(y, x); if (z < 0.14) return r < 1.18 ? STONE[2] : 0; if (r > 1.02) return 0; if (r < 0.74) return z < 0.62 ? { c: "#8fb0d8", metal: true, rough: 0 } : 0; return z > 0.8 ? (r > 0.68 ? STONE[mod(a * 2.9, 1) < 0.07 ? 1 : 4] : 0) : masonry(a * 1.02 + 9, z * 1.15, 11); });
  for (const y of [-0.9, 0.9]) c.bar([0, y, 0.8], [0, y, 2.5], 0.09, wood(PINE, y + 2, 0.09)); c.bar([0, -1.05, 1.75], [0, 1.2, 1.75], 0.09, wood(OAK, 3, 0.09)); c.part([-0.2, -0.45, 1.55], [0.2, 0.45, 1.95], (x, y, z) => (Math.hypot(x, z - 1.75) < 0.17 ? (mod(y, 0.125) < 0.0625 ? "#b8a070" : "#8c784f") : 0)); c.bar([0, 1.2, 1.75], [0.25, 1.2, 1.5], 0.04, IRON); c.bar([0.16, 0.1, 1.05], [0.16, 0.1, 1.7], 0.03, "#b8a070");
  c.part([-0.14, -0.2, 0.62], [0.46, 0.4, 1.1], (x, y, z) => { const r = Math.hypot(x - 0.16, y - 0.1); return r < 0.2 + (z - 0.62) * 0.12 && (r > 0.15 || z < 0.72) ? (Math.abs(z - 0.95) < 0.04 ? IRONLIT : OAK[2]) : 0; });
  tiled(c, [-1.25, -1.3, 2.2], [1.25, 1.3, 3.6], (x, y, z) => { const l = Math.abs(x); return [y + 20, (l + 3.4 - z) / 1.414, (3.4 - l - z) / 1.414]; }, { diamonds: false }); c.part([-0.12, -1.35, 3.3], [0.12, 1.35, 3.52], () => LILAC[1]); c.part([-1, -0.94, 2.3], [1, 0.94, 3.2], (x, y, z) => (Math.abs(y) > 0.86 && z < 3.25 - Math.abs(x) ? OAK[1] : 0));
});
/** A few candles of different heights, burnt down unevenly. One light serves them all. */
const candles = (n) => model(`candles-${n}`, (c) => {
  const count = 5 + (n % 3); for (let i = 0; i < count; i++) { const a = i * 2.4 + n, r = i ? 1.6 + hash(i, n, 1, 3) * 3.6 : 0, x = 8 + Math.cos(a) * r, y = 8 + Math.sin(a) * r, h = 3 + Math.floor(hash(i, n, 2, 3) * 5) + (i ? 0 : 3); for (let k = 0; k < h; k++) for (const [p, q] of k < 1 ? [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [2, 1], [0, 2], [1, -1]] : [[0, 0], [1, 0], [0, 1], [1, 1]]) c.dot(x + p, y + q, k, { c: k > h - 2 ? "#ffedc9" : "#e6d6bb", glow: k > h - 3 ? 0.9 : 0.1, glowColour: "#ffb866" }); c.dot(x, y, h, EMBERCORE); c.dot(x + 1, y + 1, h, EMBERCORE); c.dot(x, y, h + 1, EMBERCORE); }
  c.lamp(0.5, 0.5, 0.66, { power: 5.5, radius: 0.18, colour: "#ffad52" });
});
/** A clipped bed: low hedge round lavender and pale roses. */
const bower = (key, wx, wy, seed) => model(`bower-${key}`, (c) => {
  const HEDGE = ["#1f3d2c", "#2a5038", "#366445", "#467a54"]; c.part([0, 0, 0], [wx, wy, 0.62], (x, y, z) => { const e = Math.min(x, wx - x, y, wy - y), n = smoothNoise3(x * 5, y * 5, z * 5, seed); if (e > 0.34) return z < 0.12 ? "#2f2536" : 0; return z < 0.42 + n * 0.16 && e > 0.02 + n * 0.05 ? HEDGE[lim(Math.floor(n * 3 + grain3(x, y, z, 6) * 1.6 + (z > 0.4 ? 0.6 : -0.3)), 0, 3)] : 0; });
  for (let x = 0.44; x < wx - 0.4; x += 0.17) for (let y = 0.44; y < wy - 0.4; y += 0.17) { const i = Math.floor(x * 16 + hash(Math.floor(x * 9), Math.floor(y * 9), 1, seed) * 2), j = Math.floor(y * 16 + hash(Math.floor(x * 9), Math.floor(y * 9), 2, seed) * 2), pale = smoothNoise(x * 1.4, y * 1.4, seed + 3) > 0.6, h = (pale ? 6 : 8) + Math.floor(hash(i, j, 3, seed) * 5); for (let k = 1; k < h; k++) { const head = k > h - (pale ? 2 : 6); c.dot(i, j, k, head ? (pale ? "#ffe9f2" : ["#7d55d6", "#9a75ea", "#c0a2fa"][(k + i) % 3]) : "#3f6b46"); if (head && (pale || k & 1)) { c.dot(i + 1, j, k, pale ? "#ffc9dd" : "#8b63e0"); c.dot(i, j + 1, k, pale ? "#fff6fa" : "#a883f0"); } } }
});
const GLADE = ["#1f3a30", "#294a3a", "#345a45", "#416c51", "#578562"], PETAL = ["#b592f0", "#d9b8fa", "#f3c6e6"];
/** Dark turf strewn with petals; `full` says how thickly. */
const glade = (v, full) => defineBlock(`frontier-glade-${v}-${full}`, {
  side: (x, y) => { const edge = 4 + Math.floor(hash(x, v, 1, 71) * 4); return y < edge ? { p: tint(GLADE[lim(Math.floor(hash(x, y, v, 72) * 3.4) + (y < 1 ? 1 : 0), 0, 4)], y === edge - 1 ? 0.75 : 1), h: 1.3 } : { p: ["#2e2430", "#3a2d3b", "#473748", "#554355"][Math.floor(smoothNoise((x + v * 7) / 3, y / 2.4, 73) * 2.6 + hash(x, y, v, 74) * 1.4)], h: hash(x, y, v, 75) }; },
  top: (x, y) => { if (hash(x >> 1, y, v, 76) < 0.02 + full * 0.07) return { p: PETAL[Math.floor(hash(x >> 1, y, v, 77) * 3)], h: 1.4 }; const n = smoothNoise((x + v * 16) / 4, y / 4, 78) * 0.5 + hash(x, y, v, 79) * 0.5; return { p: GLADE[lim(Math.floor(n * 5), 0, 4)], h: n * 1.4 }; },
});
/** Flagstones of the court. The window throws its colours over them while there is light behind it. */
const flag = (x, y) => defineBlock(`frontier-flag-${x + 50}-${y + 50}`, { side: (a, b) => masonry(a / 16 + x + y + 60, 3 - b / 16, 12), top: (a, b) => {
  const X = x + (a + 0.5) / 16, Y = y + (b + 0.5) / 16, row = Math.floor(X * 1.25), q = Y * 1.05 + (row & 1) * 0.5, i = Math.floor(q), joint = X * 1.25 - row < 0.06 || q - i < 0.055, base = joint ? "#38493f" : STONE[1 + Math.floor(hash(row, i, 1, 13) * 2 + hash(a, b, x * 7 + y, 13) * 0.9)];
  let sum = [0, 0, 0], n = 0; for (const [p, r] of [[0, 0], [0.09, 0.03], [-0.09, -0.03], [0.03, -0.09], [-0.03, 0.09]]) { const g = roseAt(Y + 2 + p, (X - 8.05) / 1.02 + r); if (g && g.glowColour) { const v = rgb(g.glowColour); sum = sum.map((s, k) => s + v[k]); n++; } } const paint = n ? { c: base, glow: Math.round(n * 0.085 * 10 * (joint ? 0.6 : 1)) / 10 * 0.95, glowColour: hex(sum.map((s) => Math.round(s / n / 48) * 48)) } : base; return { p: paint, h: joint ? -1.3 : hash(a, b, 3, 13) * 0.5 };
} });
BEDS.dusk = ["#39324a", "#4f4765", "#645a7c", "#796e92", "#938ab0"]; BEDS.dim = ["#2b2638", "#3d374d", "#4e4660", "#5f5672", "#756c8a"];
const WISTERIA = ["#553a94", "#7450bb", "#9672da", "#b999ee", "#e0cffb"];

export const rosechapel = {
  title: "Moonlit chapel with a rose window",
  seed: 52,
  build(w) {
    const trees = [[8, -8, "right", { seed: 5, tall: 4.7, spread: 3.2, drop: 4.1 }], [-10, -3, "left", { seed: 11, tall: 5.6, spread: 3.0, drop: 4.2 }]];
    const layers = (x, y, z) => bedded(z % 3 === 0 ? "dim" : "dusk", Math.floor(hash(x, y, z, 4) * 4)), g = land(w, { a: 14.9, b: 10.2, hills: 0.5, depth: 5.2, ragged: 0.34, under: layers, core: layers, soil: 0, top: (x, y, z) => { const near = Math.min(...trees.map(([a, b]) => Math.hypot(x - a, y - b))); return glade(Math.floor(hash(x, y, z, 6) * 4), near < 3.6 ? 3 : near < 5.5 ? 1 : 0); }, flat: [{ x: -3, y: -2, r: 7 }, { x: -5, y: 6, r: 6.2 }, { x: 6, y: -2, r: 4.6 }, { x: 0, y: 8, r: 3 }, { x: 3, y: 4, r: 3.4 }] });
    w.box(-8, -6, 1, 1, 0, 4, "hewn"); w.box(-8, -4, 5, 1, 0, 7, "deep"); put(w, naveside()); put(w, chapelroof(), 0, 0, 0, { keep: true }); put(w, facade());
    put(w, turret(), 3, -6, 1); put(w, turret(), 3, 3, 1); for (const x of [-7, -4, -1]) put(w, flyer(), x, 2, 1, { keep: true });
    w.light(5.6, -2, 6.3, { power: 4, colour: "#ff6fa0" }); w.light(4.3, -2, 2.6, { power: 6 }); w.light(-5.6, 3.1, 3.4, { power: 3, colour: "#ff78c0" }); w.light(-2.5, 3.1, 3.4, { power: 3, colour: "#b87bff" });
    // The court and the garden paths
    const paved = new Set(), pave = (x, y) => { const z = g(x, y); if (z === null) return; w.set(x, y, z - 1, flag(x, y)); paved.add(`${x}_${y}`); }; for (const { x, y } of g.cells()) if (x >= 3 && Math.hypot((x - 7) / 4.6, (y + 2) / 4.1) < 1) pave(x, y);
    for (let x = -8; x <= 4; x++) pave(x, 7); for (let y = 5; y <= 11; y++) pave(-4, y); for (let y = 1; y <= 7; y++) pave(4, y); for (let x = -8; x <= 4; x++) pave(x, 5);
    put(w, cloister(), -11, 2, 1); put(w, well(), -3, 8, 1);
    for (const [x, y, wx, wy, k] of [[-8, 6, 3, 1, 1], [-8, 8, 3, 2, 2], [-1, 8, 3, 2, 3], [0, 6, 3, 1, 4]]) if ([0, wx - 1].every((a) => [0, wy - 1].every((b) => g(x + a, y + b) === 1))) put(w, bower(`${wx}-${wy}-${k}`, wx, wy, k), x, y, 1, { keep: true });
    for (const [x, y, k] of [[4, -4, 1], [4, 0, 2], [9, -5, 3], [9, 1, 4], [-5, 5, 5], [2, 5, 6], [-2, 10, 7], [5, 5, 8]]) if (g(x, y) !== null) put(w, candles(k), x, y, g(x, y), { keep: true });
    for (const [x, y, key, o] of trees) { const z = g(x, y) ?? 1; put(w, weeper(`lilac-${key}`, { ...o, pal: WISTERIA, bark: ["#2c2230", "#3c2f41", "#4e3e52", "#645066"] }), x, y, z, { keep: true }); w.light(x + 1.4, y + 1.3, z + 3.2, { power: 4, colour: "#ffb98a" }); }
    for (const { x, y, z } of g.cells()) if (!w.has(x, y, z) && !paved.has(`${x}_${y}`) && hash(x, y, 9, 4) < 0.16) put(w, tuft(`lav${Math.floor(hash(x, y, 8, 4) * 3)}`, { seed: Math.floor(hash(x, y, 8, 4) * 3) + 5, blades: 18, tall: 0.75, spread: 0.36, pal: ["#2f5540", "#3f7050", "#7d5ad0", "#b193f2"] }), x, y, z);
    w.hangings(g, 0.22);
  },
};
