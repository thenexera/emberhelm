// Towns and gatherings: a market, an arena, a northern longhouse, a lighthouse, a balloon and a monastery.
import { stairs, slab, slope, layer, sheet, post, beam, fence, wall, pane, banner, defineShape, defineBlock, hash, smoothNoise, smoothNoise3 } from "../world.mjs";
import { blockId, typeOf } from "../blocks.mjs";

const { sin, cos, abs, min, max, floor, ceil, round, hypot, atan2, sqrt, exp, sign, PI } = Math;
const HALF_ROOT = Math.SQRT1_2;
/** u runs across the picture to the right, v toward the viewer. */
const uv = (x, y) => [(x - y) * HALF_ROOT, (x + y) * HALF_ROOT], xy = (u, v) => [(u + v) * HALF_ROOT, (v - u) * HALF_ROOT];
const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), wrap = (a, n) => ((a % n) + n) % n;
const tint = (hex, k) => "#" + [1, 3, 5].map((i) => max(0, min(255, round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
const blend = (a, b, t) => "#" + [1, 3, 5].map((i) => round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
/** One object for each look, so equal paints are the same paint. */
const looks = new Map();
const look = (c, extra = {}) => { const key = c + JSON.stringify(extra); if (!looks.has(key)) looks.set(key, { c, ...extra }); return looks.get(key); };
const glowing = (c, glow, glowColour, extra) => look(c, { glow: round(glow * 20) / 20, glowColour, ...extra });

/* ── Carving: a canvas of small cubes, sixteen to a block, laid over the world ─────────────────── */

/** True for a block that fills its whole place, so a carving never has to touch it. */
const whole = (n) => { if (!n || /^(fence|wall|pane):/.test(n)) return false; return !typeOf(blockId(n)).shape; };
const EAST = 1, WEST = 2, SOUTH = 4, NORTH = 8, TOP = 16, BELOW = 32;
class Chisel {
  constructor(w, tag) { Object.assign(this, { w, tag, cells: new Map(), mats: [null], known: new Map() }); }
  /** A skin is a paint, or a function (X, Y, Z, what, open) => paint asked only for cubes that show; `open` says which sides are bare. */
  mat(skin, what = 0) {
    let by = this.known.get(skin); if (!by) this.known.set(skin, (by = new Map()));
    let i = by.get(what); if (i === undefined) { i = this.mats.length; this.mats.push({ skin, what, live: typeof skin === "function" }); by.set(what, i); } return i;
  }
  key(cx, cy, cz) { return cx + 512 + (cy + 512) * 1024 + (cz + 512) * 1048576; }
  put(X, Y, Z, m) {
    const k = this.key(X >> 4, Y >> 4, Z >> 4); if (k !== this.lk) { this.last = this.cells.get(k); if (!this.last) this.cells.set(k, (this.last = { cx: X >> 4, cy: Y >> 4, cz: Z >> 4, v: new Uint16Array(4096) })); this.lk = k; }
    this.last.v[(X & 15) + 16 * ((Y & 15) + 16 * (Z & 15))] = m;
  }
  peek(X, Y, Z) { const c = this.cells.get(this.key(X >> 4, Y >> 4, Z >> 4)); return c ? c.v[(X & 15) + 16 * ((Y & 15) + 16 * (Z & 15))] : 0; }
  dot(X, Y, Z, p) { this.put(round(X), round(Y), round(Z), p ? this.mat(p) : 0); return this; }
  /** Everything between two corners (in blocks) where inside(x, y, z) says so; what it returns is handed to the skin. `grain` 2, 4 or 8 carves with bigger cubes. */
  carve([x0, y0, z0], [x1, y1, z1], inside, skin, { grain = 1, under = false, erase = false } = {}) {
    const s = 16 / grain, a = [floor(x0 * s), floor(y0 * s), floor(z0 * s)], b = [ceil(x1 * s), ceil(y1 * s), ceil(z1 * s)];
    for (let k = a[2]; k < b[2]; k++) for (let j = a[1]; j < b[1]; j++) for (let i = a[0]; i < b[0]; i++) {
      const what = inside((i + 0.5) / s, (j + 0.5) / s, (k + 0.5) / s); if (!what) continue; const m = erase ? 0 : this.mat(skin, what);
      for (let c = 0; c < grain; c++) for (let e = 0; e < grain; e++) for (let d = 0; d < grain; d++) if (!under || !this.peek(i * grain + d, j * grain + e, k * grain + c)) this.put(i * grain + d, j * grain + e, k * grain + c, m);
    }
    return this;
  }
  box(x0, y0, z0, x1, y1, z1, skin, what = 1) { const m = skin ? this.mat(skin, what) : 0, [a, b, c, d, e, f] = [x0, y0, z0, x1, y1, z1].map((v) => round(v * 16)); for (let Z = c; Z < f; Z++) for (let Y = b; Y < e; Y++) for (let X = a; X < d; X++) this.put(X, Y, Z, m); return this; }
  /**
   * A wall worked in relief. face "x" looks toward +x, "y" toward +y; its plane stands at `at`. design(s, z, S, Z) gives
   * [small cubes it stands out (or in, below 0), paint], or null for a hole.
   */
  relief(face, at, s0, s1, z0, z1, design, { back = 5 } = {}) {
    const P = round(at * 16);
    for (let Z = round(z0 * 16); Z < round(z1 * 16); Z++) for (let S = round(s0 * 16); S < round(s1 * 16); S++) { const r = design((S + 0.5) / 16, (Z + 0.5) / 16, S, Z); if (!r) continue; const m = this.mat(r[1], r[2] ?? 0); for (let D = P - back; D < P + r[0]; D++) face === "x" ? this.put(D, S, Z, m) : this.put(S, D, Z, m); }
    return this;
  }
  /** Something laid over the plan: top(x, y, X, Y) => [height of its upper side, thickness, paint] in blocks, or null. */
  cover(x0, y0, x1, y1, top) {
    for (let Y = round(y0 * 16); Y < round(y1 * 16); Y++) for (let X = round(x0 * 16); X < round(x1 * 16); X++) { const r = top((X + 0.5) / 16, (Y + 0.5) / 16, X, Y); if (!r) continue; const up = round(r[0] * 16), t = max(1, round(r[1] * 16)), m = this.mat(r[2], r[3] ?? 0); for (let Z = up - t; Z < up; Z++) this.put(X, Y, Z, m); }
    return this;
  }
  /** A round bar between two points (blocks), r small cubes thick from its middle. */
  rod([x0, y0, z0], [x1, y1, z1], r, skin) {
    const n = ceil(hypot(x1 - x0, y1 - y0, z1 - z0) * 16), m = this.mat(skin, 1), q = ceil(r);
    for (let i = 0; i <= n; i++) { const x = mix(x0, x1, i / max(1, n)) * 16, y = mix(y0, y1, i / max(1, n)) * 16, z = mix(z0, z1, i / max(1, n)) * 16; if (r <= 0.5) { this.put(floor(x), floor(y), floor(z), m); continue; } for (let c = -q; c <= q; c++) for (let b = -q; b <= q; b++) for (let a = -q; a <= q; a++) { const X = floor(x + a), Y = floor(y + b), Z = floor(z + c); if (hypot(X + 0.5 - x, Y + 0.5 - y, Z + 0.5 - z) <= r) this.put(X, Y, Z, m); } }
    return this;
  }
  ball(x, y, z, r, skin, { flat = 1 } = {}) { const [cx, cy, cz] = [x * 16, y * 16, z * 16], q = ceil(r); for (let c = -q; c <= q; c++) for (let b = -q; b <= q; b++) for (let a = -q; a <= q; a++) { const X = floor(cx + a), Y = floor(cy + b), Z = floor(cz + c), dx = X + 0.5 - cx, dy = Y + 0.5 - cy, dz = (Z + 0.5 - cz) / flat; if (hypot(dx, dy, dz) <= r) this.put(X, Y, Z, this.mat(skin, 1)); } return this; }
  /** A slack line between two points; returns the places `every` blocks apart along it as [x, y, z, number]. */
  rope(a, b, sag, skin, every = 0) {
    const far = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n = ceil(far * 28), at = (t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t) - 4 * sag * t * (1 - t)];
    if (skin) for (let i = 0; i <= n; i++) { const p = at(i / n); this.put(floor(p[0] * 16), floor(p[1] * 16), floor(p[2] * 16), this.mat(skin, 1)); }
    const count = every ? max(1, round(far / every)) : 0; return Array.from({ length: max(0, count - 1) }, (_, i) => [...at((i + 1) / count), i]);
  }
  /** Hands the carving to the world as blocks, keeping only the small cubes that can be seen. Whole blocks already standing there are left alone. */
  done() {
    for (const { cx, cy, cz, v } of this.cells.values()) {
      if (whole(this.w.get(cx, cy, cz))) continue;
      const near = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([a, b, c]) => this.cells.get(this.key(cx + a, cy + b, cz + c))?.v ?? null), keep = new Array(4096).fill(0); let any = false;
      for (let z = 0, i = 0; z < 16; z++) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++, i++) {
        if (!v[i]) continue;
        const open = (!(x < 15 ? v[i + 1] : near[0]?.[i - 15]) ? EAST : 0) | (!(x > 0 ? v[i - 1] : near[1]?.[i + 15]) ? WEST : 0) | (!(y < 15 ? v[i + 16] : near[2]?.[i - 240]) ? SOUTH : 0) | (!(y > 0 ? v[i - 16] : near[3]?.[i + 240]) ? NORTH : 0) | (!(z < 15 ? v[i + 256] : near[4]?.[i - 3840]) ? TOP : 0) | (!(z > 0 ? v[i - 256] : near[5]?.[i + 3840]) ? BELOW : 0);
        if (!open) continue; const m = this.mats[v[i]], p = m.live ? m.skin(cx * 16 + x, cy * 16 + y, cz * 16 + z, m.what, open) : m.skin; if (p) { keep[i] = p; any = true; }
      }
      if (any) this.w.set(cx, cy, cz, defineShape(`towns:${this.tag}:${cx},${cy},${cz}`, (x, y, z) => keep[x + 16 * (y + 16 * z)]));
    }
    return this;
  }
}

/** Picks one of a row of colours by smooth noise with some grit in it, so carved things match the drawn blocks. `stretch` pulls the grain along x, y or z. */
const mottled = (colours, { seed = 1, scale = 5, grit = 0.5, stretch = [1, 1, 1], edge = 0 } = {}) => (X, Y, Z, what, open = 0) => {
  const v = smoothNoise3(X / scale / stretch[0], Y / scale / stretch[1], Z / scale / stretch[2], seed) * (1 - grit) + hash(X, Y, Z, seed) * grit;
  let i = floor((v - 0.15) * 1.43 * colours.length); if (edge && open & TOP && open & (EAST | SOUTH)) i += edge; return colours[clamp(i, 0, colours.length - 1)];
};

/* ── Land of any outline, wider across the picture than deep ───────────────────────────────────── */

/**
 * half: [across, toward the viewer] in blocks, round `mid`. up(x, y, d, u, v): height of the cover, d blocks in from the rim (null = nothing there).
 * cover, core: names or (x, y, z, d) => name. Returns ground(x, y) like w.island().
 */
function land(w, { seed = w.seed, half = [12, 8.5], mid = [0, 0], ragged = 1.6, lobes = 4.4, power = 2.3, keep = [], up = () => 0, cover = "turf", under = "dirt", core = "rock", tip = "deep", depth = 7, rim = 2, ores = 0.012 } = {}) {
  const R = 22, S = 2 * R + 1, at = (x, y) => (y + R) * S + x + R, small = min(...half); let on = new Uint8Array(S * S);
  const each = (fn) => { for (let y = -R + 1; y < R; y++) for (let x = -R + 1; x < R; x++) fn(x, y); };
  each((x, y) => {
    const [u, v] = uv(x, y), e = (abs((u - mid[0]) / half[0]) ** power + abs((v - mid[1]) / half[1]) ** power) ** (1 / power);
    const d = (1 - e) * small + (smoothNoise(x / lobes + 40, y / lobes + 40, seed) - 0.5) * 2 * ragged + (smoothNoise(x / 1.9 + 90, y / 1.9, seed + 3) - 0.5) * ragged * 0.5;
    on[at(x, y)] = d > 0 || keep.some((k) => hypot(x - k.x, y - k.y) <= k.r) ? 1 : 0;
  });
  for (let pass = 0; pass < 3; pass++) {
    const next = on.slice();
    each((x, y) => { let s = 0, c = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) s += on[at(x + a, y + b)]; for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) c += on[at(x + a, y + b)]; if (on[at(x, y)]) { if (s <= 1 || (s === 2 && c <= 1)) next[at(x, y)] = 0; } else if (s >= 3 || (s === 2 && c >= 3)) next[at(x, y)] = 1; });
    on = next;
  }
  const far = new Float32Array(S * S).fill(99); each((x, y) => { if (!on[at(x, y)]) far[at(x, y)] = 0; });
  for (let pass = 0; pass < 2; pass++) { const go = (x, y, sx, sy) => { for (const [a, b, l] of [[-1, 0, 1], [0, -1, 1], [-1, -1, 1.4], [1, -1, 1.4]]) far[at(x, y)] = min(far[at(x, y)], far[at(x + a * sx, y + b * sy)] + l); }; for (let y = -R + 1; y < R; y++) for (let x = -R + 1; x < R; x++) go(x, y, 1, 1); for (let y = R - 1; y > -R; y--) for (let x = R - 1; x > -R; x--) go(x, y, -1, -1); }
  const heights = new Map(), name = (what, ...a) => (typeof what === "function" ? what(...a) : what);
  each((x, y) => {
    if (!on[at(x, y)]) return; const d = far[at(x, y)], [u, v] = uv(x, y), h = up(x, y, d, u, v); if (h === null) return;
    const full = 1 - (1 - min(1, d / (small * 0.85))) ** 1.7, down = max(2, round(rim + (depth - rim) * full * (0.62 + smoothNoise(x / 2.2, y / 2.2 + 20, seed + 17) * 0.75)));
    for (let z = -down; z <= h; z++) {
      const below = h - z, kind = below === 0 ? name(cover, x, y, z, d) : below <= 1 + (hash(x, y, 1, seed) < 0.35 ? 1 : 0) ? name(under, x, y, z, d) : hash(x, y, z, seed + 5) < ores ? ["goldOre", "copperOre", "crystalOre"][floor(hash(x, y, z, seed + 6) * 3)] : z < -down + 2 && full > 0.5 ? name(tip, x, y, z, d) : name(core, x, y, z, d);
      w.set(x, y, z, kind);
    }
    heights.set(at(x, y), [x, y, h + 1, d]);
  });
  const ground = (x, y) => { x = round(x); y = round(y); return abs(x) < R && abs(y) < R ? heights.get(at(x, y))?.[2] ?? null : null; };
  ground.cells = () => [...heights.values()].map(([x, y, z]) => ({ x, y, z }));
  ground.rim = (x, y) => heights.get(at(round(x), round(y)))?.[3] ?? 0;
  return ground;
}

/* ── Things the builds share ───────────────────────────────────────────────────────────────────── */

const TIMBER = ["#2c1e14", "#3b291c", "#4b3626", "#5c4531"], OAK = ["#5c4327", "#7b5c37", "#927045", "#a88453", "#bb9763"], PINE = ["#33241a", "#4a3525", "#5b432f", "#6c513a", "#7e6147"];
const IRON = look("#2b2e37", { metal: true, rough: 0.5 }), IRON_EDGE = look("#4a4f5c", { metal: true, rough: 0.45 }), GILT = look("#dba53a", { metal: true, rough: 0.3 });
const ROPE = ["#6d5638", "#8a6f49"], ropeSkin = (X, Y, Z) => ROPE[(X + Y + Z) & 1];
const boards = (colours, along = "x", { wide = 4, seed = 3 } = {}) => (X, Y, Z, what, open = 0) => {
  const run = along === "x" ? X : along === "y" ? Y : Z, over = along === "z" ? X + Y : open & (TOP | BELOW) ? (along === "x" ? Y : X) : Z, row = floor(over / wide), k = wrap(over, wide);
  if (k === wide - 1) return colours[0]; const g = smoothNoise(run / 5 + row * 7, over * 0.8, seed) * 0.6 + hash(run >> 1, over, row, seed) * 0.4; return colours[min(colours.length - 1, 1 + floor(g * (colours.length - 1.2)))];
};
const cloth = (c) => { const a = look(tint(c, 1.05)), b = look(tint(c, 0.92)); return (X, Y, Z) => ((X + Y + Z) & 1 ? a : b); };

/** A wall's drawing: each part says how far a small square stands out and what it is painted with; later parts lie over earlier ones. */
const drawn = (...parts) => (s, z, S, Z) => { let r = null; for (const p of parts) { if (!p) continue; const q = p(s, z, S, Z); if (q) r = q.hole ? null : q; } return r; };
const plaster = (colours, seed = 1) => { const m = mottled(colours, { seed, scale: 9, grit: 0.35 }); return (s, z, S, Z) => [0, m(S, Z, seed * 9)]; };
const within = (part, s0, z0, s1, z1) => (s, z, S, Z) => (s >= s0 && s <= s1 && z >= z0 && z <= z1 ? part(s, z, S, Z) : null);
/** A timber from one point of the wall to another. */
const strut = (s0, z0, s1, z1, wide = 0.25, d = 1, colours = TIMBER) => { const L = hypot(s1 - s0, z1 - z0), a = (s1 - s0) / L, b = (z1 - z0) / L; return (s, z, S, Z) => { const p = (s - s0) * a + (z - z0) * b, q = (s - s0) * b - (z - z0) * a; if (p < -wide / 2 || p > L + wide / 2 || abs(q) > wide / 2) return null; const g = smoothNoise(p * 1.5 + s0 * 7 + z0, q * 15, 31) * 0.7 + hash(S, Z, 1, 5) * 0.3; return [d, colours[min(3, floor(g * 4))]]; }; };
/** Dressed stone in courses on a wall. */
const masonry = (colours, { course = 6, long = 11, seed = 2, d = 0 } = {}) => (s, z, S, Z) => {
  const row = floor(Z / course), off = S + (row % 2) * floor(long / 2) + floor(hash(row, 3, 0, seed) * 3), k = wrap(off, long), h = wrap(Z, course); if (h === 0 || k === 0) return [d - 1, tint(colours[0], 0.7)];
  const tone = hash(floor(off / long), row, 1, seed); return [d, colours[clamp(1 + floor(tone * (colours.length - 2)) + (h === course - 1 ? 1 : 0) + (hash(S, Z, 2, seed) < 0.16 ? -1 : 0), 0, colours.length - 1)]];
};
const warmGlass = (heat, seed, S, Z) => glowing("#4a3a28", heat, hash(S, Z, 1, seed) < 0.5 ? "#ffa944" : "#ffb85c", { gloss: 0.12, rough: 0.1 });
/** A lit window: W by H small cubes, its sill middle at (cx, z0). arch rounds the top, shutter gives painted shutters, box a box of flowers. */
const casement = (cx, z0, W, H, { arch = 0, shutter = null, box = null, seed = 1, frame = TIMBER, cross = true, bright = 1, sill = true } = {}) => {
  const L = round(cx * 16 - W / 2), B = round(z0 * 16), shade = shutter ? [tint(shutter, 0.62), tint(shutter, 0.9), shutter, tint(shutter, 1.14)] : null, half = floor(W / 2);
  return (s, z, S, Z) => {
    const p = S - L, q = Z - B, e = min(p, W - 1 - p), crown = arch ? H - 1 - round(arch * (1 - sqrt(max(0, 1 - ((p + 0.5 - W / 2) / (W / 2)) ** 2))) * W * 0.5) : H - 1;
    if (p >= 0 && p < W && q >= 0 && q <= crown) {
      if (e < 1 || q < 1 || q > crown - 1) return [1, frame[2 + ((S + Z) & 1)]];
      if (cross && ((W % 2 ? p === half : p === half || p === half - 1) || q === floor(H * 0.58))) return [0, frame[2]];
      const u = (p - W / 2) / W, v = q / H, curtain = q > H * 0.55 && abs(u) > 0.5 - (v - 0.5) * 0.55, heat = (1.7 - hypot(u, v - 0.42) * 1.35) * bright; return [-1, curtain ? glowing("#5a2f22", 0.65 * bright, "#ff8a3c") : warmGlass(max(0.45, heat), seed, S, Z)];
    }
    if (sill && q < 0 && q >= -2 && p >= -2 && p < W + 2) return [3, frame[3]];
    if (box && q >= -7 && q < -2 && p >= -1 && p < W + 1) return [4, q === -3 ? OAK[3] : OAK[1 + ((S >> 1) & 1)]];
    if (box && q >= -2 && q < 2 + floor(hash(S, 1, 0, seed) * 3) && p >= -1 && p < W + 1) { const k = hash(S, Z, 3, seed); return [3 + floor(hash(S, Z, 4, seed) * 2.5), k < 0.42 ? box[floor(hash(S, Z, 5, seed) * box.length)] : ["#3b6b30", "#4f8439", "#2f5a27"][floor(k * 9) % 3]]; }
    if (shade && q >= 0 && q < H - (arch ? 2 : 0) && ((p >= -half - 1 && p < -1) || (p >= W + 1 && p < W + half + 1))) { const o = p < 0 ? p + half + 1 : p - W - 1, rim = o === 0 || o === half - 1 || q === 0 || q === H - 1; return [2, rim ? shade[3] : shade[Z % 3 === 0 ? 0 : 1 + ((S + Z) % 5 === 0 ? 1 : 0)]]; }
    return null;
  };
};
/** A plank door with a stone or timber surround. */
const doorway = (cx, z0, W, H, { arch = 1, wood = "#7a4a2a", frame = TIMBER, thick = 3, light = null } = {}) => {
  const L = round(cx * 16 - W / 2), B = round(z0 * 16), leaf = [tint(wood, 0.55), tint(wood, 0.85), wood, tint(wood, 1.15)];
  const inside = (p, q, w, h) => { const o = (p + 0.5 - w / 2) / (w / 2); return p >= 0 && p < w && q >= 0 && q < h - arch * (1 - sqrt(max(0, 1 - o * o))) * w * 0.5; };
  return (s, z, S, Z) => {
    const p = S - L, q = Z - B;
    if (inside(p, q, W, H)) { if (light && q > H * 0.62 && q < H - 3 && abs(p - W / 2 + 0.5) < W * 0.3) return [-3, warmGlass(1.3, 4, S, Z)]; if (p === W - 4 && q === floor(H * 0.42)) return [-1, GILT]; const strap = (q === floor(H * 0.2) || q === floor(H * 0.55)) && p < W - 3; return [strap ? -1 : -2, strap ? IRON_EDGE : p % 4 === 3 ? leaf[0] : leaf[1 + floor(hash(p >> 2, q >> 2, 2, 7) * 2.99)]]; }
    return inside(p + thick, q, W + thick * 2, H + thick) && q >= 0 ? [2, typeof frame === "function" ? frame(S, Z) : frame[1 + floor(hash(S >> 1, Z >> 1, 1, 3) * 2.99)]] : null;
  };
};

const TILE = { teal: ["#0f3238", "#1a535a", "#24686e", "#2f7d80", "#489a98"], red: ["#4a1c15", "#7a3324", "#924030", "#a8513d", "#c46e54"], slate: ["#20262f", "#353e4b", "#434e5e", "#54607a", "#6f7c96"], shingle: ["#2a1d14", "#453021", "#573d2a", "#6a4d36", "#856749"], gold: ["#6b4310", "#a9741d", "#c58d2b", "#dca53b", "#f6cb68"] };
/**
 * A tiled pitched roof. Its ridge runs along `axis` from a0 to a1; across, it reaches from b0 to b1. eave and ridge are
 * heights; curl over 1 makes it steep at the top and flatter toward the eaves; sag lets the ridge hang a little.
 * Returns under(a, b), the height of its underside, for fitting walls to it.
 */
function tiledRoof(c, { axis = "x", a0, a1, b0, b1, eave, ridge, curl = 1.2, sag = 0, thick = 0.42, colours = TILE.teal, seed = 1, row = 5, wide = 5, moss = 0, trim = TIMBER, board = 3, cap = null } = {}) {
  const mid = (b0 + b1) / 2, half = (b1 - b0) / 2, am = (a0 + a1) / 2, ah = (a1 - a0) / 2, P0 = round(a0 * 16), P1 = round(a1 * 16);
  const rise = (a, b) => eave + (ridge - eave) * (1 - clamp(abs(b - mid) / half)) ** curl - sag * (1 - ((a - am) / ah) ** 2);
  const n = round(half * 16) + 2, run = new Float64Array(n + 1); for (let i = 1; i <= n; i++) run[i] = run[i - 1] + hypot(1, (rise(am, mid + i / 16) - rise(am, mid + (i - 1) / 16)) * 16);
  const lay = (a, b, A) => {
    const off = abs(b - mid), z = rise(a, b), edge = min(A - P0, P1 - 1 - A), dist = run[min(n, floor(off * 16))], r = floor(dist / row), f = (dist % row) / row, shift = (r % 2) * (wide >> 1) + (b > mid ? 0 : 2), col = floor((A + shift) / wide), k = wrap(A + shift, wide), tone = hash(col, r, b > mid ? 1 : 2, seed);
    if (off < 0.13) return [z + 0.14, thick + 0.1, (cap ?? colours)[wrap(A, 7) === 0 ? 0 : 2 + (wrap(A, 7) > 4 ? 1 : 0)]];
    if (edge < board) return [z + 0.06, thick + 0.28, trim[1 + floor(hash(A, floor(dist / 3), 1, seed) * 2.99)]];
    if (moss && smoothNoise(a * 1.3 + seed, dist / 14, seed + 5) > 1 - moss) return [z + 0.1, thick, ["#3f6033", "#4d7340", "#5f8a4c"][floor(hash(A, floor(dist), 2, seed) * 3)]];
    return [z + (f > 0.55 ? 0.07 : 0), thick, k === wide - 1 && f < 0.85 ? colours[0] : colours[clamp((f > 0.55 ? 2 : 1) + floor(tone * 2.3), 1, 4)]];
  };
  axis === "x" ? c.cover(a0, b0, a1, b1, (x, y, X) => lay(x, y, X)) : c.cover(b0, a0, b1, a1, (x, y, X, Y) => lay(y, x, Y));
  return (a, b) => rise(a, b) - thick;
}
/** A brick chimney with a stone cap. */
const chimney = (c, x, y, z0, z1, half = 0.42) => { const bricks = (X, Y, Z) => { const r = floor(Z / 3), k = wrap(X + Y + (r % 2) * 3, 6); return Z % 3 === 0 || k === 0 ? "#4d3a33" : ["#7f3b2d", "#93473a", "#a2543f"][floor(hash(floor((X + Y + (r % 2) * 3) / 6), r, 1, 5) * 3)]; }; c.box(x - half, y - half, z0, x + half, y + half, z1, bricks); c.box(x - half - 0.12, y - half - 0.12, z1 - 0.2, x + half + 0.12, y + half + 0.12, z1, "#6f7683"); c.box(x - half + 0.18, y - half + 0.18, z1 - 0.1, x + half - 0.18, y + half - 0.18, z1 + 0.02, "#17181d"); };
/** Light strung on a line: small paper lamps in `hues`, with real light at every third. */
function lampString(c, w, a, b, sag, hues, { every = 0.85, power = 2.6, seed = 1, size = 2 } = {}) {
  for (const [x, y, z, i] of c.rope(a, b, sag, "#2a2420", every)) {
    const [colour, glow] = hues[floor(hash(i, seed, 0, 3) * hues.length)], X = floor(x * 16), Y = floor(y * 16), Z = floor(z * 16), body = glowing(tint(colour, 0.7), 3.4, glow, { lamp: true }), rim = glowing(tint(colour, 0.6), 1.9, glow, { lamp: true });
    for (let k = -2 - size * 2; k <= -2; k++) for (let e = -size; e < size; e++) for (let d = -size; d < size; d++) { const corner = (d === -size || d === size - 1) && (e === -size || e === size - 1), end = k === -2 || k === -2 - size * 2; if (corner || (end && (d === -size || d === size - 1 || e === -size || e === size - 1))) continue; c.dot(X + d, Y + e, Z + k, end ? "#3a2a1a" : k === -3 || k === -1 - size * 2 ? rim : body); }
    c.dot(X, Y, Z - 1, "#2a2420"); if (i % 3 === 1) w.light(x, y, z - 0.65, { power, colour: glow, radius: 0.16 });
  }
}
const SNOWS = ["#a3b5cc", "#b6c6d9", "#c9d6e4", "#dde6ef"];
/** A fir with snow on its boughs, `tall` blocks high. */
function fir(c, x, y, z, tall, seed = 1, { snow = 0.62, greens = ["#15302c", "#1c3f37", "#255044", "#316552"] } = {}) {
  const tiers = max(3, round(tall * 1.65)), R = tall * 0.25 + 0.22, z0 = z + tall * 0.13; c.rod([x, y, z - 0.3], [x, y, z + tall * 0.4], 1.7, PINE[1]);
  c.carve([x - R - 0.2, y - R - 0.2, z0], [x + R + 0.2, y + R + 0.2, z + tall + 0.2], (a, b, d) => { const k = ((d - z0) / (z + tall - z0)) * tiers, i = floor(k), f = k - i; if (k >= tiers) return hypot(a - x, b - y) < 0.05 ? 1 : 0; const turn = atan2(b - y, a - x), lobe = 1 + 0.15 * sin(turn * 5 + i * 2.3 + seed) + 0.07 * sin(turn * 11 + i + seed * 2); return hypot(a - x, b - y) < (R * (1 - i / tiers) ** 0.92 + 0.07) * (1 - f * 0.56) * lobe ? 1 : 0; }, (X, Y, Z, q, open) => (open & TOP && smoothNoise3(X / 5, Y / 5, Z / 5, seed) > 1 - snow ? SNOWS[1 + floor(hash(X, Y, Z, seed) * 2.99)] : greens[floor(clamp(smoothNoise3(X / 3, Y / 3, Z / 2, seed + 2) * 0.7 + hash(X, Y, Z, seed) * 0.4) * 3.99)]));
}
const WARM_LAMPS = [["#ffb347", "#ffb557"], ["#ff8a4a", "#ff8f4a"], ["#ffd98a", "#ffc873"], ["#ffb347", "#ffb557"]];

