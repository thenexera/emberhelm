import { stairs, slab, slope, layer, sheet, post, beam, fence, wall, pane, banner, minecart, defineShape, defineBlock, hash, smoothNoise, smoothNoise3 } from "../world.mjs";

/* ── Sculpting: small cubes, 16 to a block, across as many blocks as a thing needs ─────────────── */

const { floor, ceil, round, abs, min, max, hypot, sin, cos, atan2, PI, sqrt } = Math;
const mod = (a, n) => ((a % n) + n) % n;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const tint = (hex, k) => "#" + [1, 3, 5].map((i) => max(0, min(255, round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
const blend = (a, b, t) => "#" + [1, 3, 5].map((i) => round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");
const unit = (v) => { const n = hypot(...v); return v.map((c) => c / n); };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

class Sculpture {
  constructor(w, tag) { this.w = w; this.tag = `workshops-${tag}`; this.cells = new Map(); }
  cell(x, y, z) { const k = `${x},${y},${z}`; let c = this.cells.get(k); if (!c) this.cells.set(k, (c = { at: [x, y, z], v: new Array(4096).fill(0), like: null })); return c; }
  put(i, j, k, v, like) { const c = this.cell(i >> 4, j >> 4, k >> 4); c.v[(i & 15) + 16 * ((j & 15) + 16 * (k & 15))] = v; if (v === true && like) c.like = typeof like === "function" ? like(...c.at) : like; }
  look(i, j, k) { const c = this.cells.get(`${i >> 4},${j >> 4},${k >> 4}`); return c ? c.v[(i & 15) + 16 * ((j & 15) + 16 * (k & 15))] : 0; }
  /**
   * Fills part of a box (in blocks). solid(x, y, z) says what is there, judged in steps of `grain` small cubes;
   * skin(x, y, z, what, i, j, k) then colours every small cube (or skin is one paint; null cuts away).
   */
  fill([x0, y0, z0], [x1, y1, z1], solid, skin, { grain = 1, like = null, skip = null } = {}) {
    const g = grain, n = 16 / g, lo = (v) => floor((v * 16) / g), hi = (v) => ceil((v * 16) / g) - 1, painted = typeof skin === "function", [i0, i1, j0, j1, k0, k1] = [lo(x0), hi(x1), lo(y0), hi(y1), lo(z0), hi(z1)];
    for (let cz = floor(k0 / n); cz <= floor(k1 / n); cz++) for (let cy = floor(j0 / n); cy <= floor(j1 / n); cy++) for (let cx = floor(i0 / n); cx <= floor(i1 / n); cx++) {
      if (skip?.(cx + 0.5, cy + 0.5, cz + 0.5)) continue;
      for (let c = max(k0, cz * n); c <= min(k1, cz * n + n - 1); c++) for (let b = max(j0, cy * n); b <= min(j1, cy * n + n - 1); b++) for (let a = max(i0, cx * n); a <= min(i1, cx * n + n - 1); a++) {
        const what = solid(((a + 0.5) * g) / 16, ((b + 0.5) * g) / 16, ((c + 0.5) * g) / 16); if (!what) continue;
        for (let k = c * g; k < c * g + g; k++) for (let j = b * g; j < b * g + g; j++) for (let i = a * g; i < a * g + g; i++) {
          const v = painted ? skin((i + 0.5) / 16, (j + 0.5) / 16, (k + 0.5) / 16, what, i, j, k) : skin;
          if (v !== undefined) this.put(i, j, k, v ?? 0, like);
        }
      }
    }
    return this;
  }
  /** A straight rod between two points, r blocks thick from its middle. */
  rod(a, b, r, skin, options) {
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], n = dot(d, d) || 1e-6, lo = [0, 1, 2].map((i) => min(a[i], b[i]) - r - 0.1), hi = [0, 1, 2].map((i) => max(a[i], b[i]) + r + 0.1);
    return this.fill(lo, hi, (x, y, z) => { const p = [x - a[0], y - a[1], z - a[2]], t = clamp(dot(p, d) / n); return hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t) < r ? 1 + t : 0; }, skin, options);
  }
  /** A rope between two points that hangs by `sag`. */
  rope(a, b, sag, skin, r = 0.06) { let was = a; for (let i = 1; i <= 8; i++) { const t = i / 8, p = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t - (k === 2 ? sag * 4 * t * (1 - t) : 0)); this.rod(was, p, r, skin); was = p; } return this; }
  ball([cx, cy, cz], r, skin, options) { const [a, b, c] = Array.isArray(r) ? r : [r, r, r]; return this.fill([cx - a, cy - b, cz - c], [cx + a, cy + b, cz + c], (x, y, z) => hypot((x - cx) / a, (y - cy) / b, (z - cz) / c) < 1, skin, options); }
  box(lo, hi, skin, options) { return this.fill(lo, hi, (x, y, z) => x >= lo[0] && x < hi[0] && y >= lo[1] && y < hi[1] && z >= lo[2] && z < hi[2], skin, options); }
  /** A round drum lying along x, y or z. */
  drum(axis, [cx, cy, cz], r, from, to, skin, options) {
    const lo = axis === "x" ? [from, cy - r, cz - r] : axis === "y" ? [cx - r, from, cz - r] : [cx - r, cy - r, from], hi = axis === "x" ? [to, cy + r, cz + r] : axis === "y" ? [cx + r, to, cz + r] : [cx + r, cy + r, to];
    return this.fill(lo, hi, (x, y, z) => { const [p, q, l] = axis === "x" ? [y - cy, z - cz, x] : axis === "y" ? [x - cx, z - cz, y] : [x - cx, y - cy, z]; return l >= from && l < to && hypot(p, q) < r; }, skin, options);
  }
  /** Puts it all into the world. Cells that already hold a block keep it unless `over`. */
  done({ over = false } = {}) {
    const dense = (v) => v && !(v.clear > 0);
    for (const { at: [x, y, z], v, like } of this.cells.values()) {
      if (!over && this.w.has(x, y, z) && !/^(grass|flower|dryGrass|vine)/.test(this.w.get(x, y, z))) continue;
      const out = new Array(4096).fill(0); let any = false;
      for (let n = 0, k = 0; k < 16; k++) for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++, n++) {
        if (!v[n]) continue;
        const X = x * 16 + i, Y = y * 16 + j, Z = z * 16 + k;
        if (dense(v[n]) && dense(i < 15 ? v[n + 1] : this.look(X + 1, Y, Z)) && dense(i > 0 ? v[n - 1] : this.look(X - 1, Y, Z)) && dense(j < 15 ? v[n + 16] : this.look(X, Y + 1, Z)) && dense(j > 0 ? v[n - 16] : this.look(X, Y - 1, Z)) && dense(k < 15 ? v[n + 256] : this.look(X, Y, Z + 1)) && dense(k > 0 ? v[n - 256] : this.look(X, Y, Z - 1))) continue;
        out[n] = v[n]; any = true;
      }
      if (any) this.w.set(x, y, z, defineShape(`${this.tag}:${x},${y},${z}`, (i, j, k) => out[i + 16 * (j + 16 * k)], { like }));
    }
    return this;
  }
}

/* ── Land ──────────────────────────────────────────────────────────────── */

/**
 * An island stretched across the picture: `a` blocks from its middle to the left and right, `b` toward and away from the viewer.
 * height(x, y) is where its top lies; stuff(x, y, z, below, top) names each block. Returns ground(x, y) as w.island() does.
 */
function land(w, { a = 12, b = 8, at: [ax, ay] = [0, 0], height = () => 0, depth = 5, ragged = 0.35, top = "turf", under = "dirt", core = "rock", stuff = null, ores = 0.02, keep = [], cut = null, keel = null, seed = w.seed } = {}) {
  const reach = ceil(max(a, b) * 1.3 + max(abs(ax), abs(ay))), side = 2 * reach + 3, at = (x, y) => (y + reach + 1) * side + x + reach + 1, heights = new Map(), key = (x, y) => `${x},${y}`;
  let solid = new Float32Array(side * side);
  for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
    const u = (x - ax - y + ay) * 0.7071, v = (x - ax + y - ay) * 0.7071;
    let s = 1 - hypot(u / a, v / b) + (smoothNoise(x / 3.4 + 40, y / 3.4 + 40, seed) - 0.5) * ragged + (smoothNoise(x / 1.9 + 90, y / 1.9, seed + 3) - 0.5) * ragged * 0.2;
    if (keep.some((f) => hypot(x - f.x, y - f.y) <= f.r + 0.5)) s = max(s, 0.12);
    if (cut?.(x, y)) s = 0;
    solid[at(x, y)] = s;
  }
  for (let pass = 0; pass < 3; pass++) {
    const next = solid.slice();
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      let sides = 0; for (const [p, q] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (solid[at(x + p, y + q)] > 0.02) sides++;
      const here = solid[at(x, y)]; if (here > 0.02 && sides <= 1) next[at(x, y)] = 0; else if (here <= 0.02 && sides >= 3 && !cut?.(x, y)) next[at(x, y)] = 0.05;
    }
    solid = next;
  }
  for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
    const s = solid[at(x, y)]; if (s <= 0.02) continue;
    const up = round(height(x, y, s)), down = keel ? max(1, round(keel(x, y, s))) : max(2, round((0.2 + 0.8 * min(1, s * 1.5) ** 1.1) * depth * (0.62 + smoothNoise(x / 2.3, y / 2.3 + 20, seed + 17) * 0.7))) - min(0, up);
    for (let z = -down; z <= up; z++) {
      const below = up - z;
      this_block: {
        const own = stuff?.(x, y, z, below, up); if (own) { w.set(x, y, z, own); break this_block; }
        w.set(x, y, z, below === 0 ? top : below <= 1 + (hash(x, y, 1, seed) < 0.35 ? 1 : 0) ? under : hash(x, y, z, seed + 5) < ores ? ["goldOre", "copperOre", "crystalOre"][floor(hash(x, y, z, seed + 6) * 3)] : core);
      }
    }
    heights.set(key(x, y), up + 1);
  }
  const ground = (x, y) => heights.get(key(round(x), round(y))) ?? null;
  ground.cells = () => [...heights.entries()].map(([k, z]) => { const [x, y] = k.split(",").map(Number); return { x, y, z }; });
  return ground;
}

/* ── Things several workshops share ────────────────────────────────────── */

const COPPER = ["#6d3420", "#9a4f31", "#b5633f", "#cb7a52", "#e29b74"], PATINA = ["#1f5a4f", "#2f7a6b", "#3d8f7d", "#52a592", "#76c0ae"], BRASS = ["#8a5a14", "#c08a28", "#dba53a", "#eebc50", "#ffdc85"], STEEL = ["#23262f", "#343946", "#4d5461", "#6f7785", "#8a92a0"];
const shine = (c, gloss = 0.35, rough = 0.3) => ({ c, gloss, rough });
/** One metal with the small unevenness of hand-beaten sheet. */
const beaten = (c, i, j, k, { gloss = 0.35, spread = 0.07, seed = 9 } = {}) => shine(tint(c, 1 + (clamp(floor(smoothNoise3(i / 6, j / 6, k / 6, seed) * 3.4 + hash(i, j, k, seed) * 1.5), 0, 4) - 2) * spread), gloss);
/** Sheet metal: p and q run over the surface in small cubes; seams every `wide` by `tall`, a rivet in each corner. */
const plated = (tones, p, q, { wide = 16, tall = 16, rivets = true, seed = 1, gloss = 0.35 } = {}) => {
  const a = mod(p, wide), b = mod(q, tall), seam = a === 0 || b === 0, rivet = rivets && (a === 3 || a === wide - 3) && (b === 3 || b === tall - 3);
  return shine(tint(tones[seam ? 0 : rivet ? 4 : a === 1 || b === 1 ? 3 : 2], seam || rivet ? 1 : 0.93 + floor(smoothNoise(p / 7, q / 7, seed) * 3 + hash(p, q, 2, seed) * 1.2) * 0.045), gloss);
};

/** A toothed wheel with its axle along x, y or z; `at` is its middle, `phase` the angle of one tooth. */
function wheel(s, axis, at, R, teeth, { phase = 0, thick = 0.5, spokes = 6, tones = COPPER, hub = BRASS, rim = 0.95, bolts = true } = {}) {
  const half = thick / 2, k = "xyz".indexOf(axis), [e, f] = [[1, 2], [0, 2], [0, 1]][k], lo = at.map((v) => v - R), hi = at.map((v) => v + R); lo[k] = at[k] - half - 0.2; hi[k] = at[k] + half + 0.2;
  const inner = R - 0.42 - rim * 0.75;
  s.fill(lo, hi, (...v) => {
    const p = v[e] - at[e], q = v[f] - at[f], l = abs(v[k] - at[k]), r = hypot(p, q), t = atan2(q, p);
    const tooth = cos((t - phase) * teeth) > (r > R - 0.2 ? 0.25 : 0.02);
    if (r > (tooth ? R : R - 0.42)) return 0;
    if (r < 0.24 * R) return l < half + 0.18 ? (r < 0.09 * R ? 6 : 5) : 0;
    if (r < 0.33 * R) return l < half + 0.05 ? 7 : 0;
    if (bolts && l < half + 0.07 && r > inner && r < R - 0.42 && hypot((mod((t - phase) * spokes / (2 * PI) + 0.5, 1) - 0.5) * 2 * PI * r / spokes, r - (inner + R - 0.42) / 2) < 0.13) return 8;
    if (l > half) return 0;
    if (r > R - 0.42) return r > R - 0.1 ? 2 : 1;
    if (r > inner) return r > R - 0.52 || r < inner + 0.1 ? 3 : 4;
    return l < half * 0.6 && abs(sin(((t - phase) * spokes) / 2)) * r * (2 / spokes) * 2 < 0.36 ? 9 : 0;
  }, (x, y, z, what, i, j, m) => {
    const c = [i, j, m], p = c[e], q = c[f], n = hash(p >> 1, q >> 1, 3, 7), worn = smoothNoise(p / 7, q / 7, 21);
    if (what === 6) return shine(STEEL[0]); if (what === 5) return shine(hub[n < 0.3 ? 3 : 2], 0.45); if (what === 7) return shine(tones[n < 0.4 ? 0 : 1]); if (what === 8) return shine(hub[3], 0.5);
    if (what === 2) return shine(tones[n < 0.5 ? 4 : 3], 0.45); if (what === 3) return shine(tones[n < 0.35 ? 4 : 3], 0.45); if (what === 9) return shine(tones[worn > 0.6 ? 0 : n < 0.4 ? 1 : 2]);
    return shine(tones[what === 1 ? (n < 0.4 ? 1 : 2) : worn > 0.62 ? 1 : n < 0.25 ? 1 : 2]);
  });
}
/** The phase a second wheel needs so its teeth fall between those of the first, which lies the other way along `angle`. */
const meshed = (angle, phase, n1, n2) => angle + PI - (0.5 - mod((n1 * (angle - phase)) / (2 * PI), 1)) * ((2 * PI) / n2);

/** A thin spoked wheel, as over a mine shaft. */
function pulley(s, axis, at, R, { spokes = 8, tones = STEEL, thick = 0.18 } = {}) {
  const k = "xyz".indexOf(axis), [e, f] = [[1, 2], [0, 2], [0, 1]][k], lo = at.map((v) => v - R), hi = at.map((v) => v + R); lo[k] = at[k] - 0.2; hi[k] = at[k] + 0.2;
  s.fill(lo, hi, (...v) => { const p = v[e] - at[e], q = v[f] - at[f], l = abs(v[k] - at[k]), r = hypot(p, q); return r > R ? 0 : r > R - 0.17 ? (l < thick / 2 ? 2 : 0) : r < 0.17 ? 3 : l < 0.05 && abs(sin((atan2(q, p) * spokes) / 2)) * r * (2 / spokes) < 0.045 ? 1 : 0; }, (x, y, z, what, i, j, m) => (what === 3 ? shine(BRASS[3], 0.5) : beaten(tones[what === 2 ? 3 : 4], i, j, m)));
}
/** A pipe through a row of points (each leg along x, y or z), with collars at its ends and joints. */
function pipe(s, points, r = 0.2, tones = COPPER) {
  const skin = (x, y, z, _, i, j, k) => beaten(tones[2], i, j, k, { gloss: 0.45 }), bright = (x, y, z, _, i, j, k) => beaten(tones[3], i, j, k, { gloss: 0.5 });
  for (let n = 1; n < points.length; n++) {
    const a = points[n - 1], b = points[n], axis = [0, 1, 2].reduce((m, i) => (abs(b[i] - a[i]) > abs(b[m] - a[m]) ? i : m), 0), from = min(a[axis], b[axis]), to = max(a[axis], b[axis]), name = "xyz"[axis], parts = max(1, round((to - from) / 1.5));
    s.drum(name, a, r, from, to, skin);
    for (let i = 0; i <= parts; i++) { const c = clamp(from + ((to - from) * i) / parts, from + (i === 0 ? r + 0.12 : 0), to - (i === parts ? r + 0.12 : 0)); s.drum(name, a, r + 0.08, c - 0.07, c + 0.07, bright); }
  }
  for (const c of points.slice(1, -1)) s.ball(c, r + 0.05, skin);
}
const boardsOf = (tones, along, across, seed = 1) => { const row = floor(across / 4), n = hash(along >> 2, across, row + seed); return tones[mod(across, 4) === 3 ? 0 : mod(along + row * 7, 23) === 0 ? 0 : n < 0.3 ? 1 : n < 0.85 ? 2 : 3]; };
const TIMBER = ["#3a2a1a", "#6b4c2e", "#805d39", "#957048"], DARKWOOD = ["#241910", "#45311f", "#553d28", "#654a32"];
/** A four-wheeled wagon standing along x, its middle on the ground at `at`. */
function wagon(s, [x, y, z], long, wide, { tones = TIMBER, shaft = -1 } = {}) {
  const h = long / 2, w2 = wide / 2, wood = (a, b, c, _, i, j, k) => boardsOf(tones, i, k), floorWood = (a, b, c, _, i, j) => boardsOf(tones, i, j);
  s.box([x - h, y - w2, z + 0.62], [x + h, y + w2, z + 0.78], floorWood); for (const o of [-w2, w2 - 0.1]) s.box([x - h, y + o, z + 0.78], [x + h, y + o + 0.1, z + 1.1], wood); for (const o of [-h, h - 0.1]) s.box([x + o, y - w2, z + 0.78], [x + o + 0.1, y + w2, z + 1.1], (a, b, c, _, i, j, k) => boardsOf(tones, j, k));
  for (const o of [-h * 0.62, h * 0.62]) for (const q of [-w2 - 0.12, w2 + 0.12]) s.fill([x + o - 0.5, y + q - 0.07, z], [x + o + 0.5, y + q + 0.07, z + 1], (a, b, c) => { const p = a - x - o, r = c - z - 0.48, d = hypot(p, r), t = atan2(r, p); return d < 0.48 && (d > 0.36 || d < 0.12 || abs(sin(t * 3)) * d < 0.05) ? (d > 0.42 ? 2 : 1) : 0; }, (a, b, c, what) => (what === 2 ? shine(STEEL[2]) : tones[2]));
  if (shaft) s.rod([x + shaft * h, y, z + 0.6], [x + shaft * (h + 1.1), y, z + 0.25], 0.06, tones[1]);
}
/** A dial with a pale glowing face and a needle, facing `out` (a direction along the ground). */
function dial(s, at, out, r, { needle = 0.8, ring = BRASS } = {}) {
  const n = unit(out), e = [-n[1], n[0], 0];
  s.fill(at.map((v) => v - r - 0.2), at.map((v) => v + r + 0.2), (x, y, z) => { const v = [x - at[0], y - at[1], z - at[2]], l = dot(v, n), p = dot(v, e), h = hypot(p, v[2]); if (l < -0.25 || l > 0.12 || h > r) return 0; if (h > r - 0.11) return 1; if (l > 0.03) return 0; const a = atan2(v[2], p), hand = p * cos(needle) + v[2] * sin(needle); return (hand > -0.06 && hand < r * 0.66 && abs(-p * sin(needle) + v[2] * cos(needle)) < 0.045) || h < 0.08 ? 2 : h > r * 0.62 && abs(sin(a * 4)) < 0.2 ? 2 : 3; },
    (x, y, z, what) => (what === 1 ? shine(ring[3], 0.5) : what === 2 ? "#2a2018" : { c: "#e8d8b0", glow: 0.7, glowColour: "#ffd79a" }));
}
/** A lit window fixed to the outside of a wall: `axis` is the way the wall faces, `at` the middle of its sill. */
function litWindow(s, axis, at, wide, tall, { frame = COPPER, arch = true, bars = 2, glow = 1.6, colour = "#ffa844" } = {}) {
  const k = axis === "x" ? 0 : 1, e = 1 - k, r = wide / 2, lo = [...at], hi = [...at]; lo[e] -= r + 0.2; hi[e] += r + 0.2; lo[2] -= 0.15; hi[2] += tall + 0.15; hi[k] += 0.25;
  s.fill(lo, hi, (...v) => { const p = v[e] - at[e], q = v[2] - at[2], l = v[k] - at[k], top = tall - r; if (q < 0) return abs(p) < r + 0.18 && l < 0.24 ? 1 : 0; const d = arch && q > top ? hypot(p, q - top) : max(abs(p), q > tall ? 9 : 0); if (d > r + 0.1 || q > tall + 0.1) return 0; if (d > r - 0.06 || (!arch && q > tall - 0.06)) return l < 0.18 ? 1 : 0; return abs(mod(p / wide * bars + 0.5, 1) - 0.5) > 0.5 - 0.055 * bars / wide || abs(q - top) < 0.05 || abs(q - top / 2) < 0.04 ? (l < 0.12 ? 1 : 0) : l < 0.06 ? 2 : 0; },
    (x, y, z, what, i, j, m) => (what === 1 ? shine(frame[1 + (hash(i, j, m) < 0.4 ? 1 : 0)]) : { c: "#6a4a24", glow: glow * (1.1 - (z - at[2]) / tall * 0.35), glowColour: hash(i >> 2, j >> 2, m >> 2) < 0.3 ? "#ffc574" : colour, gloss: 0.15, rough: 0.1 }));
}

/** A plain lit window of `cols` panes in a thin frame with a sill, standing on a wall that faces x or y. */
function casement(s, axis, at, wide, tall, cols, tones, { glow = 1.25, colour = "#ffac48" } = {}) {
  const k = axis === "x" ? 0 : 1, e = 1 - k, lo = [...at], hi = [...at]; lo[e] -= wide / 2 + 0.15; hi[e] += wide / 2 + 0.15; lo[2] -= 0.15; hi[2] += tall + 0.1; hi[k] += 0.25;
  s.fill(lo, hi, (...v) => { const p = v[e] - at[e] + wide / 2, q = v[2] - at[2], l = v[k] - at[k]; if (q < 0) return l < 0.22 ? 1 : 0; if (p < -0.09 || p > wide + 0.09 || q > tall + 0.09) return 0; if (p < 0 || p > wide || q > tall) return l < 0.15 ? 1 : 0; const m = mod(p, wide / cols); return m < 0.035 || m > wide / cols - 0.035 || abs(q - tall * 0.55) < 0.035 ? (l < 0.12 ? 1 : 0) : l < 0.06 ? 2 : 0; }, (x, y, z, what, i, j, m) => (what === 1 ? shine(tones[1 + (hash(i, j, m) < 0.4 ? 1 : 0)]) : { c: "#6a4a24", glow: round(glow * (1.15 - ((z - at[2]) / tall) * 0.4) * 20) / 20, glowColour: colour, gloss: 0.15, rough: 0.1 }));
}

