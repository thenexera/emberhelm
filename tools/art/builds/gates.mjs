import { stairs, slab, slope, layer, sheet, post, beam, fence, wall, pane, banner, minecart, defineShape, defineBlock, hash, smoothNoise, smoothNoise3 } from "../world.mjs";

/* ── Gateways: six places where separate lands are joined ──────────────────
   Two helpers carry most of the sculpting: Fine carves in cubes a sixteenth of a block wide across as many
   cells as a thing needs, and land() lays ground of any outline. Fractions are in blocks: block 0 runs from 0 to 1. */

const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const pickTone = (list, k) => list[clamp(Math.floor(k * list.length), 0, list.length - 1)];
/** A speckled tone from a list that runs dark to light. */
const grain = (list, X, Y, Z, seed = 1, big = 5) => pickTone(list, 0.12 + smoothNoise3(X / big, Y / big, Z / big, seed) * 0.6 + hash(X, Y, Z, seed) * 0.28);

class Fine {
  constructor(w, tag) { this.w = w; this.tag = tag; this.cells = new Map(); }
  /** fn(x, y, z, X, Y, Z) for every small cube between two corners: undefined leaves it, 0 clears it, true shows the texture of `like`, anything else is a paint. */
  shape([x0, y0, z0], [x1, y1, z1], fn, like = null) {
    const lo = [x0, y0, z0].map((v) => Math.floor(v * 16 + 1e-6)), hi = [x1, y1, z1].map((v) => Math.ceil(v * 16 - 1e-6) - 1);
    for (let cz = lo[2] >> 4; cz <= hi[2] >> 4; cz++) for (let cy = lo[1] >> 4; cy <= hi[1] >> 4; cy++) for (let cx = lo[0] >> 4; cx <= hi[0] >> 4; cx++) {
      const key = `${cx},${cy},${cz}`; let c = this.cells.get(key), v = c?.v;
      for (let Z = Math.max(lo[2], cz * 16); Z <= Math.min(hi[2], cz * 16 + 15); Z++) for (let Y = Math.max(lo[1], cy * 16); Y <= Math.min(hi[1], cy * 16 + 15); Y++) for (let X = Math.max(lo[0], cx * 16); X <= Math.min(hi[0], cx * 16 + 15); X++) {
        const p = fn((X + 0.5) / 16, (Y + 0.5) / 16, (Z + 0.5) / 16, X, Y, Z); if (p === undefined) continue;
        if (!v) { if (!p) continue; c = { x: cx, y: cy, z: cz, v: (v = new Array(4096).fill(0)), like: null }; this.cells.set(key, c); }
        v[(X & 15) + 16 * ((Y & 15) + 16 * (Z & 15))] = p; if (p === true && like) c.like = typeof like === "function" ? like(cx, cy, cz) : like;
      }
    }
    return this;
  }
  box(a, b, paint) { return this.shape(a, b, typeof paint === "function" ? paint : () => paint); }
  /** A round bar from a to b. The radius and the paint may be functions of how far along it is, 0 to 1. */
  bar(a, b, r, paint) {
    const d = b.map((v, i) => v - a[i]), len = Math.hypot(...d), parts = Math.max(1, Math.ceil(len)), most = typeof r === "function" ? Math.max(r(0), r(0.5), r(1)) : r;
    for (let i = 0; i < parts; i++) {
      const p = a.map((v, k) => v + d[k] * (i / parts)), q = a.map((v, k) => v + d[k] * ((i + 1) / parts));
      this.shape(p.map((v, k) => Math.min(v, q[k]) - most - 0.07), p.map((v, k) => Math.max(v, q[k]) + most + 0.07), (x, y, z, X, Y, Z) => {
        const t = clamp(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) / (len * len)), off = Math.hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t);
        if (off > (typeof r === "function" ? r(t) : r)) return undefined;
        return typeof paint === "function" ? paint(t, off, X, Y, Z) : paint;
      });
    }
    return this;
  }
  ball([x, y, z], r, paint) { return this.shape([x - r, y - r, z - r], [x + r, y + r, z + r], (a, b, c, X, Y, Z) => (Math.hypot(a - x, b - y, c - z) <= r ? (typeof paint === "function" ? paint(a, b, c, X, Y, Z) : paint) : undefined)); }
  /** Puts it all into the world. Cells that already hold something are replaced unless `keep`. */
  done({ keep = false } = {}) {
    for (const c of this.cells.values()) {
      if ((keep && this.w.has(c.x, c.y, c.z)) || !c.v.some(Boolean)) continue;
      if (c.like && c.v.every((p) => p === true)) { this.w.set(c.x, c.y, c.z, c.like); continue; }
      this.w.set(c.x, c.y, c.z, defineShape(`gates:${this.tag}:${c.x},${c.y},${c.z}`, (x, y, z) => c.v[x + 16 * (y + 16 * z)], { like: c.like }));
    }
    this.cells.clear(); return this;
  }
}

/** Ground of any outline. at(x, y) gives { top, bottom } or null, skin(x, y, z, down) the block `down` below the surface. Returns ground(x, y) like island() does. */
function land(w, [x0, x1], [y0, y1], at, skin) {
  const tops = new Map(), key = (x, y) => (x + 512) * 2048 + y + 512;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const s = at(x, y); if (!s) continue;
    for (let z = s.bottom; z <= s.top; z++) w.set(x, y, z, skin(x, y, z, s.top - z));
    tops.set(key(x, y), s.top + 1);
  }
  const g = (x, y) => tops.get(key(Math.round(x), Math.round(y))) ?? null;
  g.cells = () => [...tops].map(([k, z]) => ({ x: Math.floor(k / 2048) - 512, y: (k % 2048) - 512, z }));
  return g;
}
/** How far inside a soft-cornered blot a place is: above 0 is land. */
const blot = (x, y, cx, cy, rx, ry, seed, rag = 0.35, n = 2.6) => 1 - (Math.abs((x - cx) / rx) ** n + Math.abs((y - cy) / ry) ** n) ** (1 / n) + (smoothNoise(x / 2.7 + 40, y / 2.7 + 40, seed) - 0.5) * rag;

/* ── 1. The arch ───────────────────────────────────────────────────────── */

const HEWN = ["#565e6d", "#717988", "#838b9a", "#929aa9", "#a1a9b7", "#b1b9c5", "#c6cdd6"], LICHEN = ["#38552f", "#456537", "#53763f", "#638848", "#7a9d57"];
/** One great dressed stone: k names it, edge is how many small cubes away its nearest arris is, moss how overgrown it is. */
const hewn = (k, edge, X, Y, Z, moss = 0, tones = HEWN) => {
  if (moss > 0 && smoothNoise3(X / 5, Y / 5, Z / 5, 21) * 0.75 + hash(X, Y, Z, 22) * 0.25 < moss) return pickTone(LICHEN, hash(X, Y, Z, 23) * 0.6 + smoothNoise3(X / 3, Y / 3, Z / 3, 24) * 0.4);
  return pickTone(tones, clamp(0.5 + (hash(k, 7, 3, 25) - 0.5) * 0.34 + (edge < 1.2 ? 0.18 : 0) + (smoothNoise3(X / 7, Y / 7, Z / 7, 26) - 0.5) * 0.3 + (hash(X, Y, Z, 27) - 0.5) * 0.1, 0, 0.99));
};
/** The gateway's light, from its dark edge to its white heart. */
const VEIL = [["#0f2735", 0.3, "#0f6f86"], ["#143342", 0.55, "#148a9c"], ["#1a4152", 0.95, "#1fb0b4"], ["#225364", 1.6, "#2fd0c6"], ["#2d6877", 2.6, "#62e8da"], ["#3d808d", 3.8, "#96f7e6"], ["#5b9ca6", 5.6, "#dcfff7"]].map(([c, glow, glowColour]) => ({ c, glow, glowColour, gloss: 0.2, rough: 0.2 }));
const GILT = { c: "#dba53a", metal: true, rough: 0.3 }, IRON = { c: "#2b2e37", metal: true, rough: 0.5 }, STEEL = { c: "#6f7785", metal: true, rough: 0.4 };
/** A trailing plant that hangs from a point, some of it in flower. */
function trail(f, x, y, z, long, seed, leaves = LICHEN, bloom = ["#8f6fd0", "#b79af0", "#d8c4ff"]) {
  for (let i = 0, px = x, py = y; i < long * 6; i++) {
    px += (hash(i, 1, 1, seed) - 0.5) * 0.09; const s = i / (long * 6), r = (0.12 - s * 0.045) * (0.8 + hash(i, 2, 1, seed) * 0.6), flower = hash(i, 3, 1, seed) < 0.3;
    f.ball([px + (hash(i, 4, 1, seed) - 0.5) * 0.16, py + (hash(i, 5, 1, seed) - 0.5) * 0.06, z - i / 6], r, (a, b, c, X, Y, Z) => (flower ? pickTone(bloom, hash(X, Y, Z, 41)) : pickTone(leaves, 0.2 + hash(X, Y, Z, 42) * 0.8)));
  }
}
/** An iron bowl of fire on a stone foot; (x, y, z) is the middle of its base. */
function brazier(w, f, x, y, z, power = 12) {
  f.shape([x - 0.5, y - 0.5, z], [x + 0.5, y + 0.5, z + 2], (a, b, c, X, Y, Z) => {
    const d = Math.max(Math.abs(a - x), Math.abs(b - y)), r = Math.hypot(a - x, b - y), h = c - z;
    if (h < 0.15) return d < 0.42 ? hewn(1, d > 0.36 ? 0 : 3, X, Y, Z) : undefined; if (h < 0.6) return d < 0.24 ? hewn(2, 3, X, Y, Z) : undefined; if (h < 0.7) return d < 0.34 ? hewn(3, 0, X, Y, Z) : undefined;
    if (h < 1.05) return r < 0.28 + (h - 0.7) * 0.6 && (h < 0.8 || r > 0.1 + (h - 0.7) * 0.6) ? IRON : h > 0.85 && r < 0.4 ? { c: "#7a3a1c", glow: 2.6, glowColour: "#ff7a30", lamp: true } : undefined;
    const tall = 0.98 - r * 2.7 + (smoothNoise(X / 2.2, Y / 2.2, 8) - 0.5) * 0.7; return h - 1.05 < tall ? (h - 1.05 < tall - 0.34 && r < 0.2 ? { c: "#a07a48", glow: 9, glowColour: "#ffcf86", lamp: true } : { c: "#8a5a2a", glow: 4.6, glowColour: "#ff9a3c", lamp: true }) : undefined;
  });
  w.light(x, y, z + 1.45, { power, colour: "#ff9f48", radius: 0.22 });
}

/** A cloth tent with its open end toward +y: corner, width, length, height and two stripes. The inside glows while the lamps are lit. */
function tent(f, x0, y0, z0, wide, long, high, [one, two]) {
  const mid = x0 + wide / 2;
  f.shape([x0 - 0.1, y0, z0], [x0 + wide + 0.1, y0 + long + 0.15, z0 + high + 0.5], (x, y, z, X, Y, Z) => {
    const h = z - z0, half = (wide / 2) * (1 - h / high) + 0.06, dx = Math.abs(x - mid), v = y - y0, pole = dx < 0.07 && (Math.abs(v - 0.2) < 0.07 || Math.abs(v - long + 0.05) < 0.07);
    if (pole && h < high + 0.42) return "#7b5c37"; if (h > high || dx > half || v > long) return undefined;
    const cloth = pickTone([one, two], (Math.floor(Y / 6) % 2) * 0.9), weave = (X + Y + Z) % 2 ? cloth : one === cloth ? "#267c7d" : "#d8cdb2";
    if (dx > half - 0.13 - (h < 0.12 ? 0.1 : 0)) return weave; if (v < 0.12) return weave;
    if (v > long - 0.22 && v < long - 0.1) return dx > 0.2 + (high - h) * 0.12 && h > 0.05 ? weave : undefined; // flaps drawn back
    return h < 0.1 ? "#8d4a3a" : v < 0.2 ? { c: "#7a5a36", glow: 1.5, glowColour: "#ffb45a" } : undefined;
  });
}
/** A pointed roof that sweeps out at the eaves: middle, foot, half width, height and the tiles it is cut from. */
const witchHat = (f, x, y, z, half, high, tiles, finial = GILT) => { f.shape([x - half, y - half, z], [x + half, y + half, z + high], (a, b, c) => { const t = (c - z) / high, d = Math.max(Math.abs(a - x), Math.abs(b - y)); return d < half * (0.8 * (1 - t) ** 1.35 + 0.2 * (1 - t) ** 7) + 0.05 ? true : undefined; }, tiles); f.bar([x, y, z + high - 0.25], [x, y, z + high + 0.5], (t) => 0.07 - t * 0.03, finial); f.ball([x, y, z + high + 0.1], 0.16, finial); };

const SPRAY = ["#3f86b5", "#5ea3cc", "#8cc4e0", "#bfe2f2", "#e8f6fc"].map((c) => ({ c, gloss: 0.15, rough: 0.2 }));
/** Water leaving a lip and falling toward +y (or +x when `east`): strands of uneven length that fray as they drop. */
function cascade(f, x0, x1, y, top, drop, seed, east = false, tones = SPRAY) {
  const [lo, hi] = east ? [[y - 0.2, x0, top - drop], [y + 0.8, x1, top]] : [[x0, y - 0.2, top - drop], [x1, y + 0.8, top]];
  f.shape(lo, hi, (a, b, c, X, Y, Z) => {
    const U = east ? Y : X, d = (east ? a : b) - y, h = (top - c) / drop, strand = smoothNoise(U / 2.3, 3, seed);
    if (h > 0.55 + strand * 0.55 || d > 0.2 + strand * 0.34 - h * 0.14 + Math.min(0.12, h) || d < (h < 0.05 ? -0.2 : 0)) return undefined;
    if (h > 0.4 && smoothNoise(U / 1.6, Z / 10, seed + 2) < (h - 0.4) * 0.85) return undefined;
    return pickTone(tones, smoothNoise(U * 0.9, Z * 0.13, seed + 4) * 0.6 + hash(U, Z >> 2, 1, seed) * 0.3 + (h < 0.06 || h > 0.8 ? 0.25 : 0));
  });
}

export const portalarch = {
  title: "Gateway arch between two islets",
  seed: 31,
  build(w) {
    const P = 6, cx = 0.5, cs = P + 4.4, R = 4.5, T = 2, N = 11; // walking level, middle of the opening, where the round begins, its radius, the thickness of the stones, how many of them
    const a = w.island({ radius: 5.5, wide: 1.25, x: -3, y: 13, top: "violetTurf", depth: 5, seed: 3, hills: 0.5, ragged: 0.4, flat: [{ x: 3, y: -4, r: 3 }, { x: -2, y: 1, r: 2.4 }] });
    const b = w.island({ radius: 5.3, wide: 1.2, x: 6, y: -13, top: "violetTurf", depth: 5, seed: 8, hills: 0.4, ragged: 0.4, flat: [{ x: 0, y: 4, r: 3 }, { x: 2.5, y: -1.5, r: 2.8 }] });

    // The crag that carries it, and a corbelled plinth
    for (let x = -7; x <= 7; x++) for (let y = -2; y <= 2; y++) {
      const d = Math.hypot(x / 7.4, y / 2.9); if (d < 1) w.box(x, y, Math.round(P - 4 - (1 - d) ** 0.8 * 8 * (0.55 + smoothNoise(x / 1.7, y / 1.7, 6) * 0.9)), x, y, P - 3, (i, j, k) => (hash(i, j, k, 3) < 0.05 ? "crystalOre" : hash(i, j, k, 4) < 0.14 ? "mossCobble" : "rock"));
      const rim = y === 2 ? "n" : x === 7 ? "w" : null; w.set(x, y, P - 2, rim ? stairs("darkHewn", rim, { top: true }) : "darkHewn");
      w.set(x, y, P - 1, hash(x, y, 1, 9) < 0.28 ? "hewnMossy" : Math.abs(y) === 2 || Math.abs(x) === 7 ? "hewn" : "hewnPlate");
    }

    // Stairs on half-arches, one flight to each islet
    const f = new Fine(w, "stair");
    for (const s of [1, -1]) {
      const Y = (v) => (s > 0 ? v : 1 - v), row = (i) => (s > 0 ? 3 + i : -3 - i), m = s > 0 ? 0 : 5; // the far flight leaves from the plinth's right-hand end
      f.shape([m - 2.75, s > 0 ? 3 : -7, -1.6], [m + 3.75, s > 0 ? 8 : -2, P - 1], (x, y, z) => { const v = Y(y), under = Math.hypot(v - 5.5, z + 0.7) > 2.45; return z < P - 1 - Math.floor(v - 3) && under && (v < 5.5 || z > -1.3) ? true : undefined; }, (x, y, z) => (hash(x, y, z, 5) < 0.3 ? "hewnMossy" : "hewn"));
      for (let i = 0; i < 5; i++) for (let x = m - 2; x <= m + 2; x++) w.set(x, row(i), P - 1 - i, stairs(hash(x, i, s, 6) < 0.25 ? "hewnMossy" : hash(x, i, s, 7) < 0.2 ? "cobble" : "hewn", s > 0 ? "n" : "s"));
      for (let i = 0; i < 5; i++) for (const x of [m - 3, m + 3]) { w.set(x, row(i), P - 1 - i, "hewnPlate"); w.set(x, row(i), P - i, slab("hewnPlate")); }
    }
    f.done({ keep: true });

    // The arch itself
    const arch = new Fine(w, "arch");
    arch.shape([-6.6, -1.6, P], [7.6, 2.6, P + 12], (x, y, z, X, Y, Z) => {
      const dx = x - cx, dz = z - cs, off = Math.abs(y - 0.5); let k, joint, radial, deep, outer = R + T, inner = R, mark = 9, up = 0;
      if (dz >= 0) {
        const r = Math.hypot(dx, dz); if (r < R - 0.5 || r > R + T + 1.1) return undefined;
        const t = (Math.atan2(dz, dx) / Math.PI) * N, i = Math.min(N - 1, Math.floor(t)), key = i === 5;
        k = i; outer += key ? 1 : i % 2 ? 0.28 : 0; inner -= key ? 0.42 : 0; deep = key ? 1.95 : i % 2 ? 1.5 : 1.42;
        if (i === 3 && r > R + 0.75 + hash(X >> 3, Y >> 3, Z >> 2, 33) * 0.7 + (t - i) * 0.5) return undefined; // a stone that has lost its shoulder
        if (r < inner || r > outer || off > deep) return undefined;
        joint = Math.min(t - i, i + 1 - t) * (Math.PI / N) * r * 16; radial = Math.min(r - inner, outer - r) * 16; up = outer - r < 0.2 && dz / r > 0.3 ? 0.66 : 0.24;
        if (!key) mark = Math.abs((t - i - 0.5) * (Math.PI / N) * r) + Math.abs(r - R - 1) * 0.8; else { const m = Math.abs(dx) + Math.abs(r - R - 1.15) * 0.75; if (off > deep - 0.13 && m < 0.62) return m < 0.42 ? VEIL[m < 0.2 ? 6 : 4] : GILT; }
      } else {
        const h = (cs - P) / 4, row = Math.floor((z - P) / h), ax = Math.abs(dx), v = (z - P) / h - row; if (ax < R || ax > R + T + 0.3) return undefined;
        outer += row % 2 ? 0.22 : 0; deep = row % 2 ? 1.5 : 1.42; if (ax > outer || off > deep) return undefined;
        const split = R + (row % 2 ? 0.75 : 1.3); k = 40 + row * 2 + (ax > split ? 1 : 0) + (dx > 0 ? 20 : 0); joint = Math.min(Math.min(v, 1 - v) * h, Math.abs(ax - split)) * 16; radial = Math.min(ax - R, outer - ax) * 16; up = 0.34 - v * 0.1 - row * 0.03;
      }
      const face = (deep - off) * 16; if (joint < 0.75 && Math.min(face, radial) < 1.8) return undefined;
      const edge = [joint, radial, face].sort((p, q) => p - q)[1]; if (edge < 3 && smoothNoise3(X / 3.2, Y / 3.2, Z / 3.2, 31) > 0.76) return undefined;
      if (face < 1.6 && y > 0.5 && mark < 0.3) return mark < 0.17 ? VEIL[4] : face < 0.8 ? undefined : HEWN[0];
      return hewn(k, edge, X, Y, Z, up);
    });
    for (const s of [-1, 1]) for (const [z0, z1, over, gold] of [[P, P + 0.55, 0.42, false], [cs - 0.62, cs - 0.12, 0.42, true]]) arch.shape([-7, -1.9, z0], [8, 2.9, z1], (x, y, z, X, Y, Z) => { const ax = (x - cx) * s, off = Math.abs(y - 0.5); if (ax < R - 0.3 || ax > R + T + over || off > 1.42 + over) return undefined; const e = Math.min(z - z0, z1 - z) * 16, side = Math.min(ax - R + 0.3, R + T + over - ax, 1.42 + over - off) * 16; if (gold && side < 1 && Math.abs(z - (z0 + z1) / 2) < 0.1) return GILT; return e < 1 && side < 1 ? undefined : hewn(90 + s, Math.max(e, side) < 1.3 ? 0 : 3, X, Y, Z, gold ? 0.15 : 0.4); });
    // Its light: one slow whirl across the whole opening
    arch.shape([-4.2, 0.32, P], [5.2, 0.68, P + 9.1], (x, y, z, X, Y, Z) => {
      const dx = x - cx, dz = z - cs; if ((dz > 0 ? Math.hypot(dx, dz) : Math.abs(dx)) > R + 0.02) return undefined;
      const px = dx / 4.5, pz = (z - P - 4.7) / 4.8, d = Math.hypot(px, pz), t = Math.atan2(pz, px) / TAU + 0.5;
      const s = smoothNoise(t * 6 + d * 2.6 + 12, d * 2.4 + 3, 5, 6) * 0.68 + smoothNoise(t * 12 + d * 5.4 + 24, d * 5 + 1, 9, 12) * 0.32;
      if (hash(X, Z, 1, 77) < 0.01) return VEIL[6];
      return VEIL[Math.floor(clamp(clamp((s - 0.3) * 1.9) * 0.72 + Math.exp(-d * d * 7) * 0.5 + clamp((d - 0.88) * 5) * 0.1) * 6.99)];
    });
    for (let i = 0; i < 15; i++) { const m = [cx + (hash(i, 1, 0, 51) - 0.5) * 8, 1.1 + hash(i, 2, 0, 51) * 0.8, P + 0.6 + hash(i, 3, 0, 51) * 8.4], r = 0.032 + hash(i, 4, 0, 51) * 0.03; if (Math.hypot(m[0] - cx, Math.max(0, m[2] - cs)) < 4) arch.shape(m.map((v) => v - r), m.map((v) => v + r), () => VEIL[5]); }
    for (const [x, z, long, s] of [[-5.6, cs + 3.4, 3.4, 1], [-4.9, cs + 4.4, 4.6, 2], [-4.2, cs + 5, 2.4, 3], [-3.2, cs + 5.6, 1.6, 4], [3.6, cs + 5.3, 2, 5], [5.9, cs + 3.2, 3.6, 6], [6.5, cs + 1.9, 2.2, 7]]) trail(arch, x, 2.06, z, long, s);
    arch.bar([7.5, 0.5, cs - 1.5], [7.5, 0.5, cs - 0.6], 0.06, IRON); arch.box([6.6, 0.42, cs - 0.62], [7.6, 0.58, cs - 0.5], IRON); arch.done(); w.lantern(7, 0, P + 2, { hang: true });
    w.light(cx, 4.4, P + 5, { power: 26, colour: "#59e0d6", radius: 0.8 });

    // Fire bowls at the head of the stairs, lanterns at the foot
    const fire = new Fine(w, "fire"); brazier(w, fire, -3.5, 2.5, P); brazier(w, fire, 4.5, 2.5, P); fire.done();
    for (const [x, y, g] of [[-3, 8, a], [3, 8, a], [8, -8, b]]) { const z = g(x, y) ?? 1; w.set(x, y, z, "hewnCarved"); w.lantern(x, y, z + 1); }

    // Near islet: a traveller's camp under a violet tree
    w.path(a, [[0, 8], [0, 10], [-3, 12], [-6, 13]], "gravel", { wide: 2 });
    w.tree(-9, 11, a(-9, 11) ?? 1, { kind: "violet", tall: 4 });
    const camp = new Fine(w, "camp"); tent(camp, -3.6, 12.4, 1, 3.6, 3.4, 2.7, ["#2c8b8c", "#e6dcc3"]); camp.done(); w.light(-1.8, 16.4, 2, { power: 5, colour: "#ffb35c" });
    w.set(-6, 15, a(-6, 15) ?? 1, "campfire"); w.set(-7, 13, a(-7, 13) ?? 1, "crate"); w.set(-6, 12, a(-6, 12) ?? 1, "barrel"); w.set(1, 13, a(1, 13) ?? 1, "chest");
    // Far islet: a gatekeeper's tower
    const [tx, ty] = [7, -16]; // its near corner is three blocks further on each way
    w.box(tx, ty, 1, tx + 3, ty + 3, 5, "hewn"); w.box(tx, ty, 1, tx + 3, ty + 3, 1, "darkHewn", { hollow: true }); w.box(tx, ty, 5, tx + 3, ty + 3, 5, "darkHewn");
    const hat = new Fine(w, "hat"); witchHat(hat, tx + 2, ty + 2, 5.75, 2.75, 5.4, "violetTiles"); hat.done(); for (const z of [1, 2]) { w.set(tx + 1, ty + 3, z, "door:s"); } w.set(tx + 2, ty + 3, 3, "window"); w.set(tx + 3, ty + 2, 3, "window"); w.set(tx + 3, ty + 1, 3, "window"); w.light(tx + 4.6, ty + 2, 3.6, { power: 6 }); w.light(tx + 2, ty + 5.4, 3.6, { power: 5 });
    w.path(b, [[5, -8], [5, -10], [8, -12]], "gravel", { wide: 2 }); w.tree(2, -15, b(2, -15) ?? 1, { kind: "violet", tall: 4 });
    for (const [x, y, g] of [[-8, 15, a], [2, 16, a], [11, -11, b], [3, -11, b]]) if (g(x, y) !== null) w.set(x, y, g(x, y), "crystals");
    w.scatter(a, ["grass", "grass", "flowerPink", "flowerBlue", "mushroomGlow"], 0.24); w.scatter(b, ["grass", "grass", "flowerPink", "mushroomGlow"], 0.24); w.hangings(a, 0.25); w.hangings(b, 0.25);
  },
  view: { az: 50 },
};