/* ── 1. Market ─────────────────────────────────────────────────────────────────────────────────── */

const SETT = ["#57545a", "#66625f", "#757069", "#847d74", "#918a7f", "#8c7a64", "#6a737e"], FLAG = ["#9a9084", "#a89e91", "#b5aa9c"];
const damp = (c) => look(c, { gloss: 0.4, rough: 0.24 });
/** Small paving stones laid in rings round (cx, cy), a little damp so lamps glint on them; `band(ring)` picks out paler rings. */
const ringPaving = (cx, cy, band, thick = 0.4) => (x, y, X, Y) => {
  const r = hypot(x - cx, y - cy) * 16, ring = floor(r / 6), k = r - ring * 6, pale = band(ring), n = max(6, round((2 * PI * (ring + 0.5) * 6) / (pale ? 13 : 7))), t = (atan2(y - cy, x - cx) / (2 * PI) + 0.5) * n + (ring % 2) * 0.5, q = (t - floor(t)) * (pale ? 13 : 7);
  if (k < 1 || q < 1) return [15 / 16, 0.4, "#34313a"]; const tone = hash(wrap(floor(t), n), ring, 1, 61);
  return [1, 0.4, damp(tint(pale ? FLAG[floor(tone * 2.99)] : SETT[1 + floor(tone * 5.99)], (k < 2 ? 1.1 : 0.97) + hash(X, Y, 1, 5) * 0.08))];
};

/** A paper lamp the size of a melon. */
function paperLamp(c, w, x, y, z, [colour, glow], { power = 5, r = 3 } = {}) {
  const hot = glowing(tint(colour, 0.75), 3, glow, { lamp: true }), dim = glowing(tint(colour, 0.65), 1.8, glow, { lamp: true });
  c.carve([x - 0.4, y - 0.4, z - 0.5], [x + 0.4, y + 0.4, z + 0.5], (a, b, d) => { const q = hypot((a - x) * 16, (b - y) * 16), h = (d - z) * 16; return abs(h) < r + 1 ? (abs(h) > r ? (q < r * 0.6 ? 2 : 0) : q < r + 0.6 - max(0, abs(h) - r * 0.45) * 0.7 ? 1 : 0) : 0; }, (X, Y, Z, what) => (what === 2 ? "#3a2a1a" : wrap(Z, 3) === 0 ? dim : hot));
  if (power) w.light(x, y, z, { power, colour: glow, radius: r / 18 });
}

const PILES = {
  apples: { r: 2.1, hues: ["#a92b26", "#c23a30", "#8f2320", "#cf5a3a"] }, oranges: { r: 2.2, hues: ["#d9802a", "#e8963a", "#c96f22"] }, lemons: { r: 1.9, hues: ["#e3c23f", "#f0d45c", "#d1ab2c"] }, cabbage: { r: 3, hues: ["#5f9a45", "#77b355", "#4c8038"] }, plums: { r: 1.8, hues: ["#5a3478", "#6f4490", "#45275f"] }, bread: { r: 2.6, flat: 0.72, hues: ["#b67a38", "#c98f49", "#a0672c"] }, cheese: { r: 3, flat: 0.55, hues: ["#e2b440", "#eec55c"] }, greens: { r: 2, hues: ["#3f7d36", "#5a9a48", "#79b35c"] }, onions: { r: 1.9, hues: ["#b98d5c", "#c9a06d", "#9b5f6d"] },
};
/** A wooden tray with something heaped in it. */
function tray(c, x0, y0, x1, y1, z, kind, seed) {
  c.box(x0, y0, z, x1, y1, z + 0.19, boards(OAK, "x", { seed })); c.box(x0 + 0.08, y0 + 0.08, z + 0.08, x1 - 0.08, y1 - 0.08, z + 0.19, "#33251a");
  if (kind === "fish") { c.box(x0 + 0.08, y0 + 0.08, z + 0.08, x1 - 0.08, y1 - 0.08, z + 0.2, mottled(["#bcd8e8", "#d8ebf4", "#eef8fc"], { grit: 0.9 })); const along = x1 - x0 < y1 - y0; for (let i = 0; i < 5; i++) { const t = (i + 0.5) / 5, [x, y] = along ? [(x0 + x1) / 2, mix(y0 + 0.1, y1 - 0.1, t)] : [mix(x0 + 0.1, x1 - 0.1, t), (y0 + y1) / 2], hue = ["#7f9db4", "#c06a5a", "#93b0c2"][i % 3]; for (let k = -5; k <= 5; k++) { const q = k > 3 ? 1.9 : 1.7 * sqrt(max(0, 1 - (k / 5.4) ** 2)); c.ball(x + (along ? k / 16 : 0), y + (along ? 0 : k / 16), z + 0.26, q, k === -4 ? "#e8eef2" : hue); } } return; }
  if (kind === "spice") { const hues = ["#d8922a", "#b5391f", "#e3bc3c", "#7f8f35"], n = 2; for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { const x = mix(x0, x1, (i + 0.5) / n), y = mix(y0, y1, (j + 0.5) / n), r = min(x1 - x0, y1 - y0) / n / 2 - 0.02, hue = hues[(i * 2 + j + seed) % 4]; c.carve([x - r, y - r, z + 0.1], [x + r, y + r, z + 0.75], (a, b, d) => hypot(a - x, b - y) < (d < z + 0.27 ? r : r * 0.86 * (1 - (d - z - 0.27) / 0.42)), (X, Y, Z) => (Z < (z + 0.24) * 16 ? "#8d7a5c" : tint(hue, 0.9 + hash(X, Y, Z, 2) * 0.2))); } return; }
  if (kind === "pots") { for (let i = 0; i < 3; i++) { const t = (i + 0.5) / 3, x = x1 - x0 > y1 - y0 ? mix(x0, x1, t) : (x0 + x1) / 2, y = x1 - x0 > y1 - y0 ? (y0 + y1) / 2 : mix(y0, y1, t), hue = ["#a8542f", "#2f7d80", "#c98f49"][(i + seed) % 3]; c.carve([x - 0.25, y - 0.25, z + 0.05], [x + 0.25, y + 0.25, z + 0.72], (a, b, d) => { const h = (d - z) / 0.68, r = h < 0.62 ? 0.11 + 0.11 * sin(h * 5) : h < 0.85 ? 0.1 : 0.14; return h < 1 && hypot(a - x, b - y) < r; }, (X, Y, Z) => (floor(Z / 3) % 3 === 0 ? tint(hue, 1.35) : tint(hue, 0.92 + hash(X, Y, Z, 1) * 0.12))); } return; }
  if (kind === "rolls") { const hues = ["#a8322f", "#2c8b8c", "#d8912e", "#6a45a6", "#e6dcc3"]; for (let i = 0; i < 5; i++) { const t = (i + 0.5) / 5, along = x1 - x0 > y1 - y0, x = along ? mix(x0, x1, t) : 0, y = along ? 0 : mix(y0, y1, t), hue = cloth(hues[(i + seed) % 5]); along ? c.rod([x, y0 + 0.05, z + 0.24], [x, y1 - 0.02, z + 0.24], 1.9, hue) : c.rod([x0 + 0.05, y, z + 0.24], [x1 - 0.02, y, z + 0.24], 1.9, hue); } return; }
  const { r, hues, flat = 1 } = PILES[kind], step = (r * 1.86) / 16;
  for (let level = 0; level < 3; level++) { const pad = 0.1 + level * step * 0.55, nx = floor((x1 - x0 - 2 * pad) / step), ny = floor((y1 - y0 - 2 * pad) / step); for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const k = hash(i, j, level, seed), x = x0 + pad + ((x1 - x0 - 2 * pad) * (i + 0.5)) / nx + (k - 0.5) * 0.05, y = y0 + pad + ((y1 - y0 - 2 * pad) * (j + 0.5)) / ny + (hash(j, i, level, seed) - 0.5) * 0.05; if (level === 2 && k < 0.3) continue; c.ball(x, y, z + 0.12 + (r * flat) / 16 + (level * step * 0.72 * flat), r, hues[floor(k * hues.length)], { flat }); } }
}

/** A stall with a striped awning. face "x" sells toward +x, "y" toward +y; a runs along its counter, b from back to front. */
function stall(c, w, { face, a0, a1, back, front, high, low, hues, goods, seed = 1, reach = 0.5, bands = 7, lamp = WARM_LAMPS[0] }) {
  const X = (a, b) => (face === "x" ? [b, a] : [a, b]), box = (a, b, z, d, e, f, skin) => { const [x0, y0] = X(a, b), [x1, y1] = X(d, e); c.box(x0, y0, z, x1, y1, f, skin); }, put = (A, B, Z, m) => (face === "x" ? c.put(B, A, Z, m) : c.put(A, B, Z, m));
  const e0 = a0 - 0.32, e1 = a1 + 0.32, b0 = back - 0.22, b1 = front + reach, drop = (b) => { const t = clamp((b - b0) / (b1 - b0)); return mix(high, low, t) - sin(t * PI) * 0.13; };
  const dyes = hues.map((h) => cloth(h)), pick = (A) => dyes[floor(((A / 16 - e0) / (e1 - e0)) * bands) % 2], A0 = round(e0 * 16), A1 = round(e1 * 16), B0 = round(b0 * 16), B1 = round(b1 * 16);
  for (const a of [a0, a1]) for (const b of [back, front]) box(a - 0.12, b - 0.12, 1, a + 0.12, b + 0.12, drop(b) - 0.05, boards(PINE, "z", { wide: 5 }));
  box(a0, front - 0.06, drop(front) - 0.3, a1, front + 0.06, drop(front) - 0.12, boards(PINE, face === "x" ? "y" : "x"));
  for (let A = A0; A < A1; A++) {
    const m = c.mat(pick(A), 1), f = (((A + 0.5) / 16 - e0) / (e1 - e0)) * bands, o = (f - floor(f)) * 2 - 1, hang = round((0.1 + 0.2 * sqrt(max(0, 1 - o * o))) * 16);
    for (let B = B0; B < B1; B++) { const top = round(drop((B + 0.5) / 16) * 16); put(A, B, top, m); put(A, B, top - 1, m); if (A === A0 || A === A1 - 1) for (let k = 2; k < 5; k++) put(A, B, top - k, m); }
    const top = round(drop(b1) * 16); for (let k = 0; k <= hang; k++) for (const B of [B1 - 1, B1 - 2]) put(A, B, top - k, m);
  }
  // counter: boards below, then goods in two steps, the back row higher
  const lie = face === "x" ? "y" : "x";
  box(a0 + 0.05, front - 0.75, 1, a1 - 0.05, front + 0.2, 1.72, boards(OAK, lie, { wide: 5, seed })); box(a0 - 0.08, front - 0.95, 1.72, a1 + 0.08, front + 0.42, 1.83, boards(OAK, lie, { wide: 8 })); box(a0 + 0.14, front - 1, 1.83, a1 - 0.14, front - 0.32, 2.2, boards(PINE, lie));
  const n = goods.length, wide = (a1 - a0) / n; goods.forEach(([near, far], i) => { const l = a0 + i * wide + 0.03, r = l + wide - 0.06; let [x0, y0] = X(l, front - 0.28), [x1, y1] = X(r, front + 0.36); tray(c, x0, y0, x1, y1, 1.83, near, seed + i); [x0, y0] = X(l, front - 0.96); [x1, y1] = X(r, front - 0.34); tray(c, x0, y0, x1, y1, 2.2, far, seed + i + 5); });
  const [lx, ly] = X((a0 + a1) / 2, front + 0.1); c.rod([lx, ly, drop(front + 0.1) - 0.05], [lx, ly, drop(front + 0.1) - 0.3], 0.5, "#2a2420"); paperLamp(c, w, lx, ly, drop(front + 0.1) - 0.52, lamp, { power: 8 });
}
const wheel = (c, axis, x, y, z, r) => { const R = r * 16; for (let j = -ceil(R); j <= R; j++) for (let i = -ceil(R); i <= R; i++) { const d = hypot(i + 0.5, j + 0.5), a = atan2(j + 0.5, i + 0.5); if (d > R || (d < R - 1.8 && d > 2.2 && abs(sin(a * 3)) * d > 1.1)) continue; for (let k = -1; k < 1; k++) axis === "y" ? c.dot(x * 16 + i, y * 16 + k, z * 16 + j, d > R - 0.8 ? IRON : OAK[1 + ((i + j) & 1)]) : c.dot(x * 16 + k, y * 16 + i, z * 16 + j, d > R - 0.8 ? IRON : OAK[1 + ((i + j) & 1)]); } };
const pumpkinSkin = (cx, cy) => (X, Y, Z) => { const a = atan2(Y - cy * 16, X - cx * 16); return tint("#cf7424", 0.8 + 0.32 * abs(sin(a * 4)) + hash(X, Y, Z, 3) * 0.06); };
const gourd = (c, x, y, z, r) => { c.ball(x, y, z + (r * 0.8) / 16, r, pumpkinSkin(x, y), { flat: 0.82 }); c.rod([x, y, z + (r * 1.5) / 16], [x + 0.03, y, z + (r * 1.5) / 16 + 0.12], 0.8, "#5d6b30"); };
/** An open sack, its neck rolled back, full to the brim. */
const sack = (c, x, y, z, r, hue) => c.carve([x - r - 0.1, y - r - 0.1, z], [x + r + 0.1, y + r + 0.1, z + r * 2.6], (a, b, d) => { const h = (d - z) / (r * 1.9), q = hypot(a - x, b - y) / r; if (h < 0.9) return q < 0.86 + 0.16 * sin(h * 3.2) ? 1 : 0; if (h < 1) return q < 1.02 ? (q < 0.8 ? 2 : 1) : 0; return q < 0.8 * (1 - (h - 1) * 2.6) ? 2 : 0; }, (X, Y, Z, what) => (what === 2 ? tint(hue, 0.88 + hash(X, Y, Z, 3) * 0.24) : ["#8d774f", "#9c8559", "#a99266"][floor(hash(X, Y, Z >> 1, 6) * 3)]));
/** A bucket of cut flowers. */
const bunch = (c, x, y, z, hues, seed) => { c.carve([x - 0.3, y - 0.3, z], [x + 0.3, y + 0.3, z + 0.5], (a, b, d) => hypot(a - x, b - y) < 0.19 + (d - z) * 0.14, (X, Y, Z) => (Z - round(z * 16) === 5 ? IRON_EDGE : OAK[1 + ((X + Y) & 1)])); for (let i = 0; i < 26; i++) { const a = hash(i, 1, 0, seed) * 6.28, q = sqrt(hash(i, 2, 0, seed)) * 0.36, h = z + 0.62 + (0.36 - q) * 0.75 + hash(i, 3, 0, seed) * 0.12; c.ball(x + cos(a) * q, y + sin(a) * q, h, i % 3 === 0 ? 0.9 : 1.3, i % 3 === 0 ? "#4f8439" : hues[floor(hash(i, 4, 0, seed) * hues.length)]); } };
/** Little three-cornered flags on a line. */
const bunting = (c, a, b, sag, hues, { every = 0.62, size = 6, seed = 0 } = {}) => { const flat = abs(b[0] - a[0]) > abs(b[1] - a[1]); for (const [x, y, z, i] of c.rope(a, b, sag, "#2a2420", every)) { const dye = cloth(hues[(i + seed) % hues.length]); for (let k = 0; k < size + 2; k++) { const half = (size / 2) * (1 - k / (size + 2)); for (let d = -ceil(half); d < half; d++) c.dot(floor(x * 16) + (flat ? d : 0), floor(y * 16) + (flat ? 0 : d), floor(z * 16) - 1 - k, dye); } } };

export const market = {
  title: "Lantern market in an old square",
  seed: 11,
  build(w) {
    const FX = 1.5, FY = 1.5, c = new Chisel(w, "market"), inSquare = (x, y) => { const [u, v] = uv(x + 0.5, y + 0.5); return hypot(u / 11.6, (v - 0.5) / 8.6) <= 1 || (abs(u - 0.4) < 1.7 && v > 6); };
    const g = land(w, { half: [14, 9.9], ragged: 1.2, depth: 6.8, up: (x, y, d) => (inSquare(x, y) ? 0 : d > 1.6 && smoothNoise(x / 3, y / 3, 5) > 0.68 ? 1 : 0), cover: (x, y) => (inSquare(x, y) ? null : "turf"), under: (x, y, z) => (inSquare(x, y) && z > -2 ? "cobble" : "dirt") });
    const pave = ringPaving(FX, FY, (ring) => ring === 8 || ring === 9 || ring % 9 === 8), edge = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !inSquare(x + a, y + b));
    const kerb = (X, Y, Z, q, open) => { const S = open & EAST ? Y : X, r = floor(Z / 5), k = wrap(S + (r & 1) * 4, 8); return k === 0 || wrap(Z, 5) === 0 ? "#38343c" : ["#5a5560", "#6c676d", "#7d7779"][floor(hash(floor((S + (r & 1) * 4) / 8), r, 1, 9) * 3)]; };
    for (const { x, y } of g.cells()) if (inSquare(x, y) && (g(x + 1, y) === null || g(x, y + 1) === null)) c.box(x, y, 0, x + 1, y + 1, 0.62, kerb);
    for (const { x, y } of g.cells()) if (inSquare(x, y)) c.cover(x, y, x + 1, y + 1, edge(x, y) ? (a, b, X, Y) => (wrap(X, 16) === 0 || wrap(Y, 16) === 0 || wrap(X + Y * 0, 16) === 8 ? [15 / 16, 0.4, "#4a4549"] : [1, 0.4, damp(tint(FLAG[floor(hash(X >> 3, Y >> 4, 1, 8) * 2.99)], 0.86 + hash(X, Y, 1, 8) * 0.08))]) : pave);

    /* Two tall houses, gables to the square */
    const house = ({ face, lo, hi, back, front, jut, first, eave, ridge, walls, seed, below, above, aside, gable, flat }) => {
      const side = face === "x" ? "y" : "x", out = front + jut, mid = (lo + hi) / 2, under = tiledRoof(c, { axis: face, a0: back - 0.35, a1: out + 0.6, b0: lo - 0.6, b1: hi + 0.6, eave, ridge, curl: 1.18, sag: 0.16, seed, moss: 0.24 });
      const block = (a0, b0, z0, a1, b1, z1, skin) => (face === "x" ? c.box(a0, b0, z0, a1, b1, z1, skin) : c.box(b0, a0, z0, b1, a1, z1, skin));
      if (face === "x") w.box(ceil(back), ceil(lo), 1, floor(front) - 1, floor(hi) - 1, floor(eave) - 1, "clayBrown"); else w.box(ceil(lo), ceil(back), 1, floor(hi) - 1, floor(front) - 1, floor(eave) - 1, "clayBrown");
      const stone = masonry(["#5a5560", "#6c676d", "#7d7779", "#8f8883", "#a09890"], { seed }), wash = plaster(walls, seed);
      c.relief(face, front, lo, hi, 1, first, drawn(stone, strut(lo + 0.12, 1, lo + 0.12, first, 0.26, 2), strut(hi - 0.12, 1, hi - 0.12, first, 0.26, 2), strut(lo, first - 0.12, hi, first - 0.12, 0.26, 2), ...below));
      c.relief(side, hi, back, front, 1, first, drawn(stone, strut(back, first - 0.12, front, first - 0.12, 0.26, 2), ...aside));
      block(front - 0.3, lo, first, out, hi, first + 0.2, boards(PINE, side)); for (const b of [lo + 0.2, mid, hi - 0.2]) { block(front, b - 0.1, first - 0.5, front + jut * 0.6, b + 0.1, first - 0.25, TIMBER[2]); block(front, b - 0.1, first - 0.25, out, b + 0.1, first, TIMBER[2]); }
      const clip = (part) => (s, z, S, Z) => (z < under(out, s) + 0.1 ? part(s, z, S, Z) : null);
      c.relief(face, out, lo, hi, first, ridge, clip(drawn(wash, strut(lo + 0.13, first, lo + 0.13, eave + 0.4, 0.28, 2), strut(hi - 0.13, first, hi - 0.13, eave + 0.4, 0.28, 2), strut(lo, first + 0.13, hi, first + 0.13, 0.28, 2), strut(lo, eave + 0.32, hi, eave + 0.32, 0.26, 2), ...above, ...gable)));
      c.relief(side, hi, back, out, first, eave + 0.7, (s, z, S, Z) => (z < under(s, hi) + 0.3 ? drawn(wash, strut(back + 0.13, first, back + 0.13, eave + 0.6, 0.26, 2), strut(out - 0.13, first, out - 0.13, eave + 0.6, 0.28, 2), strut(back, first + 0.13, out, first + 0.13, 0.28, 2), ...flat)(s, z, S, Z) : null));
      const tip = (a, b, z) => (face === "x" ? [a, b, z] : [b, a, z]); c.rod(tip(out + 0.5, mid, ridge - 0.5), tip(out + 0.5, mid, ridge + 0.75), 1.6, TIMBER[3]); c.ball(...tip(out + 0.5, mid, ridge + 0.85), 2.3, GILT);
      return { under, tip, out, mid };
    };
    const pinks = ["#c23a34", "#e2574a", "#f09abb", "#ffffff"], golds = ["#e0ac2c", "#ffd45a", "#e2574a"];
    const A = house({ face: "x", lo: -2.3, hi: 2.3, back: -9.4, front: -4.7, jut: 0.45, first: 3.8, eave: 6.1, ridge: 11.1, walls: ["#bfae90", "#cbbb9e", "#d6c8ac", "#dfd3ba"], seed: 3,
      below: [doorway(-1.15, 1, 20, 34, { wood: "#2f6f72", light: true }), casement(0.95, 1.8, 28, 24, { seed: 2, bright: 1.1 })],
      aside: [casement(-7.6, 1.8, 16, 20, { seed: 7 }), casement(-5.8, 1.8, 16, 20, { seed: 8 })],
      above: [strut(-2.15, 3.95, -1.95, 6.3, 0.2, 1), strut(0, 3.9, 0, 6.4, 0.22, 1), casement(-1.12, 4.45, 16, 23, { shutter: "#2f7d80", box: pinks, seed: 4 }), casement(1.12, 4.45, 16, 23, { shutter: "#2f7d80", box: pinks, seed: 5 })],
      gable: [strut(-1.3, 6.5, 0, 8.6, 0.2, 1), strut(1.3, 6.5, 0, 8.6, 0.2, 1), strut(-1.2, 8.75, 1.2, 8.75, 0.22, 1), strut(0, 8.8, 0, 11, 0.2, 1), casement(0, 6.8, 18, 25, { arch: 1, seed: 6, bright: 1.1 })],
      flat: [strut(-6.7, 3.9, -6.7, 6.6, 0.24, 1), strut(-9.1, 6.2, -8.0, 3.95, 0.2, 1), strut(-4.5, 6.2, -5.1, 3.95, 0.2, 1), casement(-7.7, 4.45, 16, 21, { shutter: "#2f7d80", seed: 9 }), casement(-5.75, 4.45, 16, 21, { shutter: "#2f7d80", seed: 10 })] });
    const B = house({ face: "y", lo: -2.1, hi: 2.5, back: -9.4, front: -4.7, jut: 0.45, first: 3.5, eave: 5.5, ridge: 10.2, walls: ["#a8683f", "#b67548", "#c28353", "#cc9161"], seed: 8,
      below: [doorway(1.45, 1, 20, 32, { wood: "#8a3a2a", light: true }), casement(-0.6, 1.75, 28, 22, { seed: 12, bright: 1.1 })],
      aside: [casement(-7.7, 1.7, 16, 20, { seed: 17 }), casement(-5.9, 1.7, 16, 20, { seed: 18 })],
      above: [casement(-0.95, 4.05, 16, 20, { shutter: "#8a3a2a", box: golds, seed: 14 }), casement(1.35, 4.05, 16, 20, { shutter: "#8a3a2a", box: golds, seed: 15 })],
      gable: [strut(-0.95, 5.95, 0.2, 7.9, 0.2, 1), strut(1.35, 5.95, 0.2, 7.9, 0.2, 1), strut(-0.9, 7.9, 1.3, 7.9, 0.22, 1), strut(0.2, 7.9, 0.2, 10, 0.2, 1), casement(0.2, 6.1, 16, 23, { arch: 1, seed: 16, bright: 1.1 })],
      flat: [strut(-6.8, 3.6, -6.8, 6, 0.24, 1), strut(-9.1, 5.6, -8.1, 3.65, 0.2, 1), strut(-4.5, 5.6, -5.1, 3.65, 0.2, 1), casement(-7.75, 4.0, 16, 20, { shutter: "#8a3a2a", box: golds, seed: 19 }), casement(-5.8, 4.0, 16, 20, { shutter: "#8a3a2a", box: golds, seed: 20 })] });
    chimney(c, -8.3, 0.9, 8, 11.2); chimney(c, 1.2, -8.2, 7.4, 10.4);
    w.light(-2.9, -0.2, 5.4, { power: 4 }); w.light(-6.6, 3.5, 5, { power: 3 }); w.light(0.2, -2.9, 5, { power: 4 }); w.light(3.8, -6.8, 4.6, { power: 4 }); w.light(3.8, -6.6, 2.2, { power: 2.5 });

    /* Stalls */
    stall(c, w, { face: "x", a0: 4.3, a1: 8.6, back: -4.4, front: -1.8, high: 4.9, low: 3.75, hues: ["#a8322f", "#e6dcc3"], goods: [["apples", "cabbage"], ["oranges", "plums"], ["lemons", "greens"], ["onions", "oranges"]], seed: 21, lamp: WARM_LAMPS[2] });
    stall(c, w, { face: "y", a0: 4.3, a1: 8.6, back: -4.4, front: -1.8, high: 4.9, low: 3.75, hues: ["#d8912e", "#efe4c8"], goods: [["spice", "bread"], ["bread", "cheese"], ["spice", "pots"], ["cheese", "bread"]], seed: 31, lamp: WARM_LAMPS[2] });
    stall(c, w, { face: "x", a0: -4.3, a1: -1.3, back: -4.0, front: -1.9, high: 4.5, low: 3.5, hues: ["#2c8b8c", "#e6dcc3"], goods: [["fish", "rolls"], ["fish", "rolls"], ["fish", "rolls"]], seed: 41, bands: 5, lamp: WARM_LAMPS[2] });

    /* The fountain with a lamp standing in it, and strings of lamps running out from that to houses and poles */
    const oct = (x, y) => max(abs(x), abs(y), (abs(x) + abs(y)) * 0.7071), pale = mottled(["#8d877f", "#9b958b", "#a8a297", "#b4aea2", "#c6c0b4"], { seed: 12, scale: 7, grit: 0.22, edge: 1 });
    const wet = (X, Y, Z) => { const v = smoothNoise(X / 5, Y / 5, 77) * 0.7 + hash(X, Y, 0, 77) * 0.3; return look(v > 0.72 ? "#bfe4ee" : v > 0.5 ? "#4f9db8" : "#2f7591", { gloss: 0.8, rough: 0.06, glow: v > 0.72 ? 0.3 : 0.12, glowColour: "#7fd8f0" }); };
    c.carve([FX - 2.7, FY - 2.7, 1], [FX + 2.7, FY + 2.7, 4.6], (x, y, z) => {
      const X = x - FX, Y = y - FY, o = oct(X, Y), r = hypot(X, Y), side = wrap((atan2(Y, X) / (PI / 4)) + 0.5, 1);
      if (z < 1.19 && o < 2.6) return 1; if (z < 1.9 && o < 2.35 && o > 1.95) return z > 1.32 && z < 1.66 && o > 2.28 && side > 0.18 && side < 0.82 && abs(side - 0.5) > 0.03 ? 0 : 1; if (z > 1.75 && z < 1.94 && o < 2.45 && o > 1.9) return 1;
      if (z < 1.62 && o <= 1.95) return 2; if (r < (z < 1.9 ? 0.55 : 0.3 + (z > 2.55 ? (z - 2.55) * 0.5 : 0)) && z < 2.85) return 1;
      const bowl = 0.35 + 0.85 * sqrt(clamp((z - 2.72) / 0.42)); if (z >= 2.72 && z < 3.16 && r < bowl) return r < bowl - 0.14 && z > 2.98 ? (z < 3.06 ? 2 : 0) : 1;
      if (z >= 3 && z < 4.05 && r < (z < 3.7 ? 0.2 : 0.2 + (z - 3.7) * 1.1)) return 1; return 0;
    }, (X, Y, Z, what, open) => (what === 2 ? wet(X, Y, Z) : pale(X, Y, Z, 0, open)));
    const spray = [glowing("#cfeaf4", 0.45, "#bfeaff"), glowing("#9fd0e4", 0.3, "#9fdcf5"), glowing("#eefaff", 0.6, "#dff6ff")];
    for (let i = 0; i < 12; i++) { const a = ((i + 0.5) / 12) * 2 * PI; for (let k = 0; k <= 40; k++) { const t = k / 40, r = 1.12 + 0.42 * t, z = 3.12 - 1.5 * t * t; for (const e of [-0.04, 0.03]) c.dot(floor((FX + cos(a) * r - sin(a) * e) * 16), floor((FY + sin(a) * r + cos(a) * e) * 16), floor(z * 16), spray[floor(hash(i, k, 1, 4) * 3)]); } for (let k = 0; k < 7; k++) c.dot(floor((FX + cos(a) * 1.56 + (hash(i, k, 2) - 0.5) * 0.4) * 16), floor((FY + sin(a) * 1.56 + (hash(i, k, 3) - 0.5) * 0.4) * 16), 26 + (k % 2), spray[2]); }
    c.rod([FX, FY, 4], [FX, FY, 7], 1.7, IRON); for (const z of [4.3, 5.6, 6.7]) c.ball(FX, FY, z, 2.8, z > 6 ? GILT : IRON_EDGE, { flat: 0.6 }); w.lantern(1, 1, 7); c.ball(FX, FY, 6.95, 3.4, IRON_EDGE, { flat: 0.4 });
    w.light(FX + 1.6, FY + 1.6, 2.5, { power: 2, colour: "#9fe6ff" });

    const flagsHues = ["#a8322f", "#e6dcc3", "#2c8b8c", "#d8912e"], poles = [[-0.8, 10], [10, -0.8], [4.2, 8.9], [8.9, 4.2]], hub = [FX, FY, 6.75];
    poles.forEach(([x, y], i) => { c.rod([x, y, 1.1], [x, y, 5.6], 1.9, boards(PINE, "z")); c.box(x - 0.24, y - 0.24, 1, x + 0.24, y + 0.24, 1.35, pale); c.ball(x, y, 5.7, 2.4, GILT); lampString(c, w, hub, [x, y, 5.3], 0.75, WARM_LAMPS, { seed: 5 + i, power: 4 }); });
    lampString(c, w, hub, [A.out + 0.4, 0, 8.5], 0.6, WARM_LAMPS, { seed: 11, power: 3 }); lampString(c, w, hub, [0.2, B.out + 0.4, 7.8], 0.6, WARM_LAMPS, { seed: 12, power: 3 });
    bunting(c, [-0.8, 10, 5.1], [4.2, 8.9, 5.1], 0.6, flagsHues); bunting(c, [10, -0.8, 5.1], [8.9, 4.2, 5.1], 0.6, flagsHues, { seed: 1 });

    /* A barrow of pumpkins, sacks of spice, buckets of flowers */
    const bx = 3.4, by = 7.2; c.box(bx - 1.1, by - 0.62, 1.62, bx + 1.1, by + 0.62, 1.74, boards(OAK, "x")); for (const e of [-1, 1]) { c.box(bx - 1.1, by + e * 0.62 - 0.06, 1.62, bx + 1.1, by + e * 0.62 + 0.06, 2.05, boards(OAK, "x", { wide: 3 })); c.rod([bx - 1.1, by + e * 0.55, 1.75], [bx - 2, by + e * 0.55, 1.5], 0.9, OAK[1]); wheel(c, "y", bx + 0.25, by + e * 0.78, 1.55, 0.55); } for (const e of [-1, 1]) c.box(bx + e * 1.1 - 0.06, by - 0.62, 1.62, bx + e * 1.1 + 0.06, by + 0.62, 2.05, boards(OAK, "y", { wide: 3 })); c.box(bx - 1.75, by - 0.5, 1, bx - 1.65, by - 0.4, 1.5, OAK[1]); c.box(bx - 1.75, by + 0.4, 1, bx - 1.65, by + 0.5, 1.5, OAK[1]);
    [[-0.75, -0.3, 0, 4.4], [0, -0.32, 0, 5], [0.7, -0.25, 0, 4.4], [-0.6, 0.3, 0, 4.8], [0.15, 0.28, 0, 4.4], [0.78, 0.32, 0, 4], [-0.3, 0, 0.42, 4.4], [0.4, 0.02, 0.42, 4]].forEach(([a, b, h, r]) => gourd(c, bx + a, by + b, 1.74 + h, r)); gourd(c, bx + 1.75, by + 0.9, 1, 5); gourd(c, bx + 1.5, by + 0.2, 1, 3.8);
    [[7.4, -0.6, 0.36, "#c4621f"], [8.2, -0.75, 0.33, "#d9ae35"], [6.6, -0.7, 0.32, "#8f2f22"]].forEach(([x, y, r, hue]) => sack(c, x, y, 1, r, hue));
    [[7.6, 5.2, pinks, 1], [8.25, 5.5, golds, 2], [7.7, 5.95, ["#6d9bf0", "#c9b6f0", "#ffffff"], 3], [8.4, 6.2, pinks, 4]].forEach(([x, y, hues, seed]) => bunch(c, x, y, 1, hues, seed));
    c.done();

    for (const [x, y, z, n] of [[-5, 4, 1, "crate"], [-6, 5, 1, "barrel"], [-6, 4, 1, "crate"], [-5, 4, 2, "crate"], [4, -6, 1, "barrel"], [5, -6, 1, "crate"], [5, -7, 1, "barrel"], [9, -4, 1, "crate"], [-2, 9, 1, "barrel"], [-3, 9, 1, "crate"]]) if (!w.has(x, y, z) && w.has(x, y, z - 1)) w.set(x, y, z, n);
    w.tree(-8, -7, g(-8, -7) ?? 1, { kind: "autumn", tall: 6 }); w.tree(-10, 5, g(-10, 5) ?? 1, { kind: "autumn", tall: 3 });
    w.scatter(g, ["grass", "grass", "grass", "flowerYellow", "flowerRed"], 0.45); w.hangings(g, 0.35);
  },
};