/** Soft puffs of steam: balls of pale cubes. */
const steam = (s, puffs, tones = ["#aab6c8", "#c3cede", "#dbe4f0"]) => { for (const [x, y, z, r] of puffs) s.fill([x - r * 1.1, y - r * 1.1, z - r], [x + r * 1.1, y + r * 1.1, z + r], (a, b, c) => hypot((a - x) / r, (b - y) / r, (c - z) / (r * 0.84)) + (smoothNoise3(a * 2.4, b * 2.4, c * 2.4, 3) - 0.5) * 0.42 < 0.98, (a, b, c, _, i, j, k) => tones[clamp(floor(1.1 + ((c - z) / r) * 1.3 + smoothNoise3(i / 5, j / 5, k / 5, 6) * 0.8 + hash(i >> 1, j >> 1, k >> 1) * 0.5), 0, 2)], { grain: 2 }); };

/** A six-sided crystal from `at` along `lean`, `long` blocks to its tip. Facets that look left are paler; edges and tip shine. */
const VIOLET = ["#1d0f45", "#33197a", "#4e2ba8", "#6d45cf", "#9068ea", "#b896fb", "#dcc8ff", "#f8f2ff"];
function crystal(s, at, lean, long, r, { tones = VIOLET, glow = 1, colour = "#7a3cff", tip = 1.5, turn = 0.3, group = 1 } = {}) {
  const n = unit(lean), e = unit(cross(n, abs(n[2]) < 0.9 ? [0, 0, 1] : [0, 1, 0])), f = cross(n, e), end = [0, 1, 2].map((i) => at[i] + n[i] * long), cache = new Map(), light = unit([-0.35, 0.85, 0.35]);
  const lo = [0, 1, 2].map((i) => min(at[i], end[i]) - r * 1.1), hi = [0, 1, 2].map((i) => max(at[i], end[i]) + r * 1.1);
  const bright = [0, 1, 2, 3, 4, 5].map((i) => { const a = turn + (i * PI) / 3, d = [0, 1, 2].map((k) => e[k] * cos(a) + f[k] * sin(a)); return 0.5 + 0.5 * dot(d, light); }), seed = round(at[0] * 31 + at[1] * 17 + long * 7);
  s.fill(lo, hi, (x, y, z) => {
    const p = [x - at[0], y - at[1], z - at[2]], t = dot(p, n); if (t < 0 || t > long) return 0;
    const u = dot(p, e), v = dot(p, f), wide = r * min(1, (long - t) / (r * tip)); let best = -9, next = -9, side = 0;
    for (let i = 0; i < 6; i++) { const a = turn + (i * PI) / 3, d = u * cos(a) + v * sin(a); if (d > best) { next = best; best = d; side = i; } else if (d > next) next = d; }
    if (best > wide * 0.88) return 0;
    const capAt = long - r * tip, edge = best - next < min(0.09, 0.02 + r * 0.055) || (r > 0.4 && abs(t - capAt) < 0.05) ? 1 : 0, cap = t > capAt ? 1 : 0;
    const plane = r > 0.5 && mod(t * 0.9 + side * 0.37 + (u - v) * 0.5 + seed * 0.13, 1.9) < 0.07 ? 1 : 0;
    return 1 + side + 6 * clamp(floor((t / long) * 10), 0, 9) + 60 * edge + 120 * cap + 240 * plane;
  }, (x, y, z, what, i, j, k) => {
    const speck = hash(i >> 2, j >> 2, k >> 2, 5), flaw = speck < 0.04 ? 1 : speck > 0.95 ? 2 : 0, id = what * 3 + flaw; let p = cache.get(id); if (p) return p;
    const code = what - 1, side = code % 6, level = (floor(code / 6) % 10) / 9, edge = floor(code / 60) % 2, cap = floor(code / 120) % 2, plane = floor(code / 240), lit = bright[side];
    const heat = clamp(0.1 + level * 0.9 + lit * 2.5 + edge * 1.7 + cap * (0.2 + lit * 0.9) + plane * 0.6 + (flaw === 1 ? 0.5 : flaw === 2 ? -0.5 : 0), 0, 7.2), c = blend(tones[floor(heat)], tones[min(7, floor(heat) + 1)], round((heat % 1) * 3) / 3);
    p = { c, gloss: 0.4, rough: 0.12, glow: round(glow * (0.03 + (1 - level) ** 2 * 0.34 + lit * lit * 0.5 + edge * 0.6 + cap * lit * 0.2 + plane * 0.1 + (flaw === 1 ? 0.08 : 0)) * 40) / 40, glowColour: edge ? blend(colour, c, 0.4) : colour, group };
    cache.set(id, p); return p;
  });
}
/** A tub on wheels heaped with glowing stones; `heading` is the angle it faces along the ground. */
function tub(s, [x, y, z], heading, colour, tones = VIOLET) {
  const c = cos(heading), n = sin(heading);
  s.fill([x - 0.9, y - 0.9, z], [x + 0.9, y + 0.9, z + 1], (a, b, h) => { const p = (a - x) * c + (b - y) * n, q = -(a - x) * n + (b - y) * c, up = h - z; if (up < 0.26) return hypot(abs(p) - 0.32, up - 0.13) < 0.14 && abs(abs(q) - 0.3) < 0.06 ? 3 : up > 0.12 && abs(p) < 0.5 && abs(q) < 0.2 ? 3 : 0; const long = 0.5 + (up - 0.26) * 0.28, wide = 0.34 + (up - 0.26) * 0.2; if (up > 0.86 || abs(p) > long || abs(q) > wide) return 0; if (up > 0.6 && abs(p) < long - 0.08 && abs(q) < wide - 0.08) return up < 0.74 ? 4 : 0; return up > 0.78 ? 2 : 1; },
    (a, b, h, what, i, j, k) => (what === 4 ? { c: colour, glow: 1.4 + hash(i >> 1, j >> 1, 2) * 1.2, glowColour: colour } : what === 3 ? shine(STEEL[0]) : beaten(STEEL[what === 2 ? 4 : 2], i, j, k, { gloss: 0.4, spread: 0.1 })));
  for (let i = 0; i < 6; i++) { const p = (hash(i, 1, 61) - 0.5) * 0.7, q = (hash(i, 2, 61) - 0.5) * 0.4; crystal(s, [x + p * c - q * n, y + p * n + q * c, z + 0.6], [hash(i, 3) - 0.5, hash(i, 4) - 0.5, 1], 0.45 + hash(i, 5) * 0.35, 0.13 + hash(i, 6) * 0.06, { tones, colour, glow: 1.5 }); }
}

/* ── 1. Gearworks ──────────────────────────────────────────────────────── */

export const gearworks = {
  title: "Copper gearworks",
  seed: 11,
  build(w) {
    const g = land(w, { a: 14.8, b: 8.4, depth: 5, top: "autumnTurf", core: "deep", keep: [{ x: -3, y: -3, r: 6.5 }, { x: 6, y: -6, r: 3 }, { x: -3, y: 4, r: 3.4 }], height: (x, y, s) => (s < 0.24 + (smoothNoise(x / 2, y / 2, 5) - 0.5) * 0.3 && x - y < -4 && x + y > -5 ? -1 : 0) });
    const s = new Sculpture(w, "gearworks"), mid = -3.5, up = 5, T = -4; // middle of the long vault; where the vaults spring; middle of the cross vault
    // Cobbled yard
    for (let x = -10; x <= 11; x++) for (let y = -11; y <= 8; y++) { const z = g(x, y); if (z === null || w.get(x, y, z - 1) !== "autumnTurf") continue; const d = max(-9.6 - x, x - 8.6, y - (x < 0 ? 1.5 : 4.5)) + (smoothNoise(x / 1.7, y / 1.7, 4) - 0.5) * 2.4; if (d < 0) w.set(x, y, z - 1, hash(x, y, 1) < 0.3 ? "gravel" : hash(x, y, 2) < 0.25 ? "mossCobble" : "cobble"); }
    // A stone basin under the great gear
    w.box(-8, 1, 0, 0, 4, 0, "darkHewn"); w.box(-7, 1, -1, -1, 3, 0, "water"); w.box(-7, 1, -2, -1, 3, -2, "gravel"); for (let x = -8; x <= 0; x++) w.set(x, 4, 1, slab("darkHewn")); for (let y = 2; y <= 3; y++) { w.set(-8, y, 1, slab("darkHewn")); w.set(0, y, 1, slab("darkHewn")); }

    // Walls: a dark stone footing, brick between copper posts
    w.box(-9, -7, 1, 2, -1, 1, "darkHewn"); w.box(-9, -7, 2, 2, -1, 4, "brick", { hollow: true });
    w.box(-7, 0, 1, -2, 0, 1, "darkHewn"); w.box(-7, 0, 2, -2, 0, 4, (x, y, z) => (hypot(x + 0.5 - T, z + 0.5 - 4.2) < 2.9 ? null : "brick"));
    const pillar = (x, y, z0, z1) => s.fill([x - 0.45, y - 0.45, z0], [x + 0.45, y + 0.45, z1], (a, b, c) => { const wide = c < z0 + 0.35 || c > z1 - 0.3 ? 0.45 : c < z0 + 0.5 || c > z1 - 0.45 ? 0.38 : 0.3; return abs(a - x) < wide && abs(b - y) < wide ? (wide > 0.31 ? 2 : 1) : 0; }, (a, b, c, what, i, j, k) => (what === 2 ? beaten(COPPER[3], i, j, k) : smoothNoise(k / 7, (i + j) / 3, 8) > 0.7 ? beaten(COPPER[2], i, j, k) : beaten(PATINA[2], i, j, k, { gloss: 0.2, spread: 0.1 })));
    for (const [x, y] of [[3.1, 0.1], [3.1, -7], [-9.1, 0.1], [-1, 1.1], [-7, 1.1], [3.1, -5.4], [3.1, -1.6]]) pillar(x, y, 1, 5);

    // Two crossing vaults of green copper with standing seams
    const roofSkin = (along) => (x, y, z, what, i, j, k) => { const [l, c] = along === "x" ? [x, y - mid] : [y, x - T], a = round(atan2(z - up, c) * 3.6 * 16), n = smoothNoise(l * 1.6, a / 11, 3) * 0.7 + smoothNoise(l * 5, a / 40, 5) * 0.3; return what === 2 ? beaten(COPPER[2], i, j, k) : shine(n > 0.71 ? COPPER[2] : n > 0.66 ? PATINA[0] : PATINA[(what === 3 ? 3 : mod(a, 22) < 1 ? 0 : 1) + (hash(i >> 1, a >> 1, 2) < 0.35 ? 1 : 0)], 0.15, 0.4); };
    const vault = (l0, l1, r0) => (l, c, z) => { const r = hypot(c, z - up), end = l > l1 - 0.3, seam = mod(l - l1, 1.1) < 0.14; if (z < up - 0.35 || r < r0 - 0.12) return 0; if (z < up) return abs(c) > r0 - 0.1 && abs(c) < r0 + 0.42 && l < l1 ? 2 : 0; return r < r0 + (end ? 0.52 : seam ? 0.42 : 0.28) ? (end ? 2 : seam ? 3 : 1) : 0; };
    const long = vault(-9.3, 3.55, 3.5), short = vault(-3.5, 1.5, 3);
    s.fill([-9.3, mid - 4.1, up - 0.4], [3.55, mid + 4.1, up + 4.1], (x, y, z) => long(x, y - mid, z), roofSkin("x"), { grain: 2 });
    s.fill([T - 3.6, mid, up - 0.4], [T + 3.6, 1.5, up + 3.6], (x, y, z) => (hypot(y - mid, z - up) < 3.6 && z > up - 0.3 && y < 0 ? 0 : short(y, x - T, z)), roofSkin("y"), { grain: 2 });

    // Fan windows of amber glass in both ends, with the shadows of the works moving behind them
    const cog = (p, q, r, n) => { const h = hypot(p, q); return h < r + (cos(atan2(q, p) * n) > 0 ? 0.2 : 0) && (h > r * 0.62 || h < r * 0.25 || abs(sin(atan2(q, p) * 2)) * h < 0.14); };
    const fan = (r, p, q, d) => { const h = hypot(p, q), t = atan2(q, p); if (h > r || q < 0) return 0; const bar = h > r - 0.2 || h < r * 0.2 || abs(h - r * 0.6) < 0.075 || abs(sin(t * 4.5)) * h < 0.17 || q < 0.18; return bar ? (d < 0.42 ? 1 : 0) : d < 0.2 ? 2 : 0; };
    const amber = (r, p, q, dark) => ({ c: "#6a4a24", glow: round((1.75 - hypot(p, q) * (0.8 / r) - (hash(floor(p * 1.6 + 9), floor(q * 1.6)) - 0.5) * 0.35) * (dark ? 0.42 : 1) * 20) / 20, glowColour: dark ? "#ff8a2c" : hash(floor(p * 5), floor(q * 5), 2) < 0.3 ? "#ffc069" : "#ffa640", gloss: 0.15, rough: 0.1 });
    s.fill([2.55, -7, up], [3, 0, up + 3.5], (x, y, z) => fan(3.42, y - mid, z - up, x - 2.55), (x, y, z, what, i, j, k) => (what === 1 ? shine(COPPER[1 + (hash(j, k, 1) < 0.35 ? 1 : 0)]) : amber(3.42, y - mid, z - up, cog(y - mid - 1.3, z - up - 1.1, 1.05, 9) || cog(y - mid + 1.15, z - up - 0.75, 1.2, 10))));
    s.fill([T - 3, 0.5, 2], [T + 3, 1, up + 3], (x, y, z) => { const p = x - T, q = z - 4.2; return z < up && hypot(p, q) > 2.75 ? 0 : fan(2.75, p, abs(q) + 0.2, y - 0.5); }, (x, y, z, what, i, j, k) => (what === 1 ? shine(COPPER[1 + (hash(i, k, 1) < 0.35 ? 1 : 0)]) : { ...amber(2.75, x - T, z - 4.2), glow: round((2.7 - hypot(x - T, z - 4.2) * 0.42) * 20) / 20 }));
    s.fill([T - 3, 0.4, 2], [T + 3, 0.98, 5], (x, y, z) => hypot(x - T, z - 4.2) >= 2.75, true, { like: "brick" });
    litWindow(s, "x", [3, -6.2, 2.3], 0.8, 1.7); litWindow(s, "x", [3, -0.78, 2.3], 0.8, 1.7);

    // The great gear dips into the cooling pond; two more take the turn to the shaft
    const G = 1.5, A = [T, G, 4], B = [0.95, G, 5.25], D = [1.72, G, 2.56], ab = atan2(B[2] - A[2], B[0] - A[0]), bd = atan2(D[2] - B[2], D[0] - B[0]), pb = meshed(ab, ab, 22, 13);
    wheel(s, "y", A, 3.35, 22, { phase: ab, thick: 0.6 }); wheel(s, "y", B, 2.05, 13, { phase: pb, thick: 0.6, tones: BRASS, hub: COPPER, spokes: 5 }); wheel(s, "y", D, 1.1, 7, { phase: meshed(bd, pb, 13, 7), thick: 0.5, spokes: 4 });
    s.drum("y", [B[0], 0, B[2]], 0.22, -0.2, 1.3, shine(STEEL[3])); s.drum("y", [D[0], 0, D[2]], 0.18, -0.2, 1.3, shine(STEEL[3]));

    // Door under a copper canopy, and a hoist at the point of the gable
    s.fill([2.9, -5, 1], [3.22, -2, 4.1], (x, y, z) => { const p = y - mid, q = z - 2.6, r = q > 0 ? hypot(p, q) : abs(p); if (r > 1.45) return 0; if (r > 1.22 || abs(q) < 0.08) return 2; return x < 3.1 ? (q > 0 ? (abs(sin(atan2(q, p) * 3)) * r < 0.09 ? 2 : 3) : abs(p) < 0.05 ? 4 : 1) : 0; }, (x, y, z, what, i, j, k) => (what === 2 ? shine(BRASS[2 - (hash(j, k) < 0.4 ? 1 : 0)]) : what === 3 ? { c: "#6a4a24", glow: 1.6, glowColour: "#ffb14e" } : what === 4 ? shine(STEEL[0]) : plated(PATINA, j, k, { wide: 10, tall: 9, gloss: 0.15 })));
    s.fill([3, -5.6, 4], [5, -1.4, 5], (x, y, z) => { const h = 4.85 - (x - 3) * 0.3; return z < h && z > h - 0.16 + (mod(y, 0.5) < 0.1 ? -0.0 : 0.05) ? (mod(y, 0.5) < 0.12 || x > 4.85 ? 2 : 1) : 0; }, (x, y, z, what, i, j) => (x > 4.85 ? beaten(COPPER[3], i, j, 0) : beaten(PATINA[what === 2 ? 0 : 2], i, j, 0, { gloss: 0.2 })));
    for (const y of [-5.3, -1.7]) s.rod([3.2, y, 3.5], [4.8, y, 4.3], 0.07, shine(BRASS[2]));
    s.box([2.6, mid - 0.14, 8.62], [5, mid + 0.14, 8.9], (x, y, z, _, i, j, k) => shine(STEEL[hash(i, k) < 0.4 ? 1 : 2])); s.rod([4.7, mid, 8.7], [4.7, mid, 7.8], 0.05, (x, y, z, _, i, j, k) => (k % 3 ? shine(STEEL[4]) : shine(STEEL[1]))); wheel(s, "x", [4.7, mid, 7.05], 0.85, 9, { thick: 0.3, spokes: 4, tones: STEEL, hub: BRASS, bolts: false, rim: 0.4 });

    // Boilers, fed and joined by pipes
    const boiler = (x, y, r, h, tones) => {
      s.drum("z", [x, y, 0], r + 0.2, 1, 1.5, true, { grain: 2, like: "darkHewn" });
      s.drum("z", [x, y, 0], r, 1.5, h, (a, b, c, _, i, j, k) => { const t = atan2(b - y, a - x), p = round(t * r * 16), front = abs(mod(t - PI / 4 + PI, 2 * PI) - PI) * r, q = c - 1.7; if (front < 0.62 && q > 0 && q < 0.95 - max(0, front - 0.3)) return front > 0.5 || q > 0.84 || q < 0.1 ? shine(STEEL[1]) : mod(round(front * 16), 4) === 0 ? shine(STEEL[0]) : { c: "#c2571c", glow: 2.6 - q * 1.2, glowColour: q < 0.45 ? "#ffa03c" : "#ff7424" }; const n = smoothNoise(p / 9, k / 6, 13); return n > 0.76 && tones === COPPER ? shine(PATINA[2], 0.15) : plated(tones, p, k, { wide: 18, tall: 20 }); }, { grain: 1 });
      for (const z of [1.55, 1.55 + (h - 1.55) / 2, h - 0.05]) s.drum("z", [x, y, 0], r + 0.1, z, z + 0.18, (a, b, c, _, i, j, k) => shine(BRASS[hash(i, j, k) < 0.35 ? 3 : 2], 0.45));
      s.ball([x, y, h + 0.1], [r, r, r * 0.6], (a, b, c, _, i, j, k) => beaten(tones[2], i, j, k, { gloss: 0.4 })); dial(s, [x + r * 0.7071, y + r * 0.7071, h - 0.62], [1, 1, 0], 0.38);
    };
    boiler(6.3, -7, 1.55, 5.4, COPPER); boiler(8.3, -3.8, 1.2, 4, BRASS);
    pipe(s, [[6.3, -7, 6.1], [6.3, -7, 7.2], [4.1, -7, 7.2], [4.1, -7, 4.5], [3, -7, 4.5]], 0.2); pipe(s, [[8.3, -3.8, 4.6], [8.3, -3.8, 5.4], [8.3, -7, 5.4], [7.6, -7, 5.4]], 0.17); pipe(s, [[8.3, -7, 2.2], [8.3, -4.8, 2.2]], 0.24, PATINA);
    s.rod([6.9, -7.6, 5.6], [6.9, -7.6, 7.2], 0.1, shine(BRASS[2])); steam(s, [[7, -7.7, 7.6, 0.35], [7.4, -8, 8.1, 0.5], [8.1, -8.4, 8.5, 0.42]]);
    pipe(s, [[-9.4, 0.5, 5.2], [-9.4, 0.5, 1.4], [-9.4, 1.6, 1.4]], 0.18, PATINA);

    // Chimneys
    for (const [x, y, r, h] of [[-8, -5.6, 0.95, 11.2], [0.2, -5.7, 0.82, 10.3]]) {
      s.fill([x - 2, y - 2, 6], [x + 2, y + 2, h], (a, b, c) => { const d = hypot(a - x, b - y), wide = r * (1.18 - (c - 6) * 0.045) + (c > h - 0.5 ? 0.3 : c > h - 0.8 ? 0.16 : 0) + (abs(c - h + 1.9) < 0.13 ? 0.12 : 0); return d < wide ? (c > h - 0.7 && d < r * 0.68 ? 0 : c > h - 0.8 || abs(c - h + 1.9) < 0.13 ? 2 : 1) : 0; }, (a, b, c, what, i, j, k) => (what === 2 ? shine(COPPER[2 + (hash(i, j, k) < 0.3 ? 1 : 0)]) : true), { like: "brick" });
      steam(s, [[x + 0.2, y, h + 0.5, 0.65], [x + 0.9, y - 0.5, h + 1.1, 0.9], [x + 2.1, y - 1.3, h + 1.5, 1], [x + 3.5, y - 2.2, h + 1.7, 0.7]]);
    }
    // An old wheel, long out of use, half sunk in the lawn
    { const O = [-5.6, 8.1, 0.75], rust = ["#3f2418", "#6a3a24", "#7e482c", "#935a38", "#a87048"]; wheel(s, "y", O, 2.15, 14, { phase: 0.2, thick: 0.5, tones: rust, hub: PATINA, spokes: 5, bolts: false }); for (let i = 0; i < 26; i++) { const a = 0.35 + hash(i, 1, 7) * 2.5, r = 1.5 + hash(i, 2, 7) * 0.55; s.ball([O[0] + cos(a) * r, O[1] + 0.27, O[2] + sin(a) * r], [0.14 + hash(i, 3, 7) * 0.12, 0.07, 0.12 + hash(i, 4, 7) * 0.1], (x, y, z, _, p, q, k) => ["#4a5a22", "#66772e", "#86943c", "#a8ad4c"][floor(hash(p >> 1, q, k >> 1) * 3.99)]); } }
    // Spare parts in the yard, and a wagon loaded with ingots and a new wheel
    wagon(s, [-3.4, 6.2, 1], 2.6, 1.3); wheel(s, "y", [-3.9, 6.1, 2.55], 0.85, 9, { thick: 0.26, spokes: 4, tones: BRASS, hub: COPPER, rim: 0.4, bolts: false }); for (const [x, y, z] of [[-2.8, 5.8, 1.78], [-2.8, 6.3, 1.78], [-2.75, 6.05, 1.96]]) s.box([x - 0.3, y - 0.2, z], [x + 0.35, y + 0.2, z + 0.18], (a, b, c, _, i, j, k) => beaten(COPPER[4], i, j, k, { gloss: 0.6 }));
    wheel(s, "z", [5.2, 3.6, 1.12], 1.6, 14, { thick: 0.34, phase: 0.1 }); wheel(s, "x", [4.35, -0.55, 1.85], 0.95, 10, { thick: 0.3, spokes: 4, tones: BRASS, hub: COPPER, rim: 0.5, bolts: false });
    s.done();
    w.light(4.7, -6, 6.3, { power: 6 }); w.light(4.7, -1, 6.3, { power: 6 }); w.light(T, 3.4, 1.7, { power: 4, colour: "#ff9c48" }); w.light(T, 1.02, 7.6, { power: 2.5 }); w.light(8.4, -5.4, 2.4, { power: 5, colour: "#ff8a3c" }); w.light(10, -2.4, 2.2, { power: 3.5, colour: "#ff8a3c" });
    w.lantern(4, -4, 3, { hang: true });
    w.lamppost(2, 5, g(2, 5) ?? 1, 2); w.lamppost(-8, 2, g(-8, 2) ?? 1, 2);
    for (const [x, y, n] of [[7, 0, "crate"], [8, 0, "crate"], [8, -1, "barrel"], [6, 1, "barrel"], [10, -6, "crate"]]) if (g(x, y) !== null) w.set(x, y, g(x, y), n); w.set(7, 0, (g(7, 0) ?? 1) + 1, "crate");
    w.tree(-10, 3, g(-10, 3) ?? 1, { kind: "autumn", tall: 4 });
    w.scatter(g, ["dryGrass", "dryGrass", "flowerYellow"], 0.25); w.hangings(g, 0.25);
  },
};