/* ── 2. The drawbridge ─────────────────────────────────────────────────── */

const TAN = ["#6f6251", "#887961", "#998a72", "#a89981", "#b6a88f", "#c5b8a1", "#d5cab6"], BOARDS = ["#33241a", "#5c4327", "#6d5030", "#7b5c37", "#8a6940", "#997648"], CHAIN = "#a9abae";
const FLAME_LIGHT = { c: "#4a3a28", glow: 3, glowColour: "#ffae48" }, LAMPLIGHT = { c: "#4a3a28", glow: 1.7, glowColour: "#ffb450" };
const strata = (x, y, z) => { const b = z + Math.round(smoothNoise(x / 7, y / 7, 4) * 1.6); return ["clayRed", "clayOrange", "clayRed", "clayCream", "clayBrown", "clayOrange", "clayRed", "clayWhite", "clayRed", "clayOrange"][((b % 10) + 10) % 10]; };

/** A chain of forged links from a to b; every other link is turned on its side. */
function links(f, a, b, { long = 1.25, wide = 0.62, wire = 0.09, paint = CHAIN } = {}) {
  const d = b.map((v, i) => v - a[i]), len = Math.hypot(...d), t = d.map((v) => v / len), n = Math.round(len / (long - wire * 3.6)), flat = Math.hypot(t[0], t[1]), p = [-t[1] / flat, t[0] / flat, 0], q = [-t[2] * p[1], t[2] * p[0], flat];
  for (let i = 0; i < n; i++) {
    const c = a.map((v, k) => v + (d[k] * (i + 0.5)) / n), [u, v] = i % 2 ? [p, q] : [q, p], reach = long / 2 + 0.07;
    f.shape(c.map((k) => k - reach), c.map((k) => k + reach), (x, y, z) => {
      const m = [x - c[0], y - c[1], z - c[2]], along = Math.abs(m[0] * t[0] + m[1] * t[1] + m[2] * t[2]), across = Math.abs(m[0] * u[0] + m[1] * u[1] + m[2] * u[2]), off = m[0] * v[0] + m[1] * v[1] + m[2] * v[2];
      const bend = Math.max(0, along - (long - wide) / 2), ring = Math.hypot(bend, across) - (wide / 2 - wire); return Math.hypot(ring, off) < wire ? paint : undefined;
    });
  }
}
/** An arrow slit in the wall blocks at (x, y, z), `tall` of them high, splayed outward and lit from inside; side "e" (+x) or "s" (+y). */
const slit = (f, x, y, z, side, like, tall = 2) => f.shape([x, y, z], [x + 1, y + 1, z + tall], (a, b, c) => {
  const deep = side === "e" ? x + 1 - a : y + 1 - b, off = Math.abs((side === "e" ? b - y : a - x) - 0.5), v = c - z, half = 0.095 + Math.max(0, 0.3 - deep) * 0.5;
  const open = (v > 0.2 && v < tall - 0.2 && off < half) || Math.hypot(off, v - 0.5) < half + 0.1; return open && deep < 0.5 ? (deep > 0.4 ? FLAME_LIGHT : 0) : true;
}, like);
/** A pennant flying from (x, y, z) toward +x and a little up. */
const pennant = (f, x, y, z, long, cloth) => f.shape([x, y - 0.3, z - 0.6], [x + long, y + 0.3, z + 0.6], (a, b, c, X, Y, Z) => { const t = (a - x) / long, wave = Math.sin(t * 7) * 0.14 * t, mid = z + Math.sin(t * 4 + 1) * 0.08; return Math.abs(b - y - wave) < 0.05 && Math.abs(c - mid) < 0.38 * (1 - t) + 0.03 ? pickTone(cloth, 0.3 + Math.sin(t * 7 + 1.5) * 0.3 + hash(X, Y, Z, 3) * 0.3) : undefined; });
/** A spoked wheel: middle, radius, the level way its axle points, half its thickness. */
const wheel = (f, [cx, cy, cz], r, [nx, ny], thick, { rim = 0.14, hub = 0.14, spokes = 8, spoke = 0.05, paint = "#5c4327", tyre = IRON, turn = 0.2 } = {}) => f.shape([cx - r - 0.1, cy - r - 0.1, cz - r - 0.1], [cx + r + 0.1, cy + r + 0.1, cz + r + 0.1], (x, y, z) => {
  const off = Math.abs((x - cx) * nx + (y - cy) * ny), u = (x - cx) * ny - (y - cy) * nx, d = Math.hypot(u, z - cz); if (off > thick || d > r) return undefined;
  if (d > r - 0.06) return tyre; if (d > r - rim) return paint; if (d < hub) return tyre; if (off > thick * 0.6) return undefined;
  const a = Math.atan2(z - cz, u) + turn, s = TAU / spokes; return Math.abs(d * Math.sin(a - Math.round(a / s) * s)) < spoke ? paint : undefined;
});

/** A long cloth hung against a wall that looks toward +x, swallow-tailed and edged in gold. (x, y, z): the middle of its rod. */
function drape(f, x, y, z, wide, long, cloth) {
  f.bar([x + 0.1, y - wide / 2 - 0.12, z], [x + 0.1, y + wide / 2 + 0.12, z], 0.06, GILT);
  f.shape([x, y - wide / 2, z - long], [x + 0.3, y + wide / 2, z], (a, b, c, X, Y, Z) => { const u = Math.abs(b - y) / (wide / 2), v = (z - c) / long; if (v > 0.86 + 0.14 * u || Math.abs(a - x - 0.12 - Math.sin(v * 7 + b * 2) * 0.05 * v) > 0.045) return undefined; const mark = Math.hypot(b - y, (v - 0.3) * long); return u > 0.84 || v > 0.8 + 0.14 * u || (mark < 0.26 && mark > 0.16) || mark < 0.08 || (Math.abs(v - 0.56 - (1 - u) * 0.05) < 0.022) ? "#d3a243" : pickTone(cloth, 0.35 + Math.sin(v * 7 + b * 2) * 0.3 + (hash(X, Y, Z, 3) - 0.5) * 0.2); });
}
/** Rooms cut into a cliff whose face looks along +x ("e") or +y ("s") at `plane`. Each opening has c, its middle along the face, its sill, half its width, the height of its straight part, and `door` for a way in. */
function caves(f, side, plane, openings, like) {
  const lo = Math.floor(Math.min(...openings.map((o) => o.c - o.half)) - 0.25), hi = Math.ceil(Math.max(...openings.map((o) => o.c + o.half)) + 0.25), z0 = Math.floor(Math.min(...openings.map((o) => o.sill)) - 0.2), z1 = Math.ceil(Math.max(...openings.map((o) => o.sill + o.tall + o.half)) + 0.25), at = (d, u, z) => (side === "e" ? [plane - d, u, z] : [u, plane - d, z]), [a, b] = [at(1, lo, z0), at(-0.12, hi, z1)];
  f.shape(a, b, (x, y, z, X, Y, Z) => {
    const d = plane - (side === "e" ? x : y), u = side === "e" ? y : x;
    for (const { c, sill, half, tall, door = false } of openings) { const s = u - c, h = z - sill, r = h > tall ? Math.hypot(s, h - tall) : Math.abs(s); if (h > 0 && r < half) { if (d < 0) return undefined; if (d > (door ? 0.3 : 0.19)) return { c: "#5a4128", glow: (door ? 2 : 2.4) * clamp(1.25 - r * 0.8), glowColour: hash(X, Y, Z, 4) < 0.5 ? "#ffa03a" : "#ffb452" }; return !door && d > 0.03 && d < 0.13 && (Math.abs(s) < 0.04 || Math.abs(h - tall * 0.7) < 0.04) ? "#3b2a1c" : 0; } if (h > -0.12 && h < 0 && Math.abs(s) < half + 0.2) return d < 0.3 ? TAN[5] : true; if (h >= 0 && r < half + 0.17) { if (d > 0.3) return true; const t = h > tall ? (Math.atan2(h - tall, s) / Math.PI) * 7 : h * 2.4, k = Math.floor(t); return t - k < 0.12 ? TAN[1] : pickTone(TAN.slice(2), hash(k, c * 7, 1, 5)); } }
    return d > 0 ? true : undefined;
  }, like);
}
/** A plank balcony on struts below a cliff room: from a to b along the face, z its floor. */
function balcony(f, side, plane, a, b, z, reach = 1.05) {
  const at = (o, u, h) => (side === "e" ? [plane + o, u, h] : [u, plane + o, h]), box = (p, q, paint) => f.box(p.map((v, i) => Math.min(v, q[i])), p.map((v, i) => Math.max(v, q[i])), paint);
  box(at(0, a, z - 0.14), at(reach, b, z), (x, y, h, X, Y) => { const U = side === "e" ? Y : X; return U % 5 === 0 ? BOARDS[0] : pickTone(BOARDS.slice(1), 0.25 + hash(Math.floor(U / 5), 1, 1, 9) * 0.5); });
  for (const u of [a + 0.12, (a + b) / 2, b - 0.12]) { f.bar(at(0, u, z - 0.95), at(reach - 0.12, u, z - 0.14), 0.07, BOARDS[1]); box(at(reach - 0.14, u - 0.06, z), at(reach, u + 0.06, z + 0.78), BOARDS[2]); } box(at(reach - 0.13, a, z + 0.68), at(reach - 0.01, b, z + 0.78), BOARDS[4]); box(at(reach - 0.1, a, z + 0.34), at(reach - 0.04, b, z + 0.41), BOARDS[3]);
  for (const u of [a + 0.03, b - 0.03]) box(at(0, u - 0.05, z + 0.68), at(reach, u + 0.05, z + 0.78), BOARDS[4]);
}
/** A trader's stall: striped canopy on four poles, a counter with goods. Its middle, ground height and half sizes. */
function stall(f, x, y, z, [hx, hy], [one, two]) {
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) f.box([x + sx * hx - 0.06, y + sy * hy - 0.06, z], [x + sx * hx + 0.06, y + sy * hy + 0.06, z + 2.2], BOARDS[2]);
  f.shape([x - hx - 0.25, y - hy - 0.25, z + 1.7], [x + hx + 0.25, y + hy + 0.25, z + 3], (a, b, c, X, Y, Z) => { const u = Math.abs(a - x), v = Math.abs(b - y), edge = Math.max(u - hx - 0.2, v - hy - 0.2), stripe = Math.floor((X + 400) / 5) % 2 ? one : two; if (edge > 0) return undefined; const roof = z + 2.05 + 0.75 * (1 - v / (hy + 0.2)); if (c < roof && c > roof - 0.11) return stripe; const hang = 0.24 + 0.09 * Math.cos((X % 5 - 2) * 1.2); return (edge > -0.08) && c <= z + 2.06 && c > z + 2.06 - hang ? stripe : undefined; });
  f.box([x - hx, y + hy - 0.5, z], [x + hx, y + hy - 0.05, z + 0.85], (a, b, c, X, Y, Z) => (c > z + 0.76 ? BOARDS[5] : X % 5 === 0 ? BOARDS[0] : pickTone(BOARDS.slice(1), hash(Math.floor(X / 5), 2, 1, 9) * 0.7)));
  for (let i = 0; i < 6; i++) { const p = [x - hx + 0.25 + (i / 5) * (hx * 2 - 0.5), y + hy - 0.28 + (hash(i, 3, 1, 9) - 0.5) * 0.12, z + 0.98]; f.ball(p, 0.13 + hash(i, 4, 1, 9) * 0.05, ["#c9762c", "#8f2c28", "#d3a243", "#4f7a4a", "#c2453f", "#e0a53c"][i]); }
}