/* ── 2. Arena ──────────────────────────────────────────────────────────────────────────────────── */

const FIRE = [glowing("#7a4a26", 2.4, "#ff7a2c", { lamp: true }), glowing("#8a6232", 4.2, "#ffa23c", { lamp: true }), glowing("#a07a48", 7.5, "#ffcf86", { lamp: true })];
/** Flames, r and h in small cubes, standing on (x, y, z). */
function flames(c, x, y, z, r, h, seed = 1) {
  for (let k = 0; k < h * 1.25; k++) for (let j = -ceil(r); j <= r; j++) for (let i = -ceil(r); i <= r; i++) { const q = hypot(i + 0.5, j + 0.5) / r, tall = h * (1 - q ** 1.4) * (0.72 + hash(i >> 1, j >> 1, 1, seed) * 0.55); if (q <= 1 && k < tall) c.dot(floor(x * 16) + i, floor(y * 16) + j, floor(z * 16) + k, FIRE[q < 0.45 && k < tall * 0.62 ? 2 : k < tall * 0.8 ? 1 : 0]); }
}
/** An iron fire bowl on a foot. */
function brazier(c, w, x, y, z, { r = 0.3, foot = 0.5, power = 5, tall = 9, seed = 1 } = {}) {
  c.rod([x, y, z], [x, y, z + foot], 1.4, IRON); c.carve([x - r, y - r, z], [x + r, y + r, z + 0.08], (a, b) => hypot(a - x, b - y) < r * 0.7, IRON_EDGE);
  c.carve([x - r - 0.05, y - r - 0.05, z + foot], [x + r + 0.05, y + r + 0.05, z + foot + 0.3], (a, b, d) => { const h = (d - z - foot) / 0.3; return hypot(a - x, b - y) < r * (0.45 + 0.6 * sqrt(h)); }, (X, Y, Z) => (Z >= round((z + foot + 0.24) * 16) ? IRON_EDGE : IRON)); flames(c, x, y, z + foot + 0.28, r * 15, tall, seed); if (power) w.light(x, y, z + foot + 0.62, { power, colour: "#ffa551", radius: 0.2 });
}
/** A palm: a leaning ringed trunk and a head of drooping fronds. */
function palm(c, x, y, z, tall, lean, seed) {
  const n = ceil(tall * 14), at = (t) => [x + lean[0] * t * t, y + lean[1] * t * t, z + tall * t]; for (let i = 0; i <= n; i++) { const t = i / n, [a, b, d] = at(t); c.ball(a, b, d, 3.4 - 1.5 * t + (i % 5 < 2 ? 0.4 : 0), i % 5 < 2 ? "#8a6a45" : i % 5 === 2 ? "#5d4429" : "#745633", { flat: 0.5 }); }
  const [hx, hy, hz] = at(1), greens = ["#2f5a2c", "#3f7538", "#548f46", "#6fa957"]; c.ball(hx, hy, hz, 2.6, "#5d4429"); for (let i = 0; i < 3; i++) c.ball(hx + cos(i * 2.1) * 0.18, hy + sin(i * 2.1) * 0.18, hz - 0.12, 1.8, "#7a4a24");
  for (let f = 0; f < 11; f++) { const a = (f / 11) * 2 * PI + hash(f, 1, 0, seed) * 0.4, long = 1.9 + hash(f, 2, 0, seed) * 0.6, up = 0.55 + hash(f, 3, 0, seed) * 0.5; for (let k = 0; k <= 44; k++) { const t = k / 44, r = long * t, h = hz + 0.1 + up * sin(t * 2.1) * 1.1 - 1.7 * t ** 2.6, px = hx + cos(a) * r, py = hy + sin(a) * r, half = 0.36 * sin(min(1, t * 1.5 + 0.12) * PI * 0.62) * (k % 3 === 2 ? 0.55 : 1); for (let q = -half; q <= half; q += 0.05) c.dot(floor((px - sin(a) * q) * 16), floor((py + cos(a) * q) * 16), floor((h - abs(q) * 0.75) * 16), abs(q) < 0.04 ? greens[3] : greens[(floor(k / 3) + f) % 3]); } }
}
/** A blade with its point at `a` and its pommel at `b`; `flatWay` is a level direction along the blade's width. */
function sword(c, a, b, flatWay, { half = 0.17, thick = 0.075, grip = "#8f2a26" } = {}) {
  const L = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), dir = [0, 1, 2].map((i) => (b[i] - a[i]) / L), dp = flatWay[0] * dir[0] + flatWay[1] * dir[1], side = [flatWay[0] - dp * dir[0], flatWay[1] - dp * dir[1], -dp * dir[2]], m = hypot(...side), S = side.map((q) => q / m), out = [dir[1] * S[2] - dir[2] * S[1], dir[2] * S[0] - dir[0] * S[2], dir[0] * S[1] - dir[1] * S[0]], lo = [0, 1, 2].map((i) => min(a[i], b[i]) - 0.5), hi = [0, 1, 2].map((i) => max(a[i], b[i]) + 0.5), edge = look("#eef2f6", { gloss: 0.5, rough: 0.2 }), flat = look("#b9c3cf", { gloss: 0.5, rough: 0.2 }), fuller = look("#8593a3", { gloss: 0.4, rough: 0.2 });
  c.carve(lo, hi, (x, y, z) => { const p = [x - a[0], y - a[1], z - a[2]], t = p[0] * dir[0] + p[1] * dir[1] + p[2] * dir[2], q = p[0] * S[0] + p[1] * S[1] + p[2] * S[2], r = p[0] * out[0] + p[1] * out[1] + p[2] * out[2], f = t / L; if (f < 0 || f > 1) return 0; if (f < 0.75) return abs(q) < half * min(1, 0.2 + f * 6) && abs(r) < thick ? (abs(q) < 0.04 ? 3 : abs(q) > half * 0.62 ? 1 : 2) : 0; if (f < 0.795) return abs(q) < half * 2.7 && abs(r) < thick * 1.5 ? 4 : 0; if (f < 0.94) return hypot(q, r) < 0.075 ? 5 : 0; return hypot(q, r, (f - 0.965) * L) < 0.13 ? 4 : 0; }, (X, Y, Z, what) => [0, edge, flat, fuller, GILT, grip][what]);
}
/** A ribbed cactus with two arms and a flower on top. */
function cactus(c, x, y, z, tall, seed = 1) {
  const [ux, uy] = xy(1, 0), skin = (X, Y, Z, q, open) => (hash(X, Y, Z, seed) < 0.05 ? "#dfe6c0" : ["#2c5a38", "#3f7a48", "#519058"][wrap(open & EAST ? Y : X, 3)]); c.rod([x, y, z - 0.1], [x, y, z + tall], 3.4, skin);
  for (const [e, lo, hi, out] of [[1, 0.42, 0.86, 0.46], [-1, 0.26, 0.62, 0.42]]) { const a = [x + ux * e * out, y + uy * e * out]; c.rod([x, y, z + tall * lo], [...a, z + tall * lo], 2, skin); c.rod([...a, z + tall * lo], [...a, z + tall * hi], 2.3, skin); } c.ball(x, y, z + tall + 0.25, 1.8, "#e0608a");
}
/** A round shield facing the direction (nx, ny): design(p, q) gives the paint, p and q -1 to 1 across it. */
const roundShield = (c, x, y, z, r, [nx, ny], design, { deep = 0.09, dome = 0.12 } = {}) => c.carve([x - r - 0.2, y - r - 0.2, z - r - 0.1], [x + r + 0.2, y + r + 0.2, z + r + 0.1], (a, b, d) => { const p = (a - x) * ny - (b - y) * nx, o = (a - x) * nx + (b - y) * ny, q = d - z, k = hypot(p, q) / r, swell = dome * (1 - k * k) + (k < 0.24 ? 0.13 * sqrt(1 - (k / 0.24) ** 2) : 0); return k <= 1 && o > swell - deep && o < swell + 0.02 ? 1 : 0; }, (X, Y, Z) => { const a = (X + 0.5) / 16, b = (Y + 0.5) / 16, d = (Z + 0.5) / 16; return design(((a - x) * ny - (b - y) * nx) / r, (d - z) / r, X + Y + Z); });
const TRAVERTINE = ["#7d6243", "#9a7d57", "#b0936b", "#c4a880", "#dac29c"];

export const arena = {
  title: "Sand arena with its gate open",
  seed: 22,
  build(w) {
    const AX = 11.3, BX = 9.7, MEAN = 10.5, F = 2, BAYS = 28, TIER = 3, BAY = (2 * PI * MEAN) / BAYS;
    const g = land(w, { half: [14.2, 10.9], ragged: 1.1, depth: 6.8, cover: "sand", under: "sandstone", core: (x, y, z) => (z < -3 ? "clayBrown" : "clayRed"), tip: "clayBrown", ores: 0.006 });
    const c = new Chisel(w, "arena");
    const place = (x, y) => { const [u, v] = uv(x, y), r = hypot(u / AX, v / BX), a = atan2(v / BX, u / AX), i = floor((a / (2 * PI)) * BAYS), back = -sin(((i + 0.5) / BAYS) * 2 * PI); return { d: (1 - r) * MEAN, a, s: (wrap((a / (2 * PI)) * BAYS, 1) - 0.5) * BAY, i, tiers: back > 0.2 ? 3 : back > -0.42 ? 2 : 1, back, u, v }; };
    const gate = (x, y) => x > 7.4 && abs(y) < 2.5;
    c.carve([-11.6, -11.6, 1], [11.6, 11.6, 11], (x, y, z) => {
      const p = place(x, y), { d, s, tiers } = p; if (d < -1.05 || gate(x, y)) return 0; if (d < -0.35) return z < (d < -0.7 ? 1.14 : 1.27) ? 2 : 0; const top = tiers > 1 ? 1 + tiers * TIER : 4.3, edge = BAY / 2 - abs(s);
      if (d < 1) {
        if (z > top + 0.42) return 0; if (z > top) return d > -0.12 && d < 0.95 && (z < top + 0.18 || d < 0.45) ? 2 : 0;
        const t = tiers === 1 ? 0 : min(2, floor((z - 1) / TIER)), h = min(z - 1 - t * TIER, TIER - 0.01), open = abs(s) < 0.64 && h > 0.14 && (h < 1.42 || hypot(s, h - 1.42) < 0.64), lip = h > TIER - 0.4 ? -0.3 : h > TIER - 0.55 ? -0.14 : h < 0.16 ? -0.14 : edge < 0.3 ? -0.24 * sqrt(max(0, 1 - (edge / 0.3) ** 2)) : 0;
        if (d < lip) return 0; if (open) { if (t === 2) return 0; if (p.back < 0.3 && d < 0.75) return 0; if (d < 0.55) return 0; }
        if (t < 2 && p.back < 0.3 && d > 0.75 && h > 0.12 && h < 2.4) return 0; const ring = hypot(s, max(0, h - 1.42)) < 0.84 && h > 1.42 && !open;
        return h > TIER - 0.55 || h < 0.16 || edge < 0.3 ? 2 : ring ? 2 : 1;
      }
      if (tiers === 3 && z > 7 && d < 1.12) { const e = BAY / 2 - abs(s), h = z - 7; return e < 0.42 && h > 0.35 + (0.42 - e) * 0 && h < 2.72 && (h > 0.35 + e * 0.8 || h > 0.8) ? (e > 0.34 || h > 2.6 ? 9 : 8) : 0; }
      const crest = tiers > 1 ? 7 : 4.3, foot = tiers > 1 ? 3.3 : 2.62;
      if (d < 2) { if (z > crest) return 0; if (p.back < 0.3 && d < 1.9) { const t = floor((z - 1) / TIER), h = z - 1 - t * TIER; if ((t === 0 || tiers > 1) && h > 0.12 && h < 2.4) return 0; } return 5; }
      if (d < 5.2) { const row = (d - 2) / 0.5333, i = floor(row), aisle = p.i % 4 === 0 && abs(s) < 0.34, half = aisle && row - i < 0.5 ? 0.5 : 0, rise = mix(crest - 0.55, foot, i / 5) + half * ((crest - 0.55 - foot) / 5); return z < rise ? (aisle ? 7 : 3) : 0; }
      if (d < 5.62) return z < foot + 0.24 ? (z > foot + 0.08 ? 2 : z > F + 0.3 && d > 5.5 ? 6 : 1) : 0;
      return z < F ? 4 : 0;
    }, (X, Y, Z, what, open) => {
      const x = (X + 0.5) / 16, y = (Y + 0.5) / 16, p = place(x, y), S = floor((p.a + PI) * MEAN * 16), grit = hash(X, Y, Z, 3), n = smoothNoise3(X / 9, Y / 9, Z / 9, 5);
      if (what === 4) { const r = hypot(x - 0.02, y - 0.02) * 16, line = wrap(r + smoothNoise(X / 11, Y / 11, 4) * 5, 9) < 2 && r > 50; return tint(["#c9a565", "#d6b375", "#e2c388"][floor(n * 1.6 + grit * 1.3)], line ? 0.86 : 1); }
      if (what === 8) return (X + Y + Z) & 1 ? "#a82f2a" : "#962823"; if (what === 9) return "#d8a43c"; if (what === 6) { const k = wrap(S, 40); return k < 3 || Z % 16 === 6 ? "#c9a565" : ["#7f2a22", "#8e322a"][(X + Y + Z) & 1]; }
      if (what === 5 && open & TOP) { const k = floor((p.d - 1) * 16), j = wrap(S, 26); if (k < 3 || k > 12) return j === 0 ? TRAVERTINE[1] : TRAVERTINE[k < 3 ? 3 : 4]; const q = abs(wrap(S, 9) - 4) + abs(k - 7.5); return q < 2.6 ? "#d8a43c" : q < 4.6 ? "#8e322a" : (k === 3 || k === 12) ? "#7f2a22" : "#d9c39a"; }
      if (what === 3 && open & TOP && p.d > 2) { const f = wrap((p.d - 2) / 0.5333, 1); if (f < 0.42) return tint(TRAVERTINE[1], 0.92 + grit * 0.12); if (f > 0.88) return TRAVERTINE[4]; }
      const course = wrap(Z, 7), off = wrap(S + (floor(Z / 7) & 1) * 9, 18), joint = what === 1 && (course === 0 || off === 0) && !(open & TOP); if (joint) return TRAVERTINE[0];
      const tone = hash(floor((S + (floor(Z / 7) & 1) * 9) / 18), floor(Z / 7), 1, 7), base = what === 2 ? 3 : what === 7 ? 3.4 : what === 3 ? 2.4 : 1.7 + tone * 1.2; let i = floor(base + (n - 0.5) * 1.6 + (grit < 0.2 ? -1 : 0)); if (open & TOP && open & (EAST | SOUTH)) i++; return TRAVERTINE[clamp(i, 1, 4)];
    }, { grain: 2 });
    // cushions left along the seats, so the rows look used
    for (let i = 0; i < 6; i++) for (let k = 0; k < 150; k++) { const a = -PI + (k / 150) * 2 * PI, q = 1 - (2.2 + i * 0.5333) / MEAN, [x, y] = xy(cos(a) * AX * q, sin(a) * BX * q), p = place(x, y); if (gate(x, y) || gate(x + 0.4, y) || (p.i % 4 === 0 && abs(p.s) < 0.5) || (abs(p.u) < 1.9 && p.v < 0) || hash(i, k, 1, 9) > (p.tiers > 1 ? 0.44 : 0.3)) continue; const z = p.tiers > 1 ? mix(6.45, 3.3, i / 5) : mix(3.75, 2.62, i / 5), hue = ["#a8322f", "#c8473a", "#e6dcc3", "#d8912e", "#7f2a2a", "#2f6f72"][floor(hash(i, k, 2, 9) * 6)], h = 2 + floor(hash(i, k, 3, 9) * 2.4); c.box(x - 0.13, y - 0.13, ceil(z * 8) / 8, x + 0.13, y + 0.13, ceil(z * 8) / 8 + h / 16, cloth(hue)); }

    /* The duelling ring: an inlay that glows, fire bowls round it, two swords crossed in the middle */
    const ringGlow = glowing("#c98a3a", 2.1, "#ffab45", { lamp: true });
    c.cover(-3.2, -3.2, 3.2, 3.2, (x, y) => { const r = hypot(x, y) * 16, a = atan2(y, x), k = wrap((a / (2 * PI)) * 16, 1) - 0.5; if (abs(r - 41) < 1.1) return [F + 0.05, 0.12, ringGlow]; if (abs(r - 41) < 3.6) return [F + 0.07, 0.14, abs(k) < 0.03 ? "#5d3a22" : abs(r - 41) > 3 ? "#8d7250" : "#7a2f25"]; if (r < 16 && abs(r - 14) < 1) return [F + 0.03, 0.1, "#7a2f25"]; if (r >= 15 && r < 37 && abs(k) * r * 0.39 < 0.9 * (1 - (r - 15) / 24) + 0.35 && floor((a / (2 * PI)) * 16 + 16) % 2 === 0) return [F + 0.03, 0.1, "#9a4a30"]; return null; });
    for (let i = 0; i < 8; i++) { const a = ((i + 0.5) / 8) * 2 * PI; brazier(c, w, cos(a) * 3.35, sin(a) * 3.35, F, { r: 0.27, foot: 0.42, power: 6, tall: 9, seed: i }); }
    { const at = (u, v, z) => [...xy(u, v), z], way = xy(1, 0), dye = (c0) => (n) => (n & 1 ? c0 : tint(c0, 0.92)), red = dye("#a82f2a"), pale = dye("#e6d8b8"); c.carve([-0.9, -0.9, F], [0.9, 0.9, F + 0.42], (x, y, z) => { const r = hypot(x, y); return r < (z < F + 0.2 ? 0.85 : 0.62) ? 1 : 0; }, (X, Y, Z, w0, open) => TRAVERTINE[open & TOP ? 4 : 3]);
      sword(c, at(-0.95, -0.16, F + 0.3), at(1.05, -0.16, F + 3.35), way); sword(c, at(0.95, 0.06, F + 0.3), at(-1.05, 0.06, F + 3.35), way);
      roundShield(c, ...at(0, 0.34, F + 1.62), 0.78, [HALF_ROOT, HALF_ROOT], (p, q, n) => { const k = hypot(p, q); return k > 0.86 || k < 0.26 ? GILT : p * q > 0 ? red(n) : pale(n); }); }

    /* The royal box, straight across from the viewer */
    const boxAt = (u, v) => xy(u, v), boxed = (u0, v0, z0, u1, v1, z1, skin) => { const [cx, cy] = boxAt((u0 + u1) / 2, (v0 + v1) / 2), r = hypot(u1 - u0, v1 - v0) / 2 + 0.1; c.carve([cx - r, cy - r, z0], [cx + r, cy + r, z1], (x, y) => { const [u, v] = uv(x, y); return u >= u0 && u <= u1 && v >= v0 && v <= v1; }, skin); };
    const trim = mottled(TRAVERTINE.slice(2), { seed: 8, scale: 6, grit: 0.3 }), crimson = cloth("#a82f2a");
    boxed(-1.7, -7.4, 3.2, 1.7, -4.55, 4.35, trim); boxed(-1.82, -4.75, 4.2, 1.82, -4.45, 4.5, trim); boxed(-0.5, -6.6, 4.35, 0.5, -4.6, 4.42, crimson); boxed(-1.35, -4.52, 3.35, 1.35, -4.4, 4.25, crimson); boxed(-1.2, -4.46, 3.5, 1.2, -4.34, 3.62, GILT);
    boxed(-0.42, -6.5, 4.4, 0.42, -5.9, 4.95, GILT); boxed(-0.42, -6.6, 4.4, 0.42, -6.4, 5.9, GILT); boxed(-0.3, -6.42, 4.95, 0.3, -5.95, 5.02, crimson); boxed(-0.3, -6.42, 5, 0.3, -6.36, 5.75, crimson);
    for (const u of [-1.6, 1.6]) for (const v of [-7.1, -4.75]) { const [x, y] = boxAt(u, v); c.rod([x, y, 4.35], [x, y, 6.7], 1.5, GILT); c.ball(x, y, 7.05, 2.4, GILT); }
    { const [cx, cy] = boxAt(0, -5.9); c.carve([cx - 2.4, cy - 2.4, 6.2], [cx + 2.4, cy + 2.4, 8.4], (x, y, z) => { const [u, v] = uv(x, y), a = abs(u) / 1.85, b = abs(v + 5.92) / 1.4; if (a > 1 || b > 1) return 0; const rim = max(a, b), h = 6.72 + 1.15 * (1 - rim) ** 0.72; return z < h && z > h - 0.2 ? 1 : rim > 0.93 && z > 6.42 - 0.12 * abs(sin(u * 5 + v * 5)) && z < 6.8 ? (z < 6.5 ? 2 : 1) : 0; }, (X, Y, Z, what) => (what === 2 ? GILT : crimson(X, Y, Z))); c.ball(cx, cy, 8.0, 3, GILT); w.light(cx + 0.55, cy + 0.55, 6.1, { power: 5 }); }

    /* The gatehouse, its doors standing open */
    const blocky = masonry(TRAVERTINE, { course: 7, long: 16, seed: 6 }), GX = 11.25, arch = (y, z, half, spring) => abs(y) < half && (z < spring || hypot(y, z - spring) < half), smooth = (k) => mottled([TRAVERTINE[k - 1], TRAVERTINE[k], TRAVERTINE[k], TRAVERTINE[k]], { seed: 8, scale: 3, grit: 0.7 }), fine = smooth(4);
    c.carve([7.4, -2.6, 1], [GX, 2.6, 6], (x, y, z) => (arch(y, z, 1.3, 3.3) ? (z < 1 + clamp((11 - x) / 3.2) ? 4 : 0) : 1), (X, Y, Z, what, open) => (what === 4 ? tint("#cfae72", 0.9 + hash(X, Y, Z, 2) * 0.16) : blocky(0, 0, open & EAST ? Y : X, Z)[1]), { grain: 2 });
    const roofUnder = tiledRoof(c, { axis: "x", a0: 7.2, a1: GX + 0.55, b0: -3.05, b1: 3.05, eave: 6.15, ridge: 8.15, curl: 1, thick: 0.3, colours: TILE.red, seed: 5, trim: [TRAVERTINE[2], TRAVERTINE[3], TRAVERTINE[4], TRAVERTINE[4]], board: 4 });
    const column = (s, z, at) => { const q = abs(s - at), r = z < 1.3 || z > 5.45 ? 0.4 : 0.29; return q > r ? null : [round((z < 1.3 || z > 5.45 ? 6.5 : 6) * sqrt(max(0.1, 1 - (q / r) ** 2))), z >= 1.3 && z <= 5.45 && wrap(floor((s - at) * 16), 3) === 0 ? TRAVERTINE[2] : TRAVERTINE[4]]; };
    const front = (s, z, S, Z) => { const o = hypot(s, max(0, z - 3.3)); if (arch(s, z, 1.3, 3.3)) return null; const col = column(s, z, 2.12) ?? column(s, z, -2.12); if (col && z < 5.7) return col; if (o < 1.58) return [2, wrap(floor(atan2(max(0, z - 3.3), s) * 5.2) + (z < 3.3 ? floor(z * 2.2) : 0), 2) ? TRAVERTINE[4] : TRAVERTINE[3]]; if (z > 5.7) return [z > 5.95 ? 8 : 6, z > 5.8 && z < 5.95 && wrap(S, 5) < 2 ? TRAVERTINE[1] : fine(S, Z, 1)]; if (z < 1.3) return [3, TRAVERTINE[3]]; return [0, z > 5.1 ? "#8e322a" : blocky(s, z, S, Z)[1]]; };
    c.relief("x", GX, -2.6, 2.6, 1, 6.2, front); c.relief("x", GX + 0.1, -2.6, 2.6, 6.2, 8, (s, z, S, Z) => { if (z > roofUnder(GX, s) + 0.05) return null; const r = hypot(s, z - 6.85); return r < 0.42 ? [r < 0.3 ? 4 : 2, GILT] : [0, r < 0.95 && wrap(atan2(z - 6.85, s) * 2.2, 1) < 0.42 ? "#d8a43c" : "#8e322a"]; });
    c.relief("y", 2.6, 8.3, GX, 1, 6.2, (s, z, S, Z) => { const col = column(s, z, 10.8) ?? column(s, z, 9.2); if (col && z < 5.7) return col; if (z > 5.7) return [z > 5.95 ? 8 : 6, z > 5.8 && z < 5.95 && wrap(S, 5) < 2 ? TRAVERTINE[1] : fine(S, Z, 1)]; const niche = arch(s - 10, z - 1.2, 0.4, 2.4) && z > 2.2; return niche ? [-3, "#8e322a"] : [0, z > 5.1 ? "#8e322a" : blocky(s, z, S, Z)[1]]; });
    for (const [x, y, z] of [[GX + 0.3, 0, 8.35], [GX + 0.3, 2.95, 6.4], [GX + 0.3, -2.95, 6.4]]) { c.ball(x, y, z + 0.1, 3.6, GILT); c.ball(x, y, z + 0.42, 1.9, GILT); }
    for (const e of [-1, 1]) { c.box(GX, e * 1.36 - 0.06, 1, GX + 1.24, e * 1.36 + 0.06, 4.1, boards(OAK, "z", { wide: 5 })); for (const z of [1.5, 2.6, 3.7]) c.box(GX, e * 1.36 - 0.1, z, GX + 1.24, e * 1.36 + 0.1, z + 0.12, IRON_EDGE); brazier(c, w, GX + 1.1, e * 2.5, 1, { r: 0.32, foot: 0.75, power: 6, tall: 10, seed: e + 5 }); }
    for (let k = -4; k <= 4; k++) c.box(GX - 0.5, k * 0.28 - 0.04, 3.9 - (k % 2 ? 0.12 : 0), GX - 0.4, k * 0.28 + 0.04, 4.7, IRON_EDGE); c.box(GX - 0.52, -1.3, 4.1, GX - 0.38, 1.3, 4.2, IRON_EDGE);
    w.light(9.6, 0, 3.6, { power: 9 });

    /* Fire on the shoulders of the wall, light inside the arcades, pennants on top */
    const on = (a, d) => { const q = 1 - d / MEAN; return xy(cos(a) * AX * q, sin(a) * BX * q); };
    for (let i = 0; i < BAYS; i++) { const a = ((i + 0.5) / BAYS) * 2 * PI, [x, y] = on(a, 1.32), p = place(x, y); if (p.back < 0.28 && p.back > -1.1 && i % 2 === 0 && !gate(x, y)) { w.light(x, y, 2.7, { power: 4.2, colour: "#ffa850", radius: 0.2 }); if (p.tiers > 1) w.light(x, y, 5.7, { power: 3.2, colour: "#ffa850", radius: 0.2 }); } }
    for (let i = 0; i < BAYS; i++) { const a = (i / BAYS) * 2 * PI, here = place(...on(a + 0.02, 0.5)).tiers, before = place(...on(a - 0.02, 0.5)).tiers; if (here !== before) { const low = min(here, before), [x, y] = on(a + (here < before ? 0.07 : -0.07), 0.75); brazier(c, w, x, y, 1 + low * TIER + 0.15, { r: 0.34, foot: 0.3, power: 6, tall: 11, seed: i }); } if (here === 3 && before === 3) { const [x, y] = on(a, 0.4); c.rod([x, y, 10.3], [x, y, 11.35], 0.8, PINE[2]); const [ux, uy] = xy(1, 0); for (let k = 0; k < 12; k++) for (let h = 0; h < 6 - k * 0.45; h++) c.dot(floor((x + ux * (k / 16 + 0.06)) * 16), floor((y + uy * (k / 16 + 0.06)) * 16), floor((11.3 - h / 16 - sin(k * 0.5) * 0.06 - k * 0.012) * 16), i % 2 ? crimson(k, h, 0) : cloth("#d8a43c")(k, h, 0)); } }
    palm(c, -9.6, 7.8, 1, 4.6, [-0.7, 0.9], 3); palm(c, -8.4, 9, 1, 3.4, [0.2, 0.9], 4); palm(c, 7.4, -9.6, 1, 5, [0.8, -0.6], 5);
    const jar = (x, y, r, hue) => c.carve([x - r, y - r, 1], [x + r, y + r, 1 + r * 3.4], (a, b, d) => { const h = (d - 1) / (r * 3.2), q = h < 0.68 ? 0.45 + 0.55 * sin((h / 0.68) * 2.5) : h < 0.86 ? 0.36 : 0.52; return h < 1 && hypot(a - x, b - y) < r * q; }, (X, Y, Z) => { const h = (Z / 16 - 1) / (r * 3.2); return h > 0.4 && h < 0.5 ? "#3a2a22" : tint(hue, 0.9 + hash(X, Y, Z, 4) * 0.14); });
    [[3.1, 11, 0.42, "#b0603a"], [3.9, 11.3, 0.34, "#c77a4a"], [2.4, 11.5, 0.36, "#9a4f31"], [3.3, 11.9, 0.3, "#c77a4a"]].forEach((j) => jar(...j));
    { const x = 6.2, y = 10; c.rod([x - 0.9, y, 1], [x - 0.9, y, 2.5], 1.2, PINE[2]); c.rod([x + 0.9, y, 1], [x + 0.9, y, 2.5], 1.2, PINE[2]); for (const z of [1.5, 2.3]) c.rod([x - 1, y, z], [x + 1, y, z], 0.9, PINE[3]); for (let i = 0; i < 4; i++) { const a = x - 0.65 + i * 0.42; c.rod([a, y + 0.32, 1], [a - 0.05, y - 0.05, 3.1 + (i % 2) * 0.2], 0.6, OAK[2]); c.ball(a - 0.05, y - 0.06, 3.2 + (i % 2) * 0.2, 1.7, look("#dfe6ee", { gloss: 0.4, rough: 0.2 }), { flat: 1.9 }); } roundShield(c, x + 0.15, y + 0.42, 1.5, 0.46, [0, 1], (p, q, n) => (hypot(p, q) > 0.84 || hypot(p, q) < 0.28 ? GILT : abs(p) < 0.3 ? "#e6d8b8" : n & 1 ? "#a82f2a" : "#962823")); }
    for (const [x, y, high, k] of [[-3.9, 11.4, 1.9, 1], [-4.9, 10.9, 1.1, 2], [12.6, -4.4, 1.7, 3], [13.1, -3.5, 0.9, 4]]) { const z = g(floor(x), floor(y)); if (z !== null) cactus(c, x, y, z, high, k); }
    c.done();
    for (const [x, y] of [[12, -1], [12, 0], [13, -1], [13, 0], [12, 1], [14, -1], [14, 0], [13, 1]]) if (g(x, y) !== null) w.set(x, y, 0, "sandstone");
    for (const [x, y, n] of [[0, 12, "barrel"], [1, 12, "crate"], [11, 5, "crate"], [11, 6, "barrel"]]) if (g(x, y) !== null) { let z = g(x, y); while (w.has(x, y, z)) z++; w.set(x, y, z, n); }
    w.scatter(g, ["dryGrass"], 0.16, { on: ["sand"] }); w.hangings(g, 0.08);
  },
};