/* ── 2. Crystal mine ───────────────────────────────────────────────────── */

export const crystalmine = {
  title: "Crystal mine under the hill",
  seed: 23,
  build(w) {
    const violet = defineBlock("workshops-violet-ore", { all: (x, y) => { for (const [a, b, r] of [[4, 4, 2.4], [11, 6, 1.8], [6, 12, 1.9], [13, 13, 1.4]]) { const d = abs(x - a) + abs(y - b) * 0.8; if (d < r) return { p: { c: ["#d9bcff", "#a274ee", "#6a3fc0"][floor(d)], glow: 0.5, glowColour: "#9a63ff", gloss: 0.3, rough: 0.2 }, h: 1.4 }; } return { p: { c: ["#262a34", "#303542", "#3b4150", "#474e5f"][min(3, floor(smoothNoise(x / 3, y / 2, 4) * 3 + hash(x, y, 3) * 1.4))] }, h: hash(x, y, 5) }; } });
    // The hill keeps its back. Its front is cut away, and in the middle the shaft is cut open too, down to a ledge
    const brink = (x, y) => min(x, y) + (smoothNoise(x / 2.3, y / 2.3, 5) - 0.5) * 1.5, TOP = 5, LOW = -5, away = (x, y) => hypot(x - 0.5, y - 0.5) + (smoothNoise(x / 1.8, y / 1.8, 15) - 0.5) * 1.4;
    const g = land(w, {
      a: 14, b: 7.8, ragged: 0.3, cut: (x, y) => x > 0 && y > 0 && away(x, y) > 5,
      height: (x, y) => (brink(x, y) < -4.3 ? TOP : x > 0 && y > 0 ? LOW : max(x, y) + (smoothNoise(x / 1.6, y / 1.6, 3) - 0.5) * 2 > 7 ? -1 : 0),
      keel: (x, y, s) => (x > 0 && y > 0 ? 7.6 - away(x, y) * 0.3 : min(x, y) < -4 ? 2 + s * 4 : 9 - hypot(x - 1, y - 1) * 0.8 + (hash(x, y, 4) - 0.5) * 2),
      stuff: (x, y, z, below, up) => { if (up === TOP) return below === 0 ? "turf" : below === 1 || (below === 2 && hash(x, y, 7) < 0.55) ? "dirt" : hash(x, y, z, 8) < 0.04 ? violet : z > 1 + smoothNoise(x / 3, y / 3, 6) * 2 ? "rock" : "deep"; return below > 0 && hash(x, y, z, 9) < 0.05 ? violet : below === 0 && smoothNoise(x / 1.9, y / 1.9, 11) > 0.6 ? "gravel" : z > -2 - smoothNoise(x / 3, y / 3, 8) * 2 ? "rock" : "deep"; },
    });
    // Undercut the turf so it hangs over the cavern
    for (const { x, y, z } of g.cells()) if (z === TOP + 1 && (brink(x + 1, y) >= -4.3 || brink(x, y + 1) >= -4.3) && hash(x, y, 13) < 0.7) for (let k = 1; k <= 3; k++) w.set(x, y, k, null);

    const s = new Sculpture(w, "crystalmine");
    // Crystals as big as houses, bursting out of the corner of the cavern
    crystal(s, [-2.4, -2.4, 0.3], [0.04, 0.05, 1], 10, 2, { turn: 0.26 });
    crystal(s, [-3.6, 0.4, 0.3], [-0.12, 0.4, 1], 6.8, 1.35, { turn: 0.1 }); crystal(s, [0.4, -3.6, 0.3], [0.45, -0.1, 1], 7.4, 1.4, { turn: 0.5 });
    crystal(s, [-5.4, -4.8, 4], [-0.28, -0.05, 1], 6, 1.15, { turn: 0.2 }); crystal(s, [-4.6, -5.8, 4], [0.1, -0.3, 1], 4.4, 0.8);
    crystal(s, [-1, -0.8, 0.3], [0.3, 0.42, 0.8], 4, 0.85, { turn: 0.4 }); crystal(s, [-2.6, 0, 0.3], [0.05, 0.5, 0.8], 3, 0.55); crystal(s, [0, -2.2, 0.3], [0.6, 0.12, 0.8], 3.2, 0.6);
    for (let i = 0; i < 15; i++) { const a = -0.25 + ((i + hash(i, 1, 1) * 0.6) / 15) * 2.1, r = 2.5 + hash(i, 2, 1) * 1.9, x = -2.8 + cos(a) * r, y = -2.8 + sin(a) * r; crystal(s, [x, y, 0.8], [cos(a) * 0.9 + (hash(i, 3) - 0.5) * 0.5, sin(a) * 0.9 + (hash(i, 4) - 0.5) * 0.5, 0.75 + hash(i, 8) * 0.6], 1.1 + hash(i, 5) * 1.3, 0.2 + hash(i, 6) * 0.17, { turn: hash(i, 7), glow: 0.9, tip: 2 }); }
    // … and more of them down in the shaft and under the ledge
    crystal(s, [1.2, 1.3, -4.2], [0.5, 0.35, 0.9], 3.4, 0.62, { turn: 0.3 }); crystal(s, [1.2, 2.2, -4.2], [0.4, 0.6, 0.6], 2, 0.36); crystal(s, [2.3, 1.2, -4.2], [0.7, 0.3, 0.7], 2.2, 0.4);
    for (const [x, y, z, a, b, c, l, r] of [[1.5, 1.8, -7.6, 0.3, 0.4, -1, 2, 0.45], [2.6, 1.4, -7.2, 0.5, 0.1, -1, 1.3, 0.3], [0.8, 3, -7, -0.1, 0.4, -1, 1.5, 0.3]]) crystal(s, [x, y, z], [a, b, c], l, r, { glow: 1.1 });

    // The line runs out of one gallery, swings round over the open shaft on a trestle, and into the other
    const M = 1, C = 3.5, bend = (C * PI) / 2, LEDGE = LOW + 1;
    const line = (x, y) => (x <= M ? [x - M, y - M - C] : y <= M ? [bend + M - y, x - M - C] : [(PI / 2 - atan2(y - M, x - M)) * C, hypot(x - M, y - M) - C]);
    s.fill([-6, -6, 0.6], [6, 6, 1.3], (x, y, z) => { if (x <= M && y < M) return 0; const [l, o] = line(x, y), d = abs(o); if (d > 0.8) return 0; if (z > 1.12) return abs(d - 0.34) < 0.05 && z < 1.24 ? 1 : 0; if (z > 1) return d < 0.62 && mod(l, 0.5) < 0.26 ? 2 : 0; return x > 0.9 && y > 0.9 ? (d > 0.62 || z > 0.86 ? 3 : 0) : 0; }, (x, y, z, what, i, j) => (what === 1 ? shine(STEEL[4], 0.5) : TIMBER[what === 3 ? 1 + (hash(i >> 1, j >> 1, 6) < 0.5 ? 1 : 0) : 1 + (hash(i >> 1, j >> 1, 2) < 0.6 ? 1 : 0)]));
    const wood = (x, y, z, _, i, j, k) => TIMBER[hash(i >> 1, j >> 1, k >> 2, 3) < 0.45 ? 0 : 1];
    /** A miner's lantern, its foot at `at`. */
    const lamp = ([x, y, z], power) => { s.fill([x - 0.25, y - 0.25, z], [x + 0.25, y + 0.25, z + 0.62], (a, b, c) => { const p = max(abs(a - x), abs(b - y)), h = c - z; if (h > 0.5) return hypot(abs(a - x) - 0.0, h - 0.5) < 0.1 && hypot(abs(a - x), h - 0.5) > 0.05 && abs(b - y) < 0.04 ? 1 : 0; return h < 0.08 || h > 0.42 ? (p < (h > 0.46 ? 0.13 : 0.2) ? 1 : 0) : p < 0.13 ? 2 : p < 0.19 && abs(a - x) > 0.12 && abs(b - y) > 0.12 ? 1 : 0; }, (a, b, c, what) => (what === 2 ? { c: "#a07a48", glow: 4.5, glowColour: "#ffc877", lamp: true } : shine(STEEL[1]))); w.light(x + 0.25, y + 0.25, z + 0.3, { power, colour: "#ffb35c", radius: 0.12 }); };
    for (const deg of [14, 45, 76]) { const a = (deg * PI) / 180, at = (r, z) => [M + cos(a) * r, M + sin(a) * r, z], foot = 0.8 - LEDGE; for (const [o, out] of [[-0.55, -0.4], [0.55, 0.9]]) s.rod(at(C + o, 0.8), at(C + o + out, LEDGE), 0.13, wood); for (const z of [-0.8, -2.3]) { const t = (0.8 - z) / foot; s.rod(at(C - 0.7 - 0.4 * t, z), at(C + 0.7 + 0.9 * t, z), 0.09, wood); } s.rod(at(C - 0.6, 0.5), at(C + 1.05, -2.3), 0.065, wood); s.rod(at(C + 0.6, 0.5), at(C - 0.75, -2.3), 0.065, wood); s.rod(at(C - 0.75, -2.3), at(C + 1.35, LEDGE), 0.065, wood); }
    tub(s, [-1.8, 4.5, 1.2], 0, "#b98cff"); tub(s, [M + C * cos(0.85), M + C * sin(0.85), 1.2], 0.85 + PI / 2, "#8ff0ff", ["#0d3a4a", "#14566c", "#1f7e96", "#35a9bd", "#63d0dc", "#9cecf0", "#d2fbfb", "#ffffff"]); tub(s, [4.5, -1.7, 1.2], PI / 2, "#ff9be0", ["#4a0f3a", "#701a58", "#9a2b7c", "#c4479f", "#e471c0", "#f7a0da", "#ffd0ef", "#ffffff"]);
    w.light(-1.8, 4.5, 2.7, { power: 2.5, colour: "#b98cff" }); w.light(3.4, 3.7, 2.8, { power: 3, colour: "#8ff0ff" }); w.light(4.5, -1.7, 2.7, { power: 2.5, colour: "#ff9be0" });

    // A scaffold against the crystal on the left, so the miners can reach it
    { const [x0, x1, y0, y1] = [-4.1, -2.2, 1.5, 2.8], deck = (x, y, z, _, i, j) => boardsOf(TIMBER, i, j); for (const x of [x0, x1]) for (const y of [y0, y1]) s.rod([x, y, 1], [x, y, 5.6], 0.09, wood);
      for (const z of [2.7, 4.5]) { s.box([x0 - 0.2, y0 - 0.15, z], [x1 + 0.2, y1 + 0.15, z + 0.13], deck); for (const y of [y0, y1]) s.rod([x0, y, z - 0.08], [x1, y, z - 0.08], 0.07, wood); s.rod([x0, y1, z + 0.75], [x1, y1, z + 0.75], 0.055, wood); s.rod([x1, y0, z + 0.75], [x1, y1, z + 0.75], 0.055, wood); }
      s.rod([x0, y1, 1.1], [x1, y1, 2.6], 0.06, wood); s.rod([x1, y1, 2.8], [x0, y1, 4.4], 0.06, wood); s.rod([x1, y0, 1.1], [x1, y1, 2.6], 0.06, wood); s.rod([x1, y1, 2.8], [x1, y0, 4.4], 0.06, wood);
      for (const o of [0, 0.42]) s.rod([x1 + 0.55, y0 + 0.35 + o, 1], [x1 + 0.12, y0 + 0.35 + o, 5.2], 0.045, TIMBER[2]); for (let z = 1.3; z < 5; z += 0.34) { const q = x1 + 0.55 - ((z - 1) / 4.2) * 0.43; s.rod([q, y0 + 0.35, z], [q, y0 + 0.77, z], 0.04, TIMBER[3]); } lamp([x1 - 0.35, y1 - 0.25, 4.63], 8); }
    // Lanterns on lines go down into the dark
    for (const [deg, z] of [[17, -0.3], [45, -1.5], [73, -2.7]]) { const a = (deg * PI) / 180, x = M + cos(a) * 4.45, y = M + sin(a) * 4.45; s.rod([x - cos(a) * 0.6, y - sin(a) * 0.6, 0.95], [x + cos(a) * 0.1, y + sin(a) * 0.1, 0.95], 0.06, wood); s.rod([x, y, 0.95], [x, y, z + 0.5], 0.03, STEEL[3]); lamp([x, y, z], 9); }
    lamp([3.4, 3.9, LEDGE], 7);
    for (const o of [0, 0.44]) s.rod([1.1, 6.2 + o, -2.6], [1.1, 6.2 + o, 1.6], 0.05, TIMBER[2]); for (let z = -2.3; z < 1.5; z += 0.34) s.rod([1.1, 6.2, z], [1.1, 6.64, z], 0.045, TIMBER[3]);

    // Headframe on the hill: four legs, two stays and the winding wheel
    const H = [-7.5, 5, TOP + 1];
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.rod([H[0] + a * 1.3, H[1] + b * 1.1, H[2]], [H[0] + a * 0.45, H[1] + b * 0.45, H[2] + 4], 0.13, wood); for (const a of [-1, 1]) s.rod([H[0] + a * 0.9, H[1] - 3.4, H[2]], [H[0] + a * 0.45, H[1] - 0.4, H[2] + 3.9], 0.11, wood);
    for (const z of [1.3, 2.6]) { const t = z / 4, p = 1.3 - 0.85 * t, q = 1.1 - 0.65 * t; for (const b of [-1, 1]) s.rod([H[0] - p, H[1] + b * q, H[2] + z], [H[0] + p, H[1] + b * q, H[2] + z], 0.08, wood); for (const a of [-1, 1]) s.rod([H[0] + a * p, H[1] - q, H[2] + z], [H[0] + a * p, H[1] + q, H[2] + z], 0.08, wood); }
    s.box([H[0] - 0.8, H[1] - 0.8, H[2] + 3.9], [H[0] + 0.8, H[1] + 0.8, H[2] + 4.08], (x, y, z, _, i, j) => boardsOf(TIMBER, i, j)); pulley(s, "x", [H[0], H[1], H[2] + 4.95], 1.05); s.rope([H[0], H[1] + 1, H[2] + 4.9], [H[0], H[1] + 1, H[2]], 0, STEEL[1], 0.045); s.rope([H[0], H[1] - 0.7, H[2] + 5.6], [H[0], H[1] - 4.4, H[2] + 0.4], 0, STEEL[1], 0.045);
    s.done();

    // Timbered mouths where the line enters the rock, and a gallery in each side of the shaft
    const mouth = (side, a, b, z0, wide, tall, deep) => {
      const put = (k, d, z, name) => (side === "e" ? w.set(a - d, b + k, z, name) : w.set(b + k, a - d, z, name));
      for (let d = 0; d < deep; d++) for (let k = 0; k < wide; k++) { for (let z = z0; z < z0 + tall; z++) put(k, d, z, null); put(k, d, z0 - 1, "oakPlanks"); }
      for (let d = 0; d < deep; d += 2) { for (const k of [-1, wide]) for (let z = z0; z < z0 + tall; z++) put(k, d, z, "oakLog"); for (let k = -1; k <= wide; k++) put(k, d, z0 + tall, side === "e" ? "oakLogY" : "oakLogX"); }
      put(floor(wide / 2), deep > 1 ? 1 : 0, z0 + tall - 1, "lanternHanging"); put(floor(wide / 2), deep > 1 ? 1 : 0, z0 + tall, side === "e" ? "oakLogY" : "oakLogX");
    };
    mouth("e", -5, 3, 1, 3, 3, 3); mouth("s", -5, 3, 1, 3, 3, 3);
    mouth("e", 0, 4, -4, 2, 2, 3); mouth("s", 0, 5, -2, 1, 1, 2);
    w.lamppost(-1, 7, g(-1, 7) ?? 1, 1); w.lamppost(7, -1, g(7, -1) ?? 1, 1);
    for (const [x, y, n] of [[-4, 7, "crate"], [-4, 6, "barrel"], [-3, 7, "crate"], [6, -4, "crate"], [7, -3, "barrel"], [6, -3, "crate"]]) { const z = g(x, y); if (z !== null && !w.has(x, y, z)) w.set(x, y, z, n); } if (w.get(-4, 7, g(-4, 7) ?? 9) === "crate") w.set(-4, 7, g(-4, 7) + 1, "crate"); if (w.get(6, -4, g(6, -4) ?? 9) === "crate") w.set(6, -4, g(6, -4) + 1, "crate");
    w.light(3.4, 3.4, 5, { power: 9, colour: "#9a6cff", radius: 0.7 }); w.light(-2, 3, 3.6, { power: 5, colour: "#9a6cff", radius: 0.5 }); w.light(3, -2, 3.6, { power: 5, colour: "#9a6cff", radius: 0.5 }); w.light(-3.6, -3.4, 9.4, { power: 5, colour: "#a87cff", radius: 0.5 }); w.light(3, 2.6, -2.4, { power: 4, colour: "#9a6cff", radius: 0.4 });

    w.tree(6, -7, g(6, -7) ?? 6, { kind: "oak", tall: 4 }); w.tree(-1, -9, g(-1, -9) ?? 6, { kind: "pine", tall: 5 });
    const hill = { cells: () => g.cells().filter((c) => c.z > TOP) }; w.scatter(hill, ["grass", "grass", "flowerWhite", "flowerBlue"], 0.4); w.hangings(hill, 0.4);
  },
};

/* ── 3. Airship ────────────────────────────────────────────────────────── */