export const drawbridge = {
  title: "Drawbridge over a red gorge",
  seed: 12,
  build(w) {
    const WATER = -4, g = land(w, [-20, 22], [-20, 18], (x, y) => {
      const l = blot(x, y, -9.6, 1.9, 5.7, 10.4, 5), r = blot(x, y, 11, -4.6, 5.3, 8.2, 8), v = blot(x, y, 0.5, 1.4, 7, 7.6, 11), k = Math.max(l, r);
      if (k > 0) return { top: 0, bottom: -Math.round(3.6 + 2.7 * clamp(k * 2.4) + smoothNoise(x / 2, y / 2, 3) * 1.6) };
      return v > 0 ? { top: WATER - 1, bottom: -Math.round(5.6 + 2.6 * clamp(v * 2)) } : null;
    }, (x, y, z, down) => (down === 0 && z === 0 ? "autumnTurf" : strata(x, y, z)));
    const low = (x, y) => g(x, y) === WATER, edgeOf = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => g(x + a, y + b) === null), face = (y, z) => { for (let x = 0; x > -16; x--) if (w.has(x, y, z)) return x; return null; };
    // The river: a pool held by a rim of red rock, spilling over its near lip
    for (const { x, y, z } of g.cells()) if (z === WATER) { if (edgeOf(x, y) && !(y > 4 && x >= -1 && x <= 2)) w.set(x, y, WATER, hash(x, y, 1, 3) < 0.4 ? "clayRed" : "clayBrown"); else { w.set(x, y, WATER, "water"); w.set(x, y, WATER - 1, "gravel"); } }
    const spill = new Fine(w, "spill"); for (let x = -1; x <= 2; x++) { let y = 4; while (low(x, y)) y++; cascade(spill, x, x + 1, y, WATER + 0.88, 5.6, 7); }

    // Gatehouse: two towers, a wide gate between them
    const S = "warmHewn", stone = (x, y, z) => (hash(x, y, z, 8) < 0.1 ? "warmHewnMossy" : S), f = new Fine(w, "keep"), T = [[-10, -7], [-10, 4]];
    for (const [x, y] of T) {
      w.box(x, y, 1, x + 3, y + 3, 7, stone); w.box(x, y, 1, x + 3, y + 3, 1, "darkHewn", { hollow: true });
      w.box(x - 1, y - 1, 8, x + 4, y + 4, 8, stone); for (let i = -1; i <= 4; i++) for (let j = -1; j <= 4; j++) if ((i === -1 || i === 4 || j === -1 || j === 4) && ((i === -1 || i === 4) && (j === -1 || j === 4) || (i + j) % 2 !== 0)) { w.set(x + i, y + j, 9, S); w.set(x + i, y + j, 10, slab("warmHewnPlate")); }
      // corbels under the walk
      f.shape([x - 1, y - 1, 7], [x + 5, y + 5, 8], (a, b, c) => { const out = Math.max(x - a, a - x - 4, y - b, b - y - 4); if (out < 0) return undefined; const h = c - 7, u = (Math.abs(b - y - 2) > Math.abs(a - x - 2) ? a : b) * 1.5, rib = Math.abs(u - Math.floor(u) - 0.5) < 0.26; return h > 0.72 || (rib && out < 0.1 + h * h * 1.7) ? true : undefined; }, S);
      f.shape([x + 0.2, y + 0.2, 9], [x + 3.8, y + 3.8, 10.75], (a, b, c) => { const dx = a - x - 2, dy = b - y - 2, o = Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * 0.7071), s = Math.abs(dx) > Math.abs(dy) ? dy : dx; if (o > 1.62) return undefined; if (Math.abs(s) < 0.24 && c > 9.45 && c < 10.3) return o > 1.45 ? 0 : { c: "#5a4128", glow: 2.6, glowColour: "#ffae48" }; return c > 10.55 || Math.abs(c - 9.3) < 0.06 ? TAN[5] : true; }, S); // a lit turret under each roof
      witchHat(f, x + 2, y + 2, 10.56, 2.45, 3.92, "redTiles"); pennant(f, x + 2, y + 2, 14.5, 1.7, ["#7f2320", "#a8322f", "#c2453f"]);
      slit(f, x + 3, y + 1, 3, "e", S, 3); slit(f, x + 1, y + 3, 4, "s", S, 3); slit(f, x + 2, y + 3, 4, "s", S, 3); slit(f, x + 3, y + 2, 3, "e", S, 3); f.shape([x - 0.12, y - 0.12, 2], [x + 4.12, y + 4.12, 2.2], (a, b) => { const out = Math.max(x - a, a - x - 4, y - b, b - y - 4); return out > 0 ? "#b6a88f" : undefined; });
    }
    w.box(-10, -3, 1, -8, 3, 8, stone); w.box(-10, -2, 1, -8, 2, 5, null); for (let y = -2; y <= 2; y += 2) { w.set(-8, y, 9, S); w.set(-8, y, 10, slab("warmHewnPlate")); w.set(-10, y, 9, S); }
    // the gate's round head, its stones and its iron grille
    f.shape([-10, -3, 1], [-7, 4, 8], (x, y, z) => { const u = Math.abs(y - 0.5), up = z - 4.1, r = up > 0 ? Math.hypot(u, up) : u; if (r < 2.45) return 0; if (x > -7.12) { if (up > 0 && r < 3.05) { const t = (Math.atan2(up, y - 0.5) / Math.PI) * 9; return Math.abs(t - Math.round(t)) * r * 0.35 < 0.05 ? TAN[0] : hewn(Math.floor(t) + 60, r > 2.97 || r < 2.53 ? 0 : 3, (x * 16) | 0, (y * 16) | 0, (z * 16) | 0, 0, TAN); } return up <= 0 && r < 3.05 ? true : 0; } return true; }, S);
    f.shape([-7.75, -2, 4.4], [-7.55, 3, 6.6], (x, y, z) => { const r = z > 4.1 ? Math.hypot(y - 0.5, z - 4.1) : 0, a = ((y + 9.5) * 2) % 1, b = (z * 2) % 1; return r < 2.48 && ((Math.abs(a - 0.5) < 0.14 && z > 4.4 + Math.abs(a - 0.5) * 1.2) || (Math.abs(b - 0.5) < 0.14 && z > 4.75)) ? "#3a3f4b" : undefined; });
    for (const y of [-1.7, 2.7]) f.shape([-7.35, y - 0.3, 7.05], [-7, y + 0.3, 7.75], (a, b, c) => (Math.abs(b - y) < 0.2 && Math.abs(c - 7.4) < 0.25 ? 0 : true), S);
    slit(f, -8, 0, 6, "e", S); f.done();
    w.light(-8.2, 0.5, 3.2, { power: 16 }); w.light(-9.6, 0.5, 2.4, { power: 12 }); w.light(-4.2, -5.4, 2.6, { power: 9, colour: "#ffb867" }); w.light(-4.2, 6.4, 2.6, { power: 9, colour: "#ffb867" });
    const cloth = new Fine(w, "drapes"); for (const y of [-3.52, 4.52]) drape(cloth, -6, y, 6.85, 0.92, 3.5, ["#6d1d1a", "#8f2723", "#a8322f", "#be423b"]); cloth.done({ keep: true });

    // The bridge itself, its chains, and the fires at either end
    const b = new Fine(w, "bridge");
    b.shape([-6.9, -2.1, 0.45], [6.4, 3.1, 1], (x, y, z, X, Y, Z) => {
      const n = Math.floor((X + 200) / 6), in6 = (X + 200) % 6, off = Math.abs(y - 0.5), end = 2.46 + (hash(n, 1, 1, 5) - 0.5) * 0.14; if (off > end || z > 0.95 - (hash(n, 2, 1, 5) < 0.25 ? 0.06 : 0)) return undefined;
      if (x > 6.05) return off < 2.46 ? "#3a3f4b" : undefined; if (Math.abs(off - 2.2) < 0.13 && z > 0.86) return (X + 200) % 12 === 3 ? "#a3abb8" : "#4b515f"; if (in6 === 0) return z > 0.8 ? undefined : BOARDS[0];
      return pickTone(BOARDS.slice(1), 0.2 + hash(n, 3, 1, 5) * 0.4 + smoothNoise(Y / 6, n * 3.1, 6) * 0.3 + (hash(X, Y >> 1, 1, 7) - 0.5) * 0.2);
    });
    for (const y of [-1.1, 2.1]) b.box([-6.9, y - 0.18, 0.1], [6.1, y + 0.18, 0.45], (x, yy, z, X, Y) => pickTone(BOARDS, 0.15 + smoothNoise(X / 7, Y, 9) * 0.5)); for (let x = -5; x < 6; x += 2.2) b.box([x, -1.7, 0.22], [x + 0.3, 2.7, 0.45], BOARDS[1]);
    for (const y of [-1.7, 2.7]) { links(b, [-7.2, y, 7.4], [5.3, y, 1.15]); b.ball([5.35, y, 1.05], 0.2, "#4b515f"); }
    b.done({ keep: true });
    const fire = new Fine(w, "fires");
    for (const y of [-3, 3]) { const e = y > 0 ? 3 : -4; w.set(-5, e, 1, "warmHewnCarved"); brazier(w, fire, -4.5, e + 0.5, 2, 14); w.set(6, y > 0 ? 4 : -3, 1, "warmHewnCarved"); brazier(w, fire, 6.5, y > 0 ? 4.5 : -2.5, 2, 12); } fire.done();
    w.box(-6, -2, 0, -4, 2, 0, "warmHewnPlate"); for (let x = -15; x <= -7; x++) for (let y = -3; y <= 3; y++) if (g(x, y) !== null) w.set(x, y, 0, "cobble"); w.box(6, -2, 0, 7, 2, 0, "warmHewnPlate");

    // Far bank: a lean-to against the tower, hay and barrels
    for (let x = -10; x <= -8; x++) { w.set(x, 8, 3, stairs("redTiles", "n")); w.set(x, 9, 2, stairs("redTiles", "n")); } for (const x of [-10, -8]) w.set(x, 9, 1, post("pineLog", 3));
    w.set(-10, 8, 1, "hay"); w.set(-10, 8, 2, "hay"); w.set(-9, 8, 1, "barrel"); w.set(-8, 8, 1, "crate"); w.lamppost(-7, 9, g(-7, 9) ?? 1, 1);
    w.tree(-13, 9, g(-13, 9) ?? 1, { kind: "autumn", tall: 4 });
    // A ladder down the cliff to a jetty and a boat
    for (let z = WATER + 2; z <= 0; z++) { const x = face(5, z); if (x !== null) w.add(x + 1, 5, z, "ladder:w"); }
    const c = new Fine(w, "boat"); c.shape([-4, 4, WATER + 1], [-0.6, 5.6, WATER + 1.25], (x, y, z, X) => (X % 5 === 0 ? BOARDS[0] : pickTone(BOARDS.slice(2), hash(X / 5, 1, 1, 3)))); for (const x of [-2.4, -0.8]) for (const y of [4.1, 5.5]) c.box([x - 0.1, y - 0.1, WATER - 1], [x + 0.1, y + 0.1, WATER + 1.7], BOARDS[1]);
    c.shape([-0.2, 2.2, WATER + 0.6], [1.4, 5.2, WATER + 1.5], (x, y, z, X, Y, Z) => { const t = (y - 3.7) / 1.5, half = 0.66 * Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 2.6)), h = z - WATER - 0.6, u = Math.abs(x - 0.6), side = half * (0.55 + h * 0.6), top = 0.55 + t * t * 0.3; if (u > side || h > top) return undefined; if (u > side - 0.13 || h < 0.14 || Math.abs(t) > 0.92) return h > top - 0.12 ? "#997648" : pickTone(["#7f2320", "#8f2c28", "#a03a34"], hash(X, Y >> 2, Z, 4)); return Math.abs(Math.abs(t) - 0.4) < 0.1 && h > 0.3 && h < 0.42 ? "#8a6940" : 0; });
    c.done({ keep: false }); spill.done({ keep: true }); w.lantern(-1, 5, WATER + 2); w.set(-1, 5, WATER + 2, "lantern");

    // Near bank: the road, a covered wagon about to cross, a trader's awning
    w.path(g, [[8, 0], [10, -2], [12, -4], [12, -6]], "path", { wide: 2 });
    const v = new Fine(w, "wagon"), [ax, ay] = [8.4, 0.5]; for (const x of [ax + 0.55, ax + 2.45]) { wheel(v, [x, ay + 0.85, 1.6], 0.6, [0, 1], 0.09); wheel(v, [x, ay - 0.85, 1.6], 0.6, [0, 1], 0.09); v.bar([x, ay - 0.9, 1.6], [x, ay + 0.9, 1.6], 0.06, IRON); }
    v.shape([ax, ay - 0.72, 1.75], [ax + 3, ay + 0.72, 3.7], (x, y, z, X, Y, Z) => { const h = z - 1.75, u = Math.abs(y - ay), t = (x - ax) / 3; if (h < 0.6) return u > 0.6 || h < 0.12 || t < 0.04 || t > 0.96 ? ((Z % 4 === 0) ? BOARDS[1] : pickTone(BOARDS.slice(2), 0.3 + hash(X >> 2, Z >> 2, 1, 5) * 0.5)) : undefined; const r = Math.hypot(u, Math.max(0, h - 1.05)) , lift = 1 + Math.abs(t - 0.5) * 0.1; return r < 0.72 * lift && r > 0.62 * lift ? (X % 9 === 0 ? "#bfae8b" : pickTone(["#d3c39f", "#e0d2b2", "#ece0c4"], hash(X >> 1, Y >> 1, Z >> 1, 6))) : h < 0.7 && r < 0.62 ? "#8d4a3a" : undefined; });
    v.bar([ax - 1.1, ay, 1.35], [ax + 0.1, ay, 1.8], 0.06, "#7b5c37"); v.done(); w.light(ax - 0.3, ay + 0.2, 2.9, { power: 2 });
    // A small clay house with a tiled porch
    w.box(11, -10, 1, 14, -7, 3, (x, y, z) => (z === 1 ? "clayOrange" : "clayCream"), { hollow: true }); w.box(11, -10, 4, 14, -7, 4, slab("clayCream")); for (let i = 11; i <= 14; i++) { w.set(i, -7, 4, "clayCream"); w.set(14, i - 21, 4, "clayCream"); }
    const house = new Fine(w, "house"); for (let i = 0; i < 4; i++) { house.bar([11.5 + i, -6.1, 3.62], [11.5 + i, -5.7, 3.62], 0.13, "#6c513a"); house.bar([14.9, -9.5 + i, 3.62], [15.35, -9.5 + i, 3.62], 0.13, "#6c513a"); } for (const [x, y, r] of [[11.6, -9.2, 0.3], [12.3, -9.4, 0.22]]) house.shape([x - 0.4, y - 0.4, 4.5], [x + 0.4, y + 0.4, 5.4], (a, b, c) => { const h = (c - 4.5) / (r * 2.6), d = Math.hypot(a - x, b - y); return h < 1 && d < r * (h < 0.75 ? Math.sin(h * 3.2 + 0.5) : h > 0.88 ? 0.62 : 0.45) ? (h > 0.4 && h < 0.52 ? "#e0d2b2" : "#a34a2c") : undefined; }); house.done({ keep: true });
    for (const z of [1, 2]) w.set(12, -7, z, "door:s"); w.set(13, -7, 2, "window"); w.set(14, -8, 2, "window"); w.set(14, -9, 2, "window"); w.light(15.8, -8, 2.6, { power: 6 }); w.light(13.4, -5, 2.6, { power: 5 });
    w.tree(8, -9, 1, { kind: "autumn", tall: 4 }); w.set(15, -6, g(15, -6) ?? 1, "barrel"); w.set(10, -7, 1, "crate"); w.lamppost(12, -3, 1, 1);
    w.set(12, 2, 1, "hay"); w.set(11, 2, 1, "barrel");
    const trade = new Fine(w, "trade"); stall(trade, 14.1, -2, 1, [1.1, 0.85], ["#a8322f", "#e0d2b2"]); trade.done({ keep: true }); w.light(15, -0.4, 2.3, { power: 4 }); w.light(14.1, -2, 2.6, { power: 2 });
    // Homes cut into the cliff below the road
    const homes = new Fine(w, "homes"), rock = (x, y, z) => strata(x, y, z); caves(homes, "s", 4, [{ c: 8.9, sill: -3.3, half: 0.42, tall: 1.05, door: true }, { c: 10.35, sill: -2.75, half: 0.36, tall: 0.6 }, { c: 11.6, sill: -2.75, half: 0.36, tall: 0.6 }], rock); caves(homes, "e", 17, [{ c: -1.2, sill: -3.3, half: 0.42, tall: 1.05, door: true }, { c: -2.8, sill: -2.7, half: 0.36, tall: 0.6 }, { c: -5.2, sill: -2.2, half: 0.36, tall: 0.6 }], rock); homes.done();
    const decks = new Fine(w, "decks"); balcony(decks, "s", 4, 8.1, 12, -3.3); balcony(decks, "e", 17, -3.3, 0.1, -3.3); decks.done({ keep: true }); w.light(9.9, 6.2, -2.4, { power: 2.4 }); w.light(18.9, -2, -2.4, { power: 2.4 }); for (const [x, y] of [[16, -6], [16, -5], [16, -4], [15, 1], [14, 1]]) if (g(x, y) !== null) w.add(x, y, g(x, y), fence("pinePlanks"));
    w.scatter(g, ["dryGrass", "dryGrass", "dryGrass", "flowerYellow", "flowerRed"], 0.24); w.hangings(g, 0.1);
  },
  view: { az: 45 },
};

/* ── 3. The crossroads ─────────────────────────────────────────────────── */

const CREAM = ["#8c7d69", "#a3937c", "#b5a68e", "#c4b69e", "#d1c4ad", "#ddd2bd"], FROST = ["#cfdbe8", "#dbe5ef", "#e6eef5", "#f0f5fa"], STONE = ["#4d535f", "#5a616e", "#676f7d", "#757d8b", "#858d9a"];
const CHERRY = ["#6d3f3f", "#8a4a45", "#a0564f", "#b4675d", "#c67c70"], SANDY = ["#a98d56", "#c2a468", "#d0b377", "#dcc288", "#e7d09a"], PALEROCK = ["#5a6272", "#737c8c", "#8b94a4", "#a0a9b7", "#b6bec9"];
defineBlock("gatesSnow", { all: (x, y) => ({ p: { c: pickTone(FROST, 0.2 + smoothNoise(x / 4, y / 4, 65, 4) * 0.55 + hash(x, y, 1, 66) * 0.3) }, h: hash(x, y, 1, 67) * 0.6 }) });
defineBlock("gatesRedBoards", { all: (x, y) => { const n = Math.floor(x / 4); return x % 4 === 3 ? { p: { c: "#4a1c18" }, h: -1.4 } : { p: { c: pickTone(["#7a2a24", "#8a332b", "#9a3d33", "#a84a3e"], 0.2 + hash(n, 1, 1, 71) * 0.4 + smoothNoise(x, y / 5, 72) * 0.35) }, h: 0.3 }; } });

/**
 * A small bridge from a to b along x or y, its middle line at `mid`, `wide` across, climbing from height z0 to z1. `rise` arches it (below 0 it hangs), `line` is a strip of light along its middle.
 * style: { deck: tones, rail: "lattice" | "parapet" | "rope", tones, stone: true for a solid arch below, cap: a paint for the top of the rail }
 */
function span(f, along, a, b, mid, wide, [z0, z1], rise, { deck, rail, tones, stone = false, cap = null, line = null }) {
  const lift = (t) => z0 + (z1 - z0) * clamp(t) + rise * Math.sin(clamp(t) * Math.PI), at = (p, q, r) => (along === "x" ? [p, q, r] : [q, p, r]), low = Math.min(z0, z1) + Math.min(0, rise) - 1.4, high = Math.max(z0, z1) + Math.max(0, rise) + 1.2;
  f.shape(at(a, mid - wide / 2 - 0.15, low), at(b, mid + wide / 2 + 0.15, high), (x, y, c, X, Y, Z) => {
    const [s, u, S, U] = along === "x" ? [x, y - mid, X, Y] : [y, x - mid, Y, X], t = (s - a) / (b - a), top = lift(t), h = c - top, off = Math.abs(u), edge = wide / 2, n = Math.floor((S + 400) / 5), slot = (S + 400) % 5 === 0, pier = Math.abs(((s - a + 0.6) % 1.2) - 0.6);
    if (h <= 0 && off <= edge) {
      if (line && h > -0.13 && off < 0.13) return line; if (line && h > -0.13 && off < 0.2) return GILT;
      if (stone) { const soffit = z0 + (z1 - z0) * t - 1.25 + (rise + 0.85) * Math.sin(clamp(t) * Math.PI) ** 0.8; if (c < soffit) return undefined; const j = Math.floor(t * 9), ring = c < soffit + 0.32; return ring && Math.abs(t * 9 - j - 0.5) > 0.45 ? tones[0] : pickTone(tones, 0.3 + (ring ? 0.2 : 0) + hash(j, ring ? 1 : 2, 1, 5) * 0.25 + (hash(X, Y, Z, 6) - 0.5) * 0.3); }
      if (h > -0.24) return slot && h > -0.13 ? undefined : pickTone(deck, 0.25 + hash(n, 2, 1, 5) * 0.4 + smoothNoise(U / 5, n * 2.7, 6) * 0.35); return h > -0.5 && off > edge - 0.3 && off < edge - 0.08 && rail !== "rope" ? tones[1] : undefined;
    }
    if (off > edge + 0.02 || off < edge - 0.24) return undefined; // the rails
    if (rail === "lattice") return (h < 0.95 && pier < 0.09) || (h > 0.72 && h < 0.86) || (h > 0.34 && h < 0.44 && off < edge - 0.06 && off > edge - 0.18) ? pickTone(tones, 0.45 + hash(X, Y, Z, 7) * 0.4) : undefined;
    if (rail === "rope") { const sag = 0.92 - Math.sin((((s - a) / 1.2) % 1) * Math.PI) * 0.12; return (h < 1 && pier < 0.08) || Math.abs(h - sag) < 0.055 || Math.abs(h - sag * 0.5) < 0.045 ? (pier < 0.08 ? tones[1] : "#b79a63") : undefined; }
    if (h < 0.62) return h > 0.14 && h < 0.44 && pier > 0.2 && pier < 0.5 ? undefined : pickTone(tones, 0.4 + hash(X, Y, Z, 7) * 0.35 + (h > 0.54 ? 0.2 : 0)); return h < 0.74 && cap ? (typeof cap === "function" ? cap(X, Y, Z) : cap) : undefined;
  });
}
/** A palm: a leaning ringed trunk and a crown of drooping fronds. */
function palm(f, x, y, z, tall, lean, seed) {
  let p = [x, y, z]; const steps = 10; for (let i = 0; i < steps; i++) { const t = (i + 1) / steps, q = [x + lean[0] * t * t, y + lean[1] * t * t, z + tall * t]; f.bar(p, q, 0.2 - t * 0.07, (k, off, X, Y, Z) => (Z % 4 === 0 ? "#5a4128" : pickTone(["#75573a", "#8a6a48", "#9c7c57"], hash(X, Y, Z, 5)))); p = q; }
  for (let i = 0; i < 9; i++) { const a = (i / 9) * TAU + seed, reach = 1.9 + hash(i, 1, 1, seed * 10) * 0.5; for (let s = 0; s < 26; s++) { const t = s / 26, m = [p[0] + Math.cos(a) * reach * t, p[1] + Math.sin(a) * reach * t, p[2] + 0.1 + Math.sin(t * 2.4) * 0.55 - t * t * 1.35], half = 0.3 * Math.sin(Math.min(1, t * 1.6 + 0.25) * 2.6) + 0.03; for (let u = -half; u <= half; u += 0.055) if (Math.abs(u) < 0.05 || s % 3) f.box([m[0] - Math.sin(a) * u, m[1] + Math.cos(a) * u, m[2] - Math.abs(u) * 0.5], [m[0] - Math.sin(a) * u + 0.0625, m[1] + Math.cos(a) * u + 0.0625, m[2] - Math.abs(u) * 0.5 + 0.0625], pickTone(["#2f6a34", "#3f7f3c", "#559447", "#74ab57"], 0.2 + t * 0.4 + hash(i, s, Math.round(u * 20), 4) * 0.4)); } }
  f.ball([p[0], p[1], p[2] - 0.08], 0.2, "#6b4a2a");
}
/** Smoke from a chimney: soft puffs that swell and drift from (x, y, z). */
function smoke(f, x, y, z, puffs, drift, size, seed, tones = ["#8d97a8", "#a3adbd", "#b9c3d1", "#d0d8e3"]) {
  for (let i = 0; i < puffs; i++) { const t = i / Math.max(1, puffs - 1), r = size * (0.45 + t * 0.9), c = [x + drift[0] * t + (hash(i, 1, 1, seed) - 0.5) * 0.3, y + drift[1] * t + (hash(i, 2, 1, seed) - 0.5) * 0.3, z + drift[2] * t]; f.shape(c.map((v) => v - r * 1.15), c.map((v) => v + r * 1.15), (a, b, d, X, Y, Z) => { const o = Math.hypot(a - c[0], b - c[1], d - c[2]) / r, n = smoothNoise3(X / 4.2, Y / 4.2, Z / 4.2, seed); return o + (n - 0.5) * 0.55 < 0.92 ? pickTone(tones, 0.25 + ((d - c[2]) / r) * 0.35 + n * 0.5) : undefined; }); }
}