/* ── 3. Longhouse ──────────────────────────────────────────────────────────────────────────────── */

const CRAG = ["#262a35", "#333845", "#434957", "#555c6b", "#6c7485"], FOAM = ["#c9dde8", "#e2eef5", "#f6fbfe"];
const TURF = ["#3d5a2c", "#4a6b36", "#587d40", "#6a9149", "#83a85a"], CARVED = ["#6b4a2a", "#8a6238", "#a87c49", "#c0955c"];
const bezier = (P, t) => { let q = P; while (q.length > 1) q = q.slice(1).map((b, i) => b.map((v, k) => mix(q[i][k], v, t))); return q[0]; };
/**
 * A serpent carved from a plank or a post: neck along the curve `path` (points in a flat plane), thick r0 to r1 small cubes, a head at
 * the end looking along `ahead`. put(p, q) turns plane points into world points; `half` is half its thickness out of the plane.
 */
function serpent(c, put, path, [r0, r1], ahead, { size = 1, half = 0.15, wood = CARVED, mane = true } = {}) {
  const out = (p, q, r, skin) => { const n = max(1, ceil(half * 16)); for (let k = -n; k < n; k++) { const at = put(p, q, (k + 0.5) / 16), f = 1 - (abs(k + 0.5) / n) ** 3 * 0.45; const R = r * f, m = ceil(R); for (let j = -m; j <= m; j++) for (let i = -m; i <= m; i++) if (hypot(i, j) <= R) { const w3 = put(p + i / 16, q + j / 16, (k + 0.5) / 16); c.dot(floor(w3[0] * 16), floor(w3[1] * 16), floor(w3[2] * 16), typeof skin === "function" ? skin(i + p * 16, j + q * 16, k) : skin); } void at; } };
  const grain = (i, j, k) => wood[clamp(floor(smoothNoise(i / 4, j / 4, 7) * 2.6 + hash(floor(i), floor(j), k, 5) * 1.4), 0, wood.length - 1)], n = 46;
  for (let i = 0; i <= n; i++) { const t = i / n, [p, q] = bezier(path, t); out(p, q, mix(r0, r1, t), grain); if (mane && i > 6 && i % 7 === 0) { const [p2, q2] = bezier(path, min(1, t + 0.03)), L = hypot(p2 - p, q2 - q) || 1, bx = -(q2 - q) / L, by = (p2 - p) / L, k = ahead[0] > 0 ? 1 : -1, r = mix(r0, r1, t) / 16; for (const e of [0.4, 1]) out(p + bx * k * (r + 0.05 * e), q + by * k * (r + 0.05 * e), 1.5 - e * 0.5, "#d8a43c"); } }
  const [hx, hy] = bezier(path, 1), [ax, ay] = ahead, up = ax > 0 ? [-ay, ax] : [ay, -ax], S = size, at = (f, h) => [hx + ax * f * S + up[0] * h * S, hy + ay * f * S + up[1] * h * S];
  for (let i = 0; i <= 14; i++) { const t = i / 14; out(...at(-0.05 + t * 0.62, 0.12 + 0.05 * sin(t * 3)), (4.4 - 1.9 * t) * S, grain); out(...at(0.02 + t * 0.46, -0.13 - t * 0.12), (2.6 - 1.1 * t) * S, grain); }
  for (let i = 0; i <= 8; i++) out(...at(0.16 + (i / 8) * 0.36, -0.035 - (i / 8) * 0.03), 1.1 * S, "#8e2c24");
  for (let i = 0; i <= 10; i++) { const t = i / 10; out(...at(-0.12 - t * 0.42, 0.3 + sin(t * 1.9) * 0.3), (2 - 1.3 * t) * S, "#d8a43c"); } out(...at(0.62, 0.24), 1.5 * S, grain); out(...at(0.14, 0.24), 1.5 * S, "#f0c65a");
}
const bloomSkin = (X, Y, Z, what, open) => (open & TOP ? ["#f0dc8a", "#e2574a", "#ffffff"][what] : TURF[1 + ((X + Z) & 1)]);
const SHIELDS = [["#a8322f", "#e6dcc3", "quarters"], ["#2f6f72", "#e0b04a", "whirl"], ["#e6dcc3", "#2b2f38", "halves"], ["#d8912e", "#7a2a24", "sun"], ["#3f6b3a", "#e6dcc3", "cross"], ["#a8322f", "#2b2f38", "whirl"], ["#e0b04a", "#2f57a8", "quarters"], ["#e6dcc3", "#a8322f", "sun"]];
const shieldFace = ([one, two, kind]) => (p, q, n) => { const k = hypot(p, q), a = atan2(q, p), d = (h) => (n & 1 ? h : tint(h, 0.9)); if (k > 0.87) return "#5a4530"; if (k < 0.25) return look("#aab3bf", { gloss: 0.5, rough: 0.2 }); if (kind === "quarters") return d(p * q > 0 ? one : two); if (kind === "halves") return d(p + q * 0.3 > 0 ? one : two); if (kind === "cross") return d(min(abs(p), abs(q)) < 0.17 ? two : one); if (kind === "whirl") return d(wrap(floor((a / (2 * PI)) * 6 + k * 1.1), 2) ? one : two); return d(wrap(floor((a / (2 * PI)) * 12), 2) ? one : two); };

/** A longship on the line x = sx, from its stern at y0 to its dragon prow at y1, resting at height 1. */
function longship(c, w, sx, y0, y1) {
  const my = (y0 + y1) / 2, half = (y1 - y0) / 2, B = 1.5, keel = (s) => 1 + 2.4 * max(0, (abs(s) - 0.52) / 0.48) ** 2.1, rail = (s) => 2.2 + 2.5 * abs(s) ** 4.2, beam = (s) => B * max(0, 1 - abs(s) ** 2.5) ** 0.72;
  const girth = (s, z) => { const k = keel(s), r = rail(s), h = clamp((z - k) / (r - k)), lap = wrap(h * 6, 1); return beam(s) * (0.18 + 0.82 * h ** 0.55) + (1 - lap) * 0.05; };
  c.carve([sx - 1.8, y0, 1], [sx + 1.8, y1, 5.2], (x, y, z) => {
    const s = (y - my) / half; if (abs(s) >= 1) return 0; const k = keel(s), r = rail(s), o = abs(x - sx); if (z < k || z > r) return 0; const g = girth(s, z);
    if (z > r - 0.13 && o < g + 0.07 && o > g - 0.2) return 3; if (o < g && (o > g - 0.17 || z < k + 0.16)) return 1; if (z > 1.42 && z < 1.55 && o < g) return 2; if (z > 1.78 && z < 1.9 && o < g && wrap(y - my + 0.2, 0.95) < 0.26 && abs(s) < 0.72) return 4; return 0;
  }, (X, Y, Z, what) => { if (what === 3) return wrap(Y, 12) < 2 ? "#d8a43c" : CARVED[2]; if (what === 2) return boards(OAK, "y")(X, Y, Z, 0, TOP); if (what === 4) return OAK[3]; const s = ((Y + 0.5) / 16 - my) / half, k = keel(s), band = floor(clamp((Z / 16 - k) / (rail(s) - k)) * 6); const g = smoothNoise(Y / 9 + band * 5, Z / 2, 9) * 0.7 + hash(Y >> 1, Z, 1, 9) * 0.3; return band === 5 ? tint("#8e2f27", 0.85 + g * 0.3) : ["#4c3420", "#604429", "#745433", "#88663f"][clamp(floor(g * 2.6) + (band & 1), 0, 3)]; });
  serpent(c, (p, q, o) => [sx + o, y1 - 0.5 + p, 3.9 + q], [[-0.35, -1], [0.42, -0.2], [0.42, 0.75], [0.1, 1.45]], [4.6, 3.4], [0.97, -0.05], { size: 1.35, half: 0.2 });
  for (let i = 0; i <= 60; i++) { const t = i / 60, a = t * 4.6, r = 0.62 * (1 - t * 0.72); const y = y0 + 0.32 + (t < 0.3 ? 0 : 0) + r * sin(a) * 0.9, z = 4.5 + 0.62 - r * cos(a) + t * 0.5; c.ball(sx, y, z, 3 - 1.3 * t, CARVED[1 + (i % 3 === 0 ? 1 : 0)]); } c.rod([sx, y0 + 0.75, 3.4], [sx, y0 + 0.32, 4.6], 3.1, CARVED[1]);
  for (let i = 0; i < 7; i++) { const s = -0.56 + i * 0.187, y = my + s * half, r = 0.42; roundShield(c, sx + girth(s, rail(s) - 0.1) + 0.1, y, rail(s) - 0.12, r, [1, 0], shieldFace(SHIELDS[(i * 3 + 1) % 8]), { deep: 0.07, dome: 0.05 }); }
  // mast, yard and a striped sail with some wind in it
  const top = 7.9; c.rod([sx, my, 1.4], [sx, my, top], 1.8, boards(PINE, "z")); c.rod([sx - 2.25, my + 0.2, 7.05], [sx + 2.25, my + 0.2, 7.05], 1.5, OAK[1]); c.ball(sx, my, top + 0.1, 2.5, GILT);
  const red = cloth("#a8322f"), cream = cloth("#e8dec6"); for (let Z = round(3.15 * 16); Z < 7 * 16; Z++) for (let X = round((sx - 2.1) * 16); X < round((sx + 2.1) * 16); X++) { const p = ((X + 0.5) / 16 - sx) / 2.1, h = (Z / 16 - 3.15) / 3.85, belly = 0.72 * sin(PI * clamp(h * 0.92 + 0.04)) ** 0.8 * (1 - p * p * 0.55); if (h < 0.1 * (1 - p * p) ** 0.5) continue; const Y = round((my + 0.22 + belly) * 16), stripe = floor((p + 1) * 3.5); for (let k = 0; k < 3; k++) c.put(X, Y - k, Z, c.mat(h < 0.05 || h > 0.965 || abs(p) > 0.965 ? "#b99a62" : stripe % 2 ? cream : red, 1)); }
  c.rope([sx, my, top], [sx, y1 - 0.8, 3.7], 0.1, ropeSkin); c.rope([sx, my, top], [sx, y0 + 0.7, 3.7], 0.1, ropeSkin); for (const e of [-1, 1]) for (const f of [-1.2, 1.2]) c.rope([sx, my, top - 0.4], [sx + e * 1.45, my + f, 2.25], 0.02, ropeSkin);
  c.rod([sx, y0 + 1.1, 3.0], [sx, y0 + 1.1, 3.75], 0.8, IRON); paperLamp(c, w, sx, y0 + 1.1, 3.95, ["#ffcf7a", "#ffb557"], { power: 5, r: 2.6 });
  c.rod([sx + 0.7, y1 - 2.1, 2.6], [sx + 0.7, y1 - 2.1, 3.7], 0.8, IRON); paperLamp(c, w, sx + 0.7, y1 - 2.1, 3.95, ["#ffcf7a", "#ffb557"], { power: 9, r: 2.6 }); w.light(sx + 1.7, my + 2.6, 5.2, { power: 6, colour: "#ffb866", radius: 0.3 });
}