export const airship = {
  title: "Airship at its dock",
  seed: 31,
  build(w) {
    const g = land(w, { a: 11, b: 6.7, at: [-3.6, 2.6], depth: 4.6, keep: [{ x: -4, y: 0, r: 4.6 }], height: (x, y, s) => (s < 0.2 + (smoothNoise(x / 2, y / 2, 5) - 0.5) * 0.25 && x + y > 1 ? -1 : 0) });
    const s = new Sculpture(w, "airship"), X = 3.5, Y = -3.5, Z = 10.1, L = 10.4, R = 3.25;
    const RED = ["#4f1215", "#7a1f20", "#962b29", "#ad3a33", "#c4514a"], CREAM = ["#94773f", "#c2a25f", "#d8b974", "#e6ca89", "#f2dda6"];

    // The balloon: twelve cloth gores between brass ribs, five hoops, a red band along its waist
    const girth = (t) => (abs(t) >= 1 ? 0 : R * (1 - abs(t) ** (t > 0 ? 2.5 : 2.1)) ** 0.6), GORES = 12, hoops = [-0.72, -0.4, -0.05, 0.3, 0.62];
    s.fill([X - L, Y - R - 0.3, Z - R - 0.3], [X + L, Y + R + 0.3, Z + R + 0.3], (x, y, z) => {
      const t = (x - X) / L, r = hypot(y - Y, z - Z), a = atan2(z - Z, y - Y), full = girth((floor((x - X) * 4) + 0.5) / 4 / L); if (r > full + 0.16) return 0; if (r < full - 0.7) return 0;
      if (abs(t) > 0.93) return r < full + 0.12 ? 3 : 0;
      if (hoops.some((h) => abs(t - h) * L < 0.15)) return 2;
      const g1 = mod((a / (2 * PI)) * GORES + 0.5, 1) - 0.5, across = abs(g1) * ((2 * PI) / GORES) * r;
      if (0.5 * ((2 * PI) / GORES) * r - across < 0.09) return r < full + 0.09 ? 4 : 0;
      return r < full + 0.05 - 0.16 * (full / R) ** 1.5 * (abs(g1) * 2) ** 3 ? 1 : 0;
    }, (x, y, z, what, i, j, k) => {
      if (what === 2) return beaten(BRASS[2], i, j, k, { gloss: 0.5 }); if (what === 3) return beaten(BRASS[3], i, j, k, { gloss: 0.5 }); if (what === 4) return shine(BRASS[hash(i >> 1, j, k) < 0.4 ? 1 : 2], 0.4);
      const a = atan2(z - Z, y - Y), n = mod(floor((a / (2 * PI)) * GORES + 0.5), GORES), t = (x - X) / L, part = hoops.filter((h) => t > h).length, seam = mod(i, 20) === 0 && k % 3 !== 0, tone = 0.95 + hash(n, part, 1) * 0.08 + (hash(i >> 1, j >> 1, k >> 1, 2) - 0.5) * 0.05, stripe = n === 0 || n === GORES / 2;
      const c = tint((stripe ? RED : CREAM)[seam ? 1 : 3], round(tone * 40) / 40), warm = clamp(1.12 - hypot((x - X + 0.6) / 10, (z - Z + R) / 7)) ** 1.5 * (seam ? 0.55 : 1) * (1 - (abs(mod((a / (2 * PI)) * GORES + 0.5, 1) - 0.5) * 2) ** 4 * 0.35); return warm > 0.02 ? { c: tint(c, stripe ? 1 : 0.96 - warm * 0.45), glow: round(warm * (stripe ? 1.1 : 1.3) * 30) / 30, glowColour: stripe ? "#ff3a1c" : "#ff9236" } : stripe ? c : tint(c, 0.96);
    }, { grain: 2 });
    // Tail fins in the same red cloth, framed in brass
    for (const [dy, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) s.fill([X - L - 1.2, Y - 5, Z - 5], [X - L * 0.6, Y + 5, Z + 5], (x, y, z) => { const o = (y - Y) * dy + (z - Z) * dz, e = abs((y - Y) * dz + (z - Z) * dy); if (e > 0.1) return 0; const t = (x - X + L * 0.62) / (-L * 0.38 - 0.9), top = 1.2 + 2.9 * min(1, t * 1.5), back = X - L - 0.7 + (o - 2) * 0.12; if (t < 0 || x < back || o > top || o < girth((x - X) / L) - 0.2) return 0; return x < back + 0.16 || o > top - 0.16 || abs(mod(o, 0.95) - 0.5) < 0.045 ? 2 : 1; }, (x, y, z, what, i, j, k) => (what === 2 ? shine(BRASS[2]) : RED[hash(i >> 1, (j + k) >> 1, 1) < 0.35 ? 2 : 3]));

    // The hull, planked and round-bellied, with a brass rail and lit portholes
    const HL = 5.7, HX = X + 0.2, K = 2, half = (t) => (abs(t) >= 1 ? 0 : 1.85 * (t > 0 ? (1 - t ** 2.3) ** 0.62 : 1 - abs(t) ** 4.5 * 0.45)), keel = (t) => K + (t > 0 ? 1.25 * t ** 3 : 0.35 * t * t), deck = (t) => K + 2.05 + 0.65 * t * t;
    s.fill([HX - HL, Y - 2.1, K], [HX + HL, Y + 2.1, K + 3.3], (x, y, z) => { const t = (x - HX) / HL; if (abs(t) >= 1) return 0; const lo = keel(t), up = deck(t), f = (z - lo) / (up - lo), o = abs(y - Y); if (f < 0 || z > up + 0.42) return 0; const wide = half(t) * (0.34 + 0.66 * min(1, f) ** 0.55); if (o > wide + (f > 0.8 && f < 0.92 ? 0.1 : z > up + 0.28 ? 0.1 : 0)) return 0; if (z > up) return o > wide - 0.22 || t < -0.955 ? (z > up + 0.28 ? 3 : 1) : 0; return f > 0.8 && f < 0.92 && o > wide - 0.1 ? 3 : z > up - 0.15 && o < wide - 0.2 ? 2 : f < 0.12 ? 4 : 1; },
      (x, y, z, what, i, j, k) => { if (what === 3) return beaten(BRASS[2], i, j, k, { gloss: 0.5 }); if (what === 4) return DARKWOOD[1]; if (what === 2) return boardsOf(TIMBER, i, j); const t = (x - HX) / HL, f = (z - keel(t)) / (deck(t) - keel(t)); return boardsOf(["#3d2415", "#7a4d2c", "#8f5d36", "#a56f45"], i, round(f * 30), 3); }, { grain: 2 });
    const side = (x, z) => { const t = (x - HX) / HL, f = clamp((z - keel(t)) / (deck(t) - keel(t))); return Y + half(t) * (0.34 + 0.66 * f ** 0.55); };
    for (const x of [-1.6, -0.2, 1.2, 2.6, 4, 5.4].map((v) => v + 1)) { const z = K + 1.12, y = side(x, z); s.fill([x - 0.4, y - 0.3, z - 0.4], [x + 0.4, y + 0.14, z + 0.4], (a, b, c) => { const d = hypot(a - x, c - z); return d < 0.33 ? (d > 0.22 ? 1 : b < y + 0.05 ? 2 : 0) : 0; }, (a, b, c, what) => (what === 1 ? shine(BRASS[3], 0.5) : { c: "#6a4a24", glow: 1.7, glowColour: "#ffa93f" })); }
    // Aft cabin
    const [cx0, cx1, cz] = [HX - HL + 0.25, HX - HL + 3, K + 2.05];
    s.box([cx0, Y - 1.15, cz], [cx1, Y + 1.15, cz + 1.5], (x, y, z, _, i, j, k) => (mod(x - cx0, 0.9) < 0.1 || mod(y - Y + 1.15, 2.2) < 0.1 || z > cz + 1.38 ? DARKWOOD[2] : CREAM[hash(i >> 1, j >> 1, k >> 1) < 0.4 ? 2 : 3]), {});
    for (const x of [cx0 + 0.52, cx0 + 1.42, cx0 + 2.3]) litWindow(s, "y", [x, Y + 1.15, cz + 0.42], 0.5, 0.8, { frame: BRASS, bars: 2 }); litWindow(s, "x", [cx1, Y + 0.55, cz + 0.42], 0.5, 0.8, { frame: BRASS }); s.box([cx1, Y - 0.75, cz], [cx1 + 0.1, Y - 0.1, cz + 1.2], (x, y, z, _, i, j, k) => boardsOf(RED, k, j));
    s.fill([cx0 - 0.3, Y - 1.5, cz + 1.4], [cx1 + 0.35, Y + 1.5, cz + 2.2], (x, y, z) => { const h = cz + 1.48 + 0.55 * (1 - (abs(y - Y) / 1.45) ** 2); return z < h && z > h - 0.22 && abs(y - Y) < 1.45 ? 1 : 0; }, (x, y, z, _, i, j) => shine(PATINA[mod(i, 8) === 0 ? 0 : 1 + (hash(i >> 1, j >> 1, 5) < 0.4 ? 1 : 0)], 0.15), { grain: 1 });
    // Rail, stays and the burner that warms the balloon
    const TAN = "#a08a62"; for (let i = 0; i <= 11; i++) { const t = -0.92 + (i / 11) * 1.72, x = HX + t * HL; for (const o of [-1, 1]) { const y = Y + o * (half(t) - 0.1), z = deck(t) + 0.4; s.rod([x, y, z], [X + (x - X) * 1.35, Y + o * girth(((x - X) * 1.35) / L) * 0.86, Z - girth(((x - X) * 1.35) / L) * 0.5], 0.045, TAN); if (t > -0.35) s.rod([x, y, z], [x, y, z + 0.5], 0.05, shine(BRASS[2])); } }
    for (let i = 4; i < 11; i++) for (const o of [-1, 1]) { const p = [i, i + 1].map((n) => { const t = -0.92 + (n / 11) * 1.72; return [HX + t * HL, Y + o * (half(t) - 0.1), deck(t) + 0.88]; }); s.rod(p[0], p[1], 0.055, shine(BRASS[3], 0.5)); }
    const F = [HX + 0.2, Y, deck(0)]; s.drum("z", F, 0.55, F[2], F[2] + 0.7, (x, y, z, _, i, j, k) => beaten(COPPER[2], i, j, k)); s.drum("z", F, 0.62, F[2] + 0.62, F[2] + 0.78, shine(BRASS[3], 0.5)); s.fill([F[0] - 0.5, Y - 0.5, F[2] + 0.75], [F[0] + 0.5, Y + 0.5, F[2] + 1.9], (x, y, z) => { const h = (z - F[2] - 0.75) / 1.1, d = hypot(x - F[0], y - Y); return d < 0.42 * (1 - h) + 0.05 * sin(z * 20 + x * 9) ? (d < 0.2 * (1 - h) ? 2 : 1) : 0; }, (x, y, z, what) => ({ c: "#8a6232", glow: what === 2 ? 8 : 3.6, glowColour: what === 2 ? "#ffd592" : "#ff9a3c", lamp: true }), { grain: 2 });
    // Two propellers on arms
    const screw = (x, y, z, r, turn) => { s.drum("x", [x, y, z], 0.3, x - 0.9, x + 0.35, (a, b, c, _, i, j, k) => beaten(COPPER[2], i, j, k)); s.ball([x - 1, y, z], [0.3, 0.2, 0.2], shine(BRASS[3], 0.5)); s.fill([x - 1.15, y - r, z - r], [x - 0.75, y + r, z + r], (a, b, c) => { const p = b - y, q = c - z, d = hypot(p, q), t = atan2(q, p) - turn; if (d > r) return 0; const l = mod(t + PI / 3, (2 * PI) / 3) - PI / 3, wide = 0.12 + 0.3 * sin(min(1, d / r) * PI * 0.85); return abs(l) * d < wide && abs(a - x + 0.95 + (l * d) * 0.45) < 0.06 ? 1 : 0; }, (a, b, c, _, i, j, k) => (hypot(b - y, c - z) > r - 0.18 ? shine(RED[3]) : shine(BRASS[2 + (hash(i, j, k) < 0.3 ? 1 : 0)], 0.5))); };
    const PX = HX + 1.3; for (const o of [-1, 1]) { s.rod([PX - 0.9, Y + o * 1.4, K + 1.9], [PX - 0.3, Y + o * 2.9, K + 2.2], 0.09, shine(STEEL[2])); s.rod([PX + 0.7, Y + o * 1.4, K + 1.9], [PX - 0.1, Y + o * 2.9, K + 2.2], 0.07, shine(STEEL[2])); screw(PX + 0.6, Y + o * 3, K + 2.2, 1.45, 0.4 + o); }
    // A crate goes aboard on a small crane; a rope ladder hangs over the drop
    const Q = [-1.5, -0.4, 4]; s.rod(Q, [Q[0], Q[1], Q[2] + 3], 0.15, TIMBER[1]); s.rod([Q[0] - 0.5, Q[1], Q[2] + 2.7], [Q[0] + 2.6, Q[1] - 0.2, Q[2] + 3.3], 0.11, TIMBER[2]); s.rod([Q[0], Q[1], Q[2] + 1.6], [Q[0] + 1.3, Q[1] - 0.1, Q[2] + 3], 0.08, TIMBER[1]); s.rope([Q[0] + 2.45, Q[1] - 0.2, Q[2] + 3.2], [Q[0] + 2.45, Q[1] - 0.2, Q[2] + 2.1], 0, TAN, 0.045);
    s.box([Q[0] + 1.95, Q[1] - 0.7, Q[2] + 1], [Q[0] + 2.95, Q[1] + 0.3, Q[2] + 1.9], (x, y, z, _, i, j, k) => (abs(x - Q[0] - 2.45) < 0.07 || abs(y - Q[1] + 0.2) < 0.07 ? TAN : [x - Q[0] - 1.95, y - Q[1] + 0.7, z - Q[2] - 1].filter((v, n) => v < 0.1 || v > (n === 2 ? 0.8 : 0.9)).length > 1 ? TIMBER[0] : boardsOf(TIMBER, i + j, k))); for (const [a, b] of [[-0.45, 0], [0.45, 0], [0, -0.45], [0, 0.45]]) s.rod([Q[0] + 2.45 + a, Q[1] - 0.2 + b, Q[2] + 1.9], [Q[0] + 2.45, Q[1] - 0.2, Q[2] + 2.2], 0.04, TAN);
    for (const [a, b] of [[[HX - HL + 0.4, Y + 1.5, deck(-0.9)], [-3.2, 0.8, 4.2]], [[HX + HL - 1.6, Y + 1.2, deck(0.7) + 0.2], [3.4, 3.6, 1.2]]]) s.rope(a, b, 0.5, TAN, 0.055); s.drum("z", [3.4, 3.6, 1], 0.2, 1, 1.5, (x, y, z, _, i, j, k) => TIMBER[hash(i, j, k >> 1) < 0.4 ? 0 : 1]);
    const LX = 7.4, LY = side(LX, K + 1.8) + 0.2; for (const o of [-0.22, 0.22]) s.rope([LX + o, LY - 0.08, K + 2.2], [LX + 0.1 + o, LY + 0.2, -1.8], 0.12, TAN, 0.045); for (let z = -1.6; z < K + 2; z += 0.36) s.rod([LX - 0.2, LY + 0.06, z], [LX + 0.26, LY + 0.06, z], 0.05, TIMBER[2]);
    s.done();
    w.light(HX + 0.2, Y, F[2] + 2.3, { power: 13, colour: "#ffa850" }); w.light(HX - 1.6, Y + 3.1, K + 0.9, { power: 4 }); w.light(HX + 3.4, Y + 3, K + 0.7, { power: 4 }); w.lantern(6, -4, 1, { hang: true }); w.light(X - 1, Y + 3.9, Z - 4.1, { power: 7, colour: "#ffb060", radius: 0.4 });

    // The dock: a braced deck on legs, a harbour hut, steps down to the path and a wagon of cargo
    const P = 3, d = new Sculpture(w, "airdock"), log = (x, y, z, _, i, j, k) => TIMBER[hash(i >> 1, j >> 1, k >> 2, 3) < 0.45 ? 0 : 1];
    w.box(-9, -1, P, -2, 1, P, slab("oakPlanks", { top: true }));
    for (const x of [-8.5, -6, -3.8, -1.5]) { for (const y of [-0.5, 1.5]) d.rod([x, y, 0.9], [x, y, P + 0.55], 0.2, log); d.rod([x, -1, P + 0.35], [x, 2, P + 0.35], 0.16, log); } for (const y of [1.5]) for (const [a, b] of [[-8.5, -6], [-6, -3.8], [-3.8, -1.5]]) { if (a === -6) continue; d.rod([a, y, 1.3], [b, y, 3.1], 0.09, log); d.rod([b, y, 1.3], [a, y, 3.1], 0.09, log); } d.rod([-9, 1.6, P + 0.3], [-1.1, 1.6, P + 0.3], 0.14, log);
    wagon(d, [-1.3, 5.2, 1], 2.4, 1.2, { shaft: -1 });
    const V = [-7.5, -1, 8.2]; d.rod([V[0], V[1], 7], [V[0], V[1], V[2] + 1.1], 0.06, shine(STEEL[3])); d.fill([V[0] - 0.4, V[1] - 0.2, V[2] + 0.2], [V[0] + 2.2, V[1] + 2.2, V[2] + 1.3], (x, y, z) => { const l = (x - V[0]) * 0.7071 + (y - V[1]) * 0.7071, c = (x - V[0]) * 0.7071 - (y - V[1]) * 0.7071, h = z - V[2] - 0.95 + l * 0.16 + l * l * 0.05, r = 0.3 - l * 0.085; return l > 0.02 && l < 2 && hypot(c, h) < r && (hypot(c, h) > r - 0.09 || l > 0.1) ? 1 + floor(l / 0.4) : 0; }, (x, y, z, what, i, j, k) => (what % 2 ? RED[3] : CREAM[3]));
    d.done();
    for (let i = 0; i < 3; i++) w.box(-6, 2 + i, P - i, -5, 2 + i, P - i, stairs("oakPlanks", "n")); for (let i = 1; i < 3; i++) w.box(-6, 1 + i, 1, -5, 1 + i, P - i, "oakPlanks");
    for (const x of [-9, -8, -7, -4, -3, -2]) w.set(x, 1, P + 1, fence("oakPlanks"));
    w.box(-9, -2, P, -7, -1, P, "oakPlanks"); w.box(-9, -2, P + 1, -7, -1, P + 2, "clayCream"); for (const x of [-9, -7]) w.box(x, -1, P + 1, x, -1, P + 2, "oakLog"); w.set(-8, -1, P + 2, "window"); w.set(-7, -2, P + 2, "window"); w.gableRoof(-9, -2, -7, -1, P + 3, { material: "redTiles", ridge: "x", gable: "oakPlanks" }); w.light(-5.6, -1.4, P + 2.6, { power: 4 });
    w.set(-4, 0, P + 1, "crate"); w.set(-3, 0, P + 1, "crate"); w.set(-4, 0, P + 2, "crate"); w.set(-3, -1, P + 1, "barrel"); w.lantern(-4, 1, P + 2); w.lantern(-7, 1, P + 2); w.set(-2, 5, 2, "crate"); w.set(-1, 5, 2, "barrel");
    w.lamppost(-3, 4, g(-3, 4) ?? 1, 2); w.path(g, [[-5, 5], [-5, 9]], "path", { wide: 2 }); w.path(g, [[-4, 6], [1, 6]], "path");
    w.tree(-9, 5, g(-9, 5) ?? 1, { kind: "gold", tall: 4 });
    w.scatter(g, ["grass", "grass", "flowerYellow", "flowerWhite"], 0.3); w.hangings(g, 0.3);
  },
  view: { az: 51 },
};

/* ── 4. Glasshouse ─────────────────────────────────────────────────────── */

const TEAL = ["#0c3b3a", "#146159", "#1d8a7c", "#2fb8a0", "#5fe3c6", "#a6fbe4", "#e6fff8"];
export const glasshouse = {
  title: "Alchemist's glasshouse",
  seed: 41,
  build(w) {
    const g = land(w, { a: 12.6, b: 8.2, depth: 5, top: "snow", keep: [{ x: -2, y: -2, r: 5.5 }, { x: 5, y: -1, r: 4 }, { x: -1, y: 5, r: 4 }, { x: 4, y: 4, r: 3 }] });
    const s = new Sculpture(w, "glasshouse"), GLASS = { c: "#c9f2ea", clear: 0.94 }, IRON = (i, j, k) => shine(["#1f2b2e", "#2a393c", "#35474a"][min(2, floor(hash(i >> 1, j >> 1, k >> 1) * 2.4))], 0.35), C = [-2, -2], R = 4.4, up = 4.6, HIGH = 4;
    const skin = (x, y, z, what, i, j, k) => (what === 1 ? IRON(i, j, k) : what === 3 ? shine(BRASS[2 + (hash(i, j, k) < 0.3 ? 1 : 0)], 0.5) : GLASS);
    // Stone footings and floors
    w.disc(-2.5, -2.5, 1, 4.9, "darkHewn"); w.box(2, -4, 1, 7, 0, 1, "darkHewn"); w.box(-4, 2, 1, 0, 7, 1, "darkHewn");
    const inWing = (l, c, z) => l > 1.6 && l < 7.8 && abs(c) < 2.4 && z < 4 + (2.5 - abs(c)) * 0.95 - 0.1;

    // The round house: sixteen ribs, three rings, a lantern room on top
    s.fill([C[0] - R - 0.2, C[1] - R - 0.2, 2], [C[0] + R + 0.2, C[1] + R + 0.2, up + HIGH + 0.1], (x, y, z) => {
      const p = x - C[0], q = y - C[1], r = hypot(p, q), h = z - up, d = h > 0 ? hypot(r, h * (R / HIGH)) : r; if (d > R + 0.1 || d < R - 0.2 || (h > 0 && r < 0.95)) return 0;
      if (inWing(x, y + 1.5, z) || inWing(y, x + 1.5, z)) return 0; // open into the wings
      const t = atan2(q, p), rib = abs(sin(t * 8)) * r / 8 < 0.07, ring = abs(h) < 0.17 ? 2 : h > 0 && (abs(h - 1.75) < 0.07 || abs(h - 3) < 0.07) ? 1 : z < 2.16 ? 1 : 0;
      if (ring === 2) return d < R + 0.1 ? (abs(h) < 0.05 && d > R ? 3 : 1) : 0; if (rib || ring) return d < R + 0.04 ? 1 : 0;
      if (h < 0 && h > -0.62 && hypot(sin(t * 8) * r / 8, h + 0.62) > 0.42 && d > R - 0.12 && d < R) return 1;
      return d < R - 0.02 && d > R - 0.18 ? 2 : 0;
    }, skin);
    const T = up + HIGH; s.drum("z", [C[0], C[1], 0], 1.25, T - 0.35, T - 0.1, skin.bind(null)); s.fill([C[0] - 1.3, C[1] - 1.3, T - 0.35], [C[0] + 1.3, C[1] + 1.3, T + 2.9], (x, y, z) => { const r = hypot(x - C[0], y - C[1]), t = atan2(y - C[1], x - C[0]), h = z - T; if (h < -0.1) return r < 1.2 ? 1 : 0; if (h < 0.85) return r > 0.92 ? 0 : r > 0.74 ? (abs(sin(t * 4)) * r / 4 < 0.05 || h < 0.02 || h > 0.76 ? 1 : 2) : 0; const n = (h - 0.85) / 1.35, o = n < 0.14 ? 1.14 : 1.02 * (1 - n) ** 0.9 * (1 + 0.32 * sin(n * PI)); return n < 1 ? (r < o ? (n < 0.14 ? 3 : 4) : 0) : r < 0.07 || hypot(r, h - 2.55) < 0.17 ? 3 : 0; }, (x, y, z, what, i, j, k) => (what === 4 ? shine(PATINA[1 + (abs(sin(atan2(y - C[1], x - C[0]) * 4)) < 0.16 ? 2 : hash(i >> 1, j >> 1, k >> 1) < 0.4 ? 1 : 0)], 0.2) : skin(x, y, z, what, i, j, k)));

    // Two gabled wings with round-headed panes, crested ridges and fan-lit ends
    const wing = (x, y, z, along) => {
      const l = along === "x" ? x : y, c = (along === "x" ? y : x) + 1.5, o = abs(c), h = 4 + (2.5 - o) * 0.95, r = hypot(x - C[0], y - C[1]); if (l < 1 || l > 8.1 || o > 2.62 || r < R - 0.1) return 0;
      if (l > 7.86 && z < h) { const q = z - 4, f = hypot(c, q); return l > 8.02 ? (z > h - 0.2 || abs(q) < 0.1 ? 1 : 0) : z < 2.16 || o > 2.34 || abs(q) < 0.1 || z > h - 0.2 || (q > 0 ? abs(f - 1.25) < 0.06 || (f < 1.25 && abs(sin(atan2(q, c) * 3)) * f < 0.12) || (f > 1.25 && o < 0.06) : abs(mod(c + 0.5, 1) - 0.5) > 0.44) ? 1 : l < 7.98 ? 2 : 0; }
      if (z > h + 0.05) return o < 0.07 && z < h + 0.42 && (mod(l, 0.5) < 0.13 || z < h + 0.14) ? 3 : 0;
      if (z > h - 0.17 && o < 2.62) return mod(l + 0.07, 1) < 0.14 || o < 0.12 || o > 2.45 || abs(o - 1.25) < 0.05 ? 1 : z < h - 0.01 ? 2 : 0;
      if (o < 2.34 || o > 2.5) return 0; const m = mod(l, 1) - 0.5; return z < 2.16 || abs(m) > 0.44 || z > 3.88 || (z > 3.42 && hypot(m, z - 3.42) > 0.45) ? 1 : o < 2.48 ? 2 : 0;
    };
    s.fill([1, -4.2, 2], [8.1, 1.2, 6.9], (x, y, z) => wing(x, y, z, "x"), skin); s.fill([-4.2, 1, 2], [1.2, 8.1, 6.9], (x, y, z) => wing(x, y, z, "y"), skin);
    for (const [x, y] of [[8, -1.5], [-1.5, 8]]) { s.rod([x, y, 6.4], [x, y, 7.3], 0.07, shine(BRASS[3], 0.5)); s.ball([x, y, 7.3], 0.16, shine(BRASS[3], 0.5)); }

    // Under the dome, a willow of light in a stone bed
    const bark = (x, y, z, _, i, j, k) => ["#3d5550", "#4f6c65", "#64867c"][floor(hash(i >> 1, j >> 1, k >> 2) * 2.99)], leaf = (tones, heat = 1) => (x, y, z, _, i, j, k) => { const n = floor(smoothNoise3(i / 5, j / 5, k / 5, 7) * 4 + hash(i >> 1, j >> 1, k >> 1, 3) * 2.2); return { c: tones[1 + min(4, n)], glow: round((0.12 + n * 0.17) * heat * 20) / 20, glowColour: tones[min(5, 2 + n)] }; };
    s.drum("z", [C[0], C[1], 0], 1.7, 2, 2.5, true, { grain: 2, like: "hewn" }); s.drum("z", [C[0], C[1], 0], 1.45, 2.5, 2.62, (x, y, z, _, i, j) => ["#1d4a37", "#28634a", "#3f8a63"][floor(hash(i >> 1, j >> 1) * 2.99)]);
    s.rod([-2, -2, 2.4], [-1.8, -2.1, 4.2], 0.36, bark, { grain: 2 }); s.rod([-1.8, -2.1, 4.1], [-2.2, -1.9, 6.4], 0.27, bark, { grain: 2 }); for (const [x, y, z] of [[-3.9, -1.5, 6.2], [-0.4, -2.9, 6.1], [-1.3, -0.4, 6.3], [-2.9, -3.6, 6]]) s.rod([-2, -2, 4.6], [x, y, z], 0.15, bark);
    for (const [x, y, z, r] of [[-2, -2, 7, 1.7], [-3.8, -1.5, 6.4, 1.15], [-0.4, -2.8, 6.3, 1.1], [-1.2, -0.3, 6.5, 1.1], [-3, -3.7, 6.2, 1]]) s.ball([x, y, z], [r, r, r * 0.62], leaf(TEAL), { grain: 4 });
    for (let i = 0; i < 46; i++) { const a = hash(i, 1, 9) * 2 * PI, r = 0.9 + hash(i, 2, 9) * 2.2, x = C[0] + cos(a) * r, y = C[1] + sin(a) * r, top = 6.3, long = 1.2 + hash(i, 3, 9) * 2.2; s.box([x, y, top - long], [x + 0.07, y + 0.07, top], (p, q, z, _, m, n, k) => (k % 5 === 0 ? { c: "#d8fff4", glow: 3, glowColour: "#9dffe6" } : { c: "#2fb8a0", glow: 0.7, glowColour: "#4ff0cf" })); }
    // Beds, bottles and small glowing things
    const bloom = (x, y, z, tall, tones, colour) => { s.rod([x, y, z], [x, y, z + tall], 0.045, "#2f6b4c"); s.ball([x, y, z + tall], [0.2, 0.2, 0.26], (a, b, c, _, i, j, k) => ({ c: tones[4], glow: 1.1 + (c - z - tall) * 3, glowColour: colour })); s.ball([x + 0.12, y, z + tall * 0.45], [0.16, 0.1, 0.05], "#3f8a63"); };
    const PINK = ["#4a0f3a", "#701a58", "#9a2b7c", "#c4479f", "#e471c0", "#f7a0da", "#ffd0ef"];
    for (const x of [-3.4, 0.1]) { s.box([x - 0.42, 2.9, 2], [x + 0.42, 7.4, 2.5], (a, b, c, _, i, j, k) => (c > 2.4 ? "#23382c" : boardsOf(DARKWOOD, j, k))); for (let i = 0; i < 9; i++) bloom(x - 0.2 + hash(i, x) * 0.4, 3.1 + i * 0.5, 2.45, 0.45 + hash(i, 8, x) * 0.7, i % 3 ? VIOLET : PINK, i % 3 ? "#a070ff" : "#ff7fd8"); }
    const cap = (x, y, z, h, r) => { s.rod([x, y, z], [x, y, z + h], r * 0.28, "#bfe0d2"); s.fill([x - r, y - r, z + h - 0.1], [x + r, y + r, z + h + r], (a, b, c) => { const q = c - z - h + 0.1; return hypot(a - x, b - y, q * 1.3) < r ? 1 : 0; }, (a, b, c, _, i, j, k) => (hash(i >> 1, j >> 1, k >> 1) < 0.16 ? { c: "#d8fff4", glow: 2.2, glowColour: "#9dffe6" } : { c: TEAL[3], glow: 0.65, glowColour: "#3fe0c0" })); };
    cap(-1.6, 6.7, 2, 1.1, 0.62); cap(-2.2, 5.9, 2, 0.6, 0.4); cap(-1.2, 5.6, 2, 0.45, 0.32); cap(-4.6, -0.2, 2, 0.8, 0.5); cap(0.4, -0.2, 2, 0.6, 0.42); cap(0.8, -0.9, 2, 0.4, 0.3);
    // The copper still: furnace, pot, swan neck, worm tub and flask
    const B = [5.6, -1.7]; s.box([B[0] - 0.95, B[1] - 0.95, 2], [B[0] + 0.95, B[1] + 0.95, 2.8], (x, y, z, _, i, j, k) => ((x > B[0] + 0.9 && abs(y - B[1]) < 0.4 && z < 2.55 && z > 2.12) || (y > B[1] + 0.9 && abs(x - B[0]) < 0.4 && z < 2.55 && z > 2.12) ? { c: "#c2571c", glow: 2.4, glowColour: "#ff8a30" } : true), { like: "darkHewn" });
    s.ball([B[0], B[1], 3.35], [0.95, 0.95, 0.72], (x, y, z, _, i, j, k) => beaten(COPPER[z > 3.3 && z < 3.42 ? 4 : 2], i, j, k, { gloss: 0.5 })); s.ball([B[0], B[1], 4.35], [0.52, 0.52, 0.5], (x, y, z, _, i, j, k) => beaten(COPPER[3], i, j, k, { gloss: 0.5 })); s.drum("z", [B[0], B[1], 0], 0.32, 3.9, 4.2, shine(BRASS[3], 0.5));
    let was = [B[0], B[1], 4.75]; for (let i = 1; i <= 9; i++) { const a = (i / 9) * PI * 0.9, p = [B[0] - 0.95 + cos(a) * 0.95, B[1], 4.75 + sin(a) * 0.55 - (i / 9) * 0.5]; s.rod(was, p, 0.13 - i * 0.004, (x, y, z, _, i1, j, k) => beaten(COPPER[3], i1, j, k, { gloss: 0.5 })); was = p; } s.rod(was, [was[0] - 0.05, was[1], 3.2], 0.09, shine(COPPER[3]));
    s.drum("z", [was[0] - 0.05, was[1], 0], 0.62, 2, 3.2, (x, y, z, _, i, j, k) => (abs(z - 2.3) < 0.06 || abs(z - 2.95) < 0.06 ? shine(BRASS[2]) : boardsOf(TIMBER, k, round(atan2(y - was[1], x - was[0]) * 10))));
    s.ball([3, -0.1, 2.55], [0.42, 0.42, 0.48], { c: "#b98cff", glow: 2.6, glowColour: "#a060ff" }); s.drum("z", [3, -0.1, 0], 0.13, 2.9, 3.3, { c: "#d8e8f0", gloss: 0.5 }); s.box([2.5, -0.6, 2], [3.5, 0.4, 2.15], shine(BRASS[2]));
    for (const z of [3.05]) { s.box([2.6, -3.85, z - 0.08], [7.6, -3.4, z], DARKWOOD[2]); for (let i = 0; i < 13; i++) { const x = 2.85 + i * 0.36, c = ["#5fe3c6", "#b98cff", "#ffb35c", "#ff8fd0"][floor(hash(i, z * 8) * 4)], h = 0.22 + hash(i, 2) * 0.2; s.drum("z", [x, -3.6, 0], 0.11, z, z + h, { c, glow: 1.7, glowColour: c }); } }
    // Snow that has slid off the panes and frozen along the eaves, footings and rings
    const SNOW = ["#c9d6ea", "#dbe5f4", "#ebf2fb", "#f8fbff"], snowy = (x, y, z, _, i, j, k) => SNOW[clamp(floor(hash(i >> 1, j >> 1, k >> 1) * 3.4), 0, 3)];
    for (const [ax, sx] of [["x", 1], ["y", 1]]) s.fill(ax === "x" ? [1.4, 0.7, 3.2] : [0.7, 1.4, 3.2], ax === "x" ? [8.3, 1.35, 4.3] : [1.35, 8.3, 4.3], (x, y, z) => { const [l, c] = ax === "x" ? [x, y] : [y, x], cell = floor(l * 8), long = hash(cell, sx, ax === "x" ? 3 : 4); if (c > 1.0 && c < 1.17 && z > 4 && z < 4.06 + smoothNoise(l * 1.4, 3, 8) * 0.18) return 1; const p = mod(l * 8, 1) - 0.5; return z < 4 && long > 0.45 && z > 4 - (long - 0.35) * 0.95 && hypot(p / 8, c - 1.09) < 0.05 * (1 - (4 - z) / ((long - 0.35) * 0.95 + 0.05)) + 0.012 ? 2 : 0; }, (x, y, z, what, i, j, k) => (what === 1 ? snowy(x, y, z, 0, i, j, k) : { c: "#cfe8f8", gloss: 0.5, rough: 0.1 }));
    s.done();
    w.light(-2, -0.1, 4.2, { power: 24, colour: "#58f0d0", radius: 0.5 }); w.light(0.3, -2.6, 3.6, { power: 9, colour: "#58f0d0", radius: 0.4 }); w.light(4.3, -1.3, 4.7, { power: 13, colour: "#b070ff", radius: 0.3 }); w.light(-1.6, 4.4, 3.9, { power: 14, colour: "#c070ff", radius: 0.3 }); w.light(6.9, -0.8, 3, { power: 3, colour: "#ff9a4a" });

    w.light(2.1, 2.1, 3.2, { power: 9, colour: "#48f0cc", radius: 0.4 }); w.light(6, 2.3, 2.8, { power: 7, colour: "#a05cff", radius: 0.35 }); w.light(2.3, 6.2, 2.8, { power: 7, colour: "#c45cff", radius: 0.35 }); w.light(-6.4, 4.6, 3, { power: 5, colour: "#a05cff", radius: 0.35 });
    // Courtyard: a pond half under ice, a swept path, lamps
    const pond = w.pond(g, 4.5, 4.5, 2.7, { depth: 1, floor: "clayWhite", rim: "hewn" }), wet = pond.filter(([x, y]) => smoothNoise(x / 1.6, y / 1.6, 12) <= 0.56 || hypot(x - 4, y - 4) < 1), mid = wet.reduce((q, [x, y]) => [q[0] + (x + 0.5) / wet.length, q[1] + (y + 0.5) / wet.length], [0, 0]); for (const [x, y, z] of pond) if (!wet.some((c) => c[0] === x && c[1] === y)) w.set(x, y, z, slab("ice", { top: true }));
    w.light(mid[0], mid[1], 0.6, { power: 6, colour: "#3cecc8", radius: 0.1 });
    const yard = new Sculpture(w, "glassyard"), lotus = (x, y, r, tones, colour) => { yard.fill([x - r * 2, y - r * 2, 1], [x + r * 2, y + r * 2, 1.7], (a, b, c) => { const d = hypot(a - x, b - y), t = atan2(b - y, a - x), h = c - 1; if (h < 0.07) return d < r * 1.75 && !(abs(t - 0.6) < 0.25 && d > r * 0.4) ? 1 : 0; const petal = abs(cos(t * 3 + (h > 0.22 ? 0.5 : 0))) * 0.45 + 0.55, wide = r * (0.35 + h * 1.6) * petal; return h < 0.42 && d < wide && d > wide - 0.1 ? 2 : h < 0.3 && d < 0.09 ? 3 : 0; }, (a, b, c, what, i, j, k) => (what === 1 ? ["#1f5a48", "#2c7259", "#3b8a6b"][floor(hash(i >> 1, j >> 1) * 2.99)] : what === 3 ? { c: "#fff0b8", glow: 3, glowColour: "#ffe08a" } : { c: tones[c > 1.3 ? 6 : 5], glow: 0.55 + (c - 1) * 1.6, glowColour: colour })); };
    for (const [n, tones, colour] of [[0, PINK, "#ff8fd8"], [2, VIOLET, "#a878ff"], [wet.length - 2, PINK, "#ff8fd8"]]) { const [x, y] = wet[n]; lotus(x + 0.5, y + 0.45, 0.3, tones, colour); }
    // A sled waits in the snow with a crate and a jar of something bright
    const L = [3, 7.15], on = (l, c, z) => [L[0] + c, L[1] + l, z], slat = (l0, l1, c0, c1, z0, z1, skin) => yard.box(on(l0, c0, z0), on(l1, c1, z1), skin);
    for (const o of [-0.42, 0.42]) { yard.rod(on(-0.9, o, 1.08), on(0.95, o, 1.08), 0.06, shine(STEEL[3], 0.5)); yard.rod(on(0.95, o, 1.08), on(1.25, o, 1.42), 0.06, shine(STEEL[3], 0.5)); for (const p of [-0.6, 0.1, 0.75]) yard.rod(on(p, o, 1.08), on(p, o, 1.34), 0.05, TIMBER[1]); }
    slat(-0.95, 1.05, -0.52, 0.52, 1.32, 1.42, (x, y, z, _, i, j) => boardsOf(TIMBER, j, i)); slat(-0.8, 0.1, -0.42, 0.42, 1.42, 2.15, (x, y, z, _, i, j, k) => { const l = y - L[1], c = x - L[0]; return [l + 0.8, 0.1 - l, c + 0.42, 0.42 - c, z - 1.42, 2.15 - z].filter((v) => v < 0.1).length > 1 ? TIMBER[1] : boardsOf(TIMBER, i + j, k); });
    yard.ball(on(0.55, 0, 1.72), [0.27, 0.27, 0.3], { c: "#5fe3c6", glow: 1.7, glowColour: "#4ff0cf" }); yard.drum("z", on(0.55, 0, 0), 0.12, 1.98, 2.14, shine(BRASS[3], 0.5));
    yard.done();
    w.path(g, [[-2, 8], [-2, 11]], "cobble", { wide: 2 }); w.set(-2, 8, 1, stairs("darkHewn", "n")); w.set(-1, 8, 1, stairs("darkHewn", "n"));
    w.lamppost(-4, 9, g(-4, 9) ?? 1, 2); w.lamppost(9, 1, g(9, 1) ?? 1, 2);
    w.tree(8, -7, g(8, -7) ?? 1, { kind: "frost", tall: 6 }); w.tree(-7, 5, g(-7, 5) ?? 1, { kind: "frost", tall: 5 }); w.tree(5, -8, g(5, -8) ?? 1, { kind: "frost", tall: 4 });
  },
};

/* ── 5. Colossus ───────────────────────────────────────────────────────── */

// Distances to simple solids: below zero is inside.
const roundBox = (x, y, z, a, b, c, r) => { const p = abs(x) - a + r, q = abs(y) - b + r, s = abs(z) - c + r; return hypot(max(p, 0), max(q, 0), max(s, 0)) + min(max(p, q, s), 0) - r; };
const egg = (x, y, z, a, b, c) => { const k = hypot(x / a, y / b, z / c), m = hypot(x / (a * a), y / (b * b), z / (c * c)); return m < 1e-6 ? -min(a, b, c) : (k * (k - 1)) / m; };
const limb = (x, y, z, a, b, ra, rb) => { const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], p = [x - a[0], y - a[1], z - a[2]], t = clamp(dot(p, d) / dot(d, d)); limb.t = t; return hypot(p[0] - d[0] * t, p[1] - d[1] * t, p[2] - d[2] * t) - (ra + (rb - ra) * t); };