const ROADS = { south: { c: "#94506a", glow: 3.4, glowColour: "#ff5f96" }, east: { c: "#36918a", glow: 2.8, glowColour: "#2fe8cf" }, west: { c: "#5487b8", glow: 3.4, glowColour: "#58aeff" }, north: { c: "#ad6430", glow: 3.4, glowColour: "#ff7f22" } };
/** Clay jars of a few sizes standing together; spots are [x, y, height]. */
function jars(f, z, spots) { spots.forEach(([x, y, high], i) => f.shape([x - 0.5, y - 0.5, z], [x + 0.5, y + 0.5, z + high], (a, b, c) => { const h = (c - z) / high, d = Math.hypot(a - x, b - y), r = high * 0.4 * (h < 0.74 ? Math.sin(h * 3 + 0.55) : h > 0.88 ? 0.62 : 0.44); return d < r ? (h > 0.42 && h < 0.52 ? ["#2f8f8b", "#e0d2b2", "#2f5f9a"][i % 3] : pickTone(["#8f4628", "#a85a34", "#bd6d42"], 0.4 + (hash((a * 16) | 0, (b * 16) | 0, (c * 16) | 0, 3) - 0.5) * 0.4)) : undefined; })); }
/** A signpost with one bare arrow board for every road, each in its road's colour. */
function waypost(f, x, y, z) {
  f.box([x - 0.32, y - 0.32, z], [x + 0.32, y + 0.32, z + 0.22], CREAM[1]); f.bar([x, y, z], [x, y, z + 2.9], 0.1, (t, o, X, Y, Z) => pickTone(BOARDS.slice(1), 0.3 + hash(X, Y, Z >> 2, 5) * 0.5)); f.ball([x, y, z + 2.95], 0.17, GILT);
  [[0, 1, "south"], [1, 0, "east"], [-1, 0, "west"], [0, -1, "north"]].forEach(([dx, dy, road], i) => { const h = z + 2.55 - i * 0.42, tint = { south: "#d8668c", east: "#3fb5a8", west: "#6f9fd4", north: "#d08038" }[road]; f.shape([x - 1.3, y - 1.3, h - 0.17], [x + 1.3, y + 1.3, h + 0.17], (a, b, c) => { const s = (a - x) * dx + (b - y) * dy, v = Math.abs((a - x) * dy - (b - y) * dx), up = Math.abs(c - h); if (v > 0.07 || s < -0.3 || s > 1.2 || up > (s > 0.9 ? 0.17 * (1.2 - s) / 0.3 : 0.15)) return undefined; return up > 0.105 && s < 0.9 ? "#efe6cf" : tint; }); });
}

export const crossroads = {
  title: "Four bridges to four lands",
  seed: 5,
  build(w) {
    const R = 5, c = 0.5, f = new Fine(w, "plaza");
    // Paving: rings of wedge stones, and from the lamp a line of light to every bridge in the colour of the land beyond
    f.shape([-4.7, -4.7, 0.4], [5.7, 5.7, 1.2], (x, y, z, X, Y, Z) => {
      const dx = x - c, dy = y - c, r = Math.hypot(dx, dy), t = Math.atan2(dy, dx) / TAU + 0.5, ax = Math.abs(dx), ay = Math.abs(dy), arm = Math.min(ax, ay), out = Math.max(ax, ay);
      if (r > R + 0.1 || (z > 1 && (r < R - 0.42 || arm < 1.6))) return undefined; if (z > 1.12) return undefined;
      const road = ax > ay ? (dx > 0 ? ROADS.east : ROADS.west) : dy > 0 ? ROADS.south : ROADS.north;
      if (z > 0.86 && z <= 1 && r > 1.95 && arm < 0.17) return road; if (z > 0.86 && r > 1.9 && arm < 0.27) return GILT;
      const row = Math.floor((r - 0.3) / 0.86), wedges = row < 3 ? 12 : row < 5 ? 24 : 32, k = Math.floor(t * wedges + (row % 2) * 0.5), v = (r - 0.3) / 0.86 - row, g = t * wedges + (row % 2) * 0.5 - k, joint = Math.min(v, 1 - v) * 0.86 * 16 < 0.6 || Math.min(g, 1 - g) * (TAU / wedges) * r * 16 < 0.6;
      if (joint && z > 0.92) return undefined; if (joint) return "#6f6251";
      const dark = row === 5, tones = dark ? ["#4a4a55", "#5a5b67", "#6a6c78", "#7b7d89"] : CREAM; return pickTone(tones, 0.3 + hash(k, row, 1, 11) * 0.34 + (hash(X, Y, Z, 12) - 0.5) * 0.2 + ((row + k) % 2) * 0.08);
    });
    // The lamp column
    const oct = (dx, dy) => Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * 0.7071), Q = 11.6;
    f.shape([-1.6, -1.6, 1], [2.6, 2.6, Q + 0.9], (x, y, z, X, Y, Z) => {
      const dx = x - c, dy = y - c, o = oct(dx, dy), r = Math.hypot(dx, dy), h = z - 1, tone = (k) => pickTone(CREAM, k + (hash(X, Y, Z, 13) - 0.5) * 0.16);
      if (h < 0.35) return o < 1.9 ? tone(o > 1.82 || h > 0.29 ? 0.8 : 0.5) : undefined; if (h < 0.7) return o < 1.45 ? tone(o > 1.37 || h > 0.64 ? 0.85 : 0.55) : undefined;
      if (h < 1.9) return o < 0.92 ? (o > 0.86 && h > 0.9 && h < 1.7 && Math.min(Math.abs(dx), Math.abs(dy)) < 0.3 ? undefined : tone(0.62)) : undefined; if (h < 2.1) return o < 1.05 ? (h > 2.02 ? tone(0.9) : GILT) : undefined;
      const top = Q - 1; if (h < top - 1) { const t = (h - 2.1) / (top - 3.1), a = Math.atan2(dy, dx) * 10, flute = Math.cos(a) > 0.2 ? 0 : 0.05; return r < 0.52 - t * 0.12 - flute ? (h < 2.3 || h > top - 1.15 ? GILT : tone(0.75 - (flute ? 0.25 : 0))) : undefined; }
      const k = (h - top + 1); return o < 0.42 + k * k * 0.5 && h < top + 0.1 ? tone(k > 0.9 ? 0.95 : 0.7) : o < 0.95 && h < top + 0.25 && h >= top + 0.1 ? GILT : undefined;
    });
    const GLOBE = [["#b99a62", 2, "#ffa840"], ["#cdb07a", 3.1, "#ffbc5c"], ["#dcc596", 4.6, "#ffd68c"]].map(([k, glow, glowColour]) => ({ c: k, glow, glowColour })), G = Q + 1.85;
    f.shape([-1.4, -1.4, Q + 0.2], [2.4, 2.4, G + 2.4], (x, y, z) => {
      const dx = x - c, dy = y - c, dz = z - G, d = Math.hypot(dx, dy, dz), r = Math.hypot(dx, dy); if (d < 1.5) { const a = Math.atan2(dy, dx), rib = Math.abs(Math.sin(a * 4)) * r < 0.24 || Math.abs(dz) < 0.09 || r < 0.3; return d > 1.38 && rib ? GILT : d < 1.42 ? GLOBE[d > 1.41 - 0.0 ? 0 : clamp(Math.floor((1.2 - Math.hypot(r * 0.7, dz) * 0.62) * 3), 0, 2)] : undefined; }
      if (dz > 1.3 && dz < 1.62) return r < 0.52 - (dz - 1.3) * 0.6 ? GILT : undefined; return dz >= 1.62 && r < 0.13 * (1 - (dz - 1.62) / 0.8) + 0.02 ? GILT : undefined;
    });
    // four arms, each with a small lantern over its road
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const p = (o, z) => [c + dx * o, c + dy * o, z]; const up = Q - 10.8; f.bar(p(0.3, 9.3 + up), p(1.5, 9.8 + up), 0.07, GILT); f.bar(p(1.5, 9.8 + up), p(2.2, 9.55 + up), 0.06, GILT); f.bar(p(0.35, 8.7 + up), p(1.5, 9.75 + up), 0.045, GILT); f.bar(p(2.2, 9.6 + up), p(2.2, 9.25 + up), 0.03, IRON); const m = p(2.2, 8.9 + up); f.shape([m[0] - 0.4, m[1] - 0.4, m[2] - 0.42], [m[0] + 0.4, m[1] + 0.4, m[2] + 0.42], (x, y, z) => { const r = Math.max(Math.abs(x - m[0]), Math.abs(y - m[1])), h = z - m[2] + 0.42; return h < 0.1 || (h > 0.66 && r < 0.36 - (h - 0.66) * 1.2) ? (r < 0.36 ? IRON : undefined) : h < 0.66 && r < 0.29 ? (Math.min(Math.abs(x - m[0]), Math.abs(y - m[1])) > 0.22 ? IRON : { c: "#a8854e", glow: 4.4, glowColour: "#ffbe62" }) : undefined; }); w.light(m[0] + dx * 0.5, m[1] + dy * 0.5, 8.1, { power: 5 }); }
    for (const [dx, dy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) w.light(c + dx * 1.5, c + dy * 1.5, G - 1.2, { power: 15, colour: "#ffc06a", radius: 0.5 });

    // Balustrade and four corner lamps
    f.shape([-4.7, -4.7, 1.1], [5.7, 5.7, 2], (x, y, z, X, Y, Z) => { const dx = x - c, dy = y - c, r = Math.hypot(dx, dy), arm = Math.min(Math.abs(dx), Math.abs(dy)); if (r > R - 0.02 || r < R - 0.34 || arm < 1.75) return undefined; const t = ((Math.atan2(dy, dx) / TAU + 0.5) * 48) % 1, h = z - 1.1; return h > 0.56 ? pickTone(CREAM, 0.75 + hash(X, Y, Z, 14) * 0.2) : Math.abs(t - 0.5) < 0.2 - Math.abs(h - 0.28) * 0.25 + 0.06 || h < 0.08 ? pickTone(CREAM, 0.5 + hash(X, Y, Z, 15) * 0.25) : undefined; });
    waypost(f, c + 2.75, c - 2.75, 1); f.done();
    // What holds it up: a carved drum and a ragged root of rock
    w.disc(0, 0, -1, 4.5, "warmHewn"); w.disc(0, 0, -2, 3.8, "darkHewn"); for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) { const d = Math.hypot(x, y) / 4.2; if (d < 1) w.box(x, y, -3 - Math.round((1 - d) * 5 * (0.5 + smoothNoise(x / 1.6, y / 1.6, 8))), x, y, -3, (i, j, k) => (hash(i, j, k, 3) < 0.06 ? "crystalOre" : "rock")); }

    // Four lands, the near two a step down and the far two a step up, and four bridges each built the way its own land builds
    const S = w.island({ radius: 4.3, wide: 1.1, x: -2, y: 12, z: -1, top: "turf", depth: 4.5, seed: 6, hills: 0.3, ragged: 0.4, flat: [{ x: 2, y: -3, r: 1.8 }] });
    const E = w.island({ radius: 4.3, deep: 1.1, x: 12, y: -2, z: -1, top: "sand", under: "sand", core: "sandstone", depth: 4.5, seed: 7, hills: 0.3, ragged: 0.4, flat: [{ x: -3, y: 2, r: 1.8 }, { x: 0, y: 0, r: 3 }] });
    const W = w.island({ radius: 4.3, deep: 1.1, x: -12, y: 2, z: 1, top: "snow", depth: 5, seed: 9, hills: 0.3, ragged: 0.4, flat: [{ x: 3, y: -2, r: 1.8 }, { x: 0, y: 0, r: 3 }] });
    const N = w.island({ radius: 4.3, wide: 1.1, x: 2, y: -12, z: 1, top: "autumnTurf", depth: 5, seed: 4, hills: 0.3, ragged: 0.4, flat: [{ x: -2, y: 3, r: 1.8 }, { x: 0, y: 0, r: 3 }] });
    const b = new Fine(w, "bridges");
    span(b, "y", 5.3, 9, c, 2.6, [1, 0], 1, { deck: CHERRY, rail: "lattice", tones: ["#6d1f1c", "#8f2a26", "#a8322f", "#c0433b"], line: ROADS.south });
    span(b, "x", 5.3, 9.2, c, 2.6, [1, 0], 0.9, { deck: SANDY, rail: "parapet", tones: SANDY, stone: true, line: ROADS.east });
    span(b, "x", -8.2, -4.3, c, 2.6, [2, 1], 0.7, { deck: PALEROCK, rail: "parapet", tones: PALEROCK, stone: true, cap: (X, Y, Z) => pickTone(FROST, hash(X, Y, Z, 3)), line: ROADS.west });
    span(b, "y", -8, -4.3, c, 2.6, [2, 1], -0.4, { deck: BOARDS.slice(1), rail: "rope", tones: ["#3b2c20", "#5c4327", "#7b5c37", "#8a6940"], line: ROADS.north });
    b.done({ keep: true });

    // South: a blossom garden with a pond
    const pool = w.pond(S, -1, 13, 1.9, { depth: 1, floor: "gravel" }); w.tree(-4, 14, S(-4, 14) ?? 0, { kind: "blossom", tall: 3 }); w.path(S, [[0, 9], [0, 10], [2, 12]], "gravel"); for (const [x, y, z] of pool) if ((x + y) % 3 === 0) w.set(x, y, z + 1, "lily");
    w.light(-2.2, 16.4, 1.6, { power: 7, colour: "#ffb48a" }); w.set(2, 11, S(2, 11) ?? 0, "hewnCarved"); w.set(2, 11, (S(2, 11) ?? 0) + 1, "lampionRed"); w.scatter(S, ["grass", "grass", "flowerPink", "flowerWhite", "flowerPink"], 0.5);
    // East: a domed well-house, palms and cactus
    const [hx, hy] = [10, -4], mx = hx + 2, my = hy + 2, d = new Fine(w, "dome"); w.box(hx, hy, 0, hx + 3, hy + 3, 2, "sandstone"); w.box(hx, hy, 0, hx + 3, hy + 3, 0, "clayCream", { hollow: true });
    d.shape([hx - 0.3, hy - 0.3, 2.9], [hx + 4.3, hy + 4.3, 3.2], (x, y, z, X, Y, Z) => pickTone(SANDY, 0.6 + hash(X, Y, Z, 6) * 0.3)); d.shape([hx, hy, 3.2], [hx + 4, hy + 4, 6], (x, y, z) => { const r = Math.hypot(x - mx, y - my), h = z - 3.2, k = r / 1.85; return h < 0.3 ? r < 1.75 : k < 1 && h - 0.3 < 1.9 * Math.sqrt(1 - k * k) * (1 + 0.16 * (1 - k)) ? true : undefined; }, "tealTiles"); d.bar([mx, my, 5.3], [mx, my, 6.2], 0.06, GILT); d.ball([mx, my, 5.75], 0.15, GILT);
    for (const s of ["e", "s"]) d.shape([hx, hy, 0], [hx + 4, hy + 4, 3], (x, y, z) => { const u = Math.abs(s === "e" ? y - my : x - mx), deep = s === "e" ? hx + 4 - x : hy + 4 - y, v = z; if (deep > 0.6 || u > 0.95) return undefined; const r = v > 1.5 ? Math.hypot(u, (v - 1.5) * 0.8) : u; return r < 0.62 ? (deep > 0.45 ? LAMPLIGHT : 0) : r < 0.8 ? pickTone(["#2a7d7a", "#358f8b"], hash((x * 16) | 0, (z * 16) | 0, 1, 5)) : true; }, "sandstone");
    palm(d, 14.8, -5.2, E(14, -5) ?? 0, 3.7, [0.6, -0.4], 0.4); palm(d, 13.4, -6.4, E(13, -6) ?? 0, 2.9, [-0.3, -0.6], 1.3); d.done(); w.light(hx + 5.3, my, 1.4, { power: 5 }); w.light(mx, hy + 5.3, 1.4, { power: 5 }); const bazaar = new Fine(w, "bazaar"), low = (x, y) => E(x, y) ?? 0; stall(bazaar, 12.1, 2.1, low(12, 2), [1.15, 0.8], ["#2a7d7a", "#eadfc3"]); jars(bazaar, low(14, 1), [[14.4, 1.6, 0.95], [15.1, 1, 0.7], [14.5, 0.7, 0.6]]); jars(bazaar, low(9, 2), [[9.6, 2.7, 0.8], [9.9, 3.4, 0.6]]);
    bazaar.shape([11, 3, low(12, 3)], [13.2, 3.94, low(12, 3) + 0.07], (x, y, z, X, Y) => (Math.min(x - 11, 13.2 - x) < 0.13 || Math.min(y - 3, 3.94 - y) < 0.1 ? "#e0cfa0" : Math.abs(((x * 1.9) % 1) - 0.5) + Math.abs(((y * 1.9) % 1) - 0.5) < 0.42 ? "#d08038" : (X + Y) % 2 ? "#8f2c3a" : "#9c3442")); bazaar.done({ keep: true }); w.light(12.1, 3.6, low(12, 2) + 1.5, { power: 4 });
    // West: a cabin under snow
    w.box(-14, -1, 2, -11, 2, 4, (x) => (x === -14 || x === -11 ? "pineLogY" : "pineLogX"), { hollow: true }); for (const [x, y] of [[-14, 2], [-11, 2], [-11, -1]]) w.box(x, y, 2, x, y, 4, "pineLog"); w.gableRoof(-14, -1, -11, 2, 5, { material: "gatesSnow", ridge: "x", gable: "pinePlanks" });
    w.set(-13, 2, 3, "window"); w.set(-11, 1, 3, "window"); w.set(-11, 0, 3, "window"); w.light(-9.6, 1, 3.6, { power: 5 }); w.light(-12.5, 4.3, 3.6, { power: 4 }); w.box(-13, 0, 6, -13, 0, 8, "cobble"); const m = new Fine(w, "smoke"); smoke(m, -12.5, 0.5, 9.1, 4, [-0.4, -0.5, 1.5], 0.45, 3); m.done({ keep: true });
    w.tree(-15, 4, W(-15, 4) ?? 2, { kind: "frost", tall: 6 }); w.tree(-12, 5, W(-12, 5) ?? 2, { kind: "frost", tall: 4 }); w.lamppost(-9, 3, W(-9, 3) ?? 2, 1);
    // North: a harvest barn and pumpkins
    w.box(1, -15, 2, 4, -12, 4, "gatesRedBoards", { hollow: true }); for (const [x, y] of [[1, -12], [4, -12], [4, -15]]) w.box(x, y, 2, x, y, 4, post("clothCream", 8)); w.gableRoof(1, -15, 4, -12, 5, { material: "shingles", ridge: "y", gable: "gatesRedBoards" });
    w.set(3, -12, 6, "window"); w.set(4, -13, 3, "window"); w.set(4, -14, 3, "window"); w.set(2, -12, 2, "door:s"); w.set(2, -12, 3, "door:s"); w.light(5.4, -13, 3.6, { power: 5 }); w.light(3, -10.5, 4, { power: 4 });
    w.tree(-2, -14, N(-2, -14) ?? 2, { kind: "autumn", tall: 4 }); for (const [x, y, k] of [[4, -9, "jackLantern"], [3, -9, "pumpkin"], [5, -10, "pumpkin"], [-1, -11, "hay"], [-1, -10, "pumpkin"]]) if (N(x, y) !== null) w.set(x, y, N(x, y), k);
    w.scatter(N, ["dryGrass", "dryGrass", "flowerYellow"], 0.3); for (const g of [S, N]) w.hangings(g, 0.3);
  },
};

/* ── 4. The cable car ──────────────────────────────────────────────────── */

for (let v = 0; v < 3; v++) defineBlock(`gatesSnowcap${v}`, {
  side: (x, y) => { const deep = 5 + Math.floor(hash(x, v, 5, 60) * 5); return y < deep ? { p: { c: pickTone(FROST, 0.3 + hash(x, y, v, 61) * 0.6) }, h: 1.4 } : { p: { c: y === deep ? "#3f4551" : pickTone(STONE, 0.1 + smoothNoise(x / 4, y / 2.4, 62 + v, 0) * 0.6 + hash(x, y, v, 63) * 0.3) }, h: hash(x, y, v, 64) }; },
  top: (x, y) => ({ p: { c: pickTone(FROST, 0.25 + smoothNoise(x / 4, y / 4, 65 + v, 4) * 0.5 + hash(x, y, v, 66) * 0.3) }, h: hash(x, y, v, 67) * 0.6 }),
});
const snowcap = (x, y, z) => `gatesSnowcap${Math.floor(hash(x, y, z, 68) * 3)}`;
const BRASSY = "#b98a3c", TIMBER = ["#33241a", "#4a3525", "#5b432f", "#6c513a", "#7e6147"], ICE = ["#8fc3e6", "#a9d6f0", "#c6e7f8"].map((c) => ({ c, gloss: 0.35, rough: 0.12 })), snowTone = (X, Y, Z) => pickTone(FROST, 0.25 + smoothNoise3(X / 6, Y / 6, Z / 6, 65) * 0.5 + hash(X, Y, Z, 66) * 0.25);