export const longhouse = {
  title: "Longhouse on a cold fjord",
  seed: 33,
  build(w) {
    const wob = (x, y) => (smoothNoise(x / 2.6 + 3, y / 2.6, 21) - 0.5) * 2.2, wet = (x, y) => { const n = wob(x, y); return x < 2.6 + n * 0.6 && (x > -7.6 ? y > 3.2 + n * 0.5 : y > 5.3); }, cliff = (x, y) => x < -7.2 && y < 5.4 && y > -3.5;
    const g = land(w, { half: [15, 10], ragged: 1.3, depth: 6.4, up: (x, y, d, u, v) => { if (wet(x, y)) return -3; if (cliff(x, y)) return round(clamp(2.4 + (-x - 7.2) * 1.2 + wob(x * 1.7, y * 1.7) * 1.3, 1, 5) * min(1, 0.5 + d * 0.3)); return d > 2 && (x > 9.5 || y < -8) && smoothNoise(x / 3, y / 3, 6) > 0.55 ? 1 : 0; }, cover: (x, y, z, d) => { if (z < -1) return "gravel"; if (cliff(x, y)) return z > 2 ? "autumnTurf" : "rock"; if ([[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1]].some(([a, b]) => wet(x + a, y + b)) || (y > 1.2 && y < 4 && x < 0.6 && x > -4)) return "gravel"; return "autumnTurf"; }, under: (x, y) => (wet(x, y) || cliff(x, y) ? "rock" : "dirt") });
    for (const { x, y } of g.cells()) if (wet(x, y)) for (let z = -2; z <= 0; z++) w.set(x, y, z, "water");
    const c = new Chisel(w, "longhouse"), X0 = -5.4, X1 = 6.6, YM = -3.6, W = 3.05, mid = (X0 + X1) / 2, long = (X1 - X0) / 2, bow = (x) => ((x - mid) / long) ** 2;

    /* The hall: bowed ridge, turf on the roof, staves and shields along the wall */
    w.box(ceil(X0), ceil(YM - W), 1, floor(X1) - 2, floor(YM + W) - 2, 4, "pinePlanks");
    const eave = (x) => 3.95 + bow(x) * 0.35, ridge = (x) => 7.8 + bow(x) * 1.25, RH = W + 0.62, rise = (x, y) => eave(x) + (ridge(x) - eave(x)) * (1 - clamp(abs(y - YM) / RH)) ** 0.96;
    c.cover(X0 - 0.75, YM - RH, X1 + 0.85, YM + RH, (x, y, X, Y) => {
      const off = abs(y - YM), z = rise(x, y), t = off / RH, end = min(x - X0 + 0.75, X1 + 0.85 - x); if (off < 0.14) return [z + 0.2, 0.7, boards(PINE, "x")(X, Y, 0)];
      if (end < 0.26 || t > 0.955) return [z + (t > 0.955 ? 0.12 : 0.05), 0.62, t > 0.955 ? OAK[1 + ((X >> 3) & 1)] : TIMBER[2]]; if (t > 0.915) return [z + 0.03, 0.5, hash(X >> 1, 2, 0, 4) < 0.25 ? "#5b5750" : "#cfc8b8"];
      const n = smoothNoise(X / 10, Y / 10, 12), blade = hash(X, Y, 1, 13), tall = blade > 0.93 ? 0.24 : blade > 0.78 ? 0.14 : blade > 0.5 ? 0.06 : 0, bloom = hash(X, Y, 2, 13); if (bloom < 0.007 && blade < 0.5) return [z + 0.2, 0.6, bloomSkin, floor(hash(X, Y, 3, 13) * 3)]; return [z + tall, 0.5, TURF[clamp(floor(n * 3.4 + blade * 1.6 - 0.2), 0, 4)]];
    });
    const stave = (s, z, S, Z) => { const k = wrap(S, 9), g = smoothNoise(S * 0.9, Z / 9, 14) * 0.6 + hash(S, Z >> 1, 1, 14) * 0.4; return z < 1.3 ? masonry(["#4d535f", "#5f6673", "#707886", "#858d9a"], { course: 5, long: 8, d: 2 })(s, z, S, Z) : [k === 0 ? -1 : 0, k === 0 ? TIMBER[0] : ["#4a3324", "#5a402c", "#6b4d35", "#7c5b3f"][floor(g * 3.99)]]; };
    const bays = 7, span = (X1 - X0 - 0.5) / bays, posts = Array.from({ length: bays + 1 }, (_, i) => X0 + 0.25 + i * span);
    c.relief("y", YM + W, X0, X1, 1, 4.6, (s, z, S, Z) => { if (z > rise(s, YM + W) - 0.4) return null; let r = stave(s, z, S, Z); for (const at of posts) { const q = abs(s - at); if (q < 0.2) r = [z < 1.45 || z > 3.25 ? 5 : round(4 * sqrt(1 - (q / 0.21) ** 2)), wrap(Z, 16) < 2 && z > 1.5 ? "#b98a3a" : CARVED[q < 0.07 ? 1 : 0]]; } if (z > 3.2 && z < 3.45) r = [3, wrap(floor(S / 3) + (z > 3.32 ? 1 : 0), 2) ? CARVED[2] : "#8e2f27"]; return r; });
    for (let i = 0; i < bays; i++) roundShield(c, posts[i] + span / 2, YM + W + 0.14, 2.32, 0.66, [0, 1], shieldFace(SHIELDS[i]), { deep: 0.1, dome: 0.12 });
    const GX = X1, door = doorway(YM, 1, 30, 40, { wood: "#6b4326", frame: ["#8a6238", "#a87c49", "#c0955c", "#d3aa6e"], thick: 4 });
    c.relief("x", GX, YM - W, YM + W, 1, 9.6, (s, z, S, Z) => {
      if (z > rise(GX, s) - 0.25) return null; const o = s - YM; let r = stave(s, z, S, Z); for (const at of [-W + 0.2, W - 0.2, -1.75, 1.75]) { const q = abs(o - at); if (q < 0.21 && z < rise(GX, s)) r = [round(4 * sqrt(1 - (q / 0.22) ** 2)) + 1, wrap(Z, 16) < 2 && z > 1.5 ? "#b98a3a" : CARVED[q < 0.07 ? 1 : 0]]; }
      const d = door(s, z, S, Z); if (d) r = d; if (z > 4.05 && z < 4.5) { const k = wrap(S, 12) - 5.5, wave = abs(z - 4.27 - 0.1 * sin(S * 0.52)) < 0.05 || abs(z - 4.27 + 0.1 * sin(S * 0.52)) < 0.05; r = [wave ? 4 : 3, z < 4.11 || z > 4.44 ? "#d8a43c" : wave ? "#c0955c" : "#7a2a22"]; void k; }
      const e = hypot(o, (z - 5.95) * 0.9); if (e < 0.62) r = e > 0.46 ? [3, CARVED[3]] : abs(o) < 0.06 || abs(z - 5.95) < 0.06 ? [1, TIMBER[1]] : [-1, warmGlass(1.5 - e, 6, S, Z)]; return r;
    });
    // barge boards that cross over the ridge and end in serpents
    for (const gx of [X1 + 0.86, X0 - 0.76]) { const top = ridge(gx) + 0.1; c.carve([gx - 0.17, YM - RH - 0.1, 3.4], [gx + 0.17, YM + RH + 0.1, top + 0.3], (x, y, z) => { const h = rise(gx, y) + 0.16; return z < h && z > h - 0.52 ? 1 : 0; }, (X, Y, Z) => { const h = (rise(gx, (Y + 0.5) / 16) + 0.16) * 16 - Z; return h < 1.6 || h > 7 ? "#d8a43c" : wrap(floor((Y + Z * 0.6) / 4), 3) === 0 ? "#8e2f27" : CARVED[1 + ((Y >> 2) & 1)]; }); for (const e of [-1, 1]) serpent(c, (p, q, o) => [gx + o + e * 0.05, YM + p * e, top - 0.25 + q], [[-0.25, -0.3], [0.5, 0.55], [1.2, 0.8], [0.95, 1.45]], [4.2, 3], [0.98, 0.12], { size: 1.2, half: 0.17 }); }
    // a smoke vent on the ridge, warm inside
    { const vx = mid, rz = ridge(vx); c.box(vx - 0.62, YM - 0.5, rz - 0.6, vx + 0.62, YM + 0.5, rz + 0.75, (X, Y, Z, q, open) => (wrap(X + Y, 6) < 3 && Z > (rz + 0.2) * 16 && Z < (rz + 0.65) * 16 ? glowing("#5a3a22", 1.7, "#ff9a3c") : TIMBER[2 + ((X + Y) & 1)])); tiledRoof(c, { axis: "x", a0: vx - 0.95, a1: vx + 0.95, b0: YM - 0.95, b1: YM + 0.95, eave: rz + 0.62, ridge: rz + 1.5, curl: 1, thick: 0.18, colours: TILE.shingle, seed: 4, board: 2 }); w.light(vx, YM + 1.35, rz + 0.55, { power: 2.2, colour: "#ff9f45", radius: 0.15 }); }
    for (const e of [-1, 1]) { const y = YM + e * 1.32; c.rod([GX + 0.2, y, 2.6], [GX + 0.62, y, 2.95], 1, IRON); flames(c, GX + 0.64, y, 3.0, 2.6, 7, e + 3); w.light(GX + 0.95, y, 3.25, { power: 5, colour: "#ffa551", radius: 0.15 }); }
    c.box(GX, YM - 1.1, 1, GX + 0.95, YM + 1.1, 1.16, (X, Y, Z, q, open) => { const row = floor((X + 3) / 8), seam = wrap(X + 3, 8) === 0 || wrap(Y + row * 5, 11) === 0; return seam ? "#3f444f" : tint(["#6d7482", "#7b8391", "#626976"][floor(hash(row, floor((Y + row * 5) / 11), 3, 8) * 3)], 0.92 + hash(X, Y, Z, 8) * 0.16); });
    for (const i of [1, 3, 5]) { const x = posts[i] + 0.46, y = YM + W + 0.5; c.rod([x, y, 3.4], [x, y, 4.05], 0.5, IRON); paperLamp(c, w, x, y, 3.42, ["#ffcf7a", "#ffb557"], { power: 4.6, r: 1.9 }); }
    // a picture stone by the path, its spiral picked out in red, with a candle at its foot
    { const x = 10.9, y = 1.6, z0 = g(floor(x), floor(y)) ?? 1, grey = ["#6a6f7a", "#7a808b", "#8a909a", "#9ba0a8"], shape = (a, z) => abs(a) < 0.66 + 0.1 * sin(z * 1.3) && z < 2.35 + 0.3 * sqrt(max(0, 1 - (a / 0.76) ** 2)) + 0.05 * sin(a * 9);
      c.carve([x - 0.9, y - 0.3, z0 - 0.1], [x + 0.9, y + 0.3, z0 + 2.8], (a, b, z) => (shape(a - x, z - z0) && b < y + 0.24 - (z - z0) * 0.03 && b > y - 0.24 + (z - z0) * 0.02 ? 1 : 0), (X, Y, Z, q, open) => {
        const a = (X + 0.5) / 16 - x, z = (Z + 0.5) / 16 - z0, tone = grey[clamp(floor(smoothNoise3(X / 5, Y / 5, Z / 4, 9) * 3 + hash(X, Y, Z, 9) * 1.3), 0, 3)]; if (open & TOP && hash(X, Y, 1, 9) < 0.6) return "#5a6b32"; if (!(open & SOUTH)) return tone; const r = hypot(a, z - 1.72), t = atan2(z - 1.72, a) / (2 * PI);
        if (r < 0.54) return wrap(r * 3.5 - t, 1) < 0.48 ? "#a83a2c" : tint(tone, 1.2); if (r < 0.61) return "#4a4e58"; if (z > 0.35 && z < 0.95) { const f = sin(a * 7), k = z - 0.65; return abs(k - 0.17 * f) < 0.055 || abs(k + 0.17 * f) < 0.055 ? "#a83a2c" : abs(k) > 0.26 ? "#4a4e58" : tint(tone, 1.12); } return tone;
      });
      for (const [a, b, r] of [[-0.8, 0.35, 3.4], [0.75, 0.3, 3], [0.1, -0.5, 3.6]]) c.ball(x + a, y + b, z0 + 0.1, r, mottled(grey, { seed: 7, scale: 4 }), { flat: 0.8 }); c.rod([x + 0.25, y + 0.62, z0], [x + 0.25, y + 0.62, z0 + 0.3], 1.3, "#e8dcc0"); c.ball(x + 0.25, y + 0.62, z0 + 0.42, 1.3, FIRE[1], { flat: 1.6 }); c.rod([x - 0.05, y + 0.7, z0], [x - 0.05, y + 0.7, z0 + 0.17], 1.3, "#e8dcc0"); c.ball(x - 0.05, y + 0.7, z0 + 0.29, 1.2, FIRE[1], { flat: 1.6 }); w.light(x + 0.15, y + 1.0, z0 + 0.75, { power: 4.5, colour: "#ffb05a", radius: 0.12 }); }

    longship(c, w, -2.6, 1.9, 11.3);
    for (const y of [2.1, 2.9]) c.rod([-4.5, y, 1.06], [-0.6, y, 1.06], 1.6, OAK[0]);

    /* The fire */
    const fx = 5.1, fy = 4.4; for (let i = 0; i < 13; i++) { const a = (i / 13) * 2 * PI, r = 1.32 + hash(i, 1, 0, 3) * 0.12; c.ball(fx + cos(a) * r, fy + sin(a) * r, 1.14, 3.6 + hash(i, 2, 0, 3) * 1.4, mottled(["#565c68", "#676e7c", "#7a828f"], { seed: i, scale: 4 }), { flat: 0.8 }); }
    c.carve([fx - 1.2, fy - 1.2, 1], [fx + 1.2, fy + 1.2, 1.1], (x, y) => hypot(x - fx, y - fy) < 1.15, (X, Y, Z) => (hash(X, Y, 0, 8) < 0.3 ? glowing("#5a2a1a", 1.6, "#ff5a22") : "#2a2220"));
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 2 * PI + 0.2; c.rod([fx + cos(a) * 0.92, fy + sin(a) * 0.92, 1.05], [fx - cos(a) * 0.12, fy - sin(a) * 0.12, 2.75 + (i % 3) * 0.14], 1.9, (X, Y, Z) => (hash(X >> 1, Y >> 1, Z >> 1, i) < 0.12 ? glowing("#6a3018", 2, "#ff6a28") : ["#3a2a1c", "#4b3624", "#5c4430"][(X + Y + Z) % 3])); }
    flames(c, fx, fy, 1.15, 11, 34, 5); flames(c, fx + 0.35, fy - 0.2, 1.15, 7, 24, 6); flames(c, fx - 0.32, fy + 0.25, 1.15, 7, 27, 7); for (let i = 0; i < 12; i++) c.dot(floor((fx + (hash(i, 1, 1, 2) - 0.5) * 1.3) * 16), floor((fy + (hash(i, 2, 1, 2) - 0.5) * 1.3) * 16), floor((3.1 + hash(i, 3, 1, 2) * 0.55) * 16), FIRE[1]);
    w.light(fx + 0.2, fy + 0.2, 3.6, { power: 26, colour: "#ff9d48", radius: 0.5 }); w.light(fx, fy, 1.9, { power: 8, colour: "#ff9340", radius: 0.3 });
    for (const [x0, y0, x1, y1] of [[7.3, 3.5, 7.3, 5.6], [3.9, 6.8, 6.2, 6.8]]) c.rod([x0, y0, 1.22], [x1, y1, 1.22], 4, (X, Y, Z, q, open) => (open & (x0 === x1 ? SOUTH : EAST) && false ? OAK[3] : boards(PINE, x0 === x1 ? "y" : "x", { wide: 3 })(X, Y, Z)));

    /* The fall down the cliff */
    { const X = -9, top = (g(X, 5) ?? 4),  spill = ["#8cc4e0", "#bfe2ef", "#e6f6fb", "#6fb0d2"]; for (let x = X * 16 - 6; x < X * 16 + 22; x++) { const k = hash(x >> 1, 1, 0, 6), out = 1 + floor(k * 3); for (let z = 15; z < (top - 1) * 16 + 14; z++) { const n = smoothNoise(x * 0.7, z * 0.09, 12); for (let d = 0; d < out; d++) c.dot(x, 6 * 16 + d, z, spill[clamp(floor(n * 3 + hash(x, z >> 2, 1, 6) * 1.4), 0, 3)]); } } for (let i = 0; i < 90; i++) c.ball(X + 0.5 + (hash(i, 1, 3, 6) - 0.5) * 2.6, 6.2 + hash(i, 2, 3, 6) * 0.7, 1.0 + hash(i, 3, 3, 6) * 0.22, 1.2, "#eaf7fc"); }
    /* A rowing boat with a lamp, stones with foam round them, fish drying in the smoke */
    const spume = (x, y, r, seed) => c.cover(x - r - 0.9, y - r - 0.9, x + r + 0.9, y + r + 0.9, (a, b, X, Y) => { const d = hypot(a - x, b - y) - r, n = smoothNoise(a * 2.4, b * 2.4, seed); return d > -0.2 && d < 0.1 + n * 0.32 && hash(X, Y, 1, seed) < 0.8 ? [1.05, 0.05, FOAM[floor(hash(X, Y, 2, seed) * 2.99)]] : null; });
    for (const [x, y, r, h] of [[-0.5, 11.1, 0.75, 0.8], [0.45, 10.75, 0.4, 0.4], [-7.4, 8.4, 0.9, 1.1], [-6.3, 9.1, 0.5, 0.5], [-9.3, 7.6, 0.6, 0.5]]) { c.carve([x - r * 1.4, y - r * 1.4, 1], [x + r * 1.4, y + r * 1.4, 1 + h * 1.2], (a, b, d) => hypot(a - x, b - y) / r + (smoothNoise3(a * 1.8, b * 1.8, d * 2.4, 5) - 0.5) * 0.8 < sqrt(max(0, 1 - ((d - 1) / (h * 1.15)) ** 2)) ? 1 : 0, (X, Y, Z, q, open) => (open & TOP && Z > 16 + h * 8 ? ["#5a6b32", "#6b7d3b", "#808f48"][floor(hash(X, Y, Z, 4) * 3)] : CRAG[clamp(1 + floor(smoothNoise3(X / 5, Y / 5, Z / 3, 5) * 2.4 + hash(X, Y, Z, 5) * 1.2), 0, 4)])); spume(x, y, r, floor(x * 7)); }
    skiff(c, 0.9, 8.3, 1, 3, 1.4, ["#8a6238", "#c0955c"]); c.rod([0.9, 7.05, 1.3], [0.9, 7.05, 2.35], 0.9, OAK[1]); c.rod([0.9, 7.05, 2.35], [0.9, 7.5, 2.35], 0.7, OAK[1]); paperLamp(c, w, 0.9, 7.5, 2.1, ["#ffcf7a", "#ffb557"], { power: 5, r: 2.2 }); c.ball(0.8, 8.9, 1.28, 4, (X, Y, Z) => ((X + Y + Z) % 3 ? "#7d6a48" : "#a08b62"), { flat: 0.55 }); c.rod([1.35, 7.4, 1.6], [0.7, 9.7, 1.75], 0.8, OAK[3]);
    { const y = 2.5, x0 = 0.3, x1 = 3, silver = [look("#8ea4b8", { gloss: 0.4, rough: 0.3 }), look("#b7c8d6", { gloss: 0.4, rough: 0.3 })]; for (const x of [x0, x1]) for (const e of [-0.42, 0.42]) c.rod([x, y + e, 1], [x, y - e * 0.15, 2.95], 1.1, OAK[1]); for (const [q, z] of [[0, 2.78], [-0.2, 2.1], [0.2, 2.1]]) c.rod([x0 - 0.2, y + q, z], [x1 + 0.2, y + q, z], 0.9, OAK[2]); for (const [q, z] of [[0, 2.78], [0.2, 2.1]]) for (let i = 0; i < 8; i++) { const x = mix(x0 + 0.25, x1 - 0.25, i / 7); for (let k = 0; k < 9; k++) for (let e = -1; e <= 1; e++) if (abs(e) <= (k > 6 ? 1 : k < 1 ? 0 : 1) && !(k === 6 && e)) c.dot(x * 16 + e, (y + q) * 16, z * 16 - 2 - k, silver[(k + e + i) & 1]); } }
    const sound = (x, y) => wet(floor(x), floor(y)) && g(floor(x), floor(y)) !== null && g.rim(floor(x), floor(y)) >= 1; glitter(c, -7.85, 5.7, 9.4, 0.5, sound, { seed: 6 }); glitter(c, -3.96, 2.4, 7.6, 0.42, sound, { seed: 7 }); glitter(c, -4.9, 6.7, 8.2, 0.4, sound, { seed: 8 });
    // dark firs on the cliff and behind the hall
    [[-10.4, 1.4, 5], [-9.2, -1.6, 5.8], [-11.6, 3.2, 3.4], [-8.4, 3.4, 2.4], [-7.6, -4.6, 5.4], [-11.4, -0.6, 3.6], [2.4, -9.2, 5.6], [5.2, -9.6, 6.6], [7.6, -9.4, 4.6]].forEach(([x, y, high], i) => { const z = g(floor(x), floor(y)); if (z !== null) fir(c, x, y, z, high, i + 3, { snow: 0, greens: ["#173a35", "#1f4a41", "#285c4e", "#35705c"] }); });
    c.done();

    for (const [x, y, z, n] of [[8, -1, 1, "barrel"], [7, 0, 1, "crate"], [4, 0, 1, "barrel"], [5, 0, 1, "barrel"]]) if (!w.has(x, y, z) && w.has(x, y, z - 1)) w.set(x, y, z, n);
    for (const [x, y, kind, tall] of [[11, -8, "gold", 5], [13, -5, "gold", 3]]) if (g(x, y) !== null) w.tree(x, y, g(x, y), { kind, tall });
    w.path(g, [[8, -4], [8, 1], [7, 2]], "path"); w.path(g, [[9, -4], [9, -2]], "path"); w.scatter(g, ["dryGrass", "dryGrass", "dryGrass", "flowerRed"], 0.34); w.hangings(g, 0.25);
  },
};

/* ── 4. Lighthouse ─────────────────────────────────────────────────────────────────────────────── */

/** A lamp's light broken up on moving water: bright dashes strung toward the viewer, from (u, v0) to (u, v1). Draw it after whatever floats there. */
function glitter(c, u, v0, v1, wide, wet, { seed = 1, power = 1.5, hue = "#ffc67a", every = 0.36 } = {}) {
  const rows = max(1, round((v1 - v0) / every));
  for (let i = 0; i <= rows; i++) {
    const t = i / rows, v = mix(v0, v1, t), spread = wide * (0.5 + 0.5 * sin(PI * clamp(t * 0.8 + 0.12))), parts = 1 + floor(hash(i, 1, seed, 23) * 2.6);
    for (let j = 0; j < parts; j++) {
      const at = u + (hash(i, j, seed, 24) - 0.5) * 2 * spread * (j ? 1.15 : 0.4), half = spread * (j ? 0.12 + 0.2 * hash(i, j, seed, 25) : 0.34 + 0.4 * hash(i, j, seed, 25)), rise = (hash(i, j, seed, 26) - 0.5) * every * 0.7;
      for (let q = -half; q <= half; q += 0.04) { const [x, y] = xy(at + q, v + rise + 0.05 * sin(q * 6 + i * 2)), X = floor(x * 16), Y = floor(y * 16); if (wet(x, y) && !c.peek(X, Y, 16)) c.dot(X, Y, 16, glowing("#7ea6b8", power * (1 - 0.5 * t) * (abs(q) > half * 0.62 ? 0.5 : 1) * (j ? 0.7 : 1), hue)); }
    }
  }
}
/** A small clinker boat lying along x or y, its middle at (x, y), floating at height z. */
function skiff(c, x, y, z, long, wide, hues, axis = "y") {
  const hull = (a, b, d) => { const s = (axis === "y" ? b - y : a - x) / (long / 2), o = abs(axis === "y" ? a - x : b - y), h = d - z; if (abs(s) > 1) return 0; const rail = 0.52 + 0.34 * s * s, girth = (wide / 2) * (s > 0 ? sqrt(max(0, 1 - s ** 3)) : sqrt(max(0, 1 - (abs(s) * 0.93) ** 5))) * (0.62 + 0.38 * clamp(h / rail) ** 0.7); if (h < 0 || h > rail || o > girth) return 0; if (o > girth - 0.12 || h < 0.1) return h > rail - 0.12 ? 2 : 1; return (abs(s - 0.1) < 0.09 || abs(s + 0.55) < 0.09) && h > 0.28 && h < 0.38 ? 3 : 0; };
  c.carve(axis === "y" ? [x - wide, y - long / 2, z] : [x - long / 2, y - wide, z], axis === "y" ? [x + wide, y + long / 2, z + 1] : [x + long / 2, y + wide, z + 1], hull, (X, Y, Z, what) => (what === 3 ? OAK[3] : what === 2 ? hues[1] : tint(hues[0], wrap(Z, 3) === 0 ? 0.72 : 0.95 + hash(X, Y, Z, 2) * 0.1)));
}