/** A pine a couple of blocks tall, for making its surroundings look enormous. */
function tinyPine(s, x, y, z, h, tones = ["#122c25", "#1b4035", "#27564a", "#38705f"]) {
  s.box([x - 0.07, y - 0.07, z - 0.3], [x + 0.07, y + 0.07, z + h * 0.4], "#3b2c20"); const wide = h * 0.3, tiers = max(3, round(h * 1.9));
  s.fill([x - wide, y - wide, z + h * 0.16], [x + wide, y + wide, z + h], (a, b, c) => { const t = (c - z - h * 0.16) / (h * 0.84), f = mod(t * tiers, 1), r = wide * (1 - t) * (1.08 - f * 0.55) + 0.02; return hypot(a - x, b - y) < r + (hash(floor(a * 8), floor(b * 8), floor(c * 8)) - 0.5) * 0.13 ? 1 + f : 0; }, (a, b, c, what, i, j, k) => tones[clamp(floor((2 - what) * 2.2 + hash(i, j, k) * 1.5), 0, 3)], { grain: 1 });
}
/** A round-headed little tree. */
const tinyTree = (s, x, y, z, h, tones) => { s.box([x - 0.08, y - 0.08, z - 0.3], [x + 0.08, y + 0.08, z + h * 0.6], "#4b3723"); const r = h * 0.36; s.fill([x - r, y - r, z + h * 0.35], [x + r, y + r, z + h * 1.02], (a, b, c) => hypot((a - x) / r, (b - y) / r, (c - z - h * 0.68) / (r * 0.86)) + (smoothNoise3(a * 3, b * 3, c * 3, 5) - 0.5) * 0.7 < 0.95, (a, b, c, _, i, j, k) => tones[clamp(floor(((c - z - h * 0.35) / (r * 1.7)) * 2.6 + hash(i, j, k) * 1.6), 0, tones.length - 1)], { grain: 1 }); };