/** A mountain cut in half-block steps: snow driven onto its faces, thicker toward the top, bare rock where the wind keeps it clean. high(x, y) is its height at a place, z0 where it starts, [low, peak] the heights between which snow takes over. */
function crag(w, f, [x0, x1], [y0, y1], z0, high, [lowest, peak], seed) {
  const n = 2, size = 16 / n, q = new Map(), at = (i, j) => { const k = i * 4096 + j; if (!q.has(k)) q.set(k, Math.round(high((i + 0.5) / n, (j + 0.5) / n) * n) / n); return q.get(k); };
  for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) {
    let top = -99, low = 99; for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) { const h = at(cx * n + i, cy * n + j); low = Math.min(low, h); if (i >= 0 && i < n && j >= 0 && j < n) top = Math.max(top, h); }
    for (let cz = z0; cz < top; cz++) {
      if (cz + 1 <= low - 0.5) { w.set(cx, cy, cz, "rock"); continue; }
      f.shape([cx, cy, cz], [cx + 1, cy + 1, cz + 1], (x, y, z, X, Y, Z) => {
        const i = Math.floor(X / size), j = Math.floor(Y / size), h = at(i, j), d = h - z; if (d < 0) return undefined;
        const lip = Math.min(X - i * size, Y - j * size, i * size + size - 1 - X, j * size + size - 1 - Y), high = clamp((z - lowest) / (peak - lowest)); // snow slumps a little at its edges
        if (d < 0.18 + smoothNoise(X / 3, Y / 3, seed) * 0.24) return d < 0.05 && lip === 0 && hash(X, Y, 1, seed) < 0.4 ? undefined : snowTone(X, Y, Z);
        const bare = smoothNoise3(X / 13, Y / 13, Z / 21, seed + 6) * 0.7 + smoothNoise3(X / 4, Y / 4, Z / 7, seed + 7) * 0.3; if (bare < 0.3 + high * 0.38) return pickTone(["#9fb4cf", "#b3c5db", "#c8d6e6", "#d9e4ef"], 0.15 + smoothNoise3(X / 5, Y / 5, Z / 3, seed + 8) * 0.7 + hash(X, Y, Z, seed) * 0.12);
        return pickTone(STONE, 0.04 + smoothNoise3(X / 8, Y / 8, Z / 3.4, seed + 1) * 0.6 + hash(i, j, Z >> 2, seed) * 0.22 + (hash(X, Y, Z, seed) - 0.5) * 0.1);
      });
    }
  }
}
/** A steep roof under a blanket of snow, its ridge along x; z is where the walls end. */
function snowRoof(f, x0, x1, y0, y1, z, rise, over, seed) {
  const mid = (y0 + y1) / 2, half = (y1 - y0) / 2 + over, k = rise / ((y1 - y0) / 2), foot = z - k * over;
  f.shape([x0 - over, mid - half, foot], [x1 + over, mid + half, z + rise + 0.9], (x, y, c, X, Y, Z) => {
    const u = Math.abs(y - mid), h = c - (foot + (half - u) * k); if (h < 0) return u < (y1 - y0) / 2 && c > z && ((x > x0 && x < x0 + 0.2) || (x < x1 && x > x1 - 0.2)) ? pickTone(TIMBER, (Y % 5 === 0 ? 0 : 0.35) + hash(Y / 5, 1, 1, 5) * 0.3) : undefined;
    if (h < 0.22) return pickTone(TIMBER, (X % 5 === 0 ? 0.05 : 0.4) + hash(Math.floor(X / 5), 2, 1, 5) * 0.35); const edge = Math.min(x - x0 + over, x1 + over - x, half - u);
    return h < 0.22 + 0.5 * Math.sqrt(clamp(edge * 4)) * (0.65 + smoothNoise(X / 9, Y / 9, seed) * 0.6) ? snowTone(X, Y, Z) : undefined;
  });
  for (let i = 0, n = Math.round((x1 - x0 + over * 2) * 2.6); i < n; i++) for (const s of [-1, 1]) { const p = [x0 - over + 0.15 + i / 2.6, mid + s * (half - 0.06), foot + 0.1], long = 0.15 + hash(i, s, 1, seed) ** 2 * 0.75; f.bar(p, [p[0], p[1], p[2] - long], (t) => 0.075 * (1 - t) + 0.02, (t, o, X, Y, Z) => pickTone(ICE, hash(X, Y, Z, 3))); }
}
/** A round cabin that hangs from its cable at (x, y, z); [tx, ty] is the way the cable runs. */
function cabin(f, x, y, z, [tx, ty], skin = ["#6f1d1a", "#8c2623", "#a42f2a", "#bb3d36"]) {
  const R = 1.36, k = 1.24, base = z - 0.95 - 3.4 * k; // k: its size
  f.shape([x - R * k - 0.2, y - R * k - 0.2, base - 0.1], [x + R * k + 0.2, y + R * k + 0.2, base + 3.5 * k], (a, b, c, X, Y, Z) => {
    const dx = a - x, dy = b - y, r = Math.hypot(dx, dy) / k, h = (c - base) / k, t = Math.atan2(dy, dx), seam = Math.abs(Math.sin(t * 4)) * r / 4, wall = R * (1 - ((h - 1.5) / 2.5) ** 2 * 0.55), red = (k) => pickTone(skin, k + smoothNoise(X / 5, Z / 5, 4) * 0.25 + (hash(X, Y, Z, 5) - 0.5) * 0.12);
    if (h < 0) return undefined; if (h < 0.2) return r < wall - 0.1 ? "#33373f" : undefined; if (h < 0.3) return r < wall + 0.06 ? "#4b515f" : undefined;
    if (h < 1.3) return r < wall ? (seam < 0.03 ? skin[0] : red(0.5)) : undefined; if (h < 1.42) return r < wall + 0.07 ? GILT : undefined;
    if (h < 2.28) return seam < 0.13 || h < 1.52 || h > 2.18 ? (r < wall ? (seam < 0.13 ? "#5a2019" : "#c2b189") : undefined) : r < wall - 0.07 ? { c: "#4a3a28", glow: 0.75 + Math.max(0, h - 1.5) * 0.9, glowColour: hash(X, Y, Z, 6) < 0.5 ? "#ff9c36" : "#ffae4c" } : undefined;
    if (h < 2.4) return r < wall + 0.07 ? GILT : undefined; if (h < 2.62) return r < wall + 0.1 ? red(0.35) : undefined;
    const dome = (R + 0.02) * Math.sqrt(Math.max(0, 1 - ((h - 2.55) / 0.85) ** 2)); return r < dome ? (h < 2.78 + smoothNoise(t * 3, 1, 5) * 0.12 ? red(0.4) : snowTone(X, Y, Z)) : undefined;
  });
  f.bar([x, y, base + 3.3 * k], [x, y, z + 0.05], 0.12, STEEL); for (const s of [-0.5, 0.5]) { f.bar([x, y, z - 0.35], [x + tx * s, y + ty * s, z - 0.05], 0.06, STEEL); wheel(f, [x + tx * s, y + ty * s, z + 0.12], 0.25, [-ty, tx], 0.1, { rim: 0.12, hub: 0.12, paint: STEEL }); }
}

/** A young fir in tiers, snow lying on its boughs. */
function fir(f, x, y, z, tall, seed) {
  const wide = 0.42 + tall * 0.2, tiers = Math.max(3, Math.round(tall * 1.15)), foot = 0.12 * tall; f.bar([x, y, z], [x, y, z + tall * 0.5], 0.07 + tall * 0.03, TIMBER[1]);
  f.shape([x - wide, y - wide, z + foot], [x + wide, y + wide, z + tall], (a, b, c, X, Y, Z) => { const k = ((c - z - foot) / (tall - foot)) * tiers, i = Math.floor(k), part = k - i, dx = a - x, dy = b - y, r = Math.hypot(dx, dy), R = wide * (1 - i / tiers) ** 0.85 * (1 - 0.6 * part) * (0.8 + 0.34 * smoothNoise(Math.atan2(dy, dx) * 2.6 + i * 3, i, seed)); if (r > R) return undefined; const n = smoothNoise3(X / 2.6, Y / 2.6, Z / 2.6, seed + 1); return n + part * 0.35 > 0.66 && r > R * 0.45 ? snowTone(X, Y, Z) : pickTone(["#143029", "#1b4035", "#255243", "#326852"], n * 0.75 + (r / R) * 0.25); });
}

export const cablecar = {
  title: "Cable car between two peaks",
  seed: 9,
  build(w) {
    const g = land(w, [-20, 20], [-20, 20], (x, y) => {
      const m = blot(x, y, -10.6, 3.2, 6, 8, 5), s = blot(x, y, 10.6, -8.2, 4.8, 5.8, 9), lip = (k) => (k < 0.17 ? Math.floor(smoothNoise(x / 1.6 + 9, y / 1.6, 6) * 3.6) : 0); // ledges worn into the rim
      if (m > 0) return { top: (y > 6 ? 1 : 4) - lip(m), bottom: -Math.round(1 + 4 * clamp(m * 2.2) + smoothNoise(x / 2, y / 2, 3) * 2) };
      return s > 0 ? { top: 1 - lip(s), bottom: -Math.round(2 + 4 * clamp(s * 2.2) + smoothNoise(x / 2, y / 2, 3) * 2) } : null;
    }, (x, y, z, down) => (down === 0 ? snowcap(x, y, z) : hash(x, y, z, 4) < 0.03 ? "crystalOre" : "rock"));
    // The peaks: ridged cones, one great and one small
    const f = new Fine(w, "peaks"), spike = (cx, cy, h, k, s) => (x, y) => { const dx = x - cx, dy = y - cy, a = Math.atan2(dy, dx); return h - Math.hypot(dx, dy) * (1 + 0.24 * Math.cos(a * 3 + s) + 0.12 * Math.cos(a * 5 + s * 2)) * k + (1 - Math.abs(smoothNoise(x / 2.7, y / 2.7, s) * 2 - 1) - 0.5) * 3.4 + (smoothNoise(x / 1.1, y / 1.1, s + 3) - 0.5) * 1.4; };
    const p1 = spike(-13.2, 4, 15.6, 1.8, 3), p2 = spike(-14.8, -0.6, 11.4, 1.75, 6), p3 = spike(13.2, -11.8, 11.4, 1.7, 5), p4 = spike(-14.6, 8.8, 7.6, 1.6, 2), p5 = spike(15, -8.4, 7, 1.7, 8);
    const rise = (list) => (x, y) => { const z = g(Math.floor(x), Math.floor(y)); if (z === null) return -9; const h = Math.max(...list.map((p) => p(x, y))); return h > z + 0.4 ? h : -9; };
    crag(w, f, [-18, -8], [-6, 12], 1, rise([p1, p2, p4]), [4, 13], 11); crag(w, f, [8, 17], [-16, -6], 1, rise([p3, p5]), [2, 9.5], 12);
    for (const [near, far, long] of [[-20, 0, 1.6], [0, 20, 1.3]]) { let best = [0, 0, -99]; for (const c of f.cells.values()) if (c.x >= near && c.x < far) for (let i = 4095; i >= 0; i--) if (c.v[i]) { const z = c.z + (i >> 8) / 16; if (z > best[2]) best = [c.x + (((i & 15) >> 3) + 0.5) / 2, c.y + (((i >> 4) & 15) >> 3) / 2 + 0.25, z]; break; } const [x, y, z] = best; f.bar([x, y, z], [x, y, z + 1.75], 0.07, "#c9ccd2"); pennant(f, x, y, z + 1.3, long, ["#8f2723", "#b5352d", "#cf4a3c"]); f.ball([x, y, z + 1.8], 0.12, GILT); } // a flag on either summit
    f.done({ keep: true });

    // The machine room: an arch cut in the cliff under the deck, a great gear turning in the light
    w.box(-7, 0, -2, -4, 3, 3, "rock"); for (let y = 0; y <= 3; y++) for (let x = -7; x <= -4; x++) w.set(x, y, 4, snowcap(x, y, 4)); const m = new Fine(w, "machine"), my = 2, sill = -0.7;
    m.shape([-5, my - 2, -2], [-2.55, my + 2, 3], (x, y, z, X, Y, Z) => { const d = -3 - x, u = y - my, h = z - sill, r = h > 1 ? Math.hypot(u, h - 1) : Math.abs(u), stone = d > 0 ? true : undefined; if (h < 0) return h > -0.36 && Math.abs(u) < 1.75 && d < 0.4 ? hewn(600, h > -0.09 ? 0 : 3, X, Y, Z) : stone; if (r < 1.2) return d > 1.35 ? { c: "#5a4128", glow: 1.1 * clamp(1.25 - r * 0.6), glowColour: "#ff9c3c" } : d > 0 ? 0 : undefined; if (r < 1.62 && d < 0.4 && d > -0.16) { const t = (Math.atan2(h - 1, u) / Math.PI) * 9, k = h > 1 ? Math.floor(t) : Math.floor(h * 2) + (u > 0 ? 40 : 60), seam = h > 1 ? Math.min(t - k, k + 1 - t) * r * 0.35 : Math.abs(h * 2 - Math.round(h * 2)) * 0.5; return seam < 0.03 ? HEWN[0] : hewn(k + 610, r > 1.55 ? 0 : 3, X, Y, Z); } return stone; }, "rock");
    m.shape([-3.95, my - 1.2, sill], [-3.45, my + 1.2, sill + 2.4], (x, y, z) => { const u = y - my + 0.18, h = z - sill - 0.82, r = Math.hypot(u, h), a = Math.atan2(h, u), tooth = Math.cos(a * 14) > 0 ? 0.92 : 0.8; if (r > tooth) return undefined; return r > 0.6 ? "#4b515f" : r < 0.2 ? BRASSY : Math.abs(((a / TAU) * 6 + 9) % 1 - 0.5) < 0.14 / Math.max(0.3, r) * 0.5 ? "#5d6472" : undefined; }); m.done(); w.light(-2.2, my, sill + 0.9, { power: 5, colour: "#ffb061" });

    // Cables: two lines from A to B with a little slack in each
    const A = [-5.2, -0.6, 8.7], B = [6.6, -5.5, 5.9], L = Math.hypot(B[0] - A[0], B[1] - A[1]), t = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], n = [-t[1], t[0]], c = new Fine(w, "cable");
    const at = (k, o) => [A[0] + (B[0] - A[0]) * k + n[0] * o, A[1] + (B[1] - A[1]) * k + n[1] * o, A[2] + (B[2] - A[2]) * k - Math.sin(k * Math.PI) * 0.7];
    for (const o of [-1.35, 1.35]) for (let i = 0; i < 14; i++) c.bar(at(i / 14, o), at((i + 1) / 14, o), 0.1, "#98a1b0");
    for (const o of [-1.35, 1.35]) for (let i = 1; i < 12; i++) { const [x, y, z] = at(i / 12, o); if ([[0.37, 1.35], [0.7, -1.35]].some(([k, q]) => q === o && Math.abs(k - i / 12) < 0.07)) continue; c.bar([x, y, z], [x, y, z - 0.3], 0.035, IRON); c.ball([x, y, z - 0.38], 0.13, { c: "#c9a869", glow: 9, glowColour: "#ffc46e" }); }
    // The great wheels and the axles they turn on
    const iron = { rim: 0.32, hub: 0.36, spokes: 8, spoke: 0.085, paint: "#5d6472", tyre: "#363b46" };
    for (const [m, r] of [[A, 1.75], [B, 1.4]]) { for (const o of [-1.35, 1.35]) wheel(c, [m[0] + n[0] * o, m[1] + n[1] * o, m[2] - r], r, n, 0.17, iron); c.bar([m[0] - n[0] * 1.95, m[1] - n[1] * 1.95, m[2] - r], [m[0] + n[0] * 1.95, m[1] + n[1] * 1.95, m[2] - r], 0.13, "#8f97a5"); }
    for (const [k, o] of [[0.37, 1.35], [0.7, -1.35]]) { const [x, y, z] = at(k, o); cabin(c, x, y, z, t); w.light(x + 2.2, y + 2.2, z - 2.9, { power: 6 }); w.light(x + 0.4, y + 0.4, z - 5.9, { power: 2 }); }
    c.done({ keep: true });

    // Near station: stone foot, timber hall open to the front, a deck over the drop
    const f2 = new Fine(w, "hall"), [x0, x1, y0, y1] = [-11, -7, -4, 2];
    w.box(x0, y0, 5, x1 - 1, y1 - 1, 7, null); w.box(x0, y0, 5, x1 - 1, y1 - 1, 5, "cobble", { hollow: true }); w.box(x0, y0, 6, x1 - 1, y1 - 1, 7, "pinePlanks", { hollow: true }); w.box(x1 - 1, y0 + 1, 5, x1 - 1, y1 - 2, 7, null); for (const [x, y] of [[x0, y1 - 1], [x1 - 1, y1 - 1], [x1 - 1, y0]]) w.box(x, y, 5, x, y, 7, "pineLog"); w.box(x0 + 1, y0 + 1, 4, x1 - 1, y1 - 2, 4, "oakPlanks");
    snowRoof(f2, x0, x1, y0, y1, 8, 2.9, 0.8, 21); f2.done({ keep: true });
    w.set(-9, 1, 6, "window"); w.set(-10, 1, 6, "window"); w.set(-11, -2, 6, "window"); w.set(-11, -1, 6, "window"); w.lantern(-9, -2, 7, { hang: true }); w.light(-7.6, -0.9, 6.6, { power: 12 });
    const k = new Fine(w, "deck"); k.shape([-7, -4.2, 4.72], [-3.9, 2.2, 5], (x, y, z, X, Y) => (Y % 5 === 0 ? undefined : pickTone(TIMBER, 0.3 + hash(Math.floor(Y / 5), 1, 1, 9) * 0.35 + smoothNoise(X / 5, Y, 3) * 0.2))); for (const y of [-3.6, -1, 1.7]) { k.bar([-4.2, y, 4.7], [-6.2, y, 2.4], 0.13, TIMBER[1]); k.bar([-7, y, 4.62], [-3.9, y, 4.62], 0.12, TIMBER[1]); }
    for (const y of [-4, 2]) { for (const x of [-6.8, -5.4, -4.1]) k.bar([x, y, 5], [x, y, 6], 0.08, TIMBER[2]); k.bar([-6.8, y, 5.95], [-4, y, 5.95], 0.07, TIMBER[3]); k.bar([-6.8, y, 5.5], [-4, y, 5.5], 0.05, TIMBER[2]); } k.done({ keep: true });
    // Far station: a snug hut with a stove
    const h = new Fine(w, "hut"); w.box(8, -9, 1, 11, -6, 4, null); w.box(8, -9, 1, 11, -6, 2, "cobble"); w.box(8, -9, 3, 11, -6, 4, "pinePlanks", { hollow: true }); for (const [x, y] of [[8, -6], [11, -6], [11, -9]]) w.box(x, y, 2, x, y, 4, "pineLog"); snowRoof(h, 8, 12, -9, -5, 5, 2.3, 0.7, 22); w.box(9, -8, 6, 9, -8, 8, "cobble"); smoke(h, 9.5, -7.5, 9.1, 5, [-0.7, -0.5, 2], 0.42, 5); h.done({ keep: true });
    w.set(9, -6, 3, "window"); w.set(11, -7, 3, "window"); w.set(11, -8, 3, "window"); w.light(13.4, -7, 3.6, { power: 6 }); w.light(9.5, -3.8, 3.6, { power: 4 }); w.lamppost(12, -5, g(12, -5) ?? 2, 1);
    // The lower terrace: firs round a frozen pool, steps up to the hall
    for (const { x, y, z } of g.cells()) if (z === 2 && Math.hypot((x + 8.5) / 1.6, y - 9) < 1.6 && [[1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => g(x + a, y + b) !== null)) w.set(x, y, 1, "ice");
    for (let i = 0; i < 3; i++) { w.box(-7, 7 + i, 4 - i, -6, 7 + i, 4 - i, stairs("cobble", "n")); if (i < 2) w.box(-7, 7 + i, 2, -6, 7 + i, 3 - i, "cobble"); }
    const wood = new Fine(w, "firs"), on = (x, y) => { let z = 12; while (z > -9 && !w.has(Math.floor(x), Math.floor(y), z)) z--; return z + (w.get(Math.floor(x), Math.floor(y), z)?.startsWith("gates:") ? 0.6 : 1); };
    for (const [x, y, tall, s] of [[-11.5, 10.6, 5.2, 1], [-13.4, 9.6, 4.2, 2], [-13.2, 11.4, 2.6, 3], [-10.4, 12.3, 2, 4], [-4.4, 7.5, 2.2, 5], [-4.5, 9.4, 1.5, 6], [13.6, -4.4, 4.2, 7], [14.6, -6.2, 3.2, 8], [12.4, -2.4, 2, 9], [7.5, -10.4, 3.4, 10], [8.5, -2.6, 1.5, 11]]) if (g(Math.floor(x), Math.floor(y)) !== null) fir(wood, x, y, on(x, y), tall, s);
    wood.done({ keep: true });
    const frozen = new Fine(w, "frozen"), rime = ["#7fb4dd", "#9ccbea", "#bfe0f4", "#dff1fb", "#f4fbff"].map((c) => ({ c, gloss: 0.35, rough: 0.12 })); for (const { x, y, z } of g.cells()) { if (x >= -10 && x <= -8 && y > 9) { w.set(x, y, z - 1, "ice"); if (g(x, y + 1) === null) cascade(frozen, x, x + 1, y + 1, z - 0.02, 3.4 + hash(x, 1, 1, 3) * 1.4, 8, false, rime); } if (x >= 9 && x <= 10 && y > -4 && g(x, y + 1) === null) cascade(frozen, x, x + 1, y + 1, z - 0.02, 3 + hash(x, 1, 1, 3) * 1.6, 9, false, rime); } frozen.done({ keep: true });
    w.lamppost(-7, 4, g(-7, 4) ?? 5, 1); w.lamppost(-6, 10, g(-6, 10) ?? 2, 1); w.lamppost(-12, 11, g(-12, 11) ?? 1, 1); w.set(-7, 11, g(-7, 11) ?? 2, "crate");
    // Icicles under every snowy lip
    const ic = new Fine(w, "ice"); for (const { x, y, z } of g.cells()) for (const [a, b] of [[1, 0], [0, 1]]) { if ((g(x + a, y + b) ?? -9) >= z) continue; for (let i = 0; i < 4; i++) { const r = hash(x * 4 + i, y * 4 + a, z, 7); if (r > 0.42) continue; const u = (i + 0.5) / 4, p = a ? [x + 1.05, y + u, z - 0.42] : [x + u, y + 1.05, z - 0.42]; ic.bar(p, [p[0], p[1], p[2] - 0.25 - r * 2], (q) => 0.085 * (1 - q) + 0.02, (q, o, X, Y, Z) => pickTone(ICE, hash(X, Y, Z, 3))); } } ic.done({ keep: true });
  },
  view: { az: 45 },
};

/* ── 5. The viaduct ────────────────────────────────────────────────────── */

const LIVERY = ["#5f1a18", "#7a211e", "#8f2925", "#a2342e"], SOOT = ["#1f2229", "#292d36", "#343944", "#424855"], BRICKS = ["#7a3528", "#8a3f30", "#9a4a38", "#aa5744"], BRASS = { c: "#c9973c", gloss: 0.5, rough: 0.25 }, RAIL = "#a3abb8";
const paintOf = (list, k = 0.45, spread = 0.2) => (x, y, z, X, Y, Z) => pickTone(list, k + (smoothNoise3(X / 5, Y / 5, Z / 5, 14) - 0.5) * 0.4 + (hash(X, Y, Z, 15) - 0.5) * spread);
const HEADLAMP = { c: "#a89a78", glow: 7, glowColour: "#ffe3b0" };