export const lighthouse = {
  title: "Lighthouse on a rocky headland",
  seed: 44,
  build(w) {
    const stacks = [[-12.5, 1, 1.9, 2.6], [-9.7, 3.3, 1.1, 0.9], [-14.4, -1.4, 1.1, 1.2], [11.9, 1.2, 1.7, 2], [9.4, 3.3, 0.95, 0.7], [14, -1.2, 1.1, 0.9]];
    const crag = (x, y) => {
      const [u, v] = uv(x, y), n1 = smoothNoise(x / 2.1, y / 2.1, 4) - 0.5, n2 = smoothNoise(x / 0.95 + 7, y / 0.95, 5) - 0.5, e = hypot((u - 0.3) / 10.3, (v + 3.7) / 7.4) + n1 * 0.17 + n2 * 0.06, t = (e - 0.6) / 0.4;
      let h = t <= 0 ? 4 : t < 1 ? 1 + 3.1 * (1 - t) ** 0.72 : 0, shore = (e - 1) * 7.5; if (t > 0 && t < 1) h = min(4, max(1.25, 1 + round((h - 1) / 0.62 + n2 * 1.2) * 0.62));
      for (const [su, sv, r, tall] of stacks) { const k = hypot(u - su, v - sv) / r + n1 * 0.4 + n2 * 0.25; shore = min(shore, (k - 1) * r); if (k < 1) h = max(h, 1.2 + tall * (1 - k * k) ** 0.6 + n2 * 0.5); }
      return { h, e, shore };
    };
    const g = land(w, { half: [16.6, 9.2], ragged: 1.1, depth: 6.2, rim: 2.6, up: (x, y) => { const k = crag(x + 0.5, y + 0.5); return k.e < 0.585 ? 3 : k.shore < 0 ? 0 : -3; }, cover: (x, y, z) => (z > 2 ? "turf" : z < 0 ? "sand" : "deep"), under: (x, y, z) => (z < -2 ? "sandstone" : "deep"), core: (x, y, z) => (z < -3 ? "rock" : "deep") });
    for (const { x, y, z } of g.cells()) if (z < 0) for (let k = z; k <= 0; k++) w.set(x, y, k, "water");
    const c = new Chisel(w, "lighthouse");

    /* Rock in ledges, with steps cut up it from the landing */
    const way = [[...xy(2.2, 4.1), 1.2], [...xy(-2.7, 3.3), 2.45], [...xy(-3.1, 2.5), 2.45], [...xy(0.5, 0.35), 4]];
    const stair = (x, y) => { let best = 9, z = 0; for (let i = 1; i < way.length; i++) { const [ax, ay, az] = way[i - 1], [bx, by, bz] = way[i], L2 = (bx - ax) ** 2 + (by - ay) ** 2, t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2), d = hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t); if (d < best) { best = d; const n = max(1, round((bz - az) / 0.26)); z = bz === az ? az : az + ((floor(t * n * 0.999) + 1) / n) * (bz - az); } } return [best, z]; };
    const rockSkin = (X, Y, Z, what, open) => {
      const n = smoothNoise3(X / 8, Y / 8, Z / 3.4, 6), k = hash(X, Y, Z, 6); if (what === 2 && open & TOP) return open & (EAST | SOUTH) ? "#c4beb4" : ["#928e88", "#a5a099", "#b5afa6"][clamp(floor(n * 2.2 + k), 0, 2)]; if (what === 2) return wrap(Z, 6) === 0 || wrap(X - Y + (floor(Z / 6) & 1) * 6, 12) === 0 ? "#3d414c" : ["#585d69", "#676c78", "#767b86"][clamp(floor(n * 2.2 + k), 0, 2)]; if (what === 3) return ["#4d525e", "#5c616d", "#6d727d"][clamp(floor(n * 2.2 + k), 0, 2)];
      if (Z > 41 && open & TOP && smoothNoise(X / 9, Y / 9, 8) > 0.36) return ["#46683a", "#567d44", "#6a9350", "#7fa75e"][floor(k * 3.99)]; let i = floor(n * 3.4 + k * 1.3); if (open & TOP) i++; if (Z < 21) return look(CRAG[clamp(i - 1, 0, 3)], { gloss: 0.5, rough: 0.2 }); return CRAG[clamp(i, 0, 4)];
    };
    c.cover(-14, -14, 14, 14, (x, y) => { const a = floor(x * 5.333) / 5.333 + 0.094, b = floor(y * 5.333) / 5.333 + 0.094, k = crag(a, b), [d, z] = stair(x, y); if (d < 0.62) return [z, z - 1, rockSkin, 2]; if (k.shore > 0 || k.e < 0.5) return null; let h = k.h; if (d < 0.86) return [max(min(h, z + 0.5), z + 0.12), max(h, z) - 0.5, rockSkin, 3]; return h > 1.02 ? [h, h - 1, rockSkin, 1] : null; });
    // surf: thick against the rock, broken lines farther out, spray where the headland meets the swell
    c.cover(-15, -15, 15, 15, (x, y, X, Y) => { if ((g(floor(x), floor(y)) ?? 0) >= 0) return null; const s = crag(x, y).shore, n = smoothNoise(x * 1.7, y * 1.7, 14), m = smoothNoise(x * 5, y * 5, 15), k = hash(X, Y, 1, 16), line = abs(s - 1.35 - (n - 0.5) * 1.1); if (s < 0.35 + n * 0.6 && m > 0.24) return [1.03 + (0.6 - s) * 0.18 * m, 0.1, FOAM[floor(k * 2.99)]]; if (line < 0.12 * m + 0.02 && n > 0.32) return [1.04, 0.06, FOAM[floor(k * 2)]]; if (s < 1.4 && k > 0.965) return [1.02, 0.06, FOAM[0]]; return null; });
    // long low ripples on the open water, lying across the picture
    const swell = ["#8fbccb", "#b9d8e1", "#d9ebf0"];
    for (let i = 0; i < 64; i++) { const u = (hash(i, 1, 0, 19) - 0.5) * 33, v = hash(i, 2, 0, 19) * 13 - 4.5, long = 0.4 + hash(i, 3, 0, 19) * 1.1, [mx, my] = xy(u, v); if (crag(mx, my).shore < 2.1) continue; for (let k = 0; k < long * 22; k++) { const t = k / (long * 22) - 0.5, [x, y] = xy(u + t * long, v + 0.16 * cos(t * PI) + 0.05 * sin(k * 0.3 + i)); if (g(floor(x), floor(y)) !== -2 || g.rim(floor(x), floor(y)) < 2) continue; c.dot(floor(x * 16), floor(y * 16), 16, swell[abs(t) > 0.36 ? 0 : hash(i, 4, 0, 19) < 0.35 ? 2 : 1]); } }
    for (let i = 0; i < 260; i++) { const [x, y] = xy((hash(i, 1, 0, 9) - 0.5) * 22, hash(i, 2, 0, 9) * 9 - 2), k = crag(x, y); if (abs(k.shore) > 0.35 || (g(floor(x), floor(y)) ?? 5) > 1 || stair(x, y)[0] < 1.3) continue; const tall = hash(i, 3, 0, 9) ** 2 * 1.3; for (let j = 0; j < 9; j++) c.ball(x + (hash(i, j, 4, 9) - 0.5) * 0.5, y + (hash(i, j, 5, 9) - 0.5) * 0.5, 1.05 + tall * hash(i, j, 6, 9), 0.6 + hash(i, j, 7, 9) * 0.9, FOAM[1 + (j & 1)]); }

    /* The tower */
    const TX = 0.6, TY = -4.6, Z0 = 4, ZG = 12, girth = (z) => mix(2.35, 1.62, clamp((z - Z0) / (ZG - Z0)) ** 0.85), band = (z) => floor((z - Z0 - 0.7) / ((ZG - Z0 - 0.7) / 5));
    const painted = (hue) => [tint(hue, 0.88), tint(hue, 0.95), hue, tint(hue, 1.05)], RED = painted("#b23a30"), WHITE = painted("#e4ddd0");
    c.carve([TX - 3, TY - 3, Z0], [TX + 3, TY + 3, ZG + 0.5], (x, y, z) => { const r = hypot(x - TX, y - TY), R = girth(z); if (z < Z0 + 0.7) return r < R + 0.22 - (z > Z0 + 0.55 ? 0.1 : 0) ? 3 : 0; if (z > ZG - 0.5) return r < R + (z - ZG + 0.5) * 0.75 ? 4 : 0; const edge = wrap((z - Z0 - 0.7) / ((ZG - Z0 - 0.7) / 5), 1); return r < R + (edge < 0.05 ? 0.07 : 0) ? (band(z) % 2 === 0 ? 1 : 2) : 0; }, (X, Y, Z, what) => { if (what === 4) return IRON; const a = atan2((Y + 0.5) / 16 - TY, (X + 0.5) / 16 - TX), S = floor(a * 32), n = smoothNoise3(X / 6, Y / 6, Z / 11, 3) * 0.6 + hash(X, Y, Z, 3) * 0.4; if (what === 3) return masonry(["#4b505c", "#5c626f", "#6e7583", "#828a98"], { course: 5, long: 9, seed: 4 })(0, 0, S, Z)[1]; const seam = wrap(Z, 6) === 0 || wrap(S + (floor(Z / 6) & 1) * 5, 10) === 0; return (what === 1 ? RED : WHITE)[clamp(floor(n * 4) - (seam ? 1 : 0), 0, 3)]; });
    const slot = (axis, at, z0) => { const R = girth(z0 + 0.5) + 0.02; c.relief(axis, (axis === "x" ? TX : TY) + R, at - 0.6, at + 0.6, z0 - 0.3, z0 + 1.6, (s, z, S, Z) => { const p = s - at, h = z - z0, half = 0.27, top = h < 0.75 ? half : half * sqrt(max(0, 1 - ((h - 0.75) / half) ** 2)); if (h > 0 && abs(p) < top) return abs(p) < 0.04 || abs(h - 0.5) < 0.04 ? [0, TIMBER[1]] : [-1, warmGlass(1.75, 3, S, Z)]; const rim = h < 0.75 ? abs(p) < half + 0.13 && h > -0.12 : hypot(p, h - 0.75) < half + 0.13; return rim ? [2, "#cfc7b8"] : null; }, { back: 6 }); };
    slot("y", TX + 0.2, 6.35); slot("x", TY + 0.1, 7.7); slot("y", TX + 0.1, 9.5); slot("x", TY + 0.1, 10.35);
    c.relief("x", TX + 2.52, TY - 1.1, TY + 1.1, Z0, Z0 + 2.6, (s, z, S, Z) => { const d = doorway(TY, Z0, 17, 29, { wood: "#2f4a63", frame: ["#a89f90", "#b8afa0", "#c9c0b1", "#d8d0c2"], thick: 3 })(s, z, S, Z); return d ? [d[0] + 1, d[1]] : null; }, { back: 9 }); c.box(TX + 2.4, TY - 0.75, Z0, TX + 3.05, TY + 0.75, Z0 + 0.16, "#8d8a86");
    // gallery, glass and lens, dome
    c.carve([TX - 2.6, TY - 2.6, ZG], [TX + 2.6, TY + 2.6, ZG + 1.3], (x, y, z) => { const r = hypot(x - TX, y - TY), a = wrap(((atan2(y - TY, x - TX) / (2 * PI)) * 16 + 0.5), 1) - 0.5; if (z < ZG + 0.3) return r < 2.4 && (z > ZG + 0.12 || r < 2.25) ? 1 : 0; const rail = abs(r - 2.24); return (abs(a) * 2 * PI * 2.24 / 16 < 0.055 && rail < 0.06) || (rail < 0.045 && (abs(z - ZG - 0.72) < 0.035 || z > ZG + 1.14 && z < ZG + 1.25)) ? 2 : 0; }, (X, Y, Z, what, open) => (what === 2 ? IRON_EDGE : open & TOP ? "#4a4f5c" : "#2b2e37"));
    const oct = (x, y) => max(abs(x), abs(y), (abs(x) + abs(y)) * HALF_ROOT), ZL = ZG + 0.75, ZT = ZL + 1.75, zc = (ZL + ZT) / 2, clearGlass = look("#ffe6b8", { clear: 0.93 });
    c.carve([TX - 1.5, TY - 1.5, ZG + 0.3], [TX + 1.5, TY + 1.5, ZT + 0.01], (x, y, z) => { const X = x - TX, Y = y - TY, o = oct(X, Y), r = hypot(X, Y); if (o > 1.38) return 0; if (z < ZL) return o < 1.32 || z > ZL - 0.12 ? 1 : 0; const a = wrap(atan2(Y, X) / (PI / 4) + 0.5, 1); if (o > 1.2) return min(a, 1 - a) < 0.06 || z > ZT - 0.1 || abs(z - zc) < 0.035 ? 2 : o > 1.27 && o < 1.34 ? 3 : 0; const h = (z - zc) / 0.8, lens = 0.72 * sqrt(max(0, 1 - h * h)) + (wrap(z * 16, 4) < 2 ? 0.07 : 0); return abs(h) < 1 && r < lens ? (abs(h) < 0.45 ? 5 : 4) : z < ZL + 0.1 && r < 0.4 ? 2 : 0; }, (X, Y, Z, what) => [0, RED[1 + ((X + Y + Z) & 1)], IRON, clearGlass, glowing("#a07a48", wrap(Z, 4) < 2 ? 6 : 3.4, "#ffc673", { lamp: true }), glowing("#b89058", wrap(Z, 4) < 2 ? 10 : 7, "#ffe0a6", { lamp: true })][what]);
    c.carve([TX - 1.9, TY - 1.9, ZT], [TX + 1.9, TY + 1.9, ZT + 2.6], (x, y, z) => { const X = x - TX, Y = y - TY, o = oct(X, Y), r = hypot(X, Y), h = z - ZT; if (h < 0.16) return o < 1.68 ? 2 : 0; const R = 1.5 * sqrt(max(0, 1 - ((h - 0.16) / 1.32) ** 2)); if (h < 1.48 && r < R) return 1; if (h >= 1.4 && h < 1.75 && r < 0.2) return 2; if (hypot(r, h - 1.88) < 0.2) return 3; return h > 1.9 && h < 2.5 && r < 0.045 ? 2 : 0; }, (X, Y, Z, what, open) => { if (what === 3) return GILT; if (what === 2) return IRON; const a = wrap(floor((atan2((Y + 0.5) / 16 - TY, (X + 0.5) / 16 - TX) / (2 * PI)) * 48), 3); return tint("#a8362d", a === 0 ? 0.68 : 0.94 + hash(X, Y, Z, 4) * 0.12); });
    for (const [a, b] of [[1, 0], [0, 1], [HALF_ROOT, HALF_ROOT], [-1, 0], [0, -1]]) w.light(TX + a * 1.02, TY + b * 1.02, zc, { power: 13, colour: "#ffc173", radius: 0.12 });
    w.light(TX + 4.6, TY + 1.6, ZG + 1.4, { power: 15, colour: "#ffbf6e", radius: 0.6 }); w.light(TX + 0.6, TY + 4.9, ZG + 1.4, { power: 15, colour: "#ffbf6e", radius: 0.6 });

    /* The keeper's cottage */
    const [hx0, hx1, hy0, hy1] = [-7.2, -2.9, -3.1, 0.5], HE = 6.15, HR = 8.7, lime = plaster(["#c9c2b4", "#d6cfc1", "#e1dbce", "#ebe6da"], 5), under = tiledRoof(c, { axis: "x", a0: hx0 - 0.4, a1: hx1 + 0.45, b0: hy0 - 0.5, b1: hy1 + 0.5, eave: HE, ridge: HR, curl: 1.08, sag: 0.1, colours: TILE.slate, seed: 6, moss: 0.18, trim: ["#8f887b", "#c9c2b4", "#dad4c7", "#e6e1d5"] }), ym = (hy0 + hy1) / 2;
    w.box(ceil(hx0), ceil(hy0), 4, floor(hx1) - 2, floor(hy1) - 1, 5, "clayWhite"); const plinth = (part) => (s, z, S, Z) => (z < 4.35 ? masonry(["#4b505c", "#5c626f", "#6e7583", "#828a98"], { course: 5, long: 9, d: 1 })(s, z, S, Z) : part(s, z, S, Z));
    c.relief("y", hy1, hx0, hx1, 4, HE + 0.4, (s, z, S, Z) => (z < under(s, hy1) + 0.2 ? drawn(plinth(lime), casement(-6.1, 4.75, 16, 19, { shutter: "#b23a30", box: ["#e2574a", "#ffffff", "#ffd45a"], seed: 3 }), casement(-4.1, 4.75, 16, 19, { shutter: "#b23a30", box: ["#e2574a", "#ffffff", "#ffd45a"], seed: 4 }))(s, z, S, Z) : null));
    c.relief("x", hx1, hy0, hy1, 4, HR, (s, z, S, Z) => (z < under(hx1, s) + 0.1 ? drawn(plinth(lime), doorway(ym + 0.75, 4, 15, 29, { wood: "#b23a30", light: true, frame: ["#a89f90", "#b8afa0", "#c9c0b1", "#d8d0c2"] }), casement(ym - 0.95, 4.8, 15, 18, { shutter: null, seed: 5 }), casement(ym, 6.75, 12, 14, { arch: 1, seed: 6 }))(s, z, S, Z) : null)); chimney(c, -6.2, -2.2, 6.6, 9.1, 0.4); c.box(hx1, ym + 0.2, 4, hx1 + 0.55, ym + 1.3, 4.14, "#8d8a86");
    w.light(-1.9, ym + 0.2, 5.6, { power: 5 }); w.light(-5.1, 1.9, 5.5, { power: 4.5 });
    // white palings along the cliff edge, and lamps up the steps
    const lampAt = (x, y, z) => { c.rod([x, y, z], [x, y, z + 1.05], 1, IRON); c.box(x - 0.13, y - 0.13, z + 1.05, x + 0.13, y + 0.13, z + 1.32, glowing("#a07a48", 6, "#ffc673", { lamp: true })); c.box(x - 0.17, y - 0.17, z + 1.32, x + 0.17, y + 0.17, z + 1.4, IRON_EDGE); w.light(x, y, z + 1.6, { power: 4.5, colour: "#ffb557", radius: 0.12 }); };
    lampAt(...xy(3.1, 4.0), 1.2); lampAt(...xy(-3.75, 3.2), 2.45); lampAt(...xy(1.55, 0.75), 3.95);
    for (const [[u0, v0], [u1, v1]] of [[[1.9, 0.9], [5.6, -0.4]], [[-6, -1], [-1.0, 0.55]]]) { const n = 12; for (let i = 0; i <= n; i++) { const [x, y] = xy(mix(u0, u1, i / n), mix(v0, v1, i / n)); c.box(x - 0.05, y - 0.05, 3.7, x + 0.05, y + 0.05, 4.62 + (i % 2) * 0.05, "#dcd6c9"); } const a = xy(u0, v0), b = xy(u1, v1); for (const z of [4.2, 4.46]) c.rod([...a, z], [...b, z], 0.8, "#cfc8ba"); }

    /* Landing, boat, buoy */
    { const x0 = 3.7, x1 = 5.1, y0 = 1.3, y1 = 6.8; c.box(x0, y0, 1.2, x1, y1, 1.32, boards(OAK, "x", { wide: 5 })); for (const x of [x0 + 0.1, x1 - 0.1]) for (let y = 2.4; y < y1; y += 1.45) { c.rod([x, y, 1], [x, y, 1.75], 1.9, boards(PINE, "z")); c.box(x - 0.13, y - 0.13, 1.72, x + 0.13, y + 0.13, 1.8, "#dcd6c9"); } lampAt(x1 - 0.12, y1 - 0.25, 1.3); skiff(c, x0 - 0.95, 5.2, 1, 3, 1.35, ["#b23a30", "#e4ddd0"]); c.rope([x0 - 0.6, 6.4, 1.6], [x0 + 0.1, 6.7, 1.7], 0.12, ropeSkin); for (const [x, y, r] of [[4.4, 2.6, 3.4], [4.75, 3.1, 3]]) c.ball(x, y, 1.5, r, "#8a6f49", { flat: 0.8 }); }
    { const [x, y] = xy(-7.4, 5.7), my = y - 0.2, tan = cloth("#c98a4a"), rust = cloth("#a8542f"); skiff(c, x, y, 1, 3.6, 1.6, ["#2f6f72", "#e4ddd0"]); c.rod([x, my, 1.1], [x, my, 5.1], 1.3, boards(PINE, "z")); c.rod([x, my - 1.75, 1.95], [x, my + 0.1, 1.85], 1, OAK[2]); for (let Z = 32; Z < 78; Z++) { const h = (Z / 16 - 2) / 2.9, wide = 1.7 * (1 - h) ** 0.8; for (let q = 0; q < wide * 16; q++) { const f = q / 16 / 1.7, belly = 0.34 * sin(PI * clamp(f * 0.9 + 0.08)) * sin(PI * clamp(h * 0.8 + 0.15)); for (let k = 0; k < 2; k++) c.put(round((x + belly) * 16) - k, round(my * 16) - 2 - q, Z, c.mat(wrap(Z, 11) < 2 ? rust : tan, 1)); } } for (let Z = 30; Z < 74; Z++) { const h = (Z / 16 - 1.85) / 2.8, wide = 1.35 * (1 - h); for (let q = 0; q < wide * 16; q++) c.put(round((x + 0.16 * sin(PI * h)) * 16), round(my * 16) + 2 + q, Z, c.mat(tan, 1)); } c.rope([x, my, 5], [x, y + 1.7, 1.8], 0, ropeSkin); c.ball(x, my, 5.15, 1.8, GILT); paperLamp(c, w, x, y - 1.55, 2.35, ["#ffcf7a", "#ffb557"], { power: 4, r: 2 }); c.rod([x, y - 1.55, 1.7], [x, y - 1.55, 2.2], 0.7, IRON); }
    { const [x, y] = xy(7.8, 5.6); c.carve([x - 0.6, y - 0.6, 1], [x + 0.6, y + 0.6, 2.7], (a, b, d) => { const r = hypot(a - x, b - y), h = d - 1; return h < 0.45 ? (r < 0.5 ? 1 : 0) : h < 1.35 ? (r < 0.34 * (1 - (h - 0.45) / 1.6) ? (h < 0.9 ? 2 : 1) : 0) : r < 0.12 ? 3 : 0; }, (X, Y, Z, what) => (what === 3 ? glowing("#8a4a3a", 5, "#ff6a48", { lamp: true }) : what === 2 ? "#e4ddd0" : "#b23a30")); w.light(x, y, 2.95, { power: 3, colour: "#ff7a55", radius: 0.12 }); }
    const gull = (x, y, z, turn = 1) => { const put = (a, b, d, p) => c.dot(floor(x * 16) + (turn ? a : b), floor(y * 16) + (turn ? b : a), floor(z * 16) + d, p); for (const a of [-1, 1]) { put(0, a * 0.6, 0, "#d9812a"); put(0, a * 0.6, 1, "#d9812a"); } for (let a = -4; a <= 2; a++) for (let b = -1; b <= 1; b++) for (let d = 2; d <= 4; d++) if (hypot((a + 1) / 3.6, b / 1.5, (d - 3) / 1.6) <= 1) put(a, b, d, d === 4 && a < 1 ? "#8f9aa8" : "#eef2f5"); for (const [a, d] of [[2, 5], [3, 5], [2, 6], [3, 6]]) for (const b of [0, -1]) put(a, b, d, "#f4f7f9"); put(4, 0, 5, "#e0a02f"); put(5, 0, 5, "#e0a02f"); put(3, 0, 6, "#22252c"); put(-5, 0, 3, "#3a3f49"); };
    gull(5, 3.9, 1.8, 1); gull(-4.6, ym, HR + 0.1, 1); gull(...xy(-9.7, 3.3), 2.05, 0); gull(3.8, 5.35, 1.8, 0); gull(...xy(11.9, 1.2), 3.25, 1);
    const sea = (x, y) => g(floor(x), floor(y)) === -2 && g.rim(floor(x), floor(y)) >= 1 && crag(x, y).shore > 0.55; glitter(c, 3.55, 4.6, 9.1, 0.95, sea, { seed: 2, power: 2.1 }); glitter(c, -6.3, 5.2, 7.7, 0.45, sea, { seed: 3, power: 1.5 }); glitter(c, -1.1, 8.3, 9.2, 0.35, sea, { seed: 4, power: 1.5 }); glitter(c, 7.8, 6.1, 7.9, 0.36, sea, { seed: 5, power: 1.3, hue: "#ff7a55" }); glitter(c, -3.75, 6.6, 8.5, 0.3, sea, { seed: 9, power: 1.1 });
    c.rod([TX + 2.3, TY + 0.95, 6.35], [TX + 2.85, TY + 0.95, 6.35], 0.8, IRON); c.box(TX + 2.72, TY + 0.83, 5.95, TX + 2.98, TY + 1.07, 6.28, glowing("#a07a48", 6, "#ffc673", { lamp: true })); w.light(TX + 3.25, TY + 0.9, 6.0, { power: 4, colour: "#ffb557", radius: 0.14 });
    c.done();
    for (const [x, y, n] of [[-2, -1, "barrel"], [-8, 1, "crate"], [-3, -4, "barrel"]]) if (g(x, y) === 4 && !w.has(x, y, 4)) w.set(x, y, 4, n);
    w.scatter(g, ["grass", "grass", "grass", "flowerWhite", "flowerYellow"], 0.42);
  },
};

/* ── 5. Balloon ────────────────────────────────────────────────────────────────────────────────── */

const GORES = [{ c: "#e0922c", g: "#ff9d38", k: 1 }, { c: "#7b2f1d", g: "#ff5522", k: 0.5 }, { c: "#eadab6", g: "#ffcf8a", k: 0.95 }];
const silk = (kind, heat, n) => { const q = GORES[kind], c = n & 1 ? q.c : tint(q.c, 0.94); return heat > 0.02 ? glowing(c, heat * q.k, q.g) : c; };
/** A flag of three corners on a pole, flying to the right of the picture. */
const pennant = (c, x, y, z, long, tall, hue, wave = 0) => { const dye = cloth(hue), [ux, uy] = xy(1, 0); for (let k = 0; k < long * 16; k += 0.7) { const f = k / (long * 16), h = tall * 16 * (1 - f); for (let j = 0; j < h; j++) c.dot(floor((x + ux * (k / 16)) * 16), floor((y + uy * (k / 16)) * 16), floor((z - f * tall * 0.5 + sin(f * 6 + wave) * 0.08) * 16 - j), dye); } };