export const colossus = {
  title: "Sleeping stone colossus",
  seed: 53,
  build(w) {
    const S = 0.70710678, loc = (x, y) => [(x - y) * S, (x + y) * S], out = (p, f) => [(f + p) * S, (f - p) * S]; // p runs to the right of the picture, f toward the viewer
    const g = land(w, { a: 14.3, b: 7.7, depth: 4.6, top: "moss", height: (x, y) => { const [p, f] = loc(x, y), n = (smoothNoise(x / 3, y / 3, 7) - 0.5) * 2; return f + abs(p) * 0.1 + n < -3.6 ? 2 : f + n < -0.8 - (abs(p) < 4 ? 2.4 : 0) ? 1 : 0; } });
    const pool = out(0.9, 2.5), water = w.pond(g, pool[0] - 0.5, pool[1] - 0.5, 1.9, { depth: 1, floor: "hewn", rim: "mossCobble" });
    const s = new Sculpture(w, "colossus"), HEART = [0, 4.15];

    // The giant, as a list of rounded stones
    const ROLL = 0.13, HC = [0.2, -1.4, 9.5], BIG = 1.2, U = unit([0.42, 0.9, 0]), HA = [-2.9, 5.3], head = (p, f, z) => { const a = (p - HC[0]) / BIG, c = (z - HC[2]) / BIG; return [a * cos(ROLL) - c * sin(ROLL), (f - HC[1]) / BIG, a * sin(ROLL) + c * cos(ROLL)]; }, hand = (p, f) => [(p - HA[0]) * U[0] + (f - HA[1]) * U[1], (p - HA[0]) * U[1] - (f - HA[1]) * U[0]];
    const parts = [], add = (kind, c, R, d) => parts.push({ kind, c, R, d });
    add("torso", [0, -2.9, 3.4], 6.6, (p, f, z) => { const wide = 3.2 + clamp(z / 6.6) * 1.2, body = roundBox((p * 4.4) / wide, f + 2.9, z - 3.3, 4.4, 2.2, 3.9, 1.1), plate = roundBox(p, f + 1.05, z - 4.3, 2.95, 0.62, 2.1, 0.5); return max(min(body, plate), -max(hypot(p - HEART[0], z - HEART[1]) - 1.32, -f - 2.9)); });
    add("torso", [0, -2.9, 6.6], 4.2, (p, f, z) => egg(p, f + 2.9, z - 6.5, 3.9, 1.9, 1.35)); add("collar", [0, -2, 6.85], 3, (p, f, z) => { const r = hypot(p * 0.86, f + 2.1); return max(abs(r - 1.95) - 0.34, abs(z - 6.95 + (f + 2.1) * 0.22) - 0.42); });
    for (const o of [-1, 1]) {
      add("shoulder", [o * 4.95, -2.6, 6], 2.6, (p, f, z) => egg(p - o * 4.95, f + 2.6, z - 6, 2.25, 2.15, 2));
      add("arm", [o * 6.2, -1.1, 4], 3.1, (p, f, z) => limb(p, f, z, [o * 5.7, -2.2, 5.1], [o * 6.7, 0, 2.7], 1.3, 1.12)); add("elbow", [o * 6.75, 0.1, 2.5], 1.5, (p, f, z) => egg(p - o * 6.75, f - 0.1, z - 2.5, 1.3, 1.3, 1.25));
    }
    add("forearm", [-5.4, 2.1, 2], 3.7, (p, f, z) => { const d = limb(p, f, z, [-6.7, 0.1, 2.5], [-3.9, 3.9, 1.55], 1.2, 0.95); return d - (limb.t > 0.55 && limb.t < 0.86 ? 0.13 : 0); }); add("forearm", [5.4, 1.8, 2], 3.6, (p, f, z) => { const d = limb(p, f, z, [6.7, 0.1, 2.5], [4.2, 3.4, 1.5], 1.2, 0.95); return d - (limb.t > 0.55 && limb.t < 0.86 ? 0.13 : 0); });
    add("hand", [HA[0], HA[1], 1.5], 3.3, (p, f, z) => { const [u, v] = hand(p, f); return roundBox(u, v, z - 1.35, 2.1, 2.1, 0.68, 0.34) + 0.05 * (1 - min(1, hypot(u, v) / 1.9)); });
    for (let i = 0; i < 4; i++) { const v0 = -1.56 + i * 1.04, long = [1, 1.4, 1.35, 0.95][i]; add("finger", [HA[0] + U[0] * 2.9 + U[1] * v0, HA[1] + U[1] * 2.9 - U[0] * v0, 2], 2.4, (p, f, z) => { const [u, v] = hand(p, f); return min(limb(u, v, z, [1.8, v0, 1.4], [2 + long, v0 * 1.04, 1.62], 0.51, 0.46), limb(u, v, z, [2.14 + long, v0 * 1.04, 1.72], [2.55 + long, v0 * 1.02, 2.7], 0.46, 0.39)); }); }
    add("finger", [HA[0] - 2, HA[1] + 0.8, 2], 2.7, (p, f, z) => { const [u, v] = hand(p, f); return min(limb(u, v, z, [-0.9, -1.8, 1.5], [0.5, -2.75, 2], 0.55, 0.5), limb(u, v, z, [0.68, -2.82, 2.1], [1.3, -2.6, 2.9], 0.5, 0.41)); });
    add("hand", [3.2, 4.4, 1.2], 2.3, (p, f, z) => roundBox((p - 3.2) * 0.78 + (f - 4.4) * 0.62, (p - 3.2) * 0.62 - (f - 4.4) * 0.78, z - 1.25 - 0.2 * cos((p - 3.2) * 0.6), 1.3, 1.35, 0.55, 0.4)); for (let i = 0; i < 4; i++) { const v = -1 + i * 0.68, at = (u) => [3.2 - 0.78 * -u * -1 + 0.62 * v, 4.4 + 0.62 * u - 0.78 * v]; const [a, b] = [at(1.1), at(2.1)]; add("finger", [b[0], b[1], 1], 1.5, (p, f, z) => limb(p, f, z, [a[0], a[1], 1.35], [b[0], b[1], 0.95], 0.36, 0.34)); }
    add("neck", [0, -2.2, 7], 1.9, (p, f, z) => limb(p, f, z, [0, -2.5, 6.4], [0.1, -1.9, 7.6], 1.7, 1.5));
    add("head", HC, 4.7, (p, f, z) => {
      const [a, b, c] = head(p, f, z), jaw = 1 + max(0, -c - 0.4) * 0.11, o = abs(a);
      let d = roundBox(a * jaw, b * (1 + max(0, -c - 0.6) * 0.05), c, 2.1, 1.85, 2.25, 0.75);
      d = min(d, roundBox(a, b - 1.72, c - 0.62, 1.92, 0.42, 0.26, 0.16), roundBox(a, b - 1.95, c + 0.28, 0.27 + max(0, -c) * 0.12, 0.34, 0.92, 0.14), egg(o - 0.98, b - 1.72, c + 0.12, 0.74, 0.3, 0.46), egg(o - 1.25, b - 1.5, c + 1.05, 0.6, 0.42, 0.5));
      d = max(d, -max(abs(c + 0.5 - 0.3 * ((o - 0.98) / 0.62) ** 2) - 0.075, abs(o - 0.98) - 0.66, 1.62 - b), -max(abs(c + 1.42 + a * a * 0.12) - 0.06, o - 0.56, 1.5 - b));
      return d * BIG;
    });
    add("bronze", HC, 4.7, (p, f, z) => { const [a, b, c] = head(p, f, z); return max(roundBox(a, b, c, 2.2, 1.95, 2.6, 0.75), abs(c - 1.32) - 0.2) * BIG; });
    for (const o of [-1, 1]) add("boss", [HC[0] + o * 2.6, HC[1], HC[2]], 1.5, (p, f, z) => { const [a, b, c] = head(p, f, z); return max(hypot(b, c + 0.05) - 0.72, abs(a - o * 2.2) - 0.24 + (hypot(b, c + 0.05) > 0.5 ? 0 : 0.1)) * BIG; });

    let kind = "", gap = 9;
    const giant = (p, f, z) => { let best = 9, next = 9; for (const q of parts) { const dp = p - q.c[0], df = f - q.c[1], dz = z - q.c[2]; if (dp * dp + df * df + dz * dz > (q.R + 0.4) ** 2) continue; const d = q.d(p, f, z); if (d < best) { next = best; best = d; kind = q.kind; } else if (d < next) next = d; } gap = next - best; return best; };
    const surface = (p, z) => { for (let f = 9.5; f > -6; f -= 0.06) if (giant(p, f, z) < 0) return f; return null; }, crown = (p, f) => { for (let z = 13; z > 0; z -= 0.06) if (giant(p, f, z) < 0) return z; return null; };
    const STONE = ["#575a60", "#787c80", "#959a9b", "#adb1ae", "#c3c6bf", "#d9d8cc"], MOSS = ["#2b4a25", "#3a6231", "#4c7a3c", "#63944b", "#80ad60"], OLD = [...PATINA.slice(0, 4), COPPER[1]];
    let N = [0, 0, 1], sort = "", crease = 9, L = [0, 0, 0];
    s.fill([-10, -10, 0], [13, 13, 12.6], (x, y, z) => {
      const [p, f] = loc(x, y); if (abs(p) > 8.6 || f < -5.4 || f > 9.8) return 0; const d = giant(p, f, z); if (d > 0 || d < -0.2) return 0;
      sort = kind; crease = gap; const e = 0.12; N = unit([giant(p + e, f, z) - d, giant(p, f + e, z) - d, giant(p, f, z + e) - d + 1e-6]); L = [p, f, z]; return 1;
    }, (x, y, z, _, i, j, k) => {
      const [p, f, h] = L, rough = smoothNoise3(i / 11, j / 11, k / 11, 3) * 0.55 + smoothNoise3(i / 4, j / 4, k / 4, 8) * 0.3 + hash(i, j, k, 2) * 0.22;
      const heart = hypot(p - HEART[0], h - HEART[1]), front = f > -1.2 && abs(p) < 3.2 && sort === "torso", crack = abs(smoothNoise3(p * 1.15 + 20, f * 1.15, h * 1.15, 31) - 0.5);
      if (sort === "bronze") { const a = head(p, f, h)[0]; return abs(mod(a * 1.6 + 0.5, 1) - 0.5) < 0.17 && f > HC[1] ? beaten(BRASS[2], i, j, k) : shine(OLD[clamp(floor(rough * 5), 0, 4)], 0.2); }
      if (front && heart < 1.35) return heart < 1.4 && f < -1.2 ? "#2a2520" : STONE[0];
      const mossy = N[2] * 1.05 + (smoothNoise3(p * 0.9 + 9, f * 0.9, h * 0.7, 12) - 0.5) * 1.5 + (sort === "head" ? (h > HC[2] + 1.4 ? 0.05 : -0.55) : sort === "torso" || sort === "collar" ? -0.12 : -0.04) + (h < 2 ? 0.1 : 0);
      if (front && crack < 0.034 * (1 - heart / 3.3)) return { c: "#a05a20", glow: 2.6 * (1 - heart / 3.4), glowColour: "#ffa03c" };
      if (mossy > 0.74 + hash(i >> 1, j >> 1, k >> 1, 6) * 0.14) return hash(i, j, k, 14) < 0.012 ? "#f2e6a0" : MOSS[clamp(floor(smoothNoise3(i / 6, j / 6, k / 6, 5) * 3.4 + hash(i, j, k, 4) * 1.8), 0, 4)];
      let tone = 0.4 + rough * 4.6; if (crease < 0.14) tone -= 1.8; if (crack < 0.011) tone -= 1.9;
      if (sort === "torso") { const row = floor((h + 0.55) / 1.5), side = mod((abs(f + 0.9) < 0.9 || f > -1 ? p : f) + row * 1.1, 2.2); if (mod(h + 0.55, 1.5) < 0.085 || side < 0.085) tone -= 1.7; if (front) { if (abs(heart - 2.02) < 0.055 || abs(heart - 2.5) < 0.055) tone -= 2; if (heart > 2.05 && heart < 2.48 && mod((atan2(h - HEART[1], p) / (2 * PI)) * 28, 1) < 0.3) tone -= 1.6; } }
      if (sort === "shoulder") { const o = p < 0 ? -1 : 1, v = unit([p - o * 4.95, f + 2.6, h - 6]), ang = Math.acos(clamp(dot(v, unit([o * 0.35, 0.86, 0.3])), -1, 1)); if ([0.22, 0.52, 0.62, 0.98].some((q) => abs(ang - q) < 0.03)) tone -= 2; else if (ang < 0.22) tone += 0.6; }
      if (sort === "arm" || sort === "forearm") { const o = p < 0 ? -1 : 1, t = sort === "arm" ? (limb(p, f, h, [o * 5.7, -2.2, 5.1], [o * 6.7, 0, 2.7], 1, 1), limb.t * 3.5) : (limb(p, f, h, [o * 6.7, 0.1, 2.5], o < 0 ? [-3.9, 3.9, 1.55] : [4.2, 3.4, 1.5], 1, 1), limb.t); if (sort === "arm" ? mod(t, 1.3) < 0.09 : false) tone -= 1.8; if (sort === "forearm" && t > 0.55 && t < 0.86) return abs(t - 0.7) < 0.035 || t < 0.58 || t > 0.83 ? beaten(BRASS[2], i, j, k) : shine(OLD[clamp(floor(rough * 5), 0, 4)], 0.2); }
      if (sort === "head") { const [a, b, c] = head(p, f, h), o = abs(a); if (b > 1.4 && ((abs(c + 0.5 - 0.3 * ((o - 0.98) / 0.62) ** 2) < 0.12 && abs(o - 0.98) < 0.68) || (abs(c + 1.42 + a * a * 0.12) < 0.09 && o < 0.58))) return "#24262a"; if (b > 1.2 && abs(roundBox(a, 0, c + 0.35, 1.72, 1, 1.75, 0.8)) < 0.05) tone -= 1.3; }
      if (sort === "collar") return abs(mod((atan2(p, f + 2.1) / (2 * PI)) * 26, 1) - 0.5) < 0.12 ? STONE[0] : h > 7.18 || h < 6.72 ? shine(OLD[clamp(floor(rough * 5), 0, 4)], 0.2) : STONE[clamp(floor(tone + 0.5), 0, 5)];
      if (sort === "boss") return hypot(...head(p, f, h).slice(1)) > 0.5 ? shine(OLD[clamp(floor(rough * 5), 0, 4)], 0.2) : STONE[clamp(floor(tone), 0, 5)];
      if (smoothNoise3(i / 5, j / 5, k / 5, 44) > 0.8) return "#8b9468"; // lichen
      return STONE[clamp(floor(tone), 0, 5)];
    }, { grain: 1, skip: (x, y, z) => { const [p, f] = loc(x, y); return abs(p) > 9.6 || f < -6.4 || f > 10.8 || abs(giant(p, f, z)) > 1.35; } });
    // Its heart: a lantern behind ribs of old bronze
    const at = (p, f, z) => { const [x, y] = out(p, f); return [x, y, z]; };
    s.fill([-4, -4, HEART[1] - 1.8], [2, 2, HEART[1] + 1.8], (x, y, z) => { const [p, f] = loc(x, y), h = z - HEART[1], r = hypot(p, h); if (f > -0.55 && f < -0.28 && r > 1.26 && r < 1.62) return 1; if (r < 1.3 && f > -0.62 + 0.25 * (1 - (r / 1.3) ** 2) && f < -0.46 + 0.25 * (1 - (r / 1.3) ** 2) && (abs(mod(p + 0.26, 0.52) - 0.26) < 0.055 || abs(h) < 0.06)) return 1; const o = max(abs(p), abs(f + 1.7)); if (abs(h) < 0.95 && o < 0.72) return abs(h) > 0.72 ? 3 : o < 0.5 ? 2 : abs(p) > 0.56 && abs(f + 1.7) > 0.56 ? 3 : 0; if (h > 0.9 && h < 1.2 && o < 0.4) return 3; return 0; }, (x, y, z, what, i, j, k) => (what === 1 ? shine(hash(i, j, k) < 0.25 ? COPPER[2] : BRASS[1], 0.4) : what === 2 ? { c: "#a07a48", glow: hypot(loc(x, y)[0], (z - HEART[1]) * 0.8) < 0.3 ? 5.5 : 3.2, glowColour: hypot(loc(x, y)[0], (z - HEART[1]) * 0.8) < 0.3 ? "#ffd08a" : "#ffab4e", lamp: true } : shine(STEEL[1])), { grain: 1 });
    // What has grown over it: a beard and curtains of vine, a tree on its crown, saplings on its shoulders
    const green = (i, j, k) => MOSS[clamp(1 + floor(hash(i >> 1, j >> 1, k >> 1, 9) * 3.6), 0, 4)];
    const vine = (p, z0, long, seed) => { let f = surface(p, z0); if (f === null) return; let was = null; for (let n = 0; n * 0.14 < long; n++) { const z = z0 - n * 0.14, q = p + sin(n * 0.55 + seed) * 0.05, now = surface(q, z); f = now === null ? f : max(now, f - 0.05); const c = at(q, f + 0.05, z); if (was) s.rod(was, c, 0.05, (x, y, h, _, i, j, k) => green(i, j, k)); if (hash(n, seed, 3) < 0.55) s.ball(at(q + (hash(n, seed) - 0.5) * 0.24, f + 0.08, z), 0.1 + hash(n, seed, 2) * 0.05, (x, y, h, _, i, j, k) => (hash(seed, n, 8) < 0.12 ? "#f4e7b2" : green(i, j, k))); was = c; } };
    for (let i = 0; i < 13; i++) { const p = -0.95 + i * 0.17 + hash(i, 5) * 0.08; vine(p, 7.05 - abs(p - 0.1) * 0.1, 0.55 + (1 - abs(p - 0.1) / 1.1) * 0.75 + hash(i, 6) * 0.35, i); }
    for (const [p, z, long] of [[-2.45, 10.9, 2.6], [-2.3, 11, 1.5], [2.85, 10.6, 1.7], [2.7, 10.7, 2.8], [-4.4, 7.3, 1.6], [-5.3, 7, 2.8], [-6.1, 6.4, 1.6], [4.2, 7.4, 1.4], [5, 7.1, 2.5], [5.8, 6.7, 3], [6.4, 6, 1.3], [-3.2, 6.6, 1.3], [3, 6.7, 1.7], [-7.3, 3.3, 1.6], [7.2, 3.4, 1.8], [-6.6, 3.1, 1.2], [6.5, 3.1, 1.4]]) vine(p, z, long, round(p * 7 + z * 3));
    const FALL = ["#8a3a18", "#a64d1e", "#c86a28", "#e08a38", "#f0a850"], SPRING = ["#3b5f30", "#4a723a", "#5b8647", "#729c57", "#8fb56c"], on = (p, f, grow) => { const z = crown(p, f); if (z !== null) { const [x, y] = out(p, f); grow(x, y, z); } };
    on(0.35, -1.7, (x, y, z) => tinyTree(s, x, y, z, 2.2, FALL)); on(-0.9, -2.2, (x, y, z) => tinyPine(s, x, y, z, 1.2)); on(1.35, -2.2, (x, y, z) => tinyPine(s, x, y, z, 0.95));
    for (const [p, f, h] of [[-5.2, -2.9, 1.9], [-4.3, -3.3, 1.4], [-5.9, -2.5, 1.1], [4.9, -3.1, 1.5], [5.8, -2.7, 1.9], [5.3, -2, 0.9], [-6.6, 0, 1], [6.7, 0.2, 1.1]]) on(p, f, (x, y, z) => tinyPine(s, x, y, z, h));
    // A camp in the open hand
    const palm = (u, v, z) => at(HA[0] + u * U[0] + v * U[1], HA[1] + u * U[1] - v * U[0], z), fire = palm(0.75, -0.7, 1.98), tent = palm(-0.75, 0.55, 1.98), dir = unit([fire[0] - tent[0], fire[1] - tent[1], 0]);
    s.fill([tent[0] - 1.4, tent[1] - 1.4, 1.9], [tent[0] + 1.4, tent[1] + 1.4, 3.6], (x, y, z) => { const l = (x - tent[0]) * dir[0] + (y - tent[1]) * dir[1], q = -(x - tent[0]) * dir[1] + (y - tent[1]) * dir[0], h = z - 1.98, wide = 0.86 * (1 - h / 1.3); if (h > 1.62 || l < -0.9 || l > 0.98) return 0; if (hypot(q, h - 1.3) < 0.07) return 3; if (h > 1.3) return 0; if (l > 0.9 || abs(q) > wide) return 0; if (abs(q) > wide - 0.13 || l < -0.78) return 1; if (l > 0.76 && abs(q) > 0.12 + (1 - h / 1.3) * 0.34) return 1; return h < 0.1 ? 2 : l < 0.2 ? 4 : 0; }, (x, y, z, what, i, j, k) => { const l = (x - tent[0]) * dir[0] + (y - tent[1]) * dir[1]; return what === 3 ? TIMBER[1] : what === 2 ? "#8a5a3a" : what === 4 ? { c: "#c88a4a", glow: 1.5, glowColour: "#ffb45c" } : mod(l + 0.1, 0.5) < 0.25 ? tint("#b5382f", 0.95 + hash(i, j, k) * 0.1) : tint("#eadcb8", 0.95 + hash(i, j, k) * 0.1); });
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 2 * PI; s.ball([fire[0] + cos(a) * 0.34, fire[1] + sin(a) * 0.34, 2.02], 0.1, STONE[i % 2 ? 1 : 3]); } s.fill([fire[0] - 0.3, fire[1] - 0.3, 1.95], [fire[0] + 0.3, fire[1] + 0.3, 2.75], (x, y, z) => { const h = (z - 1.95) / 0.8, d = hypot(x - fire[0], y - fire[1]) + (hash(floor(x * 16), floor(y * 16)) - 0.5) * 0.12; return d < 0.27 * (1 - h) ? (d < 0.12 * (1 - h) ? 2 : 1) : 0; }, (x, y, z, what) => ({ c: "#8a6232", glow: what === 2 ? 9 : 4, glowColour: what === 2 ? "#ffd592" : "#ff8f38", lamp: true }));
    s.rod(palm(1.35, -0.95, 2.06), palm(1.15, -0.1, 2.06), 0.1, TIMBER[1]); s.rod(palm(0.2, -1.35, 2.06), palm(0.95, -1.5, 2.06), 0.1, TIMBER[1]); { const q = palm(-0.2, -1.3, 1.95), top = [q[0], q[1], 3.1]; s.rod(q, top, 0.05, TIMBER[1]); s.box([q[0] - 0.12, q[1] - 0.12, 2.95], [q[0] + 0.12, q[1] + 0.12, 3.25], { c: "#a07a48", glow: 5, glowColour: "#ffc877", lamp: true }); s.box([q[0] - 0.16, q[1] - 0.16, 3.25], [q[0] + 0.16, q[1] + 0.16, 3.32], STEEL[1]); }
    const rope = palm(-1.1, 2.12, 1.9); for (const o of [-0.14, 0.14]) s.rod([rope[0] + o * 0.7, rope[1] - o * 0.7, 1.95], [rope[0] + 0.2 + o * 0.7, rope[1] - 0.2 - o * 0.7, 0.9], 0.035, "#a08a62"); for (let i = 0; i < 5; i++) s.rod([rope[0] + 0.04 * i - 0.1, rope[1] - 0.04 * i + 0.1, 1.85 - i * 0.2], [rope[0] + 0.04 * i + 0.1, rope[1] - 0.04 * i - 0.1, 1.85 - i * 0.2], 0.03, TIMBER[2]);
    // Fireflies over the meadow
    for (let i = 0; i < 26; i++) { const p = (hash(i, 1, 55) - 0.5) * 19, f = -1 + hash(i, 2, 55) * 8, z = 2 + hash(i, 3, 55) * 3.2; const c = at(p, f, z), [cx, cy, cz] = c.map(floor); if (giant(p, f, z) < 0.5 || ![[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].some(([a, b, d]) => w.has(cx + a, cy + b, cz + d) || s.cells.has(`${cx + a},${cy + b},${cz + d}`))) continue; s.box([c[0], c[1], c[2]], [c[0] + 0.1, c[1] + 0.1, c[2] + 0.1], { c: "#e8ffb0", glow: 4.5, glowColour: "#d8ff80" }); }
    // Tiny woods round about
    for (let i = 0; i < 240; i++) { const p = (hash(i, 1, 77) - 0.5) * 25, f = (hash(i, 2, 77) - 0.5) * 15.5, [x, y] = out(p, f), z = g(floor(x), floor(y)); if (z === null || [[-0.5, 0], [0.5, 0], [0, 0.5], [0, -0.5]].some(([a, b]) => g(floor(x + a), floor(y + b)) !== z) || w.get(floor(x), floor(y), z - 1) !== "moss" || giant(p, f, z + 0.4) < 0.75 || (abs(p) < 5.4 && f > -1.2 && f < 7) || smoothNoise(x / 2.6, y / 2.6, 19) < 0.47) continue; const h = 1.3 + hash(i, 3, 77) * 1.7 + (f < -2 ? 0.6 : 0) - max(0, f) * 0.09; if (hash(i, 4, 77) < 0.2) tinyTree(s, x, y, z, h * 0.8, hash(i, 5, 77) < 0.3 ? FALL : SPRING); else tinyPine(s, x, y, z, h); }
    s.done();
    const glow = (p, f, z, o) => { const [x, y] = out(p, f); w.light(x, y, z, o); };
    glow(0, 1.1, 4, { power: 17, colour: "#ffb25a", radius: 0.4 }); glow(0, -1, 2.9, { power: 4, colour: "#ffb25a" }); glow(-0.4, 3.4, 6.4, { power: 13, colour: "#ffb868", radius: 0.6 }); w.light(fire[0], fire[1], 2.9, { power: 5, colour: "#ff9a48", radius: 0.12 }); if (water.length) { const c = water.reduce((q, [x, y]) => [q[0] + (x + 0.5) / water.length, q[1] + (y + 0.5) / water.length], [0, 0]); w.light(c[0], c[1], water[0][2] + 0.6, { power: 3.5, colour: "#7dffb0", radius: 0.1 }); }
    // A short meadow, thick with small flowers
    const meadow = [0, 1, 2, 3].map((n) => defineShape(`workshops-meadow-${n}`, (x, y, z) => { const h = hash(x, y, 1, 90 + n); if (h > 0.2) return 0; const tall = 1 + floor(hash(x, y, 2, 90 + n) * 4), bloom = hash(x, y, 3, 90 + n) < 0.16; if (bloom && z === tall) return ["#f6ecc0", "#ffffff", "#f3cf62", "#c9b4f0"][n]; return z < tall ? ["#38552f", "#4d7139", "#648a47"][min(2, z)] : 0; }));
    for (const { x, y, z } of g.cells()) if (!w.has(x, y, z) && w.get(x, y, z - 1) === "moss" && hash(x, y, 21) < 0.85) w.set(x, y, z, meadow[floor(hash(x, y, 22) * 4)]);
    w.hangings(g, 0.4);
  },
};

/* ── 6. Drill rig ──────────────────────────────────────────────────────── */

const PETROL = ["#12333c", "#1b4854", "#265f6d", "#347887", "#4f97a5"], AMBER = ["#7a5410", "#c68c1e", "#efae2a", "#ffc545", "#ffe08a"], ORE = ["#06262f", "#0a3a47", "#0f5263", "#157284", "#2396a8", "#43bccb", "#7bdde4", "#c4f8f6"];
/** Painted plate, chipped here and there down to dark steel. */
const painted = (tones, i, j, k, seed = 5) => { const n = smoothNoise3(i / 5, j / 5, k / 5, seed), h = hash(i, j, k, seed); return n > 0.8 && h < 0.7 ? shine(STEEL[1]) : shine(tones[h < 0.12 ? 1 : n < 0.3 ? 3 : 2], 0.3); };
const hazard = (along, up) => (mod(along + up, 10) < 5 ? shine(AMBER[3], 0.3) : shine("#1c1d22", 0.3));