/** A little tank engine running toward +x. (x, y, z): the back of its cab, the middle of the track, the top of the rails. About 5.3 blocks long. */
function engine(f, x, y, z) {
  const P = (a, b, c) => [x + a, y + b, z + c], red = paintOf(LIVERY, 0.55), black = paintOf(SOOT, 0.4);
  f.box(P(-0.1, -0.6, 0.55), P(5, 0.6, 0.85), black);
  for (const s of [-1, 1]) {
    for (const a of [0.75, 1.85, 2.95]) wheel(f, P(a, s * 0.7, 0.56), 0.56, [0, 1], 0.1, { rim: 0.13, hub: 0.15, spokes: 10, spoke: 0.04, paint: "#a2342e", tyre: "#8f97a5", turn: a });
    wheel(f, P(4.35, s * 0.7, 0.34), 0.34, [0, 1], 0.1, { rim: 0.1, hub: 0.12, spokes: 8, spoke: 0.035, paint: "#a2342e", tyre: "#8f97a5" });
    f.bar(P(0.75, s * 0.86, 0.42), P(2.95, s * 0.86, 0.42), 0.06, "#c4cbd6"); f.bar(P(1.85, s * 0.92, 0.42), P(4, s * 0.92, 0.72), 0.05, "#dfe5ee");
    f.box(P(3.75, s * 0.86 - 0.17, 0.5), P(4.65, s * 0.86 + 0.17, 0.98), (a, b, c, X, Y, Z) => (a < x + 3.82 || a > x + 4.58 ? BRASS : red(a, b, c, X, Y, Z)));
  }
  f.box(P(-0.1, -0.88, 1.06), P(5, 0.88, 1.16), (a, b) => (Math.abs(b - y) > 0.81 || a > x + 4.93 ? BRASS : SOOT[1]));
  // boiler with brass bands, smokebox and its door
  f.shape(P(1.2, -0.8, 1.1), P(5.05, 0.8, 2.75), (a, b, c, X, Y, Z) => {
    const u = a - x, r = Math.hypot(b - y, c - z - 1.92); if (u > 4) { if (u > 4.92) return r < 0.62 ? (r > 0.52 ? "#4b515f" : r < 0.09 || (Math.abs(b - y) < 0.045 && r < 0.42) ? BRASS : SOOT[1]) : undefined; return r < 0.74 ? (u < 4.08 || u > 4.84 ? "#4b515f" : black(a, b, c, X, Y, Z)) : undefined; }
    return r < 0.7 ? (Math.abs((u % 0.92) - 0.46) < 0.05 && r > 0.64 ? BRASS : red(a, b, c, X, Y, Z)) : undefined;
  });
  f.box(P(1.2, -0.55, 1.1), P(4.6, 0.55, 1.5), black);
  // chimney, domes, whistle
  f.shape(P(4.05, -0.4, 2.55), P(4.85, 0.4, 3.62), (a, b, c) => { const h = c - z - 2.55, r = Math.hypot(a - x - 4.45, b - y), wide = h < 0.16 ? 0.3 - h * 0.6 : 0.19 + (h - 0.16) * 0.13; return r < wide + (h > 0.86 ? 0.06 : 0) && !(h > 0.7 && r < 0.17) ? (h > 0.86 && h < 1.02 ? BRASS : SOOT[2]) : undefined; });
  for (const [a, r, h] of [[2.95, 0.31, 0.5], [2, 0.23, 0.34]]) f.shape(P(a - 0.4, -0.4, 2.5), P(a + 0.4, 0.4, 3.2), (p, q, c) => { const d = Math.hypot(p - x - a, q - y), k = c - z - 2.56; return k < h * 0.5 ? (d < r ? BRASS : undefined) : Math.hypot(d, (k - h * 0.5) * (r / (h * 0.5))) < r ? BRASS : undefined; });
  // cab: open sides, the fire's glow inside, a curved roof
  f.shape(P(-0.15, -0.88, 1.16), P(1.3, 0.88, 3.3), (a, b, c, X, Y, Z) => {
    const u = a - x, v = Math.abs(b - y), h = c - z - 1.16, top = 1.72 + 0.2 * (1 - (v / 0.95) ** 2); if (h > top) return undefined; if (h > top - 0.13) return v < 0.93 ? SOOT[2] : undefined; if (v > 0.86 || u < 0 || u > 1.2) return undefined;
    const side = v > 0.76, front = u > 1.08; if (h > 0.82 && h < 1.42 && ((side && u > 0.22 && u < 0.92) || (front && v > 0.25 && v < 0.66))) return front ? { c: "#4a3a28", glow: 1.4, glowColour: "#ffb045" } : 0;
    if (side) return h > 0.74 && h < 0.8 ? BRASS : u < 0.08 || h > 1.46 ? "#d3c39f" : red(a, b, c, X, Y, Z); if (front) return red(a, b, c, X, Y, Z); return h < 0.1 ? SOOT[0] : u > 0.95 && h < 0.9 && v < 0.5 ? { c: "#a04a1c", glow: 5, glowColour: "#ff8a34" } : 0;
  });
  // buffer beam, buffers and lamps
  f.box(P(4.95, -0.86, 0.72), P(5.12, 0.86, 1.12), "#b5382f"); for (const s of [-1, 1]) { f.bar(P(5.1, s * 0.56, 0.92), P(5.38, s * 0.56, 0.92), 0.07, "#6f7785"); f.bar(P(5.36, s * 0.56, 0.92), P(5.44, s * 0.56, 0.92), 0.17, "#8f97a5"); f.ball(P(5.05, s * 0.56, 1.32), 0.13, HEADLAMP); }
  f.bar(P(4.85, 0, 2.86), P(5.02, 0, 2.86), 0.2, BRASS); f.bar(P(5.0, 0, 2.86), P(5.09, 0, 2.86), 0.15, HEADLAMP);
}
/** A coal tender 2 blocks long behind the engine. */
function tender(f, x, y, z) {
  f.box([x, y - 0.7, z + 0.5], [x + 2, y + 0.7, z + 0.85], paintOf(SOOT, 0.4)); for (const a of [0.5, 1.5]) for (const s of [-1, 1]) wheel(f, [x + a, y + s * 0.7, z + 0.36], 0.36, [0, 1], 0.1, { rim: 0.1, hub: 0.12, spoke: 0.035, paint: "#a2342e", tyre: "#8f97a5" });
  f.shape([x + 0.04, y - 0.86, z + 0.85], [x + 1.96, y + 0.86, z + 2.4], (a, b, c, X, Y, Z) => { const h = c - z - 0.85, u = a - x, v = Math.abs(b - y), wall = v > 0.76 || u < 0.16 || u > 1.84; if (h < 1.05) return wall && (Math.abs(h - 0.9) < 0.04 || Math.abs(h - 0.14) < 0.04) ? BRASS : paintOf(LIVERY, 0.55)(a, b, c, X, Y, Z); return !wall && h < 1.1 + 0.32 * Math.sin((u / 2) * Math.PI) * (0.5 + smoothNoise(X / 3.4, Y / 3.4, 6)) ? pickTone(["#15171c", "#20232a", "#30343e"], hash(X >> 1, Y >> 1, Z >> 1, 6)) : undefined; });
}
/** A carriage `long` blocks long with lit windows. */
function carriage(f, x, y, z, long) {
  f.box([x + 0.1, y - 0.55, z + 0.45], [x + long - 0.1, y + 0.55, z + 0.72], paintOf(SOOT, 0.35)); for (const a of [0.65, 1.4, long - 1.4, long - 0.65]) for (const s of [-1, 1]) wheel(f, [x + a, y + s * 0.68, z + 0.34], 0.34, [0, 1], 0.1, { rim: 0.12, hub: 0.12, spokes: 6, spoke: 0.04, paint: "#4b515f", tyre: "#8f97a5" });
  const n = Math.round((long - 0.5) / 0.72), pitch = (long - 0.5) / n;
  f.shape([x, y - 0.95, z + 0.72], [x + long, y + 0.95, z + 3.15], (a, b, c, X, Y, Z) => {
    const u = a - x, v = Math.abs(b - y), h = c - z - 0.72, end = Math.min(u, long - u); if (h > 1.82) { const rise = 0.34 * (1 - (v / 0.94) ** 2) ** 0.6 + (v < 0.42 && end > 0.4 ? 0.2 : 0); return v < 0.94 && h < 1.82 + rise ? (v < 0.42 && h > 2.2 ? SOOT[2] : SOOT[3]) : undefined; }
    if (v > 0.86) return undefined; if (h < 0.1) return SOOT[1]; if (h < 0.78) return h > 0.7 ? BRASS : (u * 1.6) % 1 < 0.06 ? LIVERY[0] : paintOf(LIVERY, 0.5)(a, b, c, X, Y, Z);
    const w = ((u - 0.25) / pitch) % 1, inside = u > 0.25 && u < long - 0.25, open = inside && w > 0.17 && w < 0.83 && h > 0.92 && h < 1.5, frame = inside && w > 0.06 && w < 0.94 && h > 0.84 && h < 1.58;
    if (v > 0.8) return open ? 0 : frame ? "#d8c9a4" : h > 1.7 ? BRASS : paintOf(LIVERY, 0.32)(a, b, c, X, Y, Z); if (open) return v > 0.7 ? { c: "#4a3a28", glow: 2.6 + (h < 1.05 ? -0.9 : 0), glowColour: hash(X, 1, Z, 6) < 0.5 ? "#ffa43e" : "#ffb556" } : "#4a3a28"; return paintOf(LIVERY, 0.32)(a, b, c, X, Y, Z);
  });
}
/** The stone front of a tunnel. Its mouth is 3 wide; m the middle of the track there, z the track bed, side "e" (+x) or "s" (+y) the way it looks. */
function tunnelMouth(f, m, y, z, side) {
  const at = (p, q, r) => (side === "e" ? [y + q, m + p, r] : [m + p, y + q, r]);
  f.shape(at(-2.9, -0.9, z), at(2.9, 0.35, z + 5.1), (a, b, c, X, Y, Z) => {
    const u = side === "e" ? b - m : a - m, d = side === "e" ? a - y : b - y, h = c - z, up = h - 1.75, r = up > 0 ? Math.hypot(u, up) : Math.abs(u), v = Math.abs(u), S = side === "e" ? Y : X; if (r < 1.5) return h < 4 ? 0 : undefined;
    const pillar = v > 2.2; if (h > 4.55 + (pillar ? 0.35 : 0)) return undefined; const ledge = h > 3.95 && h < 4.2, face = ledge ? 0.3 : pillar ? 0.24 : r < 2 ? 0.16 : 0.02; if (d > face) return undefined;
    if (r < 2 && up > -0.05) { const t = (Math.atan2(up, u) / Math.PI) * 11, k = Math.floor(t); return Math.min(t - k, k + 1 - t) * r * 0.285 * 16 < 0.6 ? (d > face - 0.1 ? undefined : HEWN[0]) : hewn(k + 200, r > 1.94 || r < 1.56 ? 0 : 3, X, Y, Z, 0.12); }
    const row = Math.floor(h / 0.5), q = (S / 16 + row * 0.35) % 0.9; return !ledge && (Math.abs(h / 0.5 - row - 0.5) > 0.44 || q < 0.06) ? HEWN[0] : hewn(row * 7 + Math.floor((S / 16 + row * 0.35) / 0.9), ledge && d > 0.2 ? 0 : 3, X, Y, Z, h > 4.2 ? 0.45 : 0.18);
  });
}

/** A lantern on an iron bracket that reaches out from a wall toward +y. (x, y, z): where the bracket meets the wall. */
function bracket(w, f, x, y, z, power = 4) {
  f.bar([x, y - 0.1, z], [x, y + 0.62, z], 0.06, IRON); f.bar([x, y, z - 0.42], [x, y + 0.42, z - 0.02], 0.05, IRON); f.box([x - 0.2, y + 0.4, z - 0.24], [x + 0.2, y + 0.8, z - 0.14], IRON); f.box([x - 0.15, y + 0.45, z - 0.6], [x + 0.15, y + 0.75, z - 0.24], { c: "#a88a58", glow: 7, glowColour: "#ffc06a" }); f.box([x - 0.2, y + 0.4, z - 0.68], [x + 0.2, y + 0.8, z - 0.6], IRON);
  w.light(x, y + 1.15, z - 0.45, { power });
}
/** A railway signal: white post, red arm, green light. */
function semaphore(w, f, x, y, z, tall) {
  f.box([x - 0.36, y - 0.36, z], [x + 0.36, y + 0.36, z + 0.3], HEWN[3]); f.box([x - 0.13, y - 0.13, z + 0.3], [x + 0.13, y + 0.13, z + tall], (a, b, c) => (c < z + 1.1 ? SOOT[1] : "#d9dde3")); f.ball([x, y, z + tall + 0.16], 0.19, BRASS);
  const h = z + tall - 0.55; f.box([x + 0.05, y + 0.13, h - 0.17], [x + 1.75, y + 0.23, h + 0.17], (a) => (a > x + 1.32 && a < x + 1.5 ? "#e8ebef" : "#b5342b")); f.box([x - 0.55, y + 0.1, h - 0.24], [x - 0.13, y + 0.28, h + 0.24], (a, b, c) => (Math.hypot(a - x + 0.34, c - h) < 0.16 ? { c: "#2f8f66", glow: 6, glowColour: "#6dffb4" } : IRON));
  for (let i = 0; i < 9; i++) f.box([x - 0.13, y + 0.13, z + 0.7 + i * 0.42], [x + 0.13, y + 0.3, z + 0.76 + i * 0.42], IRON); w.light(x - 0.34, y + 0.95, h, { power: 1.6, colour: "#6dffb4" });
}

/** A mine cut into a cliff that looks along +x at `plane`: timber props, a trestle outside it and a tub of ore on its rails. y is its middle, z its floor. */
function mine(w, f, plane, y, z) {
  const wood = (X, Y, Z, k = 0.4) => pickTone(BOARDS.slice(1), k + (smoothNoise3(X / 3, Y / 3, Z / 9, 31) - 0.5) * 0.6);
  f.shape([plane - 2, Math.floor(y - 2), z - 1], [plane + 0.2, Math.ceil(y + 2), z + 3], (a, b, c, X, Y, Z) => {
    const d = plane - a, u = Math.abs(b - y), h = c - z; if (h > 0 && h < 1.75 && u < 0.86) { if (d > 1.55) return { c: "#4a3522", glow: 1.5 * clamp(1.3 - Math.hypot(u, h - 0.8) * 0.7), glowColour: "#ff9f42" }; if (Math.abs(d - 0.95) < 0.11 && (u > 0.68 || h > 1.56)) return wood(X, Y, Z, 0.2); return h < 0.09 && Math.abs(u - 0.32) < 0.05 ? RAIL : d > 0 ? 0 : undefined; }
    if (d < 0.3 && d > -0.14 && ((u < 1.1 && u > 0.84 && h > 0 && h < 1.75) || (u < 1.34 && h >= 1.75 && h < 2.03))) return wood(X, Y, Z, h > 1.75 ? 0.55 : 0.4); return d > 0 ? true : undefined;
  }, (x, yy, zz) => "rock");
  f.shape([plane, y - 1.3, z - 0.15], [plane + 2.3, y + 1.3, z], (a, b, c, X, Y) => (X % 5 === 0 ? undefined : pickTone(BOARDS.slice(1), 0.25 + hash(Math.floor(X / 5), 1, 1, 9) * 0.5))); for (const s of [-0.32, 0.32]) f.box([plane, y + s - 0.05, z], [plane + 2.2, y + s + 0.05, z + 0.09], RAIL);
  for (const s of [-1.15, 1.15]) { f.bar([plane, y + s, z - 1.5], [plane + 2.1, y + s, z - 0.15], 0.09, BOARDS[1]); for (const o of [0.7, 2.2]) f.box([plane + o - 0.06, y + s - 0.06, z], [plane + o + 0.06, y + s + 0.06, z + 0.8], BOARDS[2]); f.box([plane, y + s - 0.05, z + 0.7], [plane + 2.26, y + s + 0.05, z + 0.8], BOARDS[4]); }
  f.shape([plane + 0.85, y - 0.55, z + 0.1], [plane + 1.95, y + 0.55, z + 1.2], (a, b, c, X, Y, Z) => { const h = c - z - 0.28, lean = 0.36 + h * 0.18, u = Math.abs(b - y), v = Math.abs(a - plane - 1.4), side = 0.42 + h * 0.12; if (h < 0) return undefined; if (h < 0.55) return u < lean && v < side ? (h > 0.46 && (u > lean - 0.08 || v > side - 0.08) ? "#8f97a5" : u > lean - 0.09 || v > side - 0.09 || h < 0.1 ? SOOT[2] : "#6d4630") : undefined; return u < lean - 0.1 && v < side - 0.1 && h < 0.6 + smoothNoise(X / 2.6, Y / 2.6, 7) * 0.4 ? pickTone(["#7a4a30", "#a8663c", "#d08a52", "#6b6f7a"], hash(X >> 1, Y >> 1, Z >> 1, 8)) : undefined; });
  for (const o of [1.12, 1.68]) for (const s of [-0.32, 0.32]) wheel(f, [plane + o, y + s, z + 0.24], 0.16, [0, 1], 0.06, { rim: 0.06, hub: 0.05, paint: "#4b515f" });
  f.bar([plane, y + 1.2, z + 1.9], [plane + 0.75, y + 1.2, z + 1.9], 0.05, IRON); f.box([plane + 0.5, y + 1.05, z + 1.36], [plane + 0.8, y + 1.35, z + 1.72], { c: "#a88a58", glow: 7, glowColour: "#ffc06a" }); f.box([plane + 0.45, y + 1, z + 1.72], [plane + 0.85, y + 1.4, z + 1.8], IRON); w.light(plane + 1.2, y + 0.6, z + 1.8, { power: 6 });
}