export const balloon = {
  title: "Hot-air balloon over a green hill",
  seed: 55,
  build(w) {
    const BX = 0.5, BY = 0.5, hut = (x, y) => max(abs(x + 4.4), abs(y - 6.2)) < 2.4;
    const g = land(w, { half: [15.4, 8.7], mid: [0, -0.9], ragged: 1.3, depth: 6.2, up: (x, y, d, u, v) => { if (hut(x, y)) return 0; const hill = 3.3 * exp(-((u + 0.6) ** 2 / 44 + (v + 4.4) ** 2 / 16)), knoll = 1.7 * exp(-((u - 9.6) ** 2 / 12 + (v + 1.2) ** 2 / 12)); return round((hill + knoll + (smoothNoise(x / 3, y / 3, 8) - 0.5) * 0.5) * min(1, d / 2)); } });
    const c = new Chisel(w, "balloon");

    /* The envelope */
    const Z0 = 7.9, Z1 = 18.1, R = 5.5, N = 18, K = 0.55, girth = (t) => (t < K ? R * mix(0.25, 1, sin((PI / 2) * (t / K)) ** 0.96) : R * sqrt(max(0, 1 - ((t - K) / (1 - K)) ** 2)));
    c.carve([BX - 5.7, BY - 5.7, Z0], [BX + 5.7, BY + 5.7, Z1], (x, y, z) => { const t = (z - Z0) / (Z1 - Z0), d = hypot(x - BX, y - BY), r = girth(t); if (d > r || (d < r - 0.75 && t < 0.93)) return 0; const f = wrap((atan2(y - BY, x - BX) / (2 * PI)) * N, 1); return d < r * (1 - 0.04 * (1 - sin(PI * f) ** 0.8)) ? 1 : 0; }, (X, Y, Z) => {
      const x = (X + 0.5) / 16 - BX, y = (Y + 0.5) / 16 - BY, t = ((Z + 0.5) / 16 - Z0) / (Z1 - Z0), a = (atan2(y, x) / (2 * PI)) * N, i = wrap(floor(a), N), f = wrap(a, 1), n = X + Y + Z, edge = min(f, 1 - f) * girth(t) * 5.6;
      const heat = clamp(1.62 * exp(-t * 1.95) - 0.08 + (smoothNoise3(X / 14, Y / 14, Z / 14, 3) - 0.5) * 0.14, 0.06, 1.55); if (t < 0.035) return silk(1, heat * 0.7, n); if (t > 0.955) return silk(1, 0.08, n); if (edge < 0.7) return silk(2, heat * 0.8, n);
      const swag = 0.466 - 0.052 * sqrt(max(0, 1 - (f * 2 - 1) ** 2)); if (t > swag && t < 0.47) return silk(t < swag + 0.012 ? 1 : 2, heat, n); const band = abs(t - 0.53) / 0.062; if (band < 1) return band > 0.86 ? silk(1, heat, n) : abs(f - 0.5) * 2 + band < 0.82 ? silk(i % 2 ? 0 : 1, heat, n) : silk(2, heat, n); return silk(i % 2, (Z % 21 === 0 ? 0.72 : 1) * heat, n);
    });
    // burner, frame, basket, ropes
    const BZ = 4, rimTop = BZ + 1.35, FR = 6.85, weave = (X, Y, Z, q, open) => { const S = open & (EAST | WEST) ? Y : X; return ((S >> 2) + (Z >> 1)) & 1 ? ["#8a6236", "#99703f"][hash(X, Y, Z, 1) < 0.5 ? 0 : 1] : ["#5f4226", "#6c4c2c"][hash(X, Y, Z, 2) < 0.5 ? 0 : 1]; };
    const H = 1.05; c.carve([BX - H, BY - H, BZ], [BX + H, BY + H, rimTop], (x, y, z) => { const a = max(abs(x - BX), abs(y - BY)); return a > H - 0.16 || z < BZ + 0.15 ? 1 : 0; }, weave); c.carve([BX - H - 0.1, BY - H - 0.1, rimTop - 0.16], [BX + H + 0.1, BY + H + 0.1, rimTop + 0.08], (x, y) => { const a = max(abs(x - BX), abs(y - BY)); return a < H + 0.08 && a > H - 0.2 ? 1 : 0; }, (X, Y, Z) => (wrap(X + Y, 9) === 0 ? "#d8a43c" : "#6a2a1c")); for (const z of [BZ + 0.42, BZ + 0.85]) c.carve([BX - H - 0.06, BY - H - 0.06, z], [BX + H + 0.06, BY + H + 0.06, z + 0.09], (x, y) => { const a = max(abs(x - BX), abs(y - BY)); return a > H - 0.02 && a < H + 0.05 ? 1 : 0; }, "#4a2a18");
    for (const e of [-1, 1]) for (const f of [-1, 1]) { c.rod([BX + e * (H - 0.08), BY + f * (H - 0.08), rimTop], [BX + e * 0.62, BY + f * 0.62, FR], 0.9, IRON_EDGE); for (const k of [0.35, 0.95]) { const at = (q) => [BX + (q ? e * k * 1.12 : e * 1.12), BY + (q ? f * 1.12 : f * k * 1.12)], [px, py] = at(k > 0.5), [r0, r1] = [0.62 * (k > 0.5 ? k : 1), 0.62]; void r0; void r1; c.rope([BX + e * 0.62 * (k > 0.5 ? 1 : 0.4), BY + f * 0.62, FR], [px, py, Z0 + 0.12], 0, ropeSkin); } }
    c.carve([BX - 0.7, BY - 0.7, FR - 0.08], [BX + 0.7, BY + 0.7, FR + 0.08], (x, y) => { const a = max(abs(x - BX), abs(y - BY)); return a < 0.68 && a > 0.52 ? 1 : 0; }, IRON); for (const e of [-0.26, 0.26]) { c.rod([BX + e, BY + e * 0.4, FR - 0.22], [BX + e, BY + e * 0.4, FR + 0.16], 2.6, look("#a3abb8", { metal: true, rough: 0.3 })); flames(c, BX + e, BY + e * 0.4, FR + 0.17, 3.6, 21, e > 0 ? 2 : 3); }
    w.light(BX + 0.95, BY + 0.95, FR + 0.4, { power: 22, colour: "#ffa648", radius: 0.3 }); w.light(BX + 0.2, BY + 0.2, FR + 2.4, { power: 8, colour: "#ffa648", radius: 0.3 }); w.light(BX + 2.5, BY - 0.6, 6.7, { power: 9, colour: "#ffa648", radius: 0.4 }); w.light(BX - 0.6, BY + 2.5, 6.7, { power: 9, colour: "#ffa648", radius: 0.4 });
    const bag = (x, y, z, r = 2.7) => { c.ball(x, y, z, r, (X, Y, Z) => ["#9c8456", "#ae9564", "#bfa674"][floor(hash(X >> 1, Y >> 1, Z >> 1, 6) * 3)], { flat: 1.18 }); c.box(x - 0.05, y - 0.05, z + (r * 1.1) / 16, x + 0.05, y + 0.05, z + (r * 1.1) / 16 + 0.14, "#6d5638"); };
    for (const q of [-0.62, 0, 0.62]) { bag(BX + H + 0.2, BY + q, BZ + 0.5 - abs(q) * 0.08); bag(BX + q, BY + H + 0.2, BZ + 0.5 - abs(q) * 0.08); }

    /* The dock, on stilts down the slope */
    const D0 = -2.6, D1 = 3.6, DZ = 3.25, deck = boards(OAK, "x", { wide: 6, seed: 5 });
    c.box(D0, D0, DZ - 0.17, D1, D1, DZ, deck); for (const q of [D0 + 0.12, D1 - 0.12]) { c.box(D0, q - 0.12, DZ - 0.5, D1, q + 0.12, DZ - 0.17, boards(PINE, "x")); c.box(q - 0.12, D0, DZ - 0.5, q + 0.12, D1, DZ - 0.17, boards(PINE, "y")); }
    const stilts = [D0 + 0.2, 0.5, D1 - 0.2]; for (const x of stilts) for (const y of stilts) c.box(x - 0.16, y - 0.16, 1, x + 0.16, y + 0.16, DZ - 0.17, boards(PINE, "z", { wide: 5 })); for (const [a, b2] of [[0, 1], [1, 2]]) { const p0 = stilts[a], p1 = stilts[b2]; c.rod([p0, D1 - 0.2, 1.2], [p1, D1 - 0.2, 2.8], 1.3, PINE[2]); c.rod([p1, D1 - 0.2, 1.2], [p0, D1 - 0.2, 2.8], 1.3, PINE[3]); c.rod([D1 - 0.2, p0, 1.2], [D1 - 0.2, p1, 2.8], 1.3, PINE[2]); c.rod([D1 - 0.2, p1, 1.2], [D1 - 0.2, p0, 2.8], 1.3, PINE[3]); }
    const railing = (ax, ay, bx, by) => { const n = max(1, round(hypot(bx - ax, by - ay) / 1.1)); for (let i = 0; i <= n; i++) { const x = mix(ax, bx, i / n), y = mix(ay, by, i / n); c.box(x - 0.09, y - 0.09, DZ, x + 0.09, y + 0.09, DZ + 0.95, OAK[2]); c.box(x - 0.12, y - 0.12, DZ + 0.95, x + 0.12, y + 0.12, DZ + 1.02, OAK[4]); } for (const z of [0.45, 0.82]) c.rod([ax, ay, DZ + z], [bx, by, DZ + z], 0.9, OAK[3]); };
    railing(D1 - 0.15, D0 + 0.15, D1 - 0.15, D1 - 0.15); railing(D1 - 0.15, D1 - 0.15, 1.1, D1 - 0.15); railing(-1.1, D1 - 0.15, D0 + 0.15, D1 - 0.15);
    for (let i = 0; i < 9; i++) { const y = D1 + i * 0.32, z = DZ - 0.25 * (i + 1); c.box(-0.95, y, z - 0.1, 0.95, y + 0.36, z, deck); c.box(-0.9, y + 0.02, z - 0.3, 0.9, y + 0.1, z - 0.08, PINE[2]); } for (const x of [-1, 1]) { c.rod([x, D1, DZ - 0.25], [x, D1 + 2.9, 1.05], 1.5, PINE[2]); c.rod([x, D1 - 0.1, DZ + 0.85], [x, D1 + 2.75, 1.95], 0.9, OAK[3]); c.box(x - 0.09, D1 + 2.65, 1, x + 0.09, D1 + 2.83, 2.05, OAK[2]); }
    // mooring posts, tethers, lamps, spare bags and crates
    const hang = (x, y, z, power = 5) => { c.rod([x, y, z], [x, y, z + 0.2], 0.5, IRON); c.box(x - 0.16, y - 0.16, z - 0.38, x + 0.16, y + 0.16, z, glowing("#a07a48", 5.5, "#ffc673", { lamp: true })); c.box(x - 0.2, y - 0.2, z - 0.02, x + 0.2, y + 0.2, z + 0.06, IRON_EDGE); c.box(x - 0.2, y - 0.2, z - 0.44, x + 0.2, y + 0.2, z - 0.38, IRON_EDGE); w.light(x, y, z - 0.75, { power, colour: "#ffb557", radius: 0.15 }); };
    for (const [e, f] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { const px = e > 0 ? D1 - 0.35 : D0 + 0.35, py = f > 0 ? D1 - 0.35 : D0 + 0.35; c.box(px - 0.17, py - 0.17, DZ, px + 0.17, py + 0.17, DZ + (e + f < 0 ? 1 : 1.35), boards(PINE, "z", { wide: 5 })); c.rope([px, py, DZ + 0.75], [BX + e * (H + 0.02), BY + f * (H + 0.02), BZ + 0.2], 0.16, ropeSkin); for (const z of [0.68, 0.76, 0.84]) c.box(px - 0.2, py - 0.2, DZ + z, px + 0.2, py + 0.2, DZ + z + 0.05, ROPE[0]); if (e + f >= 0) { c.box(px - 0.13, py - 0.13, DZ + 1.35, px + 0.13, py + 0.13, DZ + 1.7, glowing("#a07a48", 5.5, "#ffc673", { lamp: true })); c.box(px - 0.18, py - 0.18, DZ + 1.7, px + 0.18, py + 0.18, DZ + 1.78, IRON_EDGE); w.light(px, py, DZ + 2.0, { power: 4.5, colour: "#ffb557", radius: 0.12 }); } }
    for (const [x, y, z] of [[-1.9, 2.7, 0.18], [-1.55, 2.85, 0.18], [-1.75, 2.45, 0.18], [-1.7, 2.7, 0.5], [2.9, -1.6, 0.18], [2.95, -1.2, 0.18], [2.9, -1.4, 0.5]]) bag(x, y, DZ + z, 3);

    /* The ticket kiosk */
    const kx = -4.4, ky = 6.2, kh = 1.35, cream = cloth("#eadab6"), amber = cloth("#d98a2b"), panel = (s, z, S, Z) => { const o = abs(s) - kh; if (z < 2.05) return [wrap(S, 5) === 0 ? -1 : z > 1.9 ? 3 : 0, wrap(S, 5) === 0 ? "#4a2418" : z > 1.9 ? OAK[4] : ["#8a3a24", "#97452c", "#a4502f"][floor(hash(S >> 1, Z >> 2, 1, 3) * 3)]]; if (o > -0.22 || z > 3.35) return [2, "#eadab6"]; return null; };
    c.relief("x", kx + kh, ky - kh, ky + kh, 1, 3.6, (s, z, S, Z) => panel(s - ky, z, S, Z)); c.relief("y", ky + kh, kx - kh, kx + kh, 1, 3.6, (s, z, S, Z) => panel(s - kx, z, S, Z)); c.box(kx - kh, ky - kh, 1, kx - kh + 0.12, ky + kh, 3.6, boards(OAK, "y")); c.box(kx - kh, ky - kh, 1, kx + kh, ky - kh + 0.12, 3.6, boards(OAK, "x")); c.box(kx - kh, ky - kh, 1, kx + kh, ky + kh, 1.1, OAK[1]);
    for (let i = 0; i < 9; i++) c.box(kx - kh + 0.12, ky - kh + 0.2 + i * 0.28, 2.3 + (i % 3) * 0.32, kx - kh + 0.17, ky - kh + 0.4 + i * 0.28, 2.55 + (i % 3) * 0.32, ["#e2574a", "#ffd45a", "#6d9bf0"][i % 3]);
    c.carve([kx - 2.1, ky - 2.1, 3.2], [kx + 2.1, ky + 2.1, 5.9], (x, y, z) => { const X = abs(x - kx), Y = abs(y - ky), o = max(X, Y), e = 1.95, h = 3.62 + 2.05 * (1 - o / e) ** 1.35; if (o > e) return 0; if (z < h && z > h - 0.2 - (1 - o / e) * 0.25) return 1; const along = X > Y ? y - ky : x - kx, f = wrap((along + e) / (2 * e) * 7, 1) * 2 - 1; return o > e - 0.12 && z <= 3.66 && z > 3.52 - 0.24 * sqrt(max(0, 1 - f * f)) ? 1 : 0; }, (X, Y, Z) => { const x = (X + 0.5) / 16 - kx, y = (Y + 0.5) / 16 - ky, along = abs(x) > abs(y) ? y : x, o = max(abs(x), abs(y)), k = floor(((along / max(0.2, o)) + 1) * 3.5); return (k % 2 ? cream : amber)(X, Y, Z); }); c.rod([kx, ky, 5.4], [kx, ky, 6.7], 1, OAK[2]); c.ball(kx, ky, 6.75, 2, GILT); pennant(c, kx, ky, 6.62, 1.3, 0.62, "#a8322f", 1);
    w.light(kx + 0.2, ky + 0.2, 3.05, { power: 7, colour: "#ffc06a", radius: 0.2 }); hang(kx + kh + 0.32, ky + kh + 0.32, 3.42, 5);
    // a round sign with a little balloon on it
    { const x = -1.95, y = 7.9; c.box(x - 0.07, y - 0.07, 1, x + 0.07, y + 0.07, 2.2, OAK[1]); roundShield(c, x, y, 2.62, 0.55, [HALF_ROOT, HALF_ROOT], (p, q) => { const k = hypot(p, q); if (k > 0.86) return OAK[1]; const r = hypot(p, (q - 0.18) * 0.92); return r < 0.44 ? (abs(p) < 0.13 || abs(p) > 0.34 ? "#d98a2b" : "#7b2f1d") : abs(p) < 0.1 && q < -0.38 && q > -0.58 ? "#5f4226" : abs(abs(p) - (0.1 + (q + 0.38) * 0.7)) < 0.05 && q < -0.18 && q > -0.4 ? "#8a6f49" : "#eadab6"; }, { dome: 0, deep: 0.1 }); }

    /* Lavender in rows over the right-hand slope */
    { const hues = [["#6d55b8", "#8670d0", "#a08ce4", "#b9a8f0"], ["#6a50b0", "#7f66ca", "#9a83de", "#b39fec"], ["#b04f86", "#cc6a9e", "#e08cb6", "#f0b0cc"]], stem = ["#2f5a30", "#3d6f3a", "#4e8446"], bend = (x, y) => x + 0.3 * sin(y * 0.55 + 1);
      c.cover(5.3, -11, 14, 0.4, (x, y, X, Y) => { const cx = floor(x), cy = floor(y), z = g(cx, cy); if (z === null || g.rim(cx, cy) < 1.3) return null; const f = bend(x, y) / 1.5, k = floor(f), q = (f - k) / 0.68; if (q > 1) return null; const h = 0.12 + 0.44 * sin(q * PI) ** 0.7 + (smoothNoise(X / 2.1, Y / 2.1, 23) - 0.5) * 0.34; return h < 0.14 ? null : [z + h, h, (A, B, Z, what) => { const up = Z - what * 16, t = hash(A, B, Z >> 1, 23); return up < 3 || t < 0.2 ? stem[floor(hash(A, B, Z, 24) * 3)] : hues[wrap(floor(bend((A + 0.5) / 16, (B + 0.5) / 16) / 1.5), 4) === 2 ? 2 : wrap(A >> 5, 2)][clamp(floor(up / 3.2 + t * 1.6 - 0.8), 0, 3)]; }, z]; }); }

    /* Poles, bunting, windsock, picnic */
    const poles = [[-7, 10.2, 4.7], [5.4, 4.6, 4.6], [9.4, -1.4, 5.6]], hues = ["#d98a2b", "#eadab6", "#a8322f", "#2f7a5a"]; for (const [x, y, z] of poles) { const f = g(x, y) ?? 1; c.rod([x, y, f], [x, y, z], 1.5, (X, Y, Z) => (wrap(Z + X - Y, 9) < 4 ? "#b8452c" : "#e6dcc3")); c.ball(x, y, z + 0.08, 2.3, GILT); pennant(c, x, y, z - 0.05, 1.7, 0.85, hues[(x * 7) & 1 ? 2 : 0], x); }
    bunting(c, [kx - 1.9, ky + 1.9, 3.7], [-7, 10.2, 4.4], 0.25, hues, { size: 8, every: 0.7 }); bunting(c, [kx + 1.9, ky + 1.9, 3.7], [5.4, 4.6, 4.3], 0.6, hues, { seed: 1, size: 8, every: 0.7 }); bunting(c, [5.4, 4.6, 4.3], [9.4, -1.4, 5.3], 0.6, hues, { seed: 2, size: 8, every: 0.7 });
    { const x = 10.6, y = -5.2, f = g(x, y) ?? 1, z = f + 4.4, [ux, uy] = xy(1, 0); c.rod([x, y, f], [x, y, z], 1.2, "#d9d0bd"); for (let k = 0; k < 30; k++) { const r = 0.34 - k * 0.0065, px = x + ux * (0.12 + k / 16), py = y + uy * (0.12 + k / 16), pz = z - 0.32 - (k / 30) ** 1.8 * 0.5; for (let a = 0; a < 40; a++) c.dot(floor((px + uy * cos(a * 0.157) * r) * 16), floor((py - ux * cos(a * 0.157) * r) * 16), floor((pz + sin(a * 0.157) * r) * 16), (floor(k / 6) & 1 ? cream : cloth("#d6602a"))(k, a, 0)); } }
    { const x = 7.3, y = 1.5, z = g(7, 1) ?? 1; c.cover(x - 1.1, y - 0.9, x + 1.1, y + 0.9, (a, b2, X, Y) => [z + 0.07, 0.07, ((X >> 2) + (Y >> 2)) & 1 ? "#d98a2b" : "#eadab6"]); c.box(x - 0.6, y - 0.5, z + 0.06, x, y - 0.05, z + 0.42, weave); c.rod([x - 0.6, y - 0.28, z + 0.42], [x, y - 0.28, z + 0.42], 0.8, "#5f4226"); c.rod([x + 0.45, y + 0.2, z + 0.06], [x + 0.45, y + 0.2, z + 0.5], 1.2, "#2f6b4a"); c.ball(x + 0.15, y + 0.4, z + 0.17, 1.7, "#c23a30"); c.ball(x + 0.36, y + 0.52, z + 0.17, 1.7, "#d9802a"); c.box(x + 0.6, y - 0.6, z + 0.06, x + 0.84, y - 0.36, z + 0.4, glowing("#a07a48", 5, "#ffc673", { lamp: true })); w.light(x + 0.72, y - 0.48, z + 0.75, { power: 4, colour: "#ffb557", radius: 0.12 }); }
    // lamps along the path, bales to sit on, a bed of flowers, trunks waiting to go aboard
    for (const [x, y] of [[2.5, 7.5], [-0.6, 10.5]]) { const z = g(floor(x), floor(y)) ?? 1; c.rod([x, y, z], [x, y, z + 1.5], 1.3, IRON); c.box(x - 0.15, y - 0.15, z + 1.5, x + 0.15, y + 0.15, z + 1.85, glowing("#a07a48", 6, "#ffc673", { lamp: true })); c.box(x - 0.2, y - 0.2, z + 1.85, x + 0.2, y + 0.2, z + 1.94, IRON_EDGE); w.light(x, y, z + 2.2, { power: 5, colour: "#ffb557", radius: 0.14 }); }
    for (const [x, y, q, hue, z] of [[4.6, 1.2, 0.5, "#8a3a24", 1], [4.7, 2.2, 0.36, "#2f6f72", 1], [4.62, 1.3, 0.34, "#a07a3c", 1.62]]) { c.box(x - q * 0.7, y - q, z, x + q * 0.7, y + q, z + (z > 1 ? 0.42 : 0.62), (X, Y, Z) => tint(hue, 0.85 + hash(X >> 1, Y, Z, 3) * 0.3)); for (const e of [-0.5, 0.5]) c.box(x - q * 0.7 - 0.03, y + e * q - 0.05, z, x + q * 0.7 + 0.03, y + e * q + 0.05, z + (z > 1 ? 0.44 : 0.64), "#d8a43c"); }
    c.done();
    w.path(g, [[0, 7], [0, 12]], "path"); w.path(g, [[1, 7], [1, 11]], "path"); w.path(g, [[-1, 7], [-2, 7], [-2, 8]], "path"); for (const [x, y, z, n] of [[4, 6, 1, "hay"], [3, 7, 1, "hay"], [4, 7, 1, "hay"], [4, 6, 2, "hay"], [-6, 8, 1, "crate"], [-5, 8, 1, "barrel"]]) if (g(x, y) === 1 && !w.has(x, y, z) && w.has(x, y, z - 1)) w.set(x, y, z, n);
    for (const [x, y, kind, tall] of [[9, -9, "oak", 5], [12, -8, "birch", 5], [-9, 3, "birch", 4], [-10, 6, "oak", 3]]) if (g(x, y) !== null) w.tree(x, y, g(x, y), { kind, tall });
    w.scatter({ cells: () => g.cells().filter((q) => !(q.x > 4 && q.y < 1)) }, ["grass", "grass", "grass", "flowerYellow", "flowerWhite", "flowerRed"], 0.42); w.hangings(g, 0.4);
  },
};

/* ── 6. Monastery ──────────────────────────────────────────────────────────────────────────────── */

const PEAK = ["#322d37", "#463f4a", "#5b545f", "#746d78", "#918a95"], WASH = ["#a39f97", "#b9b5ac", "#ccc9c0", "#dcd9d1", "#e8e6df"], MAROON = ["#561917", "#6b211d", "#7f2a24", "#94352c"];
const SUNNY = ["#6e4413", "#a8711f", "#c48c2c", "#dba53c", "#f2c766"].map((h) => look(h, { gloss: 0.3, rough: 0.34 })), LEAF_GOLD = look("#e2ad44", { gloss: 0.45, rough: 0.25 });

/** A hipped roof of gold tiles with lifted corners round (cx, cy); hx and hy are its half sizes at the eaves, `cut` leaves room for a storey above. */
function goldRoof(c, cx, cy, hx, hy, z, rise, { lift = 0.75, cut = 1.01, curl = 1.4, snow = 0, seed = 1, horn = 0.34, bells = true } = {}) {
  const small = min(hx, hy), n = ceil(small * 16) + 2, run = new Float64Array(n + 1), climb = (e) => rise * clamp(e) ** curl; for (let i = 1; i <= n; i++) run[i] = run[i - 1] + hypot(1, (climb(i / 16 / small) - climb((i - 1) / 16 / small)) * 16);
  c.cover(cx - hx, cy - hy, cx + hx, cy + hy, (x, y, X, Y) => {
    const ax = abs(x - cx), ay = abs(y - cy), ex = hx - ax, ey = hy - ay, e = min(ex, ey) / small; if (e > cut) return null;
    const side = ex < ey, h = z + climb(e) + lift * ((ax / hx) * (ay / hy)) ** 6, down = min(ex, ey) * 16, d = run[min(n, floor(down))], along = (side ? Y - round(cy * 16) : X - round(cx * 16)) + 2, rib = wrap(along, 4) < 2, row = floor(d / 5);
    if (down < 2) return [h + 0.05, 0.3, roofSkin, 9]; if (abs(ex - ey) * 16 < 2.4 || (abs(hx - hy) > 0.2 && e > 0.955)) return [h + 0.2, 0.42, roofSkin, wrap(floor(d), 6) === 0 ? 2 : 5];
    if (snow && smoothNoise(x * 0.9 + seed * 3, y * 0.9, seed + 4) > 1 - snow) return [h + 0.15, 0.32, roofSkin, 10 + floor(hash(X, Y, 0, seed) * 2.99)];
    const tone = hash(floor(along / 4), row, side ? 1 : 2, seed); return [h + (rib ? 0.07 : 0), 0.24, roofSkin, wrap(d, 5) < 1 ? (rib ? 2 : 1) : rib ? 4 + (tone > 0.8 ? 1 : 0) : 2 + (tone > 0.6 ? 1 : 0)];
  });
  for (const a of [-1, 1]) for (const b of [-1, 1]) { const x = cx + a * (hx - 0.08), y = cy + b * (hy - 0.08), h = z + lift; for (let i = 0; i <= 8; i++) { const t = i / 8; c.ball(x + a * t * horn * 0.8, y + b * t * horn * 0.8, h + t * t * horn * 1.2, 2.1 - t * 1.1, LEAF_GOLD); } if (bells) { c.rod([x, y, h - 0.16], [x, y, h - 0.4], 0.5, "#3a2a1a"); c.ball(x, y, h - 0.5, 1.7, LEAF_GOLD, { flat: 1.2 }); } }
}
const roofSkin = (X, Y, Z, what, open) => { if (what >= 10) return SNOWS[what - 9]; if (what === 9) return open & TOP ? SUNNY[4] : wrap(X + Y, 5) < 2 ? SUNNY[3] : MAROON[2]; if (open & BELOW && !(open & TOP)) return wrap(X + Y, 5) < 2 ? "#8e2f27" : "#3a1a16"; return SUNNY[what - 1]; };
const finial = (c, x, y, z, k = 1) => { c.ball(x, y, z + 0.1 * k, 4.2 * k, LEAF_GOLD, { flat: 0.7 }); c.ball(x, y, z + 0.42 * k, 3 * k, LEAF_GOLD); c.ball(x, y, z + 0.72 * k, 2 * k, LEAF_GOLD); c.rod([x, y, z + 0.72 * k], [x, y, z + 1.15 * k], 0.8, LEAF_GOLD); };

/** Limewash that has run a little in the rain. */
const limewash = (seed) => { const m = mottled(WASH, { seed, scale: 8, grit: 0.3 }); return (s, z, S, Z) => { const drip = smoothNoise(S * 0.42 + seed * 5, Z / 24, seed + 2); return [0, drip > 0.76 ? WASH[hash(S, Z, 1, seed) < 0.5 ? 0 : 1] : m(S, Z, seed * 9)]; }; };
/** The dark red band under the top of a wall, with gold bosses and a coping. */
const redBand = (z0, z1, seed = 1, every = 18) => { const B = round(z0 * 16), H = round(z1 * 16) - B; return (s, z, S, Z) => { const q = Z - B; if (q < 0) return null; if (q >= H - 2) return [5, PEAK[2 + ((S >> 3) & 1)]]; if (q === 0 || q === H - 3) return [3, wrap(S, 4) < 2 ? "#e6e1d2" : MAROON[0]]; const a = wrap(S, every) - every / 2 + 0.5, b = q - (H - 2) / 2; return hypot(a, b) < 2.4 ? [4, LEAF_GOLD] : [2, MAROON[floor(hash(S, Z >> 1, 3, seed) * 3)]]; }; };
/** A window in a white wall: dark surround wider at the foot, lit panes, a little canopy with a pleated edge. */
const niche = (cx, z0, W, H, { seed = 1, bright = 1 } = {}) => { const L = round(cx * 16 - W / 2), B = round(z0 * 16); return (s, z, S, Z) => {
  const p = S - L, q = Z - B, o = abs(p + 0.5 - W / 2) - W / 2; if (q >= H + 2 && q < H + 4 && o < 4) return [6 - (q - H - 2) * 2, q === H + 2 ? "#d8a43c" : MAROON[3]]; if (q >= H && q < H + 2 && o < 3) return [4, ["#e6e1d2", "#2f62b5", "#b8322c"][wrap(p >> 1, 3)]]; if (q === -1 && o < 4) return [3, WASH[4]];
  if (q < 0 || q >= H || o > 2.6 - (q / H) * 1.4) return null; if (o > 0) return [1, "#2b2226"]; if (p === floor(W / 2) || q === floor(H * 0.55)) return [0, MAROON[1]]; return [-1, warmGlass((1.65 - hypot((p - W / 2) / W, q / H - 0.42) * 1.2) * bright, seed, S, Z)]; }; };
/** A screen of lit lattice between pillars. */
const lattice = (cx, z0, W, H, { seed = 1, bright = 1, every = 4, rim = "#d8a43c" } = {}) => { const L = round(cx * 16 - W / 2), B = round(z0 * 16); return (s, z, S, Z) => { const p = S - L, q = Z - B; if (p < -1 || p > W || q < -1 || q > H) return null; if (p < 0 || p >= W || q < 0 || q >= H) return [1, rim]; if (wrap(p, every) === every - 1 || wrap(q, every) === every - 1) return [0, MAROON[2]]; return [-1, warmGlass((1.6 - hypot((p - W / 2) / W, q / H - 0.45) * 1.1) * bright, seed, S, Z)]; }; };
/** A white house whose walls lean in, solid inside. `east` and `south` are drawn on the two walls that show. */
function whiteHouse(c, { x0, y0, x1, y1, z0, z1, lean = 5, seed = 1, east, south, band = 0.55 }) {
  const off = (z) => round(lean * (1 - (z - z0) / (z1 - z0))), wash = limewash(seed), red = redBand(z1 - band, z1, seed); c.box(x0, y0, z0, x1 - 0.2, y1 - 0.2, z1, "#77727a");
  const wall = (own, edge) => (s, z, S, Z) => { const b = off(z); if (s > edge + b / 16) return null; const r = drawn(wash, own, red)(s, z, S, Z); return r && [r[0] + b, r[1]]; };
  c.relief("x", x1, y0, y1 + lean / 16, z0, z1, wall(east, y1)); c.relief("y", y1, x0, x1 + lean / 16, z0, z1, wall(south, x1));
}
/** A long line of small square flags in five colours. */
function prayerFlags(c, a, b, sag, { every = 0.5, W = 6, H = 8, seed = 0 } = {}) {
  const dyes = ["#2f62b5", "#e8e6df", "#b8322c", "#2f8a52", "#e0a92f"].map(cloth), flat = abs(b[0] - a[0]) > abs(b[1] - a[1]), spots = c.rope(a, b, sag, "#cfc6b2", every);
  spots.forEach(([x, y, z, i], n) => { const [x2, y2, z2] = spots[min(spots.length - 1, n + 1)], run = (flat ? x2 - x : y2 - y) || 1, tilt = clamp((z2 - z) / run, -1.6, 1.6), sway = (hash(i, seed, 1, 4) - 0.35) * 3, X = floor(x * 16), Y = floor(y * 16), Z = floor(z * 16), dye = dyes[(i + seed) % 5]; for (let k = 0; k < W; k++) for (let j = 1; j <= H; j++) { const o = round((sway * j) / H), d = round(tilt * k * sign(run)) * sign(run); c.dot(flat ? X + k : X + o, flat ? Y + o : Y + k, Z - j + d, dye); } });
}
/** A lamp on a red post with a small gold cap. */
const shrineLamp = (c, w, x, y, z, { tall = 1.05, power = 5 } = {}) => { c.box(x - 0.14, y - 0.14, z, x + 0.14, y + 0.14, z + 0.14, PEAK[3]); c.rod([x, y, z], [x, y, z + tall], 1.2, MAROON[2]); c.box(x - 0.15, y - 0.15, z + tall, x + 0.15, y + 0.15, z + tall + 0.3, (X, Y, Z) => (wrap(X + Y, 5) === 0 ? MAROON[1] : glowing("#a07a48", 6, "#ffc673", { lamp: true }))); c.carve([x - 0.3, y - 0.3, z + tall + 0.3], [x + 0.3, y + 0.3, z + tall + 0.62], (a, b, d) => max(abs(a - x), abs(b - y)) < 0.29 * (1 - (d - z - tall - 0.3) / 0.36), LEAF_GOLD); w.light(x, y, z + tall + 0.95, { power, colour: "#ffb557", radius: 0.14 }); };
/** Steps and landings along lines that follow the axes: way = [[x, y, height] …]. Gives [distance from the middle line, height, is it the near side]. */
const steps = (way, rise = 0.25) => (x, y) => { let best = 9, far = 9, z = 0, near = false; for (let i = 1; i < way.length; i++) { const [ax, ay, az] = way[i - 1], [bx, by, bz] = way[i]; if (az === null || bz === null) continue; const L2 = (bx - ax) ** 2 + (by - ay) ** 2, t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / L2), px = ax + (bx - ax) * t, py = ay + (by - ay) * t, d = max(abs(x - px), abs(y - py)), rank = d + 0.02 * hypot(x - px, y - py); if (rank < best) { best = rank; far = d; near = x + y > px + py; const n = max(1, round(abs(bz - az) / rise)); z = bz === az ? az : az + ((floor(t * n * 0.9999) + 1) / n) * (bz - az); } } return [far, z, near]; };