export const drillrig = {
  title: "Drill rig over a quarry",
  seed: 61,
  build(w) {
    const X = 1.5, Y = 1.5, FLOOR = -2, inset = (x, y) => max(-1.2 - x, -1.2 - y) + (smoothNoise(x / 2.2, y / 2.2, 9) - 0.5) * 1.2;
    const g = land(w, { a: 13.2, b: 8, depth: 4, top: "sand", under: "rock", core: "rock", ores: 0, keep: [{ x: 3, y: 6, r: 2.6 }, { x: 6, y: 4, r: 1.6 }, { x: 6, y: -8, r: 2 }], height: (x, y) => { const t = inset(x, y); return t < 0 ? -3 : t < 1.7 ? -1 : t < 3.4 ? 1 : 3; } });
    const ground = new Set(); for (const { x, y, z } of g.cells()) for (let h = z - 1; w.has(x, y, h); h--) ground.add(`${x},${y},${h}`);
    const pool = w.pond(g, 8.4, 0.9, 2.5, { depth: 1, floor: "clayWhite" }), sump = pool.reduce((a, [x, y]) => [a[0] + (x + 0.5) / pool.length, a[1] + (y + 0.5) / pool.length], [0, 0]); for (const c of pool) ground.delete(c.join(","));
    const shore = (px, py) => { let d = 9; for (const [x, y] of pool) d = min(d, hypot(max(x - px, 0, px - x - 1), max(y - py, 0, py - y - 1))); return d; };
    const s = new Sculpture(w, "drillrig"), yellow = (x, y, z, _, i, j, k) => painted(AMBER, i, j, k), petrol = (x, y, z, _, i, j, k) => painted(PETROL, i, j, k, 8), steel = (x, y, z, _, i, j, k) => beaten(STEEL[3], i, j, k, { gloss: 0.45 }), dark = (x, y, z, _, i, j, k) => beaten(STEEL[1], i, j, k, { gloss: 0.35 });

    // The auger, and the string of pipe that turns it
    const BITE = -2.75, screw = (x, y, z) => { const p = x - X, q = y - Y, r = hypot(p, q); if (z < BITE || z > 7) return 0; if (z < 2.1) { const wide = 0.98 * min(1, 0.25 + (z - BITE) / 0.9), turn = mod(z / 0.95 - atan2(q, p) / (2 * PI), 1); if (r > 0.25 && r < wide && turn < 0.19) return r > wide - 0.12 ? 3 : 2; return r < 0.25 * min(1, 0.2 + (z - BITE) / 0.5) ? 1 : 0; } return r < (mod(z, 1.3) < 0.24 ? 0.26 : 0.17) ? 1 : 0; };
    const screwSkin = (x, y, z, what, i, j, k) => { const hot = clamp((BITE + 1.5 - z) / 1.5 + (hash(i, j, k) - 0.5) * 0.2); return hot > 0.12 ? { c: blend("#5a4a48", "#ff9a4a", hot), glow: round(hot * hot * 3.6 * 10) / 10, glowColour: hot > 0.7 ? "#ffb45a" : "#ff6a24", gloss: 0.3 } : beaten(STEEL[what === 3 ? 4 : what === 2 ? 3 : 2], i, j, k, { gloss: 0.5 }); };
    s.fill([X - 1, Y - 1, FLOOR], [X + 1, Y + 1, 7], screw, screwSkin);
    for (let i = 0; i < 22; i++) { const a = hash(i, 1, 5) * 2 * PI, r = 0.7 + hash(i, 2, 5) * 0.9, z = FLOOR + 0.15 + hash(i, 3, 5) * 1.5 * (1.3 - r * 0.6); s.box([X + cos(a) * r, Y + sin(a) * r, z], [X + cos(a) * r + 0.07, Y + sin(a) * r + 0.07, z + 0.07], { c: "#ffb45a", glow: 4, glowColour: "#ff9a3c" }); }

    // The derrick: four long legs, girts and crossed braces
    const TOP = 10.8, DECK = 3.1, reach = (z) => 3.35 - ((z - FLOOR) / (TOP - FLOOR)) * 2.45, leg = (n, z) => [X + [1, 0, -1, 0][n % 4] * reach(z), Y + [0, 1, 0, -1][n % 4] * reach(z), z];
    for (let n = 0; n < 4; n++) { const [x, y] = leg(n, FLOOR); s.rod(leg(n, FLOOR - 0.1), leg(n, TOP), 0.23, yellow); s.box([x - 0.42, y - 0.42, FLOOR], [x + 0.42, y + 0.42, FLOOR + 0.3], (a, b, c, _, i, j, k) => ["#6b6f78", "#7d818a", "#8f939b"][floor(hash(i >> 1, j >> 1, k >> 1) * 2.99)]); }
    const levels = [DECK + 0.1, 5, 6.7, 8.2, 9.55, TOP]; levels.forEach((z, m) => { for (let n = 0; n < 4; n++) { s.rod(leg(n, z), leg(n + 1, z), 0.12, yellow); const up = levels[m + 1]; if (up) { s.rod(leg(n, z), leg(n + 1, up), 0.085, yellow); s.rod(leg(n + 1, z), leg(n, up), 0.085, yellow); } } });
    for (const z of levels.slice(1)) for (const n of [0, 1]) { const [x, y] = leg(n, z), bulb = (a, b) => s.box([a - 0.09, b - 0.09, z - 0.1], [a + 0.09, b + 0.09, z + 0.1], { c: "#e8dcc0", glow: 6, glowColour: "#fff0cc", lamp: true }); bulb(x + (n ? 0 : 0.3), y + (n ? 0.3 : 0)); if (n) { const [p, q] = leg(0, z); bulb((x + p) / 2 + 0.14, (y + q) / 2 + 0.14); } }
    for (let n = 0; n < 4; n++) { if (n) { s.rod(leg(n, 0.6), leg(n + 1, 0.6), 0.08, yellow); s.rod(leg(n, 0.6), leg(n + 1, DECK - 0.2), 0.065, yellow); s.rod(leg(n + 1, 0.6), leg(n, DECK - 0.2), 0.065, yellow); } else for (const [q, o] of [[0, 1], [1, 0]]) { const p = leg(q, 1.5), c = leg(o, DECK - 0.2), d = leg(q, DECK - 0.2); s.rod(p, [d[0] + (c[0] - d[0]) * 0.3, d[1] + (c[1] - d[1]) * 0.3, DECK - 0.2], 0.08, yellow); } }
    // The drill deck, with a hazard-striped edge, a rail, the turntable and a winch
    const D = 2.6; s.fill([X - D, Y - D, DECK - 0.3], [X + D, Y + D, DECK + 0.25], (x, y, z) => { const p = max(abs(x - X), abs(y - Y)), h = z - DECK; if (p > D || hypot(x - X, y - Y) < 0.8) return 0; if (p > D - 0.2) return 1; if (h > 0 && h < 0.13) return 2; return h < 0 && (abs(mod(x - X + 0.6, 1.2) - 0.6) < 0.08 || abs(mod(y - Y + 0.6, 1.2) - 0.6) < 0.08) ? 3 : 0; }, (x, y, z, what, i, j, k) => (what === 1 ? (z > DECK + 0.19 ? shine(STEEL[3]) : hazard(abs(x - X) > abs(y - Y) ? j : i, k)) : what === 2 ? shine(mod(i, 4) === 0 || mod(j, 4) === 0 ? STEEL[3] : STEEL[1]) : shine(STEEL[2])));
    s.fill([X - 1.1, Y - 1.1, DECK + 0.1], [X + 1.1, Y + 1.1, DECK + 0.5], (x, y, z) => { const r = hypot(x - X, y - Y), h = z - DECK; return r > 0.36 && r < (h < 0.3 ? 1.05 : 0.8) ? (h < 0.3 ? 1 : 2) : 0; }, (x, y, z, what, i, j, k) => { const t = atan2(y - Y, x - X), r = hypot(x - X, y - Y); return what === 1 ? (r > 0.86 && abs(sin(t * 6)) < 0.25 && z > DECK + 0.22 ? shine(BRASS[4], 0.5) : painted(AMBER, i, j, k)) : beaten(BRASS[2], i, j, k, { gloss: 0.5 }); });
    const railing = (a, b, gap = null) => { const n = round(hypot(b[0] - a[0], b[1] - a[1]) / 0.86); for (let i = 0; i <= n; i++) { const p = [0, 1, 2].map((q) => a[q] + ((b[q] - a[q]) * i) / n); if (gap && hypot(p[0] - gap[0], p[1] - gap[1]) < 0.4) continue; s.rod(p, [p[0], p[1], p[2] + 0.85], 0.045, yellow); } for (const h of [0.45, 0.85]) s.rod([a[0], a[1], a[2] + h], [b[0], b[1], b[2] + h], 0.04, yellow); };
    const R0 = DECK + 0.2, E = D - 0.1; railing([X - E, Y + E, R0], [X + E, Y + E, R0]); railing([X + E, Y - E, R0], [X + E, Y + E, R0]); railing([X - E, Y - E, R0], [X + E, Y - E, R0]); railing([X - E, Y - E, R0], [X - E, Y + 0.6, R0]); railing([X - E, Y + 1.95, R0], [X - E, Y + E, R0]);
    s.drum("y", [X - 1.35, 0, DECK + 0.75], 0.44, Y - 1.5, Y - 0.1, (x, y, z, _, i, j, k) => shine(mod(j, 2) ? STEEL[3] : STEEL[1], 0.4)); for (const o of [-1.55, -0.12]) s.drum("y", [X - 1.35, 0, DECK + 0.75], 0.6, Y + o, Y + o + 0.1, petrol);
    // Travelling block and top drive, hung from the crown
    s.box([X - 0.52, Y - 0.52, 6.75], [X + 0.52, Y + 0.52, 7.95], (x, y, z, _, i, j, k) => (z < 7.05 ? hazard(abs(x - X) > abs(y - Y) ? j : i, k) : z > 7.85 ? shine(STEEL[2]) : painted(AMBER, i, j, k))); dial(s, [X + 0.54, Y, 7.45], [1, 0, 0], 0.26); s.drum("y", [X, 0, 7.45], 0.3, Y + 0.5, Y + 0.72, (x, y, z, _, i, j, k) => beaten(COPPER[2], i, j, k));
    s.box([X - 0.3, Y - 0.16, 7.95], [X + 0.3, Y + 0.16, 8.5], petrol); for (const o of [-0.24, -0.08, 0.08, 0.24]) s.rod([X + o, Y, 8.4], [X + o, Y, TOP + 0.5], 0.035, shine(STEEL[4])); s.rod([X - 1.35, Y - 0.8, DECK + 1.1], [X - 0.4, Y - 0.1, TOP + 0.7], 0.035, shine(STEEL[4]));
    // Crown: a small platform, two sheaves and a warning lamp
    s.box([X - 1, Y - 1, TOP], [X + 1, Y + 1, TOP + 0.16], (x, y, z, _, i, j, k) => (max(abs(x - X), abs(y - Y)) > 0.92 ? hazard(abs(x - X) > abs(y - Y) ? j : i, k) : shine(STEEL[2]))); pulley(s, "x", [X - 0.22, Y, TOP + 0.78], 0.6, { tones: STEEL }); pulley(s, "x", [X + 0.22, Y, TOP + 0.78], 0.6, { tones: STEEL });
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.rod([X + a * 0.8, Y + b * 0.8, TOP + 0.1], [X + a * 0.12, Y + b * 0.12, TOP + 1.55], 0.07, yellow); s.box([X - 0.2, Y - 0.2, TOP + 1.5], [X + 0.2, Y + 0.2, TOP + 1.62], dark); s.ball([X, Y, TOP + 1.76], [0.15, 0.15, 0.2], { c: "#ff5a4a", glow: 3.4, glowColour: "#ff3a2c", lamp: true });
    // The driller's cabin, slung from the side of the deck
    const Q = [X + D + 0.65, Y - 0.7], cab = [0.65, 0.95, 1.75]; s.fill([Q[0] - 0.8, Q[1] - 1.1, DECK - 0.1], [Q[0] + 0.8, Q[1] + 1.1, DECK + 2.1], (x, y, z) => { const p = abs(x - Q[0]), q = abs(y - Q[1]), h = z - DECK; if (h > cab[2]) return p < cab[0] + 0.14 && q < cab[1] + 0.14 && h < cab[2] + 0.17 ? 4 : 0; if (p > cab[0] || q > cab[1]) return 0; if (h < 0.1) return 5; const post = p > cab[0] - 0.13 && q > cab[1] - 0.13; return h > 0.66 && h < 1.52 && !post ? (p < cab[0] - 0.06 && q < cab[1] - 0.06 ? (abs(q) < 0.045 && p > cab[0] - 0.12 ? 1 : 2) : 0) : 1; }, (x, y, z, what, i, j, k) => (what === 2 ? { c: "#5a3f20", glow: (z < DECK + 1.16 && abs(y - Q[1] + 0.3) < 0.24) || (z < DECK + 0.98 && y > Q[1] + 0.2) ? 0.25 : 1 - (z - DECK - 0.66) * 0.35, glowColour: "#ffae48", gloss: 0.2, rough: 0.1 } : what === 4 ? painted(PETROL, i, j, k, 8) : what === 5 ? hazard(x > Q[0] + cab[0] - 0.1 ? j : i, k) : painted(AMBER, i, j, k)));
    for (const o of [-0.7, 0.7]) s.rod([Q[0] + 0.35, Q[1] + o, DECK], leg(0, 1.2), 0.08, dark);

    // The conveyor climbs out of the pit; lumps of bright ore ride up it
    const CX = 6, foot = [CX, 3.4, -1.25], tip = [CX, -7, 6.75], RUN = hypot(tip[1] - foot[1], tip[2] - foot[2]), dir = [0, (tip[1] - foot[1]) / RUN, (tip[2] - foot[2]) / RUN], along = (x, y, z) => (y - foot[1]) * dir[1] + (z - foot[2]) * dir[2], over = (x, y, z) => (y - foot[1]) * dir[2] - (z - foot[2]) * dir[1], onBelt = (l, c, n) => [CX + c, foot[1] + dir[1] * l + dir[2] * n, foot[2] + dir[2] * l - dir[1] * n];
    s.fill([CX - 0.8, tip[1] - 0.6, foot[2] - 0.9], [CX + 0.8, foot[1] + 0.6, tip[2] + 0.5], (x, y, z) => {
      const l = along(x, y, z), n = over(x, y, z), c = abs(x - CX); if (n > 0.3 || n < -0.95) return 0;
      if (l < 0 || l > RUN) { const r = hypot(l < 0 ? l : l - RUN, n + 0.22); return c < 0.5 && r < 0.3 ? (r > 0.22 ? 1 : 5) : c < 0.68 && r < 0.12 ? 5 : 0; }
      const belt = 0.2 * (c / 0.5) ** 2; if (c < 0.5) { if (n < belt && n > belt - 0.08) return 1; if (n < -0.44 && n > -0.52) return 1; if (n > -0.24 && n < -0.06 && mod(l, 0.8) < 0.16) return 5; return 0; }
      if (c > 0.56 && c < 0.7) { if (n > -0.3 && n < 0.2) return n > 0.12 || n < -0.22 ? 2 : c > 0.64 && mod(l, 0.8) < 0.14 && abs(n + 0.05) < 0.07 ? 4 : 3; if (n < -0.76 && n > -0.9) return 2; const m = mod(l, 1.3), q = (-0.3 - n) / 0.46; return n <= -0.3 && n > -0.9 && (m < 0.09 || abs(m - 0.045 - q * 1.2) < 0.075) ? 3 : 0; } return 0;
    }, (x, y, z, what, i, j, k) => (what === 1 ? { c: ["#1d1e24", "#26282f", "#32343c"][floor(hash(i >> 1, j, k) * 2.99)], gloss: 0.12 } : what === 4 ? shine(STEEL[4]) : what === 5 ? shine(STEEL[3], 0.45) : painted(PETROL, i, j, k, what === 2 ? 3 : 8)));
    for (const [l, z0] of [[3.4, FLOOR], [6.1, 0], [10.9, 4]]) { const p = onBelt(l, 0, -0.85); if (z0 === 0 && (g(6, floor(p[1])) ?? -9) !== 0) continue; for (const o of [-1, 1]) { s.rod([CX + o * 0.62, p[1], p[2]], [CX + o * 0.95, p[1] + 0.35, z0], 0.09, petrol); s.rod([CX + o * 0.62, p[1], p[2]], [CX + o * 0.95, p[1] - 0.35, z0], 0.09, petrol); } s.rod([CX - 0.8, p[1], (p[2] + z0) / 2], [CX + 0.8, p[1], (p[2] + z0) / 2], 0.06, petrol); }
    const EARTH = ["#6a2f22", "#8a3f2a", "#a85236", "#c26d42", "#dba06a"], stone = (i, j, k, seed = 1) => EARTH[clamp(floor(hash(i >> 1, j >> 1, k >> 1, seed) * 3.2 + smoothNoise3(i / 6, j / 6, k / 6, seed) * 2), 0, 4)];
    const vein = (v) => (v > 0.7 ? { c: ORE[6], glow: 1.1, glowColour: "#45d6e6", gloss: 0.3 } : { c: ORE[4], glow: 0.45, glowColour: "#2fb8cc", gloss: 0.3 });
    const ore = (at, r, n) => { const cuts = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => [unit([hash(n, i, 1) - 0.5, hash(n, i, 2) - 0.5, hash(n, i, 3) - 0.4]), r * (0.58 + hash(n, i, 4) * 0.34)]); s.fill(at.map((v) => v - r), at.map((v) => v + r), (x, y, z) => { const p = [x - at[0], y - at[1], z - at[2]]; return hypot(...p) < r && cuts.every(([d, l]) => dot(p, d) < l); }, (x, y, z, _, i, j, k) => { const v = smoothNoise3(i / 2.8 + n * 7, j / 2.8, k / 2.8, n); return v > 0.56 ? vein(v) : stone(i, j, k, n); }); };
    for (let i = 0; i < 13; i++) { const l = 0.7 + i * 0.98 + hash(i, 3, 8) * 0.3, r = 0.24 + hash(i, 1, 8) * 0.12; if (l > RUN - 0.2) break; ore(onBelt(l, (hash(i, 2, 8) - 0.5) * 0.3, r * 0.75), r * 1.15, i); }

    // It is fed from a hopper, and drops its load into a bin on the rim
    const heap = (x, y, z, r, h, skin, seed = 0) => s.fill([x - r, y - r, z], [x + r, y + r, z + h + 0.4], (a, b, c) => { const d = hypot(a - x, b - y) / r; return c - z < h * (1 - d ** 1.25) + (smoothNoise(a * 2.6 + seed, b * 2.6, 6) - 0.45) * 0.42 * (1 - d) ? 1 : 0; }, skin, { grain: 2 });
    const spoil = (seed, rich = 0) => (x, y, z, _, i, j, k) => { const v = smoothNoise3(i / 3.2 + seed, j / 3.2, k / 3.2, seed); return v > 1 - rich ? vein(v + rich - 0.36) : stone(i, j, k, seed); };
    s.fill([CX - 1.1, 2.8, FLOOR], [CX + 1.1, 5.2, 0.1], (x, y, z) => { const p = max(abs(x - CX), abs(y - 4)), h = z - FLOOR, wide = 0.35 + clamp((h - 0.5) / 1.1) * 0.72; if (h > 1.6) return p > 0.92 && p < 1.09 && h < 1.86 ? 2 : 0; if (h > 0.5 && p < wide && p > wide - 0.14) return 1; return h < 1.6 && abs(abs(x - CX) - 0.98) < 0.09 && abs(abs(y - 4) - 0.98) < 0.09 ? 3 : h > 1.1 && p < wide ? 4 : 0; }, (x, y, z, what, i, j, k) => (what === 2 ? hazard(abs(x - CX) > abs(y - 4) ? j : i, k) : what === 4 ? spoil(4, 0.3)(x, y, z, what, i, j, k) : painted(PETROL, i, j, k, 8)));
    heap(CX, 4, FLOOR + 1.25, 0.92, 0.75, spoil(4, 0.36), 3);
    const BIN = [CX, -8.3], bw = 1.35; s.fill([BIN[0] - bw - 0.2, BIN[1] - bw - 0.2, 4], [BIN[0] + bw + 0.2, BIN[1] + bw + 0.2, 6], (x, y, z) => { const p = abs(x - BIN[0]), q = abs(y - BIN[1]), o = max(p, q), h = z - 4; if (o > bw + 0.12 || h > 1.9) return 0; const post = (abs(p - bw + 0.02) < 0.13 && (q > bw - 0.16 || q < 0.12)) || (abs(q - bw + 0.02) < 0.13 && (p > bw - 0.16 || p < 0.12)); if (post) return 2; return o < bw - 0.03 && o > bw - 0.18 && h < 1.72 ? 1 : 0; }, (x, y, z, what, i, j, k) => (what === 2 ? painted(PETROL, i, j, k, 8) : boardsOf(TIMBER, abs(x - BIN[0]) > abs(y - BIN[1]) ? j : i, k)));
    s.box([BIN[0] - 1.18, BIN[1] - 1.18, 4], [BIN[0] + 1.18, BIN[1] + 1.18, 5.3], (x, y, z, _, i, j, k) => stone(i, j, k, 6)); heap(BIN[0], BIN[1] + 0.1, 5.25, 1.18, 1.05, spoil(7, 0.42), 5); for (let i = 0; i < 7; i++) { const a = hash(i, 1, 44) * 2 * PI, r = hash(i, 2, 44) * 0.75; ore([BIN[0] + cos(a) * r, BIN[1] + 0.1 + sin(a) * r, 5.5 + (1 - r) * 0.72], 0.24 + hash(i, 3, 44) * 0.1, i + 40); }
    ore([CX, tip[1] - 0.55, 6.5], 0.2, 71); heap(9, -5.4, 4, 1.7, 1.35, spoil(9, 0.24), 11); heap(0.2, 7.2, FLOOR, 1.5, 1.35, spoil(12, 0.26), 14); heap(-1, 5.6, FLOOR, 0.9, 0.6, spoil(13), 17);

    // A dump truck waits under its load
    { const x0 = 3.1, y0 = 6.5, z0 = FLOOR;
      for (const [o, n] of [[-1.02, 1], [0.98, 1]]) for (const q of [-0.72, 0.72]) s.fill([x0 + o - 0.55, y0 + q - 0.22, z0], [x0 + o + 0.55, y0 + q + 0.22, z0 + 1.1], (x, y, z) => { const r = hypot(x - x0 - o, z - z0 - 0.5), c = abs(y - y0 - q); return r < 0.5 && c < 0.2 ? (r > 0.27 ? (r > 0.45 && mod(atan2(z - z0 - 0.5, x - x0 - o) * 7, 1) < 0.35 ? 0 : 1) : c < 0.15 ? 2 : 0) : 0; }, (x, y, z, what, i, j, k) => (what === 1 ? { c: hash(i, j, k) < 0.4 ? "#23242a" : "#1a1b20", gloss: 0.1 } : painted(AMBER, i, j, k)));
      s.box([x0 - 1.55, y0 - 0.5, z0 + 0.42], [x0 + 1.6, y0 + 0.5, z0 + 0.66], dark); s.box([x0 + 1.5, y0 - 0.78, z0 + 0.34], [x0 + 1.72, y0 + 0.78, z0 + 0.72], (x, y, z, _, i, j, k) => hazard(j, k));
      s.fill([x0 - 1.9, y0 - 1.1, z0 + 0.6], [x0 + 1.2, y0 + 1.1, z0 + 2.1], (x, y, z) => { const h = (z - z0 - 0.7) / 1.05, p = x - x0, q = abs(y - y0); if (h < 0) return 0; const back = -1.6 - h * 0.22, front = 0.3 + h * 0.18, wide = 0.68 + h * 0.24; if (h > 1) return h < 1.12 && p > back - 0.05 && p < 1.15 && q < wide + 0.05 && (p > front - 0.12 || p < back + 0.16 || q > wide - 0.12) ? 2 : 0; if (p < back || p > front || q > wide) return 0; const inner = p > back + 0.12 && p < front - 0.12 && q < wide - 0.12; return inner ? (h < 0.8 ? 3 : 0) : mod(p + 0.1, 0.62) < 0.1 || h < 0.1 ? 2 : 1; }, (x, y, z, what, i, j, k) => (what === 3 ? stone(i, j, k, 8) : painted(AMBER, i, j, k, what === 2 ? 3 : 5)));
      heap(x0 - 0.68, y0, z0 + 1.45, 0.86, 0.75, spoil(21, 0.36), 21); ore([x0 - 0.9, y0 + 0.2, z0 + 2.05], 0.22, 81); ore([x0 - 0.35, y0 - 0.15, z0 + 1.95], 0.2, 82);
      s.fill([x0 + 0.5, y0 - 0.72, z0 + 0.66], [x0 + 1.5, y0 + 0.72, z0 + 1.72], (x, y, z) => { const p = x - x0, q = abs(y - y0), h = z - z0; if (p > 1.02 && h > 1.12) return 0; if (h > 1.62) return p < 1.02 ? 1 : 0; if (h > 1.06 && h < 1.54 && p < 1.02) { const post = (p > 0.9 || p < 0.62) && q > 0.6; return post ? 1 : p < 0.96 && q < 0.66 ? 2 : 0; } return p > 1.42 && h > 0.74 && h < 1.02 ? (abs(q - 0.52) < 0.13 ? 3 : q < 0.34 ? 4 : 1) : 1; }, (x, y, z, what, i, j, k) => (what === 2 ? { c: "#5a3f20", glow: abs(y - y0 - 0.25) < 0.17 && z < z0 + 1.36 ? 0.25 : 1, glowColour: "#ffb050", gloss: 0.2, rough: 0.1 } : what === 3 ? { c: "#c8b890", glow: 4, glowColour: "#ffe6b4", lamp: true } : what === 4 ? shine(mod(k, 2) ? STEEL[0] : STEEL[3]) : painted(AMBER, i, j, k)));
    }

    // Site hut of ribbed tin on timber skids, a stove pipe, and a water tank on legs
    const H = [-8.6, -5.6, -0.4, 3.4], HZ = 4.3, wallH = 2.1, tin = (x, y, z, _, i, j, k) => { const l = abs(x - H[1]) < 0.12 ? j : i, h = z - HZ; return h < 0.5 ? painted(PETROL, i, j, k, 8) : h < 0.6 ? shine(BRASS[3]) : smoothNoise(l / 6, k / 4, 31) > 0.82 - (0.12 * h) / wallH ? shine("#9a5a34", 0.1) : shine(["#a9a692", "#c5c2ac", "#d9d6c0"][mod(l, 4) === 0 ? 0 : mod(l, 4) === 2 ? 2 : 1], 0.15, 0.4); };
    for (const y of [0.1, 1.5, 2.9]) s.box([H[0] - 0.1, y - 0.14, 4], [H[1] + 0.3, y + 0.14, 4.3], (x, y1, z, _, i, j, k) => boardsOf(DARKWOOD, i, k));
    s.fill([H[0], H[2], HZ], [H[1] + 0.1, H[3] + 0.1, HZ + wallH + 1], (x, y, z) => { const top = HZ + wallH + 0.55 * (1 - ((x - (H[0] + H[1]) / 2) / 1.5) ** 2); if (z > top) return 0; const p = H[1] - x, q = H[3] - y, l = p < q ? floor(y * 16) : floor(x * 16); return min(p, q) > (mod(l, 4) === 0 ? 0.06 : 0) && min(p, q) < 0.4 ? 1 : 0; }, tin);
    s.fill([H[0] - 0.35, H[2] - 0.3, HZ + wallH - 0.4], [H[1] + 0.4, H[3] + 0.4, HZ + wallH + 1], (x, y, z) => { const t = (x - (H[0] + H[1]) / 2) / 1.82, h = HZ + wallH + 0.04 + 0.62 * (1 - t * t) + (mod(floor(y * 16), 5) < 2 ? 0.06 : 0); return abs(t) < 1 && z < h && z > h - 0.16 ? 1 : 0; }, (x, y, z, _, i, j, k) => (smoothNoise(i / 7, j / 9, 17) > 0.7 ? shine(["#8a4a2c", "#a05c36"][hash(i, j) < 0.5 ? 0 : 1], 0.1) : shine(PETROL[mod(j, 5) < 2 ? 3 : 1 + (hash(i >> 1, j, 3) < 0.3 ? 1 : 0)], 0.3)));
    casement(s, "x", [H[1] + 0.08, 0.6, HZ + 0.8], 1.15, 0.85, 3, PETROL); casement(s, "y", [-7.1, H[3] + 0.08, HZ + 0.8], 1.6, 0.85, 4, PETROL);
    s.box([H[1], 1.55, HZ], [H[1] + 0.12, 2.65, HZ + 1.75], (x, y, z, _, i, j, k) => (y < 1.65 || y > 2.55 || z > HZ + 1.65 ? shine(BRASS[2]) : y > 1.85 && y < 2.35 && z > HZ + 1 && z < HZ + 1.42 ? { c: "#6a4a24", glow: 1.7, glowColour: "#ffb450" } : boardsOf(["#4f1215", "#7a1f20", "#962b29", "#ad3a33"], k, j))); s.box([H[1] + 0.1, 1.5, 4], [H[1] + 0.75, 2.7, 4.16], (x, y, z, _, i, j) => boardsOf(TIMBER, j, i));
    s.fill([H[1], 1.3, HZ + 1.75], [H[1] + 0.8, 2.9, HZ + 2.15], (x, y, z) => { const h = HZ + 2.08 - (x - H[1]) * 0.35; return z < h && z > h - 0.09 ? 1 : 0; }, petrol); s.rod([-7.9, 0.4, HZ + 2.2], [-7.9, 0.4, HZ + 3.5], 0.14, dark); s.drum("z", [-7.9, 0.4, 0], 0.24, HZ + 3.45, HZ + 3.6, dark); for (const [x, y, z, r] of [[-7.85, 0.35, HZ + 4, 0.26], [-7.6, 0.1, HZ + 4.45, 0.4], [-7.1, -0.4, HZ + 4.95, 0.52], [-6.4, -1, HZ + 5.3, 0.42]]) s.ball([x, y, z], [r, r, r * 0.8], (a, b, c, _, i, j, k) => ["#aab6c8", "#c3cede", "#dbe4f0"][clamp(floor(1.2 + ((c - z) / r) * 1.4 + hash(i >> 1, j >> 1, k >> 1) * 0.9), 0, 2)], { grain: 2 });
    const W = [-9.2, 5.9, 5.9]; s.drum("z", W, 0.92, W[2], W[2] + 1.6, (x, y, z, _, i, j, k) => { const t = round(atan2(y - W[1], x - W[0]) * 15); return [0.2, 0.8, 1.4].some((h) => abs(z - W[2] - h) < 0.06) ? shine(STEEL[1]) : boardsOf(TIMBER, k, t); }); s.fill([W[0] - 1.1, W[1] - 1.1, W[2] + 1.6], [W[0] + 1.1, W[1] + 1.1, W[2] + 2.4], (x, y, z) => hypot(x - W[0], y - W[1]) < 1.08 * (1 - (z - W[2] - 1.6) / 0.78), (x, y, z, _, i, j, k) => painted(PETROL, i, j, k, 8), { grain: 2 });
    for (const [a, b] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) s.rod([W[0] + a * 0.85, W[1] + b * 0.85, 4], [W[0] + a * 0.6, W[1] + b * 0.6, W[2]], 0.11, (x, y, z, _, i, j, k) => TIMBER[hash(i >> 1, j >> 1, k >> 2) < 0.4 ? 1 : 2]); s.box([W[0] - 0.9, W[1] - 0.9, W[2] - 0.14], [W[0] + 0.9, W[1] + 0.9, W[2]], (x, y, z, _, i, j) => boardsOf(TIMBER, i, j)); s.rod([W[0] + 0.8, W[1] - 0.8, 4.1], [W[0] + 0.62, W[1] + 0.62, W[2]], 0.05, TIMBER[1]);
    for (const [x, y, c] of [[-5.1, 4.1, "#a83a2c"], [-5.3, 4.8, "#2a6e7d"], [-4.95, 5.35, "#d99a22"]]) if (g(floor(x), floor(y)) === 4) s.drum("z", [x, y, 0], 0.3, 4, 4.85, (a, b, z, _, i, j, k) => (abs(z - 4.28) < 0.04 || abs(z - 4.56) < 0.04 || z > 4.8 ? shine(tint(c, 1.25)) : shine(tint(c, 0.9 + hash(i, j, k) * 0.15))));

    // A plank gangway from the rim to the deck
    const edge = (y, level) => { for (let x = 4; x > -9; x--) if ((g(x, y) ?? -9) >= level) return x + 1; return null; }, GY = Y + 1.25, rim = edge(floor(GY), 4) - 0.1, G0 = [rim, GY, 4.02], G1 = [X - D, GY, DECK + 0.22], down = (x) => G0[2] + ((x - G0[0]) / (G1[0] - G0[0])) * (G1[2] - G0[2]); s.fill([rim - 0.4, GY - 0.6, DECK - 0.2], [G1[0], GY + 0.6, 4.2], (x, y, z) => { const n = z - down(x), q = abs(y - GY); return n < 0.08 && n > -0.06 && q < 0.58 ? 1 : n <= -0.06 && n > -0.26 && abs(q - 0.46) < 0.08 ? 2 : 0; }, (x, y, z, what, i, j) => (what === 2 ? shine(STEEL[2]) : boardsOf(TIMBER, j, i)));
    for (const o of [-0.55, 0.55]) { for (let i = 0; i <= 4; i++) { const x = rim + ((G1[0] - rim) * i) / 4; s.rod([x, GY + o, down(x)], [x, GY + o, down(x) + 0.85], 0.045, yellow); } s.rod([rim, GY + o, G0[2] + 0.85], [G1[0], GY + o, G1[2] + 0.85], 0.045, yellow); }

    // Floodlight masts on the rim, turned on the pit
    const mast = (x, y, z, h, turn) => { const c = cos(turn), n = sin(turn); for (const a of [0, 2.1, 4.2]) s.rod([x, y, z + 1], [x + cos(a + turn) * 0.75, y + sin(a + turn) * 0.75, z], 0.06, dark); s.rod([x, y, z], [x, y, z + h], 0.09, yellow);
      s.fill([x - 1, y - 1, z + h - 0.7], [x + 1, y + 1, z + h + 0.8], (a, b, d) => { const f = (a - x) * c + (b - y) * n, q = -(a - x) * n + (b - y) * c, u = d - z - h, l = f * 0.88 - u * 0.47, t = f * 0.47 + u * 0.88; if (abs(q) > 0.74 || abs(t) > 0.5 || l < -0.1 || l > 0.22) return 0; if (l < 0.08) return 1; const e = abs(abs(q) - 0.36), m = abs(abs(t) - 0.24); return e < 0.27 && m < 0.17 ? (l < 0.12 ? 2 : 0) : abs(q) > 0.66 || abs(t) > 0.43 || e > 0.29 || m > 0.19 ? 1 : 0; }, (a, b, d, what, i, j, k) => (what === 2 ? { c: "#d8d0b8", glow: 6.5, glowColour: "#fff0d0", lamp: true } : shine(STEEL[1]))); };
    mast(-5.1, 7.4, 4, 3.4, -0.1); mast(1.6, -6.4, 4, 3.9, 1.6);
    // Ladders from bench to bench, posts and a rope along the rim, a saguaro or two
    for (const [y, z0, z1] of [[4, -2, 0], [3, 0, 2], [4, 2, 4]]) { const x = edge(y, z1); if (x === null) continue; for (const o of [-0.24, 0.24]) s.rod([x + 0.32, y + 0.5 + o, z0], [x + 0.08, y + 0.5 + o, z1 + 0.55], 0.05, TIMBER[2]); for (let z = z0 + 0.25; z < z1 + 0.4; z += 0.32) { const q = x + 0.32 - ((z - z0) / (z1 - z0 + 0.55)) * 0.24; s.rod([q, y + 0.26, z], [q, y + 0.74, z], 0.045, TIMBER[3]); } }
    let was = null; for (let y = 3; y <= 9; y++) { const x = edge(y, 4); if (x === null || g(x - 1, y) !== 4) { was = null; continue; } const p = [x - 0.25, y + 0.5, 4]; s.rod(p, [p[0], p[1], 4.75], 0.06, (a, b, z, _, i, j, k) => (z > 4.55 ? "#e8e0cc" : "#a83a2c")); if (was && abs(was[0] - p[0]) < 2.1) s.rope([was[0], was[1], 4.62], [p[0], p[1], 4.62], 0.1, "#c9b68a", 0.035); was = p; }
    const saguaro = (x, y, h) => { const z = g(floor(x), floor(y)); if (z === null) return; const skin = (a, b, c, _, i, j, k) => (hash(i, j, k) < 0.05 ? "#d8e0b0" : mod(i + j, 3) === 0 ? "#2f5f3c" : mod(i + j, 3) === 1 ? "#417a4a" : "#549158"); s.rod([x, y, z - 0.2], [x, y, z + h], 0.26, skin); for (const [o, u, t] of [[0.62, 0.42, 0.85], [-0.58, 0.58, 1]]) { s.rod([x, y, z + h * u], [x - o * 0.7, y + o * 0.7, z + h * u + 0.1], 0.17, skin); s.rod([x - o * 0.7, y + o * 0.7, z + h * u + 0.1], [x - o * 0.7, y + o * 0.7, z + h * t], 0.17, skin); } };
    saguaro(-7.3, 8.5, 1.9); saguaro(-10.4, 3.6, 1.7); saguaro(3.6, -8, 1.7); saguaro(9.6, -8.2, 1.3);
    for (let i = 0; i < 46; i++) { const x = floor((hash(i, 1, 88) - 0.5) * 19), y = floor((hash(i, 2, 88) - 0.5) * 19), z = g(x, y); if (z === null || z === 4 || !ground.has(`${x},${y},${z - 1}`) || hypot(x + 0.5 - X, y + 0.5 - Y) < 2 || w.get(x, y, z - 1) === "water") continue; const foot2 = ground.has(`${x - 1},${y},${z}`) || ground.has(`${x},${y - 1},${z}`); if (!foot2 && i % 3) continue; for (let n = 0; n < 4; n++) { const r = 0.1 + hash(i, n, 89) * 0.2; s.ball([x + 0.15 + hash(i, n, 90) * 0.7, y + 0.15 + hash(i, n, 91) * 0.7, z + r * 0.5], [r, r, r * 0.8], (a, b, c, _, p, q, k) => stone(p, q, k, i), { grain: r > 0.2 ? 2 : 1 }); } }
    // A pump keeps the sump down
    { const [px, py] = [sump[0] - 1.6, sump[1] + 2.1], z = FLOOR; if (ground.has(`${floor(px)},${floor(py)},${z - 1}`)) { s.box([px - 0.45, py - 0.3, z + 0.12], [px + 0.45, py + 0.3, z + 0.62], (x, y, c, _, i, j, k) => painted(["#4f1215", "#7a1f20", "#a8322c", "#c04a3e", "#e07a68"], i, j, k)); s.box([px - 0.55, py - 0.36, z], [px + 0.55, py + 0.36, z + 0.12], dark); s.drum("x", [0, py, z + 0.42], 0.2, px + 0.45, px + 0.62, shine(BRASS[3], 0.5)); s.drum("z", [px - 0.2, py, 0], 0.07, z + 0.6, z + 0.95, dark); s.rope([px + 0.55, py - 0.1, z + 0.4], [sump[0], sump[1] + 0.4, z - 0.4], 0.1, "#23242a", 0.075); } }
    s.done();

    w.light(-3.8, 7.1, 7, { power: 34, colour: "#ffe8c6", radius: 0.35 }); w.light(1.7, -4.9, 7.6, { power: 34, colour: "#ffe8c6", radius: 0.35 });
    w.light(X + 1.3, Y + 1.3, -1.3, { power: 5, colour: "#ff8a3c", radius: 0.2 }); w.light(X, Y, TOP + 2.7, { power: 2, colour: "#ff4a3a" }); for (const [z, power] of [[5.6, 5], [8.6, 4], [10.2, 2.5]]) w.light(X + 0.62, Y + 0.62, z, { power, colour: "#ffe4b4", radius: 0.2 });
    w.light(Q[0] + 2, Q[1] + 0.4, DECK + 0.8, { power: 3 }); w.light(-4.4, 1.2, 5.4, { power: 5 }); w.light(-7, 4.7, 5.4, { power: 3 }); w.light(5.8, 6.4, -1, { power: 4, colour: "#ffe2b0" }); w.light(BIN[0] + 0.6, BIN[1] + 1.2, 7.7, { power: 6, colour: "#4fd8e8", radius: 0.3 }); w.light(sump[0], sump[1], -2.35, { power: 6, colour: "#38e0d4", radius: 0.1 });
    w.scatter({ cells: () => g.cells().filter((c) => c.z === 4) }, ["dryGrass"], 0.2, { on: ["sand"] });

    // The ground itself: one bending stack of rock beds, chipped along its edges, sand on the rim and dust in the pit
    const BEDS = [[0.3, "#d9bd88"], [0.5, "#c87a40"], [0.12, "#6a2d20"], [0.7, "#ab5234"], [0.22, "#e2c596"], [0.75, "#c4713a"], [0.45, "#8a3c28"], [0.15, "#e6cda0"], [0.85, "#a64a30"], [0.3, "#cf8a68"], [0.6, "#bd6a38"], [0.12, "#ead2a8"], [0.8, "#7d3526"], [0.25, "#43262f"], [0.9, "#8c3f2c"], [0.2, "#d8b88c"], [0.9, "#552d2f"], [99, "#332d3a"]], tones = new Map(), tone = (c, k) => { const q = round(k * 25), id = c + q; let v = tones.get(id); if (!v) tones.set(id, (v = tint(c, q / 25))); return v; };
    const SAND = ["#c2a468", "#d0b377", "#dcc288", "#e7d09a"], DUST = ["#8d4a30", "#9f5737", "#b26742", "#c47a50"], CRYSTAL = [[3, 0.15], [5, 0.7], [7, 1.7]].map(([n, glow]) => ({ c: ORE[n], glow, glowColour: "#3fd0e2", gloss: 0.3 }));
    for (const key of ground) {
      const [x, y, z] = key.split(",").map(Number), name = w.get(x, y, z); if (name !== "sand" && name !== "rock") continue;
      const open = (a, b, c) => !ground.has(`${x + a},${y + b},${z + c}`), T = open(0, 0, 1), EE = open(1, 0, 0), SS = open(0, 1, 0), WW = open(-1, 0, 0), NN = open(0, -1, 0); if (!(T || EE || SS || WW || NN)) continue;
      w.set(x, y, z, defineShape(`workshops-quarry:${key}`, (i, j, k) => {
        const I = x * 16 + i, J = y * 16 + j, K = z * 16 + k, px = (I + 0.5) / 16, py = (J + 0.5) / 16, pz = (K + 0.5) / 16, r = hypot(px - X, py - Y);
        if (r < 1.5 && z === FLOOR - 1) { const bowl = FLOOR - 0.95 * sqrt(1 - (r / 1.5) ** 2); if (pz > bowl) { const what = screw(px, py, pz); return what ? screwSkin(px, py, pz, what, I, J, K) : 0; } if (pz > bowl - 0.14 && r < 1.25) return { c: "#a8481c", glow: round((1 - r / 1.25) * 24) / 10, glowColour: "#ff7a2c" }; }
        const a = min(EE ? 15 - i : 99, WW ? i : 99), b = min(SS ? 15 - j : 99, NN ? j : 99), t = T ? 15 - k : 99; if (min(a, b, t) > 4) return "#4a2a26"; const crust = z === -3 && px > 4 && py < 5 ? shore(px, py) + (hash(I >> 1, J >> 1, 5) - 0.5) * 0.3 : 9;
        const rough = smoothNoise3(I / 5, J / 5, K / 4, 33); if (crust < 0.42 + smoothNoise(I / 6, J / 6, 14) * 0.5) return ["#b9a98a", "#cdbf9f", "#ddd2b6", "#ebe3cd"][floor(hash(I, J, K, 2) * 2.2 + smoothNoise(I / 4, J / 4, 15) * 1.7)]; if (min(a + b, a + t, b + t) < rough * 6 - 1.4) return 0; if (min(a, b) < (rough > 0.68 ? 2 : rough > 0.5 ? 1 : 0)) return 0;
        const v = hash(I, J, K, 2);
        if (t <= 1 + (v < 0.4 ? 1 : 0)) { if (z === 3) { const ripple = mod(floor(I * 0.35 + J * 0.8 + smoothNoise(I / 9, J / 9, 5) * 14), 6); return SAND[clamp(floor((ripple < 2 ? 0.4 : 1.4) + v * 1.6), 0, 3)]; } const rut = z === -3 && px < 2.6 && px > -1.5 && abs(abs(py - 6.5 - (2.6 - px) * 0.05) - 0.72) < 0.2; return rut ? (mod(I, 4) < 2 ? "#5e2d1f" : "#7a3d29") : DUST[clamp(floor(smoothNoise(I / 7, J / 7, 12) * 3 + v * 1.5), 0, 3)]; }
        const h = pz + (smoothNoise(px / 4.5, py / 4.5, 3) - 0.5) * 1.4 + (smoothNoise(px * 0.9, py * 0.9, 4) - 0.5) * 0.32 + ((px - py) * 0.7 + (smoothNoise(pz / 2, (px + py) / 5, 6) - 0.5) * 2 > 5.4 ? 0.45 : 0); let d = 4 - h, n = 0; while (d >= BEDS[n][0]) d -= BEDS[n++][0];
        const cx = floor(I / 9), cy = floor(J / 9), cz = floor(K / 7), lot = hash(cx, cy, cz, 71); if (n > 6 && lot < (smoothNoise3(cx / 3.2, cy / 3.2, cz / 2.6, 72) > 0.56 ? 0.42 : 0.025)) { const big = 2 + hash(cx, cy, cz, 73) * 1.6, off = hypot(mod(I, 9) - 3 - hash(cx, cy, cz, 74) * 3, mod(J, 9) - 3 - hash(cx, cy, cz, 75) * 3, (mod(K, 7) - 2.5 - hash(cx, cy, cz, 76)) * 1.15) + (v - 0.5) * 0.9; if (off < big) return CRYSTAL[off < big * 0.42 ? 2 : off < big * 0.78 ? 1 : 0]; }
        return tone(BEDS[n][1], 0.84 + hash(floor(h * 8), n, 5) * 0.2 + v * 0.1 - (d < 0.07 && n ? 0.18 : 0));
      }));
    }
  },
};