export const viaduct = {
  title: "Night train over a viaduct",
  seed: 6,
  build(w) {
    const D = 9, mid = 1.5, G = D + 0.22, bulge = (x, y, cx, cy, rx, ry, h) => { const k = Math.abs((x - cx) / rx) ** 2.6 + Math.abs((y - cy) / ry) ** 2.6; return k < 1 ? h * (1 - k) ** 0.42 : 0; };
    const g = land(w, [-22, 22], [-20, 16], (x, y) => {
      const n = (smoothNoise(x / 2.2, y / 2.2, 31) - 0.5) * 1.6, under = (k, d) => 1 - Math.round(d * clamp(k * 2.4) + smoothNoise(x / 1.4, y / 1.4, 3) ** 2 * 4.2), nick = hash(x, y, 1, 32) < 0.22 ? 1 : 0;
      const l = blot(x, y, -12.2, 1, 4.9, 5.4, 5), r = blot(x, y, 10.8, -4.6, 4.9, 8, 9), l2 = blot(x, y, -12.2, 3.6, 4.8, 5, 7), r2 = blot(x, y, 11.4, 0.6, 4.7, 5.8, 8), v = blot(x, y, -0.4, 2.8, 12.4, 6.8, 13);
      if (l > 0 && x < -7) return { top: Math.round(D - 1 + Math.max(0, bulge(x, y, -12.6, 0.8, 5, 5.2, 4.2) + n)), bottom: under(l, 3) };
      if (r > 0 && x > 6) return { top: Math.round(D - 1 + Math.max(0, bulge(x, y, 10.6, -9.4, 4.8, 5, 4.4) + (y < -5 ? n : 0))), bottom: under(r, 3) };
      if (l2 > 0 && x < -8) return { top: 5 - (l2 < 0.2 ? nick : 0), bottom: under(l2, 2.4) }; if (r2 > 0 && x > 8) return { top: 5 - (r2 < 0.2 && x !== 13 ? nick : 0), bottom: under(r2, 2.4) };
      return v > 0 ? { top: Math.round(smoothNoise(x / 4, y / 4, 8) * 0.9 + (Math.abs(x) > 4.5 ? 1.3 : 0.2)), bottom: under(v, 2.4) } : null;
    }, (x, y, z, down) => (down === 0 ? "turf" : down < 2 ? "dirt" : hash(x, y, z, 5) < 0.03 ? "copperOre" : "rock"));
    // The track: straight across, then a quarter turn into the far hill
    const [bx, by, br] = [7.5, -1.5, 3], lane = (x, y) => (x <= bx ? [x, y - mid] : y > by ? [bx + Math.atan2(x - bx, y - by) * br, Math.hypot(x - bx, y - by) - br] : [bx + (Math.PI / 2) * br + by - y, x - bx - br]);
    w.box(-16, 0, D, -8, 2, D + 3, null); w.box(9, -10, D, 11, -4, D + 3, null); // the bores
    for (let x = 8; x <= 12; x++) for (let y = -9; y <= -5; y++) { if (g(x, y) === null) continue; w.set(x, y, D + 3, "dirt"); if (!w.has(x, y, D + 4)) w.set(x, y, D + 4, "turf"); }
    for (let x = -16; x <= 14; x++) for (let y = -14; y <= 3; y++) { const [, off] = lane(x + 0.5, y + 0.5); if (Math.abs(off) < 1.35 && (x > 6 || x < -7) && w.has(x, y, D - 1)) { w.set(x, y, D - 1, "gravel"); for (let z = D; z < D + 3; z++) w.set(x, y, z, null); } }

    // The viaduct: tapering piers, three round arches ringed in brick, cornice and parapet
    const v = new Fine(w, "viaduct"), X0 = -7, X1 = 7, pitch = (X1 - X0) / 3, spring = D - 3.1;
    v.shape([X0, -0.9, -1], [X1, 3.9, D + 0.8], (x, y, z, X, Y, Z) => {
      const u = ((x - X0) % pitch) - pitch / 2, pier = pitch / 2 - Math.abs(u), off = Math.abs(y - mid), lean = clamp((spring - z) / spring) * 0.24;
      if (z > D) { const h = z - D, post = pier < 0.34; return off > 1.62 && off < (h > 0.45 ? 2.06 : 1.98) && h < (post ? 0.78 : 0.58) ? (h > 0.45 ? hewn(Math.floor(x * 1.3) + 300, h > 0.53 ? 0 : 3, X, Y, Z, 0.2) : true) : undefined; }
      if (z > D - 0.4) return off < 2.12 ? (off > 1.9 ? hewn(Math.floor(x) + 320, z > D - 0.08 ? 0 : 3, X, Y, Z, 0.15) : z > D - 0.07 && off < 1.62 ? pickTone(["#555761", "#666873", "#777984", "#8a8c96"], hash(X >> 1, Y >> 1, 1, 4)) : true) : undefined;
      if (z > D - 0.56 && off < 2.06 && off > 1.8) return Math.abs(((x + 20) * 2.4) % 1 - 0.5) < 0.24 ? hewn(330, 0, X, Y, Z) : undefined;
      const r = z > spring ? Math.hypot(u, z - spring) : Math.abs(u) + lean * 0.8; if (r < 1.72) return undefined; const buttress = pier < 0.34 + lean, deep = (z < 1.5 ? 2.02 : buttress ? 2 : 1.84) + lean; if (off > deep) return undefined;
      if (z > spring - 0.02 && r < 2.16 && !buttress) { const course = Math.floor((r - 1.72) / 0.22), n = Math.atan2(z - spring, u) * r * 3.4 + course * 0.5, k = Math.floor(n); return n - k < 0.13 || (r - 1.72) % 0.22 < 0.04 ? "#4d2f27" : pickTone(BRICKS, 0.25 + hash(k, course, 1, 5) * 0.6); }
      if (Math.abs(z - spring + 0.12) < 0.14 && off > 1.7) return hewn(340, 0, X, Y, Z); return smoothNoise3(X / 9, Y / 9, Z / 9, 44) + (1 - z / D) * 0.22 > 0.86 && hash(X, Y, Z, 3) < 0.8 ? pickTone(LICHEN, hash(X, Y, Z, 7)) : true;
    }, (x, y, z) => `hewn#${Math.floor(hash(x, y, z, 17) * 4)}`);
    v.done();

    // Tunnel mouths, lit from inside
    const m = new Fine(w, "mouths"); tunnelMouth(m, mid, -7.1, D, "e"); tunnelMouth(m, 10.5, -4.1, D, "s"); m.done();
    w.light(-9.6, 1.5, D + 2.9, { power: 5 }); w.light(10.5, -6.6, D + 2.2, { power: 15 }); w.light(10.5, -2.6, D + 3.1, { power: 7 });

    // Track, train and smoke are one sculpture
    const t = new Fine(w, "train"); t.shape([-15, -14, D - 0.06], [12.5, 3.3, D + 0.25], (x, y, z) => { if (y < by - 0.01 && x < bx) return undefined; const [s, off] = lane(x, y), a = Math.abs(off), h = z - D; if (a > 0.85) return undefined; if (Math.abs(a - 0.5) < 0.07 && h > 0.06) return h < 0.23 ? RAIL : undefined; return h > 0 && h < 0.13 && (((s % 0.56) + 0.56) % 0.56) < 0.24 ? (a > 0.78 ? "#3a2a1a" : "#5c4327") : undefined; });
    engine(t, 0.6, mid, G); tender(t, -1.6, mid, G); carriage(t, -6.3, mid, G, 4.5); carriage(t, -11, mid, G, 4.5); t.bar([-1.9, mid, G + 0.6], [0.6, mid, G + 0.6], 0.07, SOOT[1]);
    for (let i = 0; i < 17; i++) { const k = i / 16, r = 0.3 + 0.95 * k ** 0.8, c = [5.05 - 9.5 * k, mid - 1.6 * k * k + (hash(i, 1, 1, 9) - 0.5) * 0.35, G + 3.95 + 3.7 * k ** 0.75 + (hash(i, 2, 1, 9) - 0.5) * 0.4]; t.shape(c.map((q) => q - r * 1.2), c.map((q) => q + r * 1.2), (a, b, z, X, Y, Z) => { const o = Math.hypot(a - c[0], b - c[1], z - c[2]) / r, e = smoothNoise3(X / 5, Y / 5, Z / 5, 9); return o + (e - 0.5) * 0.7 < 0.92 ? pickTone(k < 0.12 ? ["#a58a78", "#c2a48c", "#d8bfa4"] : ["#7d8798", "#96a1b2", "#afbac9", "#c6d0dd", "#dbe3ec"], 0.2 + ((z - c[2]) / r) * 0.3 + e * 0.55) : undefined; }); }
    semaphore(w, t, 11.6, 2.4, D, 5.2); t.done({ keep: true });
    w.light(7, 1.5, D + 1.5, { power: 13, colour: "#ffd79a" }); w.light(2.6, 4.4, D + 2.6, { power: 5, colour: "#ffcf96" }); w.light(4.2, 2.4, G + 4.1, { power: 3, colour: "#ffb070" }); w.light(-0.5, 4.6, D + 0.4, { power: 2.4 }); const lit = new Fine(w, "brackets"); for (const x of [X0 + pitch, X0 + pitch * 2]) bracket(w, lit, x, 3.5, spring + 1.1, 10); lit.done({ keep: true });

    // The valley: a river through the middle arch, falling away at the front
    const river = (x, y) => Math.abs(x + 0.5 - Math.sin((y - 1.5) * 0.5) * 1.1) < 1.75, lip = []; for (const { x, y, z } of g.cells()) if (z < 5 && river(x, y)) { for (let k = 2; k < z; k++) w.set(x, y, k, null); const rim = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => g(x + a, y + b) === null); w.set(x, y, 1, rim && y < 0 ? "mossCobble" : "water"); w.set(x, y, 0, "gravel"); if (rim && y > 3 && g(x, y + 1) === null) lip.push([x, y]); }
    const fall = new Fine(w, "fall"); for (const [x, y] of lip) cascade(fall, x, x + 1, y + 1, 1.88, 4.2 + hash(x, 1, 1, 4) * 1.6, 4); fall.done({ keep: true });
    const plank = new Fine(w, "footbridge"); span(plank, "x", -2.9, 3.1, 6.3, 1.1, [2.1, 2.1], 0.55, { deck: BOARDS.slice(1), rail: "lattice", tones: TIMBER }); plank.done({ keep: true });
    for (const [x, y] of [[-5, 6], [-4, 6], [-3, 6], [3, 6], [4, 6], [5, 5], [4, 5]]) { const z = g(x, y); if (z !== null && !river(x, y)) w.set(x, y, z - 1, "path"); } for (const [x, y] of [[-2, 4], [1, 5], [2, 7], [-3, 8]]) if (river(x, y) && g(x, y) !== null) w.set(x, y, 2, "lily"); for (const [x, y] of [[-3, 4], [-4, 8], [2, 8], [3, 4], [-3, 7]]) if (!river(x, y) && g(x, y) !== null) w.set(x, y, g(x, y), "reeds");

    // A cottage under the cliff, steps from the valley to the line
    const [cx, cy, cz] = [-8, 5, 3]; for (let x = cx; x <= cx + 2; x++) for (let y = cy; y <= cy + 2; y++) { w.box(x, y, cz, x, y, cz + 3, null); w.box(x, y, 1, x, y, cz - 1, "cobble"); } w.box(cx, cy, cz, cx + 2, cy + 2, cz + 1, "clayWhite", { hollow: true }); for (const [x, y] of [[cx, cy + 2], [cx + 2, cy + 2], [cx + 2, cy]]) w.box(x, y, cz, x, y, cz + 1, "oakLog"); w.gableRoof(cx, cy, cx + 2, cy + 2, cz + 2, { material: "shingles", ridge: "x", gable: "clayWhite" }); w.set(cx + 2, cy + 1, cz + 1, "window"); w.set(cx + 1, cy + 2, cz + 1, "window"); w.light(cx + 4.6, cy + 1.6, cz + 1.2, { power: 7 }); w.light(cx + 1.5, cy + 4.4, cz + 1.2, { power: 5 });
    for (let i = 0; i < 3; i++) { w.box(6 + i, 5, 1, 6 + i, 5, 2 + i, "cobble"); w.set(6 + i, 5, 3 + i, stairs("cobble", "e")); w.box(13, 5 - i, 5, 13, 5 - i, 5 + i, "cobble"); w.set(13, 5 - i, 6 + i, stairs("cobble", "n")); } w.lamppost(9, 5, g(9, 5) ?? 6, 1); w.lamppost(5, 6, g(5, 6) ?? 3, 1); w.lamppost(12, 3, g(12, 3) ?? D, 1);

    const dig = new Fine(w, "mine"); mine(w, dig, 17, -1.5, 3); dig.done();
    for (let x = 8; x <= 12; x++) for (let y = -9; y <= -5; y++) { if (g(x, y) === null) continue; const z = D + 5; if (y < -6 && hash(x, y, 1, 41) < 0.45 && !w.has(x, y, z)) w.set(x, y, z, "turf"); const up = w.has(x, y, z) ? z + 1 : z; if (hash(x, y, 2, 41) < 0.6) w.set(x, y, up, ["grass", "grass", "flowerWhite", "flowerBlue"][Math.floor(hash(x, y, 3, 41) * 4)]); }
    // Woods
    for (const [x, y, tall, kind] of [[-15, 3, 3, "pine"], [-15, -1, 4, "pine"], [-11, -2, 3, "pine"], [-14, 7, 3, "gold"], [15, -5, 3, "pine"], [14, -8, 3, "pine"], [12, -11, 4, "pine"], [8, -12, 4, "pine"]]) if (g(x, y) !== null) w.tree(x, y, g(x, y), { kind, tall });
    w.scatter(g, ["grass", "grass", "grass", "flowerBlue", "flowerWhite"], 0.32); w.hangings(g, 0.4); w.box(9, -10, D + 1, 11, -5, D + 2, null);
  },
  view: { az: 51 },
};

/* ── 6. The beacons ────────────────────────────────────────────────────── */

const PLASTER = ["#a39c8b", "#b5ae9d", "#c5beac", "#d3ccbb", "#e0dacb"], PATINA = ["#2c655d", "#397a70", "#498f83", "#5fa597", "#7abaab"], COPPERY = ["#6d3f27", "#8a5233", "#a4663f", "#bd7d50", "#d19768"], CLIFF = ["#8f7f63", "#a3926f", "#b6a57f", "#c8b890", "#d9cba6"];
const CYAN = "#3fdcff", UNLIT = "#424b62", /* close to the night sky, so an unlit beam all but vanishes */ copperish = (X, Y, Z, k = 0.4) => ({ c: pickTone(COPPERY, k + (smoothNoise3(X / 5, Y / 5, Z / 5, 41) - 0.5) * 0.5 + (hash(X, Y, Z, 42) - 0.5) * 0.15), gloss: 0.3, rough: 0.3 }), verdigris = (X, Y, Z, k = 0.5) => pickTone(PATINA, k + (smoothNoise3(X / 4, Y / 4, Z / 4, 43) - 0.5) * 0.7 + (hash(X, Y, Z, 44) - 0.5) * 0.2);
const AMBER = (X, Y, Z, power = 2.4) => ({ c: "#4a3a28", glow: power, glowColour: hash(X, Y, Z, 45) < 0.5 ? "#ffa640" : "#ffb858" });

/** Eight-sided distance from an axis, and which of the eight sides a point lies on with how far along it. Side 1 looks at the camera. */
const octo = (x, y) => Math.max(Math.abs(x), Math.abs(y), (Math.abs(x) + Math.abs(y)) * Math.SQRT1_2);
const facet = (x, y) => { const k = Math.round(Math.atan2(y, x) / (Math.PI / 4)), a = (k * Math.PI) / 4; return [(k + 8) % 8, y * Math.cos(a) - x * Math.sin(a)]; };
/** Inside an opening with a round head: s across from its middle, d up from its sill, half its half width, tall the height of its straight part. */
const arched = (s, d, half, tall) => d > 0 && Math.abs(s) < half && (d < tall || Math.hypot(s, d - tall) < half);

for (let v = 0; v < 2; v++) defineBlock(`gatesLagoon${v}`, { all: (x, y) => { const n = Math.abs(smoothNoise(x / 4.2 + v * 9, y / 4.2, 71) - 0.5) + Math.abs(smoothNoise(x / 2.6, y / 2.6 + v * 7, 72) - 0.5) * 0.5; return { p: n < 0.1 ? { c: "#8fc9bd", glow: 1.5, glowColour: "#2fd8e8" } : { c: pickTone(["#7fae9d", "#93bfa9", "#a9ceb4"], hash(x, y, v, 73)), glow: 0.32, glowColour: "#1fa9c4" }, h: 0 }; } });