export const monastery = {
  title: "Mountain monastery with golden roofs",
  seed: 66,
  build(w) {
    const court = 9, HX = -3.9, HY = -4.2, hx = 2.4, hy = 3;
    const flats = [[-7.6, -8.2, 0.6, 0.6, court], [-8.8, 0.9, -3.4, 5, 6, 1], [-6.8, 5.2, -2, 9.2, 3.4, 1], [4.9, -7.8, 8.8, -3.8, 4.4, 1], [5.8, -1.7, 9.4, 1.9, 1.6], [-1, 5.5, 1.9, 8.3, 1.4]];
    const stair = steps([[8.5, 3.2, 1], [4.5, 3.2, 3.6], [3.8, 3.2, 3.6], [3.8, 2.5, 3.6], [3.8, -3.5, 6.6], [3.8, -4.2, 6.6], [3.1, -4.2, 6.6], [0.5, -4.2, court], [0, 0, null], [3.8, 3.2, 3.6], [-0.2, 3.2, 3.6], [-3.4, 3.2, 6], [0, 0, null], [0.7, 3.2, 3.6], [0.7, 4.3, 3.6], [-1.3, 4.3, 3.6], [-1.3, 6.4, 3.4], [-2.4, 6.4, 3.4]]);
    const crag = (x, y) => {
      const [u, v] = uv(x, y), n1 = smoothNoise(x / 2.4, y / 2.4, 4) - 0.5, n2 = smoothNoise(x / 0.95 + 7, y / 0.95, 5) - 0.5, a = atan2(v + 5.2, u), spur = smoothNoise(cos(a) * 2.6 + 9, sin(a) * 2.6 + 9, 8) - 0.5, e = hypot(u / 12.8, (v + 5.2) / 11.6) + n1 * 0.17 + spur * 0.22;
      let h = max(1 + 8.2 * max(0, 1 - e) ** 1.08, 1 + clamp((smoothNoise(x / 2.7 + 30, y / 2.7, 9) - 0.5) * 6, 0, 1.7) * clamp((0.93 - ((abs(u) / 17.6) ** 2.3 + (abs(v - 0.4) / 8.7) ** 2.3) ** (1 / 2.3)) * 8)); for (const [pu, pv, r, top] of [[-10.4, -5.2, 5.4, 10.6], [5.2, -7.6, 4.2, 11], [12.4, -3.4, 4.8, 9], [-15, -0.4, 3, 4.6], [15.6, 1.2, 2.6, 3.8]]) { const k = max(0, hypot(u - pu, v - pv) / r + n1 * 0.4 + n2 * 0.14); if (k < 1) h = max(h, 1 + (top - 1) * (1 - k ** 0.85)); }
      return max(1, 1 + round((h - 1) / 0.75 + n2 * 1.3 * clamp((h - 1) * 1.6)) * 0.75);
    };
    // the mountain, worked out once on a grid of 3 small cubes
    const Q = 3 / 16, HALF = 88, N = HALF * 2, tall = new Float32Array(N * N).fill(1), kind = new Uint8Array(N * N), slot = (x, y) => (floor(y / Q) + HALF) * N + floor(x / Q) + HALF;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = (i - HALF + 0.5) * Q, y = (j - HALF + 0.5) * Q; let h = crag(x, y), k = 1;
      for (const [x0, y0, x1, y1, z] of flats) { const d = hypot(max(x0 - x, 0, x - x1), max(y0 - y, 0, y - y1)); if (d < 3.2 && (x > x1 || y > y1)) h = min(h, z - 0.2 - d * 0.35); else if (d < 1 && d > 0) h = min(h, z + d * 3); }
      for (const [x0, y0, x1, y1, z, skirt] of flats) if (skirt) { const d = hypot(max(x0 - x, 0, x - x1), max(y0 - y, 0, y - y1)); if (d < 3.4) h = max(h, 1 + round((z - 1.75 - d * 1.05 + (smoothNoise(x / 1.3, y / 1.3, 15) - 0.5) * 2.6) / 0.75) * 0.75); }
      const [d, z, near] = stair(x, y); if (d < 3.4) h = min(h, near ? z - 0.1 : z + 0.2 + max(0, d - 0.9) * 1.8); if (d > 0.7 && d < 1.3) h = max(h, z - 1.6);
      for (const [x0, y0, x1, y1, f] of flats) if (x > x0 && x < x1 && y > y0 && y < y1) { h = f; k = 4; } if (d < 1.15) k = k === 4 ? 4 : 2; tall[j * N + i] = max(1, h); kind[j * N + i] = k;
    }
    const lowest = (x, y) => { let m = 99; for (let b = -1; b < 2; b += Q) for (let a = -1; a < 2; a += Q) m = min(m, tall[slot(x + a, y + b)] ?? 1); return m; };
    const g = land(w, { half: [17.6, 8.7], mid: [0, 0.4], ragged: 1.3, depth: 5.6, rim: 1.4, keep: [{ x: 8, y: 3, r: 1.7 }], up: (x, y) => max(0, ceil(lowest(x, y)) - 2), cover: "rock", under: "rock", core: "rock" });
    const c = new Chisel(w, "monastery");
    const rockSkin = (X, Y, Z, what, open) => {
      const n = smoothNoise3(X / 7, Y / 7, Z / 4.2, 6), k = hash(X, Y, Z, 6); if (what === 2) return open & TOP ? (open & (EAST | SOUTH) ? "#c9c3b8" : ["#8f8a86", "#a29d97", "#b3aea6"][clamp(floor(n * 2.2 + k), 0, 2)]) : wrap(Z, 6) === 0 || wrap(X + Y + (floor(Z / 6) & 1) * 5, 10) === 0 ? "#4a454c" : ["#6c676c", "#7d777c", "#8f898c"][clamp(floor(n * 2.2 + k), 0, 2)];
      if (what === 3) return open & TOP ? MAROON[2] : WASH[clamp(1 + floor(n * 2.4 + k), 0, 4)]; if (what === 4) return !(open & TOP) ? (wrap(Z, 6) === 0 || wrap(X + Y + (floor(Z / 6) & 1) * 6, 12) === 0 ? "#3d3740" : ["#5f5962", "#6d6770", "#7c767e"][clamp(floor(hash(floor((X + Y + (floor(Z / 6) & 1) * 6) / 12), floor(Z / 6), 1, 7) * 2.6 + k * 0.6), 0, 2)]) : wrap(X, 11) === 0 || wrap(Y + (floor(X / 11) & 1) * 5, 11) === 0 ? "#57525a" : ["#837d82", "#948e90", "#a49e9e"][clamp(floor(hash(floor(X / 11), floor((Y + (floor(X / 11) & 1) * 5) / 11), 0, 7) * 2.6 + k * 0.6), 0, 2)];
      let i = floor(n * 3.3 + k * 1.2); if (open & TOP) i++; return PEAK[clamp(i, 0, 4)];
    };
    c.cover(-15.6, -15.6, 15.6, 15.6, (x, y) => {
      const base = g(floor(x), floor(y)); if (base === null) return null; const i = slot(x, y), k = kind[i]; let h = tall[i], what = 1;
      if (k === 2) { const [d, z] = stair(x, y); if (d < 0.7) { h = z; what = 2; } else if (d < 0.9) { h = z + 0.2; what = 3; } } else if (k === 4) what = 4; return h > base + 0.03 ? [h, h - base, rockSkin, what] : null;
    });
    const walk = [[8.4, 4.4], [7.1, 5.3], [5.3, 6.3], [3.6, 6.7], [2.2, 6.9]], [PX, PY] = [-8.9, 6.5], iceSkin = (X, Y) => { const n = smoothNoise(X / 9, Y / 9, 33), crack = abs(smoothNoise(X / 14, Y / 14, 34) - 0.5) < 0.013 || abs(smoothNoise(X / 11 + 5, Y / 11, 35) - 0.5) < 0.011; return look(crack ? "#cfe5f1" : n > 0.6 ? "#7fb2d0" : n > 0.4 ? "#5c97ba" : "#4a82a8", { gloss: 0.75, rough: 0.07 }); };
    // snow lying on whatever is flat, thin at the edges and drifted where a wall stands behind it
    c.cover(-15.6, -15.6, 15.6, 15.6, (x, y, X, Y) => {
      const base = g(floor(x), floor(y)); if (base === null) return null; const i = slot(x, y); if (kind[i] !== 1) return null; const h = tall[i], around = [tall[i + 1], tall[i - 1], tall[i + N], tall[i - N]], drop = h - min(...around), lee = max(...around) - h, n = smoothNoise(x * 0.62, y * 0.62, 12), plain = h < 1.05;
      if (!plain && n < 0.32 + (drop > 0.3 ? 0.14 : 0)) return null; let trod = 9; if (plain) for (let q = 1; q < walk.length; q++) { const [ax, ay] = walk[q - 1], [bx, by] = walk[q], t = clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)); trod = min(trod, hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t)); }
      if (plain) { const [u, v] = uv(x, y), e = hypot((u - PX) / 2.5, (v - PY) / 1.25) + (smoothNoise(x * 1.1, y * 1.1, 36) - 0.5) * 0.35; if (e < 1) return [1.07, 0.07, iceSkin]; }
      const worn = trod + (smoothNoise(x * 3, y * 3, 6) - 0.5) * 0.3 < 0.5, t = worn ? 0.07 : (drop > 0.3 ? 0.1 : 0.2) + (lee > 0.3 ? 0.14 : 0) + n * 0.12; return [h + t, t + 0.02, worn ? ["#6f7f97", "#7d8da5", "#8b9bb2"][floor(hash(X, Y, 0, 3) * 3)] : SNOWS[clamp(floor(smoothNoise(X / 6, Y / 6, 3) * 3 + hash(X, Y, 0, 3) * 1.2), 0, 3)]];
    });

    const icy = look("#a6cbe2", { gloss: 0.5, rough: 0.16 });
    for (const { x, y, z } of g.cells()) for (const e of [0, 1]) { if (g(x + 1 - e, y + e) !== null) continue; for (let q = 0; q < 16; q++) { const S = (e ? x : y) * 16 + q, n = smoothNoise(S / 5, (e ? y : x) * 3, 17), at = (o) => (e ? [S, (y + 1) * 16 + o] : [(x + 1) * 16 + o, S]); for (let o = 0; o < 1 + floor(n * 2.4); o++) for (let k = o ? 0 : -2 - floor(n * 3); k < 3 + floor(n * 2); k++) c.dot(...at(o), z * 16 + k, SNOWS[1 + floor(hash(S, k, x + y, 8) * 1.99)]); if (hash(S, x, y, 5 + e) < 0.26) for (let k = 3, long = 5 + hash(S, x, y, 7) * 9; k < long; k++) c.dot(...at(0), z * 16 - k, icy); } }

    /* The hall on its white foundation */
    whiteHouse(c, { x0: -7.4, y0: -8, x1: 0.6, y1: 0.6, z0: 3.4, z1: court, lean: 7, seed: 3, band: 0.62, east: drawn(niche(-0.45, 7.05, 12, 15, { seed: 1 }), niche(-1.95, 7.05, 12, 15, { seed: 2 }), niche(-6.3, 7.05, 12, 15, { seed: 3 }), niche(-7.4, 7.05, 10, 15, { seed: 3 }), niche(-0.45, 5.35, 12, 15, { seed: 4 }), niche(-1.95, 5.6, 12, 14, { seed: 5, bright: 0.7 })), south: drawn(niche(-0.5, 7.05, 12, 15, { seed: 6 }), niche(-1.95, 7.05, 12, 15, { seed: 7, bright: 0.75 }), niche(-3.4, 7.05, 12, 15, { seed: 8 }), niche(-0.5, 5.35, 12, 15, { seed: 9, bright: 0.8 }), niche(-1.95, 5.35, 12, 15, { seed: 10 })) });
    c.cover(-7.4, -8, 0.45, 0.45, (x, y) => [court + 0.02, 0.3, rockSkin, 4]); for (const [x0, y0, x1, y1] of [[0.42, -8, 0.68, -5], [0.42, -3.4, 0.68, 0.68], [-7.4, 0.42, 0.68, 0.68]]) { c.box(x0, y0, court, x1, y1, court + 0.3, (X, Y, Z) => WASH[1 + floor(hash(X, Y, Z, 4) * 3)]); c.box(x0 - 0.06, y0, court + 0.3, x1 + 0.06, y1, court + 0.38, MAROON[2]); }
    const F = court + 0.2, T1 = 12, pillar = (s, at, z) => { const q = abs(s - at); return q < 0.2 && z > F ? [round(4 * sqrt(1 - (q / 0.21) ** 2)) + 1, z < F + 0.16 ? "#8f898c" : z > T1 - 0.75 ? LEAF_GOLD : q < 0.07 ? "#b23b31" : "#94302a"] : null; }, sill = (z, S) => (z > F && z < F + 0.62 ? [1, z > F + 0.54 || z < F + 0.08 ? "#d8a43c" : wrap(S, 12) < 1 ? MAROON[0] : MAROON[2]] : null);
    c.box(HX - hx - 1, HY - hy - 1, court, HX + hx + 1.02, HY + hy + 1.02, F, (X, Y, Z, q, open) => (open & TOP ? OAK[1 + ((X >> 2) & 1)] : "#a49e9e")); c.box(HX - hx, HY - hy, F, HX + hx - 0.3, HY + hy - 0.3, T1 + 0.5, "#4a3028");
    const wall = limewash(5), top1 = redBand(T1 - 0.45, T1 + 0.06, 6, 14), brackets = (s, z, S, Z) => (z > T1 + 0.05 ? [wrap(S, 9) < 4 ? 6 : 2, wrap(S, 9) < 4 ? ((Z & 3) < 2 ? "#2f7d80" : "#d8a43c") : MAROON[0]] : null);
    c.relief("x", HX + hx, HY - hy, HY + hy, F, T1 + 0.6, (s, z, S, Z) => { const o = s - HY; let r = drawn(wall, () => sill(z, S), lattice(HY - 2, F + 0.72, 21, 22, { seed: 1 }), lattice(HY + 2, F + 0.72, 21, 22, { seed: 2 }), top1, brackets)(s, z, S, Z); if (abs(o) < 0.86 && z < F + 2.1) { const p = floor(abs(o) * 16), q = Z - round(F * 16); r = abs(o) > 0.76 || q > 31 ? [3, LEAF_GOLD] : p === 0 ? [-1, MAROON[0]] : q > 14 ? (p % 4 === 0 || q % 4 === 0 ? [-1, "#7a2a22"] : [-2, warmGlass(1.9, 8, S, Z)]) : [-1, p % 5 === 3 && q % 5 === 2 ? LEAF_GOLD : MAROON[2]]; } for (const at of [-2.85, -1.02, 1.02, 2.85]) r = pillar(o, at, z) ?? r; return r; });
    c.relief("y", HY + hy, HX - hx, HX + hx, F, T1 + 0.6, (s, z, S, Z) => { const o = s - HX; let r = drawn(wall, () => sill(z, S), lattice(HX - 1.5, F + 0.72, 17, 22, { seed: 3 }), lattice(HX, F + 0.72, 17, 22, { seed: 4 }), lattice(HX + 1.5, F + 0.72, 17, 22, { seed: 5 }), top1, brackets)(s, z, S, Z); for (const at of [-2.25, -0.75, 0.75, 2.25]) r = pillar(o, at, z) ?? r; return r; });
    for (const [ex, ey] of [...[-3.85, -1.05, 1.05, 3.85].map((q) => [hx + 0.85, q]), ...[-3.2, -1.1, 1.1].map((q) => [q, hy + 0.85])]) { const x = HX + ex, y = HY + ey; c.box(x - 0.17, y - 0.17, F, x + 0.17, y + 0.17, F + 0.14, "#8f898c"); c.rod([x, y, F + 0.1], [x, y, T1 + 0.35], 2.1, (X, Y, Z) => (Z > (T1 - 0.4) * 16 || wrap(Z, 40) < 2 ? LEAF_GOLD : ["#8a2c26", "#9a342c", "#ab3e34"][(X + Y) % 3 < 0 ? 0 : (X * 3 + Y) & 1 ? 1 : 2])); }
    for (const [x0, y0, x1, y1] of [[HX + hx + 0.85, HY - 3.85, HX + hx + 0.85, HY - 1.05], [HX + hx + 0.85, HY + 1.05, HX + hx + 0.85, HY + 3.85], [HX - 3.2, HY + hy + 0.85, HX + hx + 0.85, HY + hy + 0.85]]) for (const [z, r] of [[0.24, 0.7], [0.55, 1]]) c.rod([x0, y0, F + z], [x1, y1, F + z], r, r === 1 ? "#d8a43c" : MAROON[2]);
    goldRoof(c, HX, HY, hx + 1.35, hy + 1.35, T1 + 0.3, 2, { lift: 0.9, cut: 0.62, seed: 2 });
    const U0 = 13.1, U1 = 14.45; c.box(HX - 1.5, HY - 2.1, U0 - 0.4, HX + 1.3, HY + 1.9, U1 + 0.3, "#4a3028"); for (const [face, at, mid, half, n] of [["x", HX + 1.5, HY, 2.1, 3], ["y", HY + 2.1, HX, 1.5, 2]]) c.relief(face, at, mid - half, mid + half, U0 - 0.3, U1 + 0.3, (s, z, S, Z) => { const o = s - mid; let r = [0, MAROON[1 + ((S + Z) & 1)]]; for (let i = 0; i < n; i++) { const q = lattice(mid + (i - (n - 1) / 2) * (half * 2 - 0.3) / n, U0 + 0.32, 15, 11, { seed: i + 7, bright: 1.05 })(s, z, S, Z); if (q) r = q; } for (let i = 0; i <= n; i++) { const q = abs(o - (i / n - 0.5) * (half * 2 - 0.3)); if (q < 0.13) r = [3, q < 0.05 ? "#b23b31" : "#94302a"]; } if (z > U1 - 0.12) r = brackets(s, z + 9, S, Z); return r; });
    goldRoof(c, HX, HY, 2.65, 3.25, U1 + 0.08, 2.05, { lift: 0.8, seed: 5 }); finial(c, HX, HY, U1 + 2.3, 1.15); for (const e of [-0.72, 0.72]) finial(c, HX, HY + e, U1 + 2.25, 0.55);
    w.light(HX + hx + 0.5, HY, F + 1.9, { power: 7, colour: "#ffb557", radius: 0.2 }); w.light(HX + hx + 0.5, HY + 2.3, F + 1.7, { power: 4.5, colour: "#ffb557", radius: 0.2 }); w.light(HX + hx + 0.5, HY - 2.3, F + 1.7, { power: 4.5, colour: "#ffb557", radius: 0.2 }); w.light(HX, HY + hy + 0.5, F + 1.8, { power: 6, colour: "#ffb557", radius: 0.2 });
    w.light(HX + 3.1, HY + 0.4, U1 + 0.35, { power: 5, colour: "#ffc06a", radius: 0.3 }); w.light(HX + 0.3, HY + 3.7, U1 + 0.35, { power: 4, colour: "#ffc06a", radius: 0.3 });

    /* White houses below it */
    whiteHouse(c, { x0: -8.2, y0: 1.4, x1: -4.7, y1: 4.2, z0: 5.9, z1: 8.8, seed: 8, south: drawn(niche(-7.4, 7.0, 11, 14, { seed: 1 }), niche(-5.6, 7.0, 11, 14, { seed: 2 })), east: drawn(doorway(2.1, 6, 14, 27, { arch: 0, wood: "#8e2f27", light: true, frame: [MAROON[0], "#2b2226", "#3a2c30", "#4a3a3e"] }), niche(3.4, 7.1, 11, 13, { seed: 3 })) }); goldRoof(c, -6.45, 2.8, 2.35, 2, 8.95, 1.45, { lift: 0.6, seed: 8 }); finial(c, -6.45, 2.8, 10.45, 0.7);
    whiteHouse(c, { x0: -6.2, y0: 5.9, x1: -3.2, y1: 8.4, z0: 3.3, z1: 5.9, seed: 9, south: drawn(niche(-5.4, 4.3, 11, 13, { seed: 4 }), niche(-3.95, 4.3, 11, 13, { seed: 5, bright: 0.7 })), east: drawn(doorway(6.6, 3.4, 14, 26, { arch: 0, wood: "#8e2f27", light: true, frame: [MAROON[0], "#2b2226", "#3a2c30", "#4a3a3e"] }), niche(7.75, 4.4, 10, 12, { seed: 6 })) }); goldRoof(c, -4.7, 7.15, 2.1, 1.85, 6.05, 1.35, { lift: 0.55, seed: 9 }); finial(c, -4.7, 7.15, 7.42, 0.6);
    w.light(-3.6, 2.7, 7.3, { power: 4.5 }); w.light(-6.5, 5.3, 7.4, { power: 3 }); w.light(-2.1, 7.1, 4.7, { power: 4.5 }); w.light(-0.7, -0.2 + 1.9, 6.6, { power: 4 }); w.light(1.9, -1.2, 6.9, { power: 4 });

    /* The bell tower */
    { const X = 6.8, Y = -5.8, B = 8.9, P = B + 1.95; whiteHouse(c, { x0: X - 1.35, y0: Y - 1.35, x1: X + 1.35, y1: Y + 1.35, z0: 4.3, z1: B, lean: 6, seed: 11, band: 0.5, east: drawn(niche(Y, 7.1, 11, 14, { seed: 1 }), doorway(Y, 4.4, 14, 27, { arch: 0, wood: "#8e2f27", light: true, frame: [MAROON[0], "#2b2226", "#3a2c30", "#4a3a3e"] })), south: drawn(niche(X, 7.1, 11, 14, { seed: 2 }), niche(X, 5.3, 11, 14, { seed: 3, bright: 0.7 })) });
      c.box(X - 1.45, Y - 1.45, B, X + 1.45, Y + 1.45, B + 0.12, PEAK[3]); for (const a of [-1.05, 1.05]) for (const b of [-1.05, 1.05]) c.rod([X + a, Y + b, B + 0.1], [X + a, Y + b, P], 2.2, (p, q, r) => (r > (P - 0.35) * 16 ? LEAF_GOLD : (p + q) & 1 ? "#94302a" : "#a83a30")); for (const e of [1.05]) { c.box(X - 1.05, Y + e - 0.05, B + 0.42, X + 1.05, Y + e + 0.05, B + 0.52, "#d8a43c"); c.box(X + e - 0.05, Y - 1.05, B + 0.42, X + e + 0.05, Y + 1.05, B + 0.52, "#d8a43c"); }
      c.carve([X - 1.25, Y - 1.25, P - 0.22], [X + 1.25, Y + 1.25, P + 0.12], (x, y) => { const a = max(abs(x - X), abs(y - Y)); return a < 1.22 && a > 0.92 ? 1 : 0; }, (p, q, r) => (wrap(p + q, 7) < 3 ? "#2f7d80" : r & 2 ? MAROON[2] : "#d8a43c")); c.box(X - 1, Y - 0.12, P - 0.2, X + 1, Y + 0.12, P, TIMBER[1]);
      const bell = look("#c58a35", { gloss: 0.5, rough: 0.22 }); c.carve([X - 0.6, Y - 0.6, B + 0.55], [X + 0.6, Y + 0.6, P - 0.15], (x, y, z) => { const h = z - B - 0.6, r = hypot(x - X, y - Y), R = h < 0 ? 0 : h < 0.12 ? 0.54 : h < 0.72 ? 0.48 - 0.16 * ((h - 0.12) / 0.6) ** 0.6 : h < 0.92 ? 0.32 * sqrt(max(0, 1 - ((h - 0.72) / 0.2) ** 2)) : 0.05; return r < R ? 1 : 0; }, (p, q, r) => (wrap(r, 6) === 0 ? "#8a5a20" : bell));
      goldRoof(c, X, Y, 1.95, 1.95, P + 0.1, 1.9, { lift: 0.62, seed: 12 }); finial(c, X, Y, P + 2, 0.85); w.light(X + 0.72, Y + 0.72, B + 1.55, { power: 5, colour: "#ffb557", radius: 0.12 }); w.light(X + 2.4, Y + 0.2, 6.5, { power: 4 }); w.light(X, Y + 2.4, 7.6, { power: 3 }); }

    /* A gallery of prayer wheels by the foot of the stairs, and a white shrine */
    { const X = 7.6, Y = 0.1, z = 1.6; c.box(X - 1.35, Y - 1.35, z, X + 1.35, Y + 1.35, z + 0.2, (p, q, r, k, open) => (open & TOP ? "#a49e9e" : "#7d777c")); for (const a of [-1.1, 1.1]) for (const b of [-1.1, 1.1]) c.rod([X + a, Y + b, z + 0.2], [X + a, Y + b, z + 2.3], 1.9, (p, q, r) => (r > (z + 2) * 16 ? LEAF_GOLD : (p + q) & 1 ? "#94302a" : "#a83a30"));
      for (const [i, q] of [-0.62, 0, 0.62].entries()) for (const [x, y] of [[X + 0.62, Y + q], [X + q, Y + 0.62]]) { if (i === 2 && x !== X + 0.62) continue; c.rod([x, y, z + 0.2], [x, y, z + 1.75], 0.6, TIMBER[1]); c.carve([x - 0.3, y - 0.3, z + 0.5], [x + 0.3, y + 0.3, z + 1.45], (a, b, d) => hypot(a - x, b - y) < (d < z + 0.58 || d > z + 1.37 ? 0.28 : 0.24), (p, r, t) => { const k = t - floor((z + 0.5) * 16); return k < 1 || k > 13 ? "#8e2f27" : k === 4 || k === 10 ? "#8e2f27" : wrap(p + r, 3) === 0 && k > 4 && k < 10 ? "#8a5a20" : LEAF_GOLD; }); }
      c.box(X - 1.2, Y - 1.2, z + 2.1, X + 1.2, Y + 1.2, z + 2.28, MAROON[1]); goldRoof(c, X, Y, 1.85, 1.85, z + 2.36, 1.35, { lift: 0.5, seed: 14 }); finial(c, X, Y, z + 3.72, 0.6); w.light(X + 0.1, Y + 0.1, z + 1.8, { power: 5, colour: "#ffb557", radius: 0.14 }); }
    { const [x, y, z] = [0.4, 6.8, 1.4], white = mottled(WASH, { seed: 4, scale: 6, grit: 0.4 }); for (const [r, a, b] of [[1.22, 0, 0.32], [1.02, 0.32, 0.56], [0.86, 0.56, 0.78], [0.7, 0.78, 0.98]]) c.box(x - r, y - r, z + a, x + r, y + r, z + b, (X, Y, Z, q, open) => (open & TOP && a > 0 ? WASH[4] : Z === round((z + b) * 16) - 1 ? "#d8a43c" : white(X, Y, Z)));
      c.carve([x - 0.9, y - 0.9, z + 0.98], [x + 0.9, y + 0.9, z + 2.1], (a, b, d) => { const h = (d - z - 0.98) / 1.05, r = hypot(a - x, b - y); return h < 1 && r < 0.56 + 0.22 * sin(PI * clamp(h * 0.62 + 0.1)) - 0.42 * max(0, h - 0.55) ** 1.5 * 2 ? (h > 0.62 && h < 0.74 ? 2 : 1) : 0; }, (X, Y, Z, what) => (what === 2 ? (wrap(X + Y, 5) < 2 ? LEAF_GOLD : MAROON[2]) : white(X, Y, Z))); c.box(x - 0.24, y - 0.24, z + 2, x + 0.24, y + 0.24, z + 2.3, LEAF_GOLD);
      for (let i = 0; i < 16; i++) c.carve([x - 0.3, y - 0.3, z + 2.3 + i / 16], [x + 0.3, y + 0.3, z + 2.3 + (i + 1) / 16], (a, b) => hypot(a - x, b - y) < 0.24 - i * 0.011 - (i % 2) * 0.05, i % 2 ? "#a8711f" : LEAF_GOLD); c.ball(x, y, z + 3.42, 2.6, LEAF_GOLD); shrineLamp(c, w, x + 1.75, y - 0.9, 1.05, { tall: 0.8, power: 4.5 }); shrineLamp(c, w, x - 0.9, y + 1.75, 1.05, { tall: 0.8, power: 3.5 }); }

    // stepping stones to the shrine, a sled of firewood by the ice
    for (let q = 1, i = 0; q < walk.length; q++) { const [ax, ay] = walk[q - 1], [bx, by] = walk[q], n = round(hypot(bx - ax, by - ay) / 0.62); for (let k = 0; k < n; k++, i++) { const x = mix(ax, bx, (k + 0.5) / n) + (hash(i, 1, 0, 5) - 0.5) * 0.22, y = mix(ay, by, (k + 0.5) / n) + (hash(i, 2, 0, 5) - 0.5) * 0.22, r = 0.2 + hash(i, 3, 0, 5) * 0.08, tone = floor(hash(i, 4, 0, 5) * 3); c.carve([x - 0.4, y - 0.4, 1.06], [x + 0.4, y + 0.4, 1.19], (a, b) => max(abs(a - x) * (i & 1 ? 1 : 0.8), abs(b - y) * (i & 1 ? 0.8 : 1)) < r, (X, Y, Z, w2, open) => tint(["#8d8890", "#9c969c", "#aaa4a8"][tone], (open & TOP ? 1 : 0.8) * (0.94 + hash(X, Y, Z, 5) * 0.12))); } }
    { const [x, y] = xy(-5.3, 7.7), z = 1.22; for (const e of [-0.34, 0.34]) { c.box(x - 0.95, y + e - 0.05, z, x + 0.8, y + e + 0.05, z + 0.09, OAK[1]); c.rod([x + 0.8, y + e, z + 0.05], [x + 1.12, y + e, z + 0.42], 1, OAK[1]); for (const q of [-0.7, 0, 0.6]) c.box(x + q - 0.05, y + e - 0.05, z + 0.09, x + q + 0.05, y + e + 0.05, z + 0.3, OAK[1]); } c.box(x - 0.95, y - 0.44, z + 0.3, x + 0.8, y + 0.44, z + 0.38, boards(OAK, "x", { wide: 3 })); for (const [q, h] of [[-0.28, 0], [0, 0], [0.28, 0], [-0.14, 0.24], [0.14, 0.24], [0, 0.46]]) c.rod([x - 0.8, y + q, z + 0.52 + h], [x + 0.6, y + q, z + 0.52 + h], 2.1, (X, Y, Z, k, open) => (open & (EAST | WEST) && !(open & TOP) ? "#c9a36a" : boards(PINE, "x", { wide: 2, seed: 9 })(X, Y, Z))); c.rope([x + 1.12, y - 0.34, z + 0.42], [x + 1.12, y + 0.34, z + 0.42], 0.05, ropeSkin); c.rope([x + 1.12, y, z + 0.4], [x + 1.9, y + 0.5, z + 0.02], 0.05, ropeSkin); }

    /* Lamps on the landings, flags from roof to pole */
    shrineLamp(c, w, 8.2, 4.25, 1.05, { power: 5 }); shrineLamp(c, w, 2.85, 4.15, 3.65, { power: 5 }); shrineLamp(c, w, 4.75, -3.6, 6.65, { power: 4.5 }); shrineLamp(c, w, 0.05, 0.05, court, { tall: 0.9, power: 5 }); shrineLamp(c, w, -3.2, 4.3, 6, { tall: 0.8, power: 3.5 });
    const masts = [[...xy(-13.6, 2.2), 6.6], [...xy(13.8, 2.2), 6.6]]; for (const [x, y, z] of masts) { const f = tall[slot(x, y)]; c.rod([x, y, f - 0.4], [x, y, z], 1.4, boards(PINE, "z")); c.ball(x, y, z + 0.1, 2.2, LEAF_GOLD); }
    const crown = [HX, HY, U1 + 3.1]; prayerFlags(c, crown, masts[0], 1.1); prayerFlags(c, crown, [6.8, -5.8, 13.6], 0.7, { seed: 2 }); prayerFlags(c, [6.8, -5.8, 13.6], masts[1], 0.7, { seed: 1 });
    // firs in three stands
    [[-11.8, 1.2, 4.6], [-13.1, 0.2, 3.6], [-10.9, 2.8, 3.2], [-12.4, 3.6, 2.4], [-14.6, 1.6, 2.6], [-11.6, 5.1, 1.9], [-6.2, 3.9, 1.7], [11.4, 1.4, 4.4], [12.6, 0.2, 3.4], [10.6, 3, 2.9], [12.4, 3.2, 2.2], [14.6, 2.6, 2.5], [9.6, 4.6, 1.6], [2.6, 0.9, 1.7], [5.9, 8, 1.4]].forEach(([u, v, high], i) => { const [x, y] = xy(u, v), at = slot(x, y); if (g(floor(x), floor(y)) !== null && kind[at] === 1) fir(c, x, y, tall[at] + 0.1, high, i + 1); });
    c.done();
  },
};