/** A floating eight-sided crystal, light inside. */
function lightCrystal(f, x, y, z, half, tall, glow = 8) {
  f.shape([x - half, y - half, z - tall], [x + half, y + half, z + tall], (a, b, c) => { const dx = a - x, dy = b - y, dz = c - z, m = Math.max(Math.abs(dx), Math.abs(dy)) / half + Math.abs(dz) / tall; if (m > 1) return undefined; const left = Math.abs(dy) > Math.abs(dx); return { c: left ? "#a9edf6" : "#7fd3e6", glow: glow * (left ? 1.25 : 0.7) * (dz > 0 ? 1.15 : 0.85), glowColour: left ? "#a4f3ff" : "#5fe2ff" }; });
}
/** A line of light from a to b, packets travelling along it and motes around it. */
function ray(f, a, b, seed) {
  const d = b.map((v, i) => v - a[i]), long = Math.hypot(...d), at = (t, o = [0, 0, 0]) => a.map((v, i) => v + d[i] * t + o[i]), n = Math.round(long / 1.9);
  f.bar(a, b, 0.09, { c: UNLIT, glow: 4.6, glowColour: CYAN });
  for (let i = 0; i < n; i++) { const c = at((i + 0.3 + hash(i, 1, 1, seed) * 0.4) / n), r = 0.15 + hash(i, 2, 1, seed) * 0.09; f.box(c.map((v) => v - r), c.map((v) => v + r), { c: UNLIT, glow: 7, glowColour: "#9cf0ff" }); }
  for (let i = 0; i < long * 2.2; i++) { const o = [3, 4, 5].map((k) => (hash(i, k, 1, seed) - 0.5) * 1.3), c = at(hash(i, 6, 1, seed), o), r = 0.03 + hash(i, 7, 1, seed) * 0.04; f.box(c.map((v) => v - r), c.map((v) => v + r), { c: UNLIT, glow: 3.4, glowColour: CYAN }); }
}
/** A slim cypress. */
function cypress(f, x, y, z, tall, seed) {
  f.bar([x, y, z], [x, y, z + 0.8], 0.13, "#4b3626"); f.shape([x - 0.75, y - 0.75, z + 0.35], [x + 0.75, y + 0.75, z + tall], (a, b, c, X, Y, Z) => { const t = (c - z - 0.35) / (tall - 0.35), r = 0.66 * Math.sin(Math.min(1, t * 2.4 + 0.25) * 1.45) * (1 - t) ** 0.62, o = Math.hypot(a - x, b - y), n = smoothNoise3(X / 2.4, Y / 2.4, Z / 3.6, seed); return o < r * (0.72 + n * 0.55) ? pickTone(["#1f4a40", "#2a5d4e", "#36715d", "#478a6e", "#5fa583"], 0.1 + n * 0.5 + (o / r) * 0.25 + hash(X, Y, Z, seed) * 0.15) : undefined; });
}
/** The great tower: stepped foot, tapering shaft with ribs and bands, a gallery on brackets. Its foot stands on z. */
function relay(f, cx, cy, z0) {
  const WINDOWS = [[0, 2.9], [2, 4.6], [0, 6.1], [1, 5.3], [2, 7.9], [1, 8.4], [7, 4.4], [3, 3]], bands = [4.05, 7.15];
  f.shape([cx - 4.6, cy - 4.6, z0], [cx + 4.6, cy + 4.6, z0 + 12.7], (a, b, c, X, Y, Z) => {
    const x = a - cx, y = b - cy, h = c - z0, r = octo(x, y), [side, s] = facet(x, y), edge = r * 0.41421 - Math.abs(s);
    if (h < 0.9) { // the foot and its steps
      if (r < 2.95) return h > 0.74 ? hewn(400 + side, 0, X, Y, Z, 0, CLIFF) : r > 2.86 && (Math.abs(h - 0.4) < 0.04 || Math.abs(((s + 9) * 1.1 + (h > 0.4 ? 0.5 : 0)) % 1) < 0.07) ? CLIFF[0] : hewn(Math.floor((s + 9) * 1.1) + side * 9 + (h > 0.4 ? 50 : 0), 3, X, Y, Z, h < 0.3 ? 0.2 : 0, CLIFF);
      if (side !== 1 || Math.abs(s) > 1.15) return undefined; const n = Math.floor((r - 2.95) / 0.36), top = 0.9 - (n + 1) * 0.225; return Math.abs(s) > 0.92 ? (h < top + 0.3 && n < 4 ? hewn(420, h > top + 0.2 ? 0 : 3, X, Y, Z, 0, CLIFF) : undefined) : h < top ? hewn(430 + n, h > top - 0.07 ? 0 : 3, X, Y, Z, 0, CLIFF) : undefined;
    }
    if (h < 1.12) return r < 2.72 ? copperish(X, Y, Z, 0.5) : undefined;
    if (h < 10.1) {
      const R = 2.42 - (h - 1.1) * 0.062, band = bands.some((v) => Math.abs(h - v) < 0.17), rib = edge < 0.17;
      if (side === 1 && h < 4) { const d = h - 1.12, door = arched(s, d, 0.6, 1.25), frame = arched(s, d, 0.82, 1.3); if (door) return r < R - 0.5 ? AMBER(X, Y, Z, 3) : 0; if (frame) return r < R + 0.2 ? copperish(X, Y, Z, 0.6) : undefined; }
      for (const [k, sill] of WINDOWS) if (k === side) { if (arched(s, h - sill, 0.24, 0.8)) return r < R - 0.2 ? AMBER(X, Y, Z, 3.4) : r < R - 0.12 && Math.abs(h - sill - 0.45) < 0.04 ? COPPERY[0] : 0; if (arched(s, h - sill + 0.1, 0.36, 0.9)) return r < R + 0.09 ? copperish(X, Y, Z, 0.55) : undefined; }
      if (r > R + (band ? 0.16 : rib ? 0.1 : 0)) return undefined; if (band) return Math.abs(h - (h < 6 ? bands[0] : bands[1])) < 0.1 ? copperish(X, Y, Z, 0.5) : COPPERY[0]; if (rib) return hewn(440 + Math.floor(h / 0.6) + side * 20, 3, X, Y, Z, 0, CLIFF);
      const below = [...bands, 10.1].reduce((m, v) => (v > h ? Math.min(m, v - h) : m), 9), run = smoothNoise(s * 5 + side * 7, 1, 46) - below * 0.32; // green runs where rain leaves the copper
      return run > 0.42 ? pickTone(["#8fae9f", "#a0bba9", "#b3c6b4"], hash(X, Y, Z, 47)) : pickTone(PLASTER, 0.42 + (smoothNoise3(X / 9, Y / 9, Z / 9, 48) - 0.5) * 0.5 + (hash(X, Y, Z, 49) - 0.5) * 0.12 + h * 0.02);
    }
    if (h < 11.3) { const t = (h - 10.1) / 1.2, R = 1.85 + 1.25 * t ** 1.5, bracket = edge < 0.26 || Math.abs(s) < 0.16; return r < (bracket ? R + 0.12 : R - 0.3) ? (bracket ? copperish(X, Y, Z, 0.45) : pickTone(PLASTER, 0.2 + t * 0.3)) : undefined; }
    if (h < 11.58) return r < 3.2 ? (r > 3.04 ? GILT : h > 11.5 ? pickTone(CLIFF, 0.3 + hash(X >> 2, Y >> 2, 1, 5) * 0.5) : pickTone(PLASTER, 0.5)) : undefined;
    const g = h - 11.58, post = edge < 0.13; if (r > 2.84 && r < 3.06) { if (post) return g < 1.02 && r > 2.86 ? (g > 0.84 ? { c: "#6fd0e0", glow: 5, glowColour: CYAN } : copperish(X, Y, Z, 0.5)) : undefined; return r > 2.9 && r < 3.02 && ((g > 0.72 && g < 0.82) || (g < 0.72 && Math.abs(((s + 9) * 3.4) % 1 - 0.5) < 0.17)) ? copperish(X, Y, Z, 0.5) : undefined; }
    return undefined;
  });
}
/** A crown of glass petals edged in gold round a floating crystal. */
function crown(f, cx, cy, z) {
  f.shape([cx - 2, cy - 2, z], [cx + 2, cy + 2, z + 1.35], (a, b, c, X, Y, Z) => { const x = a - cx, y = b - cy, h = c - z, r = octo(x, y), [side, s] = facet(x, y), edge = r * 0.41421 - Math.abs(s), R = h < 0.2 ? 1.75 : h > 1.12 ? 1.72 : 1.5; if (r > R) return undefined; if (h < 0.2 || h > 1.12) return GILT; return edge < 0.11 ? GILT : Math.hypot(s, h - 0.66) < 0.24 ? (r > R - 0.08 ? 0 : AMBER(X, Y, Z, 4)) : verdigris(X, Y, Z); });
  const ring = (n, turn, r0, r1, foot, high, wide, glass) => { for (let i = 0; i < n; i++) { const A = (i / n) * TAU + turn, C = Math.cos(A), S = Math.sin(A), mx = cx + C * (r0 + r1) / 2, my = cy + S * (r0 + r1) / 2, m = 1.35; f.shape([mx - m, my - m, foot], [mx + m, my + m, foot + high], (a, b, c, X, Y, Z) => { const dx = a - cx, dy = b - cy, u = dx * C + dy * S, v = Math.abs(dy * C - dx * S), t = (c - foot) / high, half = wide * (t < 0.32 ? 0.66 + 0.34 * Math.sin((t / 0.32) * Math.PI / 2) : 1 - ((t - 0.32) / 0.68) ** 1.8); if (v > half || Math.abs(u - r0 - (r1 - r0) * t ** 1.9) > 0.085) return undefined; return half - v < 0.1 || t > 0.95 ? GILT : v < 0.045 || (Math.abs((t * 9 + v * 2.2) % 1 - 0.5) < 0.1 && t < 0.9) ? { c: "#7fd3e6", glow: 2.2, glowColour: CYAN } : glass(t, X, Y, Z); }); } };
  const pane = (t) => ({ c: pickTone(["#4fb2c9", "#74cbdc", "#a4e4ee"], t), clear: 0.72, gloss: 0.4, rough: 0.05 });
  ring(8, 0, 1.2, 2.55, z + 1.3, 2.5, 0.56, pane); ring(8, Math.PI / 8, 1.02, 1.75, z + 1.3, 3.7, 0.44, pane); lightCrystal(f, cx, cy, z + 3.4, 0.72, 1.7, 7);
}
/** A lighthouse of a lamp room under a copper-green dome. Returns the heart of its crystal. */
function lampHouse(f, x, y, z) {
  f.shape([x - 1.8, y - 1.8, z], [x + 1.8, y + 1.8, z + 8.4], (a, b, c, X, Y, Z) => {
    const dx = a - x, dy = b - y, h = c - z, r = Math.hypot(dx, dy), t = Math.atan2(dy, dx);
    if (h < 0.5) return r < 1.62 ? hewn(Math.floor(t * 3) + 460, h > 0.38 ? 0 : 3, X, Y, Z, 0.1, CLIFF) : undefined;
    if (h < 4.7) { const R = 1.34 - h * 0.062, o = (s) => (t - s) * R; if (arched(o(0.9), h - 0.5, 0.36, 0.85)) return r < R - 0.25 ? AMBER(X, Y, Z, 2.6) : 0; if (arched(o(0.9), h - 0.5, 0.5, 0.9)) return r < R + 0.09 ? copperish(X, Y, Z, 0.5) : undefined; for (const [s, v] of [[-0.1, 3.1], [1.6, 3.3]]) { if (arched(o(s), h - v, 0.17, 0.5)) return r < R - 0.15 ? AMBER(X, Y, Z, 3) : 0; } return r < R ? (Math.floor((h - 0.5) / 0.84) % 2 ? pickTone(["#a4502f", "#b65d38", "#c56c45"], 0.2 + smoothNoise3(X / 6, Y / 6, Z / 6, 50) * 0.7) : pickTone(PLASTER, 0.45 + smoothNoise3(X / 7, Y / 7, Z / 7, 51) * 0.5)) : undefined; }
    if (h < 4.95) return r < 1.55 ? (r > 1.42 ? GILT : PLASTER[3]) : undefined; const g = h - 4.95;
    if (g < 0.55 && r > 1.36 && r < 1.48) return g > 0.44 || Math.abs(((t + 4) * 4) % 1 - 0.5) < 0.16 ? copperish(X, Y, Z) : undefined;
    if (g < 1.75) return g < 0.14 ? (r < 1 ? GILT : undefined) : r < 0.98 && r > 0.84 && Math.abs(((t + 4) * (8 / TAU)) % 1 - 0.5) < 0.09 ? COPPERY[3] : undefined;
    if (g < 1.92) return r < 1.2 ? GILT : undefined; const k = (g - 1.92) / 0.95; if (k < 1 && r < 1.12 * Math.sqrt(1 - k * k)) return Math.abs(((t + 4) * (8 / TAU)) % 1 - 0.5) < 0.06 ? PATINA[1] : verdigris(X, Y, Z, 0.55); return r < 0.07 + 0.07 * Math.max(0, 1 - Math.abs(g - 3.1) * 6) && g < 3.3 && k >= 0.9 ? GILT : undefined;
  });
  lightCrystal(f, x, y, z + 5.9, 0.36, 0.74, 8); return [x, y, z + 5.9];
}
/** A listening house: sandstone block with a great copper dish on its roof that looks along `to`. */
function dishHouse(f, x, y, z, to) {
  f.shape([x - 1.95, y - 1.95, z], [x + 1.95, y + 1.95, z + 3.6], (a, b, c, X, Y, Z) => {
    const dx = a - x, dy = b - y, h = c - z, m = Math.max(Math.abs(dx), Math.abs(dy)), east = Math.abs(dx) > Math.abs(dy), s = east ? dy : dx, lean = 1.72 - h * 0.045, corner = m - Math.min(Math.abs(dx), Math.abs(dy)) < 0.32;
    if (h < 0.4) return m < 1.9 ? hewn(Math.floor((s + 5) * 1.3) + 480, h > 0.3 ? 0 : 3, X, Y, Z, 0.12, CLIFF) : undefined;
    if (h < 2.7) { if (east && dx > 0 && arched(s, h - 0.4, 0.4, 0.95)) return m < lean - 0.25 ? AMBER(X, Y, Z, 2.6) : 0; if (east && dx > 0 && arched(s, h - 0.4, 0.55, 1)) return m < lean + 0.08 ? copperish(X, Y, Z, 0.5) : undefined; for (const o of [-0.62, 0.62]) if (!east && arched(s - o, h - 1.05, 0.24, 0.6)) return m < lean - 0.18 ? AMBER(X, Y, Z, 3) : 0; const row = Math.floor(h / 0.38), q = ((s + 5 + (row % 2) * 0.35) / 0.7) % 1; return m < lean + (corner ? 0.07 : 0) ? (!corner && (q < 0.08 || h / 0.38 - row < 0.13) ? CLIFF[0] : hewn(row * 13 + Math.floor((s + 5 + (row % 2) * 0.35) / 0.7), 3, X, Y, Z, 0, CLIFF)) : undefined; }
    if (h < 2.95) return m < 1.85 ? (m > 1.7 ? copperish(X, Y, Z, 0.5) : PLASTER[2]) : undefined; if (h < 3.4) return m < 1.8 && m > 1.55 && (h < 3.2 || Math.abs(((s + 5) * 1.6) % 1 - 0.5) < 0.27) ? hewn(490, h > 3.3 ? 0 : 3, X, Y, Z, 0, CLIFF) : undefined; return undefined;
  });
  const c = [x, y, z + 5.15], n = Math.hypot(...to.map((v, i) => v - c[i])), d = to.map((v, i) => (v - c[i]) / n), base = c.map((v, i) => v - d[i] * 0.75);
  f.bar([x, y, z + 2.9], [x, y, z + 3.9], (t) => 0.42 - t * 0.12, (t, o, X, Y, Z) => (Math.abs(t - 0.5) < 0.09 ? GILT : verdigris(X, Y, Z, 0.4))); f.bar([x, y, z + 3.8], base, 0.2, COPPERY[1]); f.ball([x, y, z + 3.95], 0.34, GILT);
  f.shape(c.map((v) => v - 2.6), c.map((v) => v + 2.6), (a, b, e, X, Y, Z) => { const p = [a - base[0], b - base[1], e - base[2]], along = p[0] * d[0] + p[1] * d[1] + p[2] * d[2], r = Math.sqrt(Math.max(0, p[0] ** 2 + p[1] ** 2 + p[2] ** 2 - along ** 2)); if (r > 2.05) return undefined; const face = 0.21 * r * r, k = along - face; if (k > 0.1 || k < -0.13) return undefined; if (r > 1.9) return GILT; const turn = Math.atan2(p[2], p[0] * d[1] - p[1] * d[0]), rib = Math.abs(((turn + 4) * (10 / TAU)) % 1 - 0.5) < 0.05 || Math.abs(r - 1.1) < 0.05; return k > -0.01 ? (rib ? PATINA[1] : verdigris(X, Y, Z, 0.6)) : rib ? COPPERY[4] : copperish(X, Y, Z, 0.35); });
  const heart = base.map((v, i) => v + d[i] * 1.55), side = [-d[1], d[0], 0], up = [d[1] * side[2] - d[2] * side[1], d[2] * side[0] - d[0] * side[2], d[0] * side[1] - d[1] * side[0]]; for (let i = 0; i < 3; i++) { const q = (i / 3) * TAU + 0.5, rim = base.map((v, k) => v + d[k] * 0.72 + (side[k] * Math.cos(q) + up[k] * Math.sin(q)) * 1.85); f.bar(rim, heart, 0.05, COPPERY[3]); }
  lightCrystal(f, ...heart, 0.34, 0.5, 8); return heart;
}
/** A standing ring of weathered copper with a crystal floating at its heart; [nx, ny] is the way it faces. */
function ringGate(f, x, y, z, [nx, ny]) {
  f.shape([x - 2.2, y - 2.2, z], [x + 2.2, y + 2.2, z + 1.05], (a, b, c, X, Y, Z) => { const h = c - z, r = octo(a - x, b - y), n = Math.floor(h / 0.35); return r < 2.15 - n * 0.42 ? (h > 0.98 && r < 0.9 ? GILT : hewn(n * 5 + facet(a - x, b - y)[0] + 500, h - n * 0.35 > 0.27 ? 0 : 3, X, Y, Z, n === 0 ? 0.12 : 0, CLIFF)) : undefined; });
  const cz = z + 3.05, R = 1.62; f.shape([x - 2.2, y - 2.2, z + 1], [x + 2.2, y + 2.2, cz + 2.4], (a, b, c, X, Y, Z) => {
    const dx = a - x, dy = b - y, u = dx * nx + dy * ny, v = -dx * ny + dy * nx, h = c - cz, r = Math.hypot(v, h), t = Math.atan2(h, v), k = ((t + 4) * (12 / TAU)) % 1, stud = Math.abs(k - 0.5) < 0.17; if (Math.abs(r - R) < 0.3 && Math.abs(u) < 0.27) { if (r < R - 0.2 && Math.abs(u) < 0.13) return { c: "#7fd3e0", glow: 3.4, glowColour: CYAN }; return stud ? copperish(X, Y, Z, 0.6) : Math.abs(k - 0.5) > 0.47 ? PATINA[0] : verdigris(X, Y, Z, 0.5); }
    if (stud && Math.abs(r - R) < 0.38 && Math.abs(u) < 0.18) return GILT; return c < cz - R + 0.25 && Math.abs(v) < 0.95 - (c - z - 1) * 0.5 && Math.abs(u) < 0.42 && r > R ? hewn(520, 3, X, Y, Z, 0, CLIFF) : undefined;
  });
  lightCrystal(f, x, y, cz, 0.42, 0.85, 8); return [x, y, cz];
}

/** Crystals growing out of a rock face; [nx, ny] is the way the face looks. */
function shards(f, x, y, z, [nx, ny], seed) {
  for (let i = 0, n = 3 + Math.floor(hash(seed, 1, 1, 81) * 3); i < n; i++) { const a = (hash(i, 1, seed, 82) - 0.5) * 1.5, long = 0.45 + hash(i, 2, seed, 82) * 0.75, r = 0.09 + long * 0.1, d = [nx * 0.8 - ny * a, ny * 0.8 + nx * a, 0.75 - hash(i, 3, seed, 82) * 0.9], m = Math.hypot(...d), p = [x - ny * a * 0.35 - nx * 0.1, y + nx * a * 0.35 - ny * 0.1, z + (hash(i, 4, seed, 82) - 0.5) * 0.3]; f.bar(p, p.map((v, k) => v + (d[k] / m) * long), (t) => (t < 0.62 ? r : r * (1 - (t - 0.62) / 0.42)), (t, o, X, Y, Z) => ({ c: pickTone(["#2b7f98", "#3f9fb6", "#69c3d3", "#a5e6ee"], t * 0.8 + hash(X, Y, Z, 5) * 0.2), gloss: 0.4, rough: 0.1, glow: 0.12 + t * 0.5, glowColour: CYAN })); }
}
/** A small open boat lying along y, a lamp on its far end. */
function skiff(f, x, y, z, [dark, mid, light]) {
  f.shape([x - 0.7, y - 1.5, z], [x + 0.7, y + 1.5, z + 1], (b, a, c, Y, X, Z) => { const t = (a - y) / 1.45, half = 0.62 * Math.sqrt(Math.max(0, 1 - Math.abs(t) ** 2.4)), h = c - z, u = Math.abs(b - x), side = half * (0.55 + h * 0.65), top = 0.5 + t * t * 0.34; if (u > side || h > top) return undefined; if (u > side - 0.13 || h < 0.14 || Math.abs(t) > 0.92) return h > top - 0.12 ? light : pickTone([dark, mid], hash(X >> 2, Y, Z, 4)); return Math.abs(Math.abs(t) - 0.4) < 0.1 && h > 0.3 && h < 0.42 ? "#8a6940" : 0; });
  f.bar([x, y - 1.25, z + 0.7], [x, y - 1.25, z + 1.55], 0.05, IRON); f.box([x - 0.15, y - 1.4, z + 1.5], [x + 0.15, y - 1.1, z + 1.85], { c: "#a88a58", glow: 7, glowColour: "#ffc06a" }); f.box([x - 0.2, y - 1.45, z + 1.85], [x + 0.2, y - 1.05, z + 1.93], IRON);
}

export const beacons = {
  title: "Relay tower and three beacons",
  seed: 17,
  build(w) {
    const S1 = [-4, 13], S2 = [14, -5], S3 = [-2, -15], HIGH = 7, rag = (x, y) => smoothNoise(x / 1.4, y / 1.4, 13) ** 2 * 3, bank = ["sand", "sand", "sandstone"], pool = new Set();
    const deep = (x, y, top, k, d) => top - Math.round(1.6 + d * clamp(k * 1.25) ** 0.8 + rag(x, y));
    const g = land(w, [-20, 20], [-20, 20], (x, y) => {
      const m = blot(x, y, 0, 0, 7.3, 7.3, 3, 0.26, 2.2), a = blot(x, y, ...S1, 3.8, 3.7, 5, 0.3, 2.1), b = blot(x, y, ...S2, 3.8, 3.8, 6, 0.3, 2.1), c = blot(x, y, ...S3, 3.8, 3.7, 7, 0.3, 2.1), d = Math.hypot(x, y), front = x + y;
      if (m > 0) {
        const spill = front > 5 && ((x >= 0 && x <= 2) || y === -1), wet = d > 3.6 && (m > 0.15 || spill) && front > -3.5; if (wet) pool.add(`${x},${y}`);
        const top = wet ? 0 : front <= -3.5 && d > 4 ? 2 + Math.round(smoothNoise(x / 2, y / 2, 5) * 2.2) : 1; return { top, bottom: deep(x, y, 1, m, 5) };
      }
      if (a > 0) return { top: a < 0.2 && hash(x, y, 1, 9) < 0.4 ? -2 : -1, bottom: deep(x, y, -1, a, 4) }; if (b > 0) return { top: b < 0.2 && hash(x, y, 1, 9) < 0.4 ? -2 : -1, bottom: deep(x, y, -1, b, 4) }; return c > 0 ? { top: HIGH - (c < 0.2 && hash(x, y, 1, 9) < 0.4 ? 1 : 0), bottom: deep(x, y, HIGH, c, 4.5) } : null;
    }, (x, y, z, down) => bank[Math.min(2, down)]);
    const f = new Fine(w, "relay"), falls = new Fine(w, "spray"), TEAL = ["#2f9db0", "#55bccb", "#86d6de", "#bdeef0", "#e6fbfa"].map((c, i) => ({ c, gloss: 0.15, rough: 0.2, glow: 0.12 + i * 0.05, glowColour: CYAN }));
    for (const k of pool) { const [x, y] = k.split(",").map(Number); w.set(x, y, 0, `gatesLagoon${Math.floor(hash(x, y, 1, 6) * 2)}`); w.set(x, y, 1, "water"); if (g(x, y + 1) === null) cascade(falls, x, x + 1, y + 1, 1.88, 4.6 + hash(x, y, 1, 7) * 1.8, 4, false, TEAL); if (g(x + 1, y) === null) cascade(falls, y, y + 1, x + 1, 1.88, 4 + hash(x, y, 2, 7) * 1.6, 5, true, TEAL); }
    falls.done({ keep: true });

    // The relay tower and its crown
    const G = 2, top = G + 11.58; relay(f, 0.5, 0.5, G); crown(f, 0.5, 0.5, top); const heart = [0.5, 0.5, top + 3.4];
    // Three smaller towers, each unlike the others, and the light that joins them
    const toHeart = [heart[0] - S3[0] - 0.5, heart[1] - S3[1] - 0.5], far = Math.hypot(...toHeart), ends = [lampHouse(f, S1[0] + 0.5, S1[1] + 0.5, 0), dishHouse(f, S2[0] + 0.5, S2[1] + 0.5, 0, heart), ringGate(f, S3[0] + 0.5, S3[1] + 0.5, HIGH + 1, toHeart.map((v) => v / far))];
    ends.forEach((to, i) => { const d = to.map((v, k) => v - heart[k]), n = Math.hypot(...d), from = heart.map((v, k) => v + (d[k] / n) * 2.3), end = to.map((v, k) => v - (d[k] / n) * 0.55); ray(f, from, end, 60 + i); });
    // Green things
    palm(f, -4.6, 3.4, 2, 5.2, [-1.1, 0.8], 1); palm(f, 4.4, -4.4, 2, 4.6, [1, -0.9], 2); palm(f, 6.4, -2.2, 2, 3.4, [0.9, 0.4], 3); palm(f, S1[0] - 1.6, S1[1] + 0.4, 0, 4.2, [-0.9, 0.5], 4); cypress(f, S3[0] - 1.9, S3[1] + 0.6, HIGH + 1, 4.4, 5); cypress(f, S3[0] + 3, S3[1] - 0.8, HIGH + 1, 3.8, 6); cypress(f, S3[0] + 2.2, S3[1] + 2.6, HIGH + 1, 2.8, 7);
    // Small things: a boat on the lagoon, lamps at the foot of the steps, crystals in the cliffs
    skiff(f, 5.7, 1.5, 1.78, ["#1f6f73", "#2a8285", "#e0dacb"]);
    for (const s of [-1.03, 1.03]) { const p = [0.5 + 4.25 * Math.SQRT1_2 - s * Math.SQRT1_2, 0.5 + 4.25 * Math.SQRT1_2 + s * Math.SQRT1_2]; f.box([p[0] - 0.2, p[1] - 0.2, 1.2], [p[0] + 0.2, p[1] + 0.2, 2.75], (a, b, c, X, Y, Z) => (c > 2.62 ? GILT : hewn(530, 3, X, Y, Z, 0, CLIFF))); f.box([p[0] - 0.15, p[1] - 0.15, 2.75], [p[0] + 0.15, p[1] + 0.15, 3.15], { c: "#a88a58", glow: 7, glowColour: "#ffc06a" }); f.box([p[0] - 0.2, p[1] - 0.2, 3.15], [p[0] + 0.2, p[1] + 0.2, 3.24], IRON); }
    for (const { x, y, z } of g.cells()) for (const [a, b] of [[1, 0], [0, 1]]) if (g(x + a, y + b) === null && !pool.has(`${x},${y}`) && hash(x, y, a, 21) < 0.16) shards(f, x + (a ? 1 : 0.5), y + (b ? 1 : 0.5), z - 0.9 - hash(x, y, a, 22) * 1.1, [a, b], x * 31 + y * 7 + a);
    f.done({ keep: true });
    w.set(S1[0] + 2, S1[1] - 1, 0, "barrel"); w.set(S1[0] + 2, S1[1] - 2, 0, "crate"); w.set(S2[0] - 1, S2[1] + 3, g(S2[0] - 1, S2[1] + 3) ?? 0, "crate"); w.lamppost(S2[0] + 2, S2[1] + 2, g(S2[0] + 2, S2[1] + 2) ?? 0, 1);

    // Light: cool from the crown, warm from doors and lamps
    const cool = (x, y, z, power) => w.light(x, y, z, { power, colour: "#7fe6ff" }); cool(3.2, 3.2, top + 3.2, 12); cool(0.5, 0.5, top + 6.4, 10); for (const [x, y, z] of ends) cool(x + 0.9, y + 0.9, z + 0.5, 4);
    w.light(4.4, 4.4, G + 1.6, { power: 9 }); w.light(3.6, 0.5, G + 3.6, { power: 3 }); w.light(S1[0] + 2.4, S1[1] + 2.6, 1.3, { power: 5 }); w.light(S2[0] + 3.2, S2[1] + 0.5, 1.4, { power: 6 }); w.light(S2[0] + 0.5, S2[1] + 3.2, 1.6, { power: 4 });
    w.scatter(g, ["dryGrass", "dryGrass", "grass"], 0.1, { on: ["sand"] }); w.hangings(g, 0.22);
  },
  view: { az: 45 },
};
