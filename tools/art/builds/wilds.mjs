// Wild places: a tree village, a mushroom village, a drowned temple, a witch's hut, a stone circle and a forge.
//
// The hero of each picture is bigger than one block and not square, so it is sculpted: clay() collects forms that
// answer "what is here?" for any point, and bake() cuts them into the grid as shaped blocks. Everything else is
// ordinary blocks. Points are in blocks: the cell at x covers x to x + 1, and level ground is at height 1.
import { stairs, slab, slope, layer, sheet, post, beam, fence, wall, banner, minecart, defineShape, defineBlock, hash, smoothNoise3 } from "../world.mjs";
import { blockId, typeOf } from "../blocks.mjs";

/* ── Sculpting ─────────────────────────────────────────────────────────── */

const TAU = Math.PI * 2, { floor, round, abs, hypot, min, max, sin, cos, atan2, sqrt } = Math;
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), mix = (a, b, t) => a + (b - a) * t, ease = (t) => { const k = clamp(t); return k * k * (3 - 2 * k); };
const turn = (a) => a - TAU * round(a / TAU); // an angle brought back between -180 and 180 degrees
const deg = (d) => (d * Math.PI) / 180;
const cubeAt = (v) => floor(v * 16);
const solidBlock = (name) => { if (!name || /^(fence|wall|pane):/.test(name)) return false; const t = typeOf(blockId(name)); return !t.shape && !t.water; };

let shapeOnly = false; // true while bake() only asks where there is material, so colours need not be worked out
/** Picks from a row of colours, dark to light, in soft patches with a little speckle. */
const tone = (row, x, y, z, { size = 0.3, seed = 1, speck = 0.35, lift = 0 } = {}) => {
  if (shapeOnly) return row[0];
  const n = smoothNoise3(x / size, y / size, z / size, seed) * (1 - speck) + hash(cubeAt(x), cubeAt(y), cubeAt(z), seed) * speck;
  return row[clamp(floor(((n - 0.5) * 1.5 + 0.5 + lift) * row.length), 0, row.length - 1)];
};
/** A paint that shines while the server runs. */
const lit = (glowColour, glow = 1.6, c = "#3b352d") => ({ c, glow: round(glow * 10) / 10, glowColour, group: 1 });
const WARM = "#ffad4a";
const AIR = -1; // a form's answer for "empty here, and no other form may fill it"

function clay(w, tag) {
  const forms = [], bulky = new Set(), cells = new Map();
  const claim = (id, lo, hi) => { for (let z = floor(lo[2]); z <= floor(hi[2]); z++) for (let y = floor(lo[1]); y <= floor(hi[1]); y++) for (let x = floor(lo[0]); x <= floor(hi[0]); x++) { const key = `${x},${y},${z}`; let list = cells.get(key); if (!list) cells.set(key, (list = [])); if (list[list.length - 1] !== id) list.push(id); } };
  return {
    /** fn(x, y, z) => paint or 0, asked only between lo and hi. Where forms meet, the one added first wins. `bulk`: nothing in it is thinner than half a block. */
    form(lo, hi, fn, { bulk = false } = {}) { const id = forms.push(fn) - 1; if (bulk) bulky.add(id); claim(id, lo, hi); return this; },
    /** A bent rod through [x, y, z, radius] points. paint(x, y, z, depth, along). */
    rod(points, paint, { swell = 0, skin = null } = {}) {
      const segs = points.slice(1).map((b, i) => { const a = points[i], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; return { a, b, d, q: 1 / max(1e-9, d[0] ** 2 + d[1] ** 2 + d[2] ** 2) }; });
      const id = forms.push((x, y, z) => {
        let best = 1e9, along = 0;
        for (let i = 0; i < segs.length; i++) { const { a, b, d, q } = segs[i], t = clamp(((x - a[0]) * d[0] + (y - a[1]) * d[1] + (z - a[2]) * d[2]) * q), e = hypot(x - a[0] - d[0] * t, y - a[1] - d[1] * t, z - a[2] - d[2] * t) - mix(a[3], b[3], t); if (e < best) { best = e; along = (i + t) / segs.length; } }
        if (best > swell) return 0;
        if (skin) best -= skin(x, y, z, along) * swell;
        return best < 0 ? (typeof paint === "function" ? paint(x, y, z, best, along) : paint) : 0;
      }) - 1;
      for (const { a, b } of segs) { const r = max(a[3], b[3]) + swell; claim(id, [0, 1, 2].map((k) => min(a[k], b[k]) - r), [0, 1, 2].map((k) => max(a[k], b[k]) + r)); }
      return this;
    },
    /** Cuts everything into blocks. Full blocks already standing there stay as they are, and so does water. */
    bake({ over = false } = {}) {
      const grid = new Uint8Array(4096), ask = (ids, x, y, z) => { for (const id of ids) { const v = forms[id](x, y, z); if (v === AIR) return 0; if (v) return v; } return 0; };
      for (const [key, ids] of cells) {
        const [x, y, z] = key.split(",").map(Number), there = w.get(x, y, z);
        if (!over && (solidBlock(there) || there === "water")) continue;
        let some = false; shapeOnly = true;
        if (ids.every((id) => bulky.has(id))) {
          let full = 0; for (let k = 0; k < 4; k++) for (let j = 0; j < 4; j++) for (let i = 0; i < 4; i++) if (ask(ids, x + 0.03 + i * 0.3133, y + 0.03 + j * 0.3133, z + 0.03 + k * 0.3133)) full++;
          if (full === 0) continue; if (full === 64) { grid.fill(1); some = true; }
        }
        if (!some) for (let k = 0, at = 0; k < 16; k++) for (let j = 0; j < 16; j++) for (let i = 0; i < 16; i++, at++) { const v = ask(ids, x + (i + 0.5) / 16, y + (j + 0.5) / 16, z + (k + 0.5) / 16); grid[at] = v ? 1 : 0; if (v) some = true; }
        shapeOnly = false;
        if (some) w.set(x, y, z, defineShape(`wilds:${tag}:${key}`, (i, j, k) => {
          const at = i + 16 * (j + 16 * k); if (!grid[at]) return 0;
          // cubes nobody can see need no colour of their own
          if (i > 0 && i < 15 && j > 0 && j < 15 && k > 0 && k < 15 && grid[at - 1] && grid[at + 1] && grid[at - 16] && grid[at + 16] && grid[at - 256] && grid[at + 256]) return true;
          return ask(ids, x + (i + 0.5) / 16, y + (j + 0.5) / 16, z + (k + 0.5) / 16);
        }, { like: "rock" }));
      }
      forms.length = 0; cells.clear();
      return this;
    },
  };
}
/** The same clay, but everything made through it grows k times about the point [ox, oy, oz]. */
function enlarged(c, [ox, oy, oz], k) {
  const out = ([x, y, z, ...r]) => [ox + (x - ox) * k, oy + (y - oy) * k, oz + (z - oz) * k, ...r.map((v) => v * k)];
  return {
    form(lo, hi, fn, how) { c.form(out(lo), out(hi), (x, y, z) => fn(ox + (x - ox) / k, oy + (y - oy) / k, oz + (z - oz) / k), how); return this; },
    rod(points, paint, how = {}) { c.rod(points.map(out), typeof paint === "function" ? (x, y, z, d, t) => paint(ox + (x - ox) / k, oy + (y - oy) / k, oz + (z - oz) / k, d / k, t) : paint, { ...how, swell: (how.swell ?? 0) * k }); return this; },
    at: out,
  };
}
/** Rounds the corners of a line of points (each may carry a radius as its fourth number). */
const curve = (points, steps = 5) => {
  const out = [];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[max(0, i - 1)], p1 = points[i], p2 = points[i + 1], p3 = points[min(points.length - 1, i + 2)];
    for (let k = 0; k < steps; k++) { const t = k / steps; out.push(p1.map((_, a) => 0.5 * (2 * p1[a] + (p2[a] - p0[a]) * t + (2 * p0[a] - 5 * p1[a] + 4 * p2[a] - p3[a]) * t * t + (3 * p1[a] - p0[a] - 3 * p2[a] + p3[a]) * t * t * t))); }
  }
  out.push(points[points.length - 1]);
  return out;
};

/* ── Things several of these places share ──────────────────────────────── */

const BARK = ["#33241a", "#473423", "#5e462f", "#77593b", "#93714b"], OAK = ["#4d3622", "#68492d", "#82603a", "#9c7748", "#b68f5a"];
const ROPE = ["#8a6d42", "#a88956", "#c4a670"], MOSS = ["#36502c", "#466535", "#587a40", "#6f924d"];
const bark = (row = BARK, seed = 1) => (x, y, z) => tone(row, x, y, z / 5, { size: 0.17, seed, speck: 0.2 });

/** A round wall with round windows and arched doors let into it at angle `a` (0 faces +x, 90 faces +y, 45 the viewer). */
function drum(c, { x, y, z, h, r, skin, windows = [], doors = [], frame = ["#38281a", "#4b3623", "#5f462e"] }) {
  const wide = typeof r === "function" ? r : () => r, most = max(...[0, 0.1, 0.25, 0.5, 0.75, 1].map(wide)) + 0.3;
  c.form([x - most, y - most, z], [x + most, y + most, z + h - 0.01], (px, py, pz) => {
    const dx = px - x, dy = py - y, d = hypot(dx, dy), up = pz - z; if (up < 0 || up >= h) return 0;
    const R = wide(up / h); if (d > R + 0.25) return 0;
    const a = atan2(dy, dx);
    for (const k of windows) {
      const s = turn(a - k.a) * R, v = up - k.up, q = hypot(s, v);
      if (q < k.r) return d > R - 0.13 ? 0 : min(abs(s), abs(v)) < 0.05 ? frame[0] : lit(k.glow ?? WARM, (k.power ?? 1.7) * (1.2 - 0.45 * (q / k.r)));
      if (q < k.r + 0.15) return d < R + 0.1 ? tone(frame, px, py, pz) : 0;
    }
    for (const k of doors) {
      const rise = up - (k.from ?? 0), s = turn(a - k.a) * R, top = k.h - k.w, q = rise < top ? abs(s) : hypot(s, rise - top); if (rise < 0) continue;
      if (q < k.w) {
        if (d > R - 0.12) return 0;
        return doorPaint(s, rise, k, px, py, pz);
      }
      if (q < k.w + 0.16) return d < R + 0.12 ? tone(frame, px, py, pz) : 0;
    }
    return skin(a, up, d, R, px, py, pz, h);
  });
}
/** Upright boards with a hoop at top and bottom. */
const boards = (row = OAK, { wide = 0.3, seed = 1 } = {}) => (a, up, d, R, px, py, pz, h) => {
  const hoop = up < 0.17 || up > h - 0.22; if (d > R + (hoop ? 0.07 : 0)) return 0;
  if (hoop) return tone([row[0], row[1]], px, py, pz, { seed });
  const s = (a * R) / wide, n = floor(s); return s - n < 0.18 ? (d > R - 0.06 ? 0 : row[0]) : tone(row, px, py, pz / 4, { size: 0.2, seed: seed + n, speck: 0.25, lift: (hash(n, seed, 4) - 0.5) * 0.25 });
};
/** A pointed roof of overlapping tiles that flares at the eaves; `lean` pushes the tip aside. */
function hat(c, { x, y, z, r, h, tiles, bow = 1.25, lean = [0, 0], tile = 0.32, seed = 1, tip = "#e8b04a" }) {
  const rows = max(3, round(h / tile)), lx = abs(lean[0]), ly = abs(lean[1]);
  c.form([x - r - lx - 0.1, y - r - ly - 0.1, z], [x + r + lx + 0.1, y + r + ly + 0.1, z + h + 0.6], (px, py, pz) => {
    const t = (pz - z) / h; if (t < 0) return 0;
    const k = min(t, 1.2), dx = px - x - lean[0] * k * k, dy = py - y - lean[1] * k * k, d = hypot(dx, dy);
    if (t > 0.965) return tip && (hypot(d, pz - z - h - 0.16) < 0.17 || (d < 0.06 && pz < z + h + 0.6)) ? { c: tip, metal: true, rough: 0.3 } : 0;
    const row = floor(t * rows), f = t * rows - row, R = r * (1 - t) ** bow + 0.09 * (1 - f); if (d > R) return 0;
    const n = max(5, round((TAU * r * (1 - row / rows) ** bow) / 0.34)), s = (atan2(dy, dx) / TAU) * n + (row % 2) * 0.5, col = floor(s);
    if (s - col < 0.14) return d > R - 0.06 ? 0 : tiles[0];
    return f > 0.86 ? tiles[0] : tiles[clamp(1 + floor(hash(mod(col, n), row, seed, 5) * 2.7) + (f < 0.25 ? 1 : 0), 0, tiles.length - 1)];
  });
}
const mod = (a, n) => ((a % n) + n) % n;
/** A round deck of planks with a rope rail. `gaps` are [angle, half width] left open. */
function deck(c, { x, y, z, r, row = OAK, gaps = [], rail = 0.8, seed = 1 }) {
  const n = round((TAU * r) / 0.95);
  c.form([x - r - 0.1, y - r - 0.1, z - 0.45], [x + r + 0.1, y + r + 0.1, z + rail + 0.1], (px, py, pz) => {
    const dx = px - x, dy = py - y, d = hypot(dx, dy), up = pz - z; if (d > r + 0.08) return 0;
    if (up < 0) {
      if (up < -0.17) { // a ring beam with the ends of the joists showing
        const s = mod((atan2(dy, dx) * r) / 0.52, 1), joist = s < 0.45 && up > -0.38 && up < -0.2; if (d > r - (joist ? 0.02 : 0.12) || d < r - 0.45) return 0;
        return joist ? tone([row[2], row[3]], px, py, pz, { seed }) : tone([row[0], row[1]], px, py, pz, { seed });
      }
      const s = px / 0.27, k = floor(s); return s - k < 0.16 ? (up > -0.07 ? 0 : row[0]) : tone(row, px, py / 4, pz, { size: 0.2, seed: seed + k, speck: 0.25, lift: 0.05 + (hash(k, seed, 7) - 0.5) * 0.3 });
    }
    const a = atan2(dy, dx), k = round((a / TAU) * n), pa = (k * TAU) / n; if (gaps.some(([ga, gw]) => abs(turn(pa - ga)) < gw)) return 0;
    if (hypot(dx - cos(pa) * (r - 0.12), dy - sin(pa) * (r - 0.12)) < 0.08) return up < rail ? tone(row, px, py, pz, { seed }) : 0;
    if (gaps.some(([ga, gw]) => abs(turn(a - ga)) < gw + 0.02)) return 0;
    const slack = 0.1 * (1 - (2 * abs(turn(a - pa) / (TAU / n))) ** 2) * 0 + 0.1 * (1 - abs(2 * abs(turn(a - pa) / (TAU / n)) - 0) ** 2);
    return abs(d - r + 0.12) < 0.04 && (abs(up - rail + 0.1 - slack * 0.5 + 0.05) < 0.045 || abs(up - rail * 0.45 - slack * 0.4) < 0.035) ? tone(ROPE, px, py, pz) : 0;
  });
}
/** A sagging bridge of loose planks between two points, with rope rails. */
function ropeBridge(c, a, b, { wide = 1.1, sag = 0.7, rail = 0.75, seed = 1 } = {}) {
  const L = hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, W = wide / 2 + 0.1, height = (t, s = sag) => mix(a[2], b[2], t) - s * 4 * t * (1 - t);
  const steps = 8; const fn = (x, y, z) => {
    const u = (x - a[0]) * ux + (y - a[1]) * uy, v = -(x - a[0]) * uy + (y - a[1]) * ux, t = u / L; if (t < 0 || t > 1 || abs(v) > W) return 0;
    const up = z - height(t), s = u / 0.31, k = floor(s);
    if (up < 0 && up > -0.12 && abs(v) < wide / 2 - hash(k, seed, 2) * 0.12) return s - k < 0.2 ? (abs(abs(v) - wide / 2 + 0.16) < 0.05 && up < -0.05 ? ROPE[0] : 0) : tone(OAK, x, y, z, { seed: seed + k, lift: 0.05 + (hash(k, 5, seed) - 0.5) * 0.35 });
    if (abs(abs(v) - wide / 2) > 0.045) return 0;
    if (abs(z - height(t, sag * 1.12) - rail) < 0.05) return tone(ROPE, x, y, z, { seed });
    return up > 0 && z < height(t, sag * 1.12) + rail && k % 2 === 0 && abs(s - k - 0.6) < 0.12 ? ROPE[1] : 0;
  };
  for (let i = 0; i < steps; i++) { const t0 = i / steps, t1 = (i + 1) / steps, xs = [t0, t1].map((t) => mix(a[0], b[0], t)), ys = [t0, t1].map((t) => mix(a[1], b[1], t)), zs = [height(t0), height(t1), height((t0 + t1) / 2)]; (i === 0 ? (c.form([min(...xs) - W, min(...ys) - W, min(...zs) - 0.4], [max(...xs) + W, max(...ys) + W, max(...zs) + rail + 0.1], fn), 0) : c.form([min(...xs) - W, min(...ys) - W, min(...zs) - 0.4], [max(...xs) + W, max(...ys) + W, max(...zs) + rail + 0.1], fn)); }
}
const BRASS = { c: "#e2b04a", metal: true, rough: 0.3 };
/** A plank door with a rounded top and a small lit window: s across, up from the sill. */
const doorPaint = (s, up, k, x, y, z) => {
  const top = k.h - k.w; if (hypot(s, up - top) < k.w * 0.42) return abs(s) < 0.035 || abs(up - top) < 0.035 ? k.row[0] : lit(k.glow ?? WARM, 1.8);
  if (hypot(s - k.w * 0.6, up - k.h * 0.42) < 0.07) return BRASS;
  return mod(s, 0.17) < 0.035 ? k.row[0] : tone(k.row, x, y, z / 3, { size: 0.2 });
};
/** A ladder from one point up to another. */
function ladderTo(c, a, b, { wide = 0.5, row = OAK } = {}) {
  const L = hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), flat = hypot(b[0] - a[0], b[1] - a[1]) || 1, px = -(b[1] - a[1]) / flat, py = (b[0] - a[0]) / flat, at = (t, s) => [mix(a[0], b[0], t) + px * s, mix(a[1], b[1], t) + py * s, mix(a[2], b[2], t)];
  for (const s of [-wide / 2, wide / 2]) c.rod([[...at(0, s), 0.055], [...at(1, s), 0.055]], row[3]);
  for (let k = 0.2; k < L; k += 0.36) c.rod([[...at(k / L, -wide / 2), 0.04], [...at(k / L, wide / 2), 0.04]], row[2]);
}
/** Trailing greenery for the undersides of leaves and ledges: [a length that goes on, a length that ends]. */
function trailing(name, row, { strands = 5, leafy = 0.5 } = {}) {
  return [0, 1].map((last) => defineShape(`wilds:${name}:${last}`, (x, y, z) => {
    for (let i = 0; i < strands; i++) {
      const sx = 2 + floor(hash(i, 1, 0, 5) * 12), sy = 2 + floor(hash(i, 2, 0, 5) * 12), stop = last ? 2 + floor(hash(i, 3, 0, 5) * 11) : 0; if (z < stop) continue;
      const mx = sx + round(sin(z * 0.39 + i * 2) * 0.8); if (x === mx && y === sy) return row[0];
      if (abs(x - mx) <= 1 && abs(y - sy) <= 1 && hash(x, y, z, i) < leafy * (last ? 1 - (stop - z) * 0 : 1)) return row[1 + floor(hash(x, y, z, 9 + i) * (row.length - 1))];
    }
    return 0;
  }));
}
/** Hangs greenery below blocks whose name passes `from`, up to `long` cells down, on the sides the viewer sees. */
function drape(w, [goes, ends], from, chance, long = 3, seed = 1) {
  for (const [x, y, z] of list(w)) {
    if (!from(w.get(x, y, z)) || w.has(x, y, z - 1) || hash(x, y, z, 60 + seed) >= chance) continue;
    let n = 1 + floor(hash(x, y, z, 61 + seed) * long); for (let i = 1; i <= n; i++) if (w.has(x, y, z - i) || w.has(x, y, z - i - 1)) n = i - 1;
    for (let i = 1; i <= n; i++) w.set(x, y, z - i, i === n ? ends : goes);
  }
}
/** Scatters small lights just outside the leaves, where the viewer can see them. */
function glints(w, kinds, from, chance, seed = 1) {
  for (const [x, y, z] of list(w)) if (from(w.get(x, y, z))) for (const [a, b, d] of [[1, 0, 0], [0, 1, 0], [0, 0, 1]]) if (!w.has(x + a, y + b, z + d) && hash(x * 3 + a, y * 3 + b, z * 3 + d, 80 + seed) < chance) w.set(x + a, y + b, z + d, kinds[floor(hash(x, y, z, 81) * kinds.length)]);
}
/** Every place that has a block now, in a fixed order. */
const list = (w) => [...w.cells.keys()].map((k) => [(k % 1024) - 512, (floor(k / 1024) % 1024) - 512, floor(k / 1048576) - 512]).sort((a, b) => a[2] - b[2] || a[1] - b[1] || a[0] - b[0]);

/** Leaves for a cloud of foliage centred at height cz: dark below, lighter where the moon reaches. */
const foliage = (cz, r, names = ["pineLeaf", "leaf", "birchLeaf"]) => (x, y, z) => { const t = (z - cz) / r + (hash(x, y, z, 3) - 0.5) * 0.7; return names[t < -0.4 ? 0 : t < 0.42 ? 1 : 2]; };

/* ── 1. A village in one giant tree ────────────────────────────────────── */

const RED = ["#5a2018", "#8c3626", "#a84832", "#c25c3f", "#d97a58"], PAINTED = ["#1c4640", "#27605a", "#33786e", "#439086"];
const VINE = trailing("creeper", ["#2c5226", "#3d6e30", "#558a3c", "#79a951"]);
/** Little lights caught among leaves. */
const GLIMMER = [0, 1, 2, 3, 4].map((v) => defineShape(`wilds:glimmer:${v}`, (x, y, z) => { const [a, b, d] = [1, 2, 3].map((k) => 3 + floor(hash(5, k, v, 71) * 9)), n = v % 2 ? 2 : 3; return x >= a && x < a + n && y >= b && y < b + n && z >= d && z < d + n ? lit("#ffd277", 4, "#6d6246") : 0; }));

export const treehouse = {
  title: "Village in a giant tree",
  seed: 31,
  build(w) {
    const g = w.island({ radius: 8.8, hills: 0.5, depth: 5, ragged: 0.42, flat: [{ x: -1, y: -1, r: 5 }, { x: 7, y: -7, r: 3.2 }, { x: -7, y: 8, r: 3 }, { x: 5, y: 3, r: 3.4 }, { x: 8, y: -2, r: 3 }] });
    const c = clay(w, "treehouse"), skin = bark(BARK, 3), front = deg(45), door = { w: 0.5, h: 1.75, row: PAINTED };
    // The trunk: ridged, flaring into roots, opening again where the boughs leave it, with a front door let into its foot.
    c.form([-5, -5, 1], [4, 4, 7.9], (x, y, z) => {
      const h = z - 1, dx = x + 0.5, dy = y + 0.5, d = hypot(dx, dy); if (d > 5) return 0;
      const out = dx * cos(front) + dy * sin(front), side = dy * cos(front) - dx * sin(front);
      if (out > 0) {
        const q = h < door.h - door.w ? abs(side) : hypot(side, h - door.h + door.w);
        if (q < door.w) return out > 2.2 ? 0 : out > 2.05 ? doorPaint(side, h, door, x, y, z) : BARK[0];
        if (q < door.w + 0.2) return out < 2.42 ? tone(OAK, x, y, z) : 0;
      }
      const a = atan2(dy, dx);
      for (const [wa, wh, wr] of [[deg(4), 3.6, 0.36], [deg(88), 4.4, 0.36]]) { const s = turn(a - wa) * 1.95, q = hypot(s, h - wh); if (q < wr) return d > 1.85 ? 0 : min(abs(s), abs(h - wh)) < 0.045 ? OAK[0] : lit(WARM, 1.8); if (q < wr + 0.15) return d < 2.12 ? tone(OAK, x, y, z) : 0; }
      const r = 1.85 + 1.5 * Math.exp(-h * 1.15) + 0.5 * max(0, (h - 4.5) / 2.5) ** 2 + 0.15 * sin(a * 7 + h * 0.6) + 0.1 * sin(a * 11 - h * 0.9);
      return d < r ? skin(x, y, z) : 0;
    });
    for (const [a, len] of [[-25, 4.6], [8, 4.9], [84, 4.8], [118, 5.2], [150, 4.4]]) { const A = deg(a); c.rod(curve([[-0.5 + cos(A) * 1.4, -0.5 + sin(A) * 1.4, 2.4, 0.75], [-0.5 + cos(A) * 2.8, -0.5 + sin(A) * 2.8, 1.5, 0.5], [-0.5 + cos(A + 0.2) * len, -0.5 + sin(A + 0.2) * len, 0.95, 0.28]]), skin); }
    for (const p of [[[0, -1, 6, 1], [3, -4, 8.4, 0.75], [6, -7, 10, 0.4]], [[-1, 0, 6, 1], [-4, 3, 8, 0.75], [-7, 5.5, 9.6, 0.4]], [[-1, -1, 7, 1], [-3, -4, 9, 0.7], [-4, -5, 11, 0.4]], [[3, -4, 8.4, 0.5], [7, -4.4, 9, 0.3], [8.8, -5.4, 9.4, 0.2]]]) c.rod(curve(p), skin);

    // Three heights: a low house, a middle house, and the great house where the trunk divides
    const LOW = [-1.4, 4.2, 4], MID = [5.2, -2.4, 5.7], TOP = [-0.6, -0.6, 8];
    deck(c, { x: LOW[0], y: LOW[1], z: LOW[2], r: 2.5, gaps: [[deg(-45), 0.38], [deg(133), 0.3]] });
    drum(c, { x: LOW[0] - 0.2, y: LOW[1] - 0.2, z: LOW[2], h: 2.2, r: 1.55, skin: boards(OAK, { seed: 2 }), windows: [{ a: deg(6), up: 1.25, r: 0.42 }], doors: [{ a: deg(66), h: 1.6, w: 0.42, row: PAINTED }] });
    hat(c, { x: LOW[0] - 0.2, y: LOW[1] - 0.2, z: LOW[2] + 2.1, r: 2.3, h: 2.5, tiles: RED, seed: 3 });
    deck(c, { x: MID[0], y: MID[1], z: MID[2], r: 2.5, gaps: [[deg(135), 0.38], [deg(162), 0.25]] });
    drum(c, { x: MID[0], y: MID[1] - 0.2, z: MID[2], h: 2.2, r: 1.55, skin: boards(OAK, { seed: 4 }), windows: [{ a: deg(84), up: 1.25, r: 0.42 }], doors: [{ a: deg(20), h: 1.6, w: 0.42, row: PAINTED }] });
    hat(c, { x: MID[0], y: MID[1] - 0.2, z: MID[2] + 2.1, r: 2.3, h: 2.5, tiles: RED, seed: 5 });
    deck(c, { x: TOP[0], y: TOP[1], z: TOP[2], r: 3.4, gaps: [[deg(-20), 0.16]] });
    drum(c, { x: TOP[0] - 0.2, y: TOP[1] - 0.2, z: TOP[2], h: 2.6, r: 2.1, skin: boards(OAK, { seed: 6 }), windows: [{ a: deg(4), up: 1.45, r: 0.6 }, { a: deg(86), up: 1.45, r: 0.6 }], doors: [{ a: deg(45), h: 1.8, w: 0.46, row: PAINTED }] });
    hat(c, { x: TOP[0] - 0.2, y: TOP[1] - 0.2, z: TOP[2] + 2.5, r: 3, h: 3.3, tiles: RED, seed: 7, tip: null });
    // struts under the decks
    for (const [x, y, z, a] of [[...LOW, -90], [...LOW, -40], [...MID, 160], [...MID, 110]]) c.rod([[x + cos(deg(a)) * 0.9, y + sin(deg(a)) * 0.9, z - 0.35, 0.12], [mix(x, -0.5, 0.62), mix(y, -0.5, 0.62), z - 2.2, 0.12]], OAK[1]);
    // the way up: a rock, a bridge, the low house, a bridge, the middle house, a ladder, the great house
    ropeBridge(c, [-4.4, 7.8, 4], [-2.6, 6.2, 4], { sag: 0.18, seed: 4 }); ropeBridge(c, [0.4, 2.4, 4], [3.6, -0.8, 5.7], { sag: 0.5 });
    ladderTo(c, [3.1, -1.5, 5.7], [2.75, -1.65, 8.5]);
    // a pennant on the highest roof, and a swing under the far bough
    c.rod([[TOP[0] - 0.2, TOP[1] - 0.2, TOP[2] + 5.5, 0.07], [TOP[0] - 0.2, TOP[1] - 0.2, TOP[2] + 7, 0.05]], OAK[1]);
    c.form([-1, -3, 14], [2, 0, 15.2], (x, y, z) => { const s = ((x + 0.8) - (y + 0.8)) * 0.7071, v = ((x + 0.8) + (y + 0.8)) * 0.7071; return s > 0 && s < 1.5 && abs(v - 0.1 * sin(s * 4)) < 0.05 && abs(z - 14.6 - 0.05 * sin(s * 5)) < 0.34 * (1 - s / 1.5) ? tone(["#c98a2c", "#dfa23a", "#f0bb58"], x, y, z) : 0; });
    for (const d of [-0.32, 0.32]) c.rod([[8.6 + d * 0.7, -5.4 - d * 0.7, 9.4, 0.035], [8.6 + d * 0.7, -5.4 - d * 0.7, 2, 0.035]], ROPE[1]);
    c.form([8, -6, 1.9], [9.4, -4.8, 2.1], (x, y, z) => { const s = (x - 8.6 - y - 5.4) * 0.7071, v = (x - 8.6 + y + 5.4) * 0.7071; return abs(s) < 0.46 && abs(v) < 0.18 && z > 1.92 && z < 2.05 ? OAK[3] : 0; });
    // seats round the fire
    for (const [x0, y0, x1, y1] of [[5.6, 4.7, 7.2, 4.5], [3.8, 2.2, 3.9, 3.8]]) c.rod([[x0, y0, 1.26, 0.27], [x1, y1, 1.26, 0.27]], bark(BARK, 9));
    const lamps = [[2, 2, 5, 7.7], [-5, 7, 6, 9.4], [8, -4, 6, 9], [7, -1, 3, 5.4], [-2, 6, 2, 3.8], [2, -6, 7, 10]];
    for (const [x, y, z, from] of lamps) c.rod([[x + 0.5, y + 0.5, z + 0.9, 0.06], [x + 0.5, y + 0.5, from, 0.06]], ROPE[1]);
    // the rock at the start of the climb
    const rock = (x, y, z) => (hash(x, y, z, 2) < 0.6 ? "mossCobble" : "rock");
    w.box(-6, 7, 1, -5, 8, 3, rock); w.box(-7, 8, 1, -7, 8, 2, rock); w.set(-6, 9, 1, "mossCobble"); w.set(-6, 9, 2, "mossCobble"); w.set(-5, 9, 1, "mossCobble"); w.set(-5, 9, 2, stairs("cobble", "n")); w.set(-5, 10, 1, stairs("cobble", "n"));
    w.path(g, [[6, 7], [5, 5], [2, 4], [1, 1]], "path", { wide: 2 }); w.path(g, [[2, 5], [2, 7], [-1, 7], [-1, 9], [-4, 9], [-4, 10]], "path");
    // a kitchen garden inside a fence
    for (let x = 8; x <= 9; x++) for (let y = -4; y <= -1; y++) if (g(x, y) !== null) { w.set(x, y, g(x, y) - 1, "farmland"); w.set(x, y, g(x, y), y === -1 ? "pumpkin" : "wheat"); }
    for (let y = -5; y <= 0; y++) if (g(10, y) !== null) w.add(10, y, g(10, y), fence("oakPlanks")); for (let x = 7; x <= 10; x++) for (const y of [0]) if (g(x, y) !== null) w.add(x, y, g(x, y), fence("oakPlanks"));
    c.bake();
    for (const [x, y, z] of lamps) w.set(x, y, z, "lanternHanging");
    // the crown
    for (const [x, y, z, r, f] of [[-4, -5, 12, 4.6, 0.62], [1, -7, 12, 4.1, 0.6], [-7, 1, 12, 4.1, 0.6], [8, -9, 11, 3.9, 0.6], [-9, 8, 10.6, 3.8, 0.6], [10, -6, 10, 2.4, 0.7], [-6, 10, 9.8, 2.3, 0.7], [5, -8, 11.6, 3, 0.6], [-7, 5, 11.2, 3, 0.6]]) w.ball(x, y, z, r, foliage(z, r * f), { flat: f, rough: 0.5, add: true });
    drape(w, VINE, (n) => /Leaf|leaf/.test(n), 0.12, 3);
    glints(w, GLIMMER, (n) => /Leaf|leaf/.test(n), 0.055);
    w.set(5, 3, 1, "campfire");
    w.set(3, -2, 1, "barrel"); w.set(3, -3, 1, "crate"); w.set(4, -3, 1, "crate"); w.set(3, -3, 2, "crate");
    w.light(2.4, 0.4, 9.6, { power: 6 }); w.light(0.4, 2.4, 9.6, { power: 6 }); w.light(1, 5.4, 5.4, { power: 4 }); w.light(5.4, 0.2, 7.1, { power: 4 }); w.light(2, 2, 2.4, { power: 4 });
    w.scatter(g, ["grass", "grass", "grass", "flowerYellow", "flowerWhite"], 0.3); w.hangings(g, 0.35);
  },
};

/* ── 2. A village inside giant mushrooms ───────────────────────────────── */

/** The cap of a giant mushroom with raised spots that glow like paper lanterns. Spots are [angle, height angle, size] in degrees. */
function cap(c, { x, y, z, R, H, row, spots, inner, outer, bare = "#f1e6d2", power = 1.3, seed = 1 }) {
  const dots = spots.map(([a, up, size]) => [cos(deg(a)) * cos(deg(up)), sin(deg(a)) * cos(deg(up)), sin(deg(up)), deg(size)]);
  c.form([x - R - 0.3, y - R - 0.3, z - 0.5], [x + R + 0.3, y + R + 0.3, z + H + 0.3], (px, py, pz) => {
    const dx = (px - x) / R, dy = (py - y) / R, h = (pz - z) / H, d = hypot(dx, dy); if (d > 1.05 || h > 1.05) return 0;
    if (h < 0) return d < 0.985 && d > 0.72 && h * H > -0.42 * sqrt(1 - ((d - 0.86) / 0.14) ** 2) ? row[0] : 0; // the rim turns under
    const k = d ** 2.4 + h * h; if (k > 1.07) return 0;
    if (k > 0.8) {
      const n = 1 / hypot(dx, dy, h); let best = 9;
      for (const [a, b, e, size] of dots) { const q = (dx * a + dy * b + h * e) * n; if (q > 0.9) { const r = Math.acos(min(1, q)) / size; if (r < best) best = r; } }
      if (best < 1) return k < 1 + 0.05 * sqrt(1 - best * best) ? (best > 0.86 ? lit(outer, power * 0.45, bare) : lit(best < 0.55 ? inner : outer, power * (1.15 - 0.5 * best), bare)) : 0;
      if (best < 1.16) return k < 0.985 ? row[0] : 0; // a shadow line round each spot
    }
    if (k > 0.985 + (smoothNoise3(px / 0.17, py / 0.17, pz / 0.17, seed) - 0.5) * 0.05) return 0;
    return tone(row, px, py, pz, { size: 0.7, seed, speck: 0.3, lift: (h - 0.42) * 0.5 });
  }, { bulk: true });
}
const SLATE = ["#1d3f45", "#28565c", "#337076", "#42888b", "#5aa3a2"];
const CREAM = ["#a8967a", "#c3b190", "#d8c7a6", "#e8d9ba", "#f4e8cf"], SCARLET = ["#6d1816", "#93241f", "#b53028", "#cf4234", "#e25f4b"], LAGOON = ["#0f3b40", "#17545a", "#21706f", "#2f8a88", "#46a8a1"];
/** Small mushrooms that light the ground around them. */
const glowcaps = (name, dark, bright, power = 3) => [0, 1, 2].map((v) => defineShape(`wilds:${name}:${v}`, (x, y, z) => {
  for (const [a, b, h, r] of [[[7, 7, 8, 4.4], [12, 4, 4, 2.6], [3, 11, 5, 3]], [[6, 9, 6, 3.8], [12, 6, 9, 3.4], [4, 3, 3, 2.4]], [[8, 6, 10, 4], [3, 9, 6, 3], [12, 12, 4, 2.6]]][v]) {
    const d = hypot(x - a, y - b), t = (z - h) / (r * 0.95); if (t >= 0 && t < 1 && d < r * sqrt(1 - t * t)) return hash(x >> 1, y >> 1, z >> 1, 3 + v) < 0.13 ? lit(bright, 1.7, "#d8fff2") : lit(bright, 1.15 - t * 0.7, dark);
    if (z < h && d < (z < 1 ? 1.7 : 1.15)) return { c: "#cfd8c8", glow: 0.4, glowColour: bright, group: 1 };
  }
  return 0;
}, { light: { at: [0.5, 0.5, 0.75], radius: 0.3, power, colour: bright, group: 1 } }));
/** Creepers for the sides of an island: w hangs on a +x face, n on a +y face. */
const ivy = (name, row, spark = null) => Object.fromEntries(["w", "n"].map((side) => [side, defineShape(`wilds:ivy:${name}:${side}`, (x, y, z) => {
  const [a, d] = side === "w" ? [y, x] : [x, y]; if (d > 1) return 0; const n = smoothNoise3(a / 2.4, z / 3.4, 3, 430) + hash(a, z, 1, 5) * 0.42; if (n < 0.74 || (d === 1 && n < 0.92)) return 0;
  return spark && hash(a, z, 4, 5) < 0.05 ? lit(spark, 3, row[2]) : row[floor(hash(a, z, 2, 5) * row.length)];
})]));
function creepers(w, g, kind, chance, long = 4, seed = 1) {
  for (const { x, y, z } of g.cells()) for (const [a, b, side] of [[1, 0, "w"], [0, 1, "n"]]) if (hash(x, y, a + 5, seed) < chance && !w.has(x + a, y + b, z - 1)) for (let i = 0, n = 1 + floor(hash(x, y, a + 6, seed) * long); i < n && w.has(x, y, z - 1 - i); i++) w.add(x + a, y + b, z - 1 - i, kind[side]);
}
/** Tufts of grass in any colours, tall or short. */
const tufts = (name, row, tall = 11) => [0, 1, 2].map((v) => defineShape(`wilds:${name}:${v}`, (x, y, z) => { if ((x !== y && x !== 15 - y) || x < 1 || x > 14) return 0; const h = tall * (0.3 + hash(x, y, 1, 40 + v) * 0.8); return z < h ? row[min(row.length - 1, floor((z / tall) * row.length + hash(x, y, z, v) * 0.7))] : 0; }));
/** Flat stones to walk on, set along lines of points. */
function steppingStones(c, g, lines, { row = ["#6f6a86", "#8c87a3", "#a7a2bb", "#c2bdd2"], gap = 0.95, size = 0.42, seed = 1 } = {}) {
  let n = 0;
  for (const points of lines) { const path = curve(points, 8); let left = 0; for (let i = 1; i < path.length; i++) { const [ax, ay] = path[i - 1], [bx, by] = path[i], L = hypot(bx - ax, by - ay); for (let s = left; s < L; s += gap) { n++; const x = mix(ax, bx, s / L) + (hash(n, 1, seed) - 0.5) * 0.25, y = mix(ay, by, s / L) + (hash(n, 2, seed) - 0.5) * 0.25, r = size * (0.85 + hash(n, 3, seed) * 0.35), z = g(floor(x), floor(y)); if (z === null) continue; const k = 0.8 + hash(n, 4, seed) * 0.4; c.form([x - r * 1.3, y - r * 1.3, z], [x + r * 1.3, y + r * 1.3, z + 0.13], (px, py, pz) => (pz < z + 0.13 && hypot((px - x) * k, (py - y) / k) < r * (pz - z > 0.07 ? 0.86 : 1) ? tone(row, px, py, pz, { seed: n, size: 0.25 }) : 0)); } left = left + Math.ceil((L - left) / gap) * gap - L; } }
}

export const mushroomvillage = {
  title: "Mushroom village",
  seed: 12,
  build(w) {
    const g = w.island({ radius: 9.6, hills: 0.35, depth: 4.4, ragged: 0.42, top: "violetTurf", core: "deep", flat: [{ x: -3, y: -3, r: 5 }, { x: 8, y: -7, r: 3.4 }, { x: -7, y: 8, r: 3.2 }, { x: 4, y: 4, r: 4.6 }] });
    const pond = w.pond(g, 7, 3, 2.5, { depth: 2, floor: "violetTurf" });
    const c = clay(w, "mushroom"), stem = (seed) => (a, up, d, R, px, py, pz) => (d < R + 0.05 * sin(a * 23 + sin(up * 2)) ? tone(CREAM, px, py, pz / 6, { size: 0.2, seed, speck: 0.15 }) : 0);
    const spots = [[8, 40, 9.5], [84, 38, 10], [46, 66, 11], [20, 13, 6.5], [72, 12, 7], [-22, 20, 8], [112, 19, 8], [-50, 42, 9], [140, 45, 9], [-70, 14, 7], [160, 14, 7], [-125, 60, 9]];
    const warmSpots = { spots, inner: "#ffd596", outer: "#ff9f4c", power: 0.85 }, coolSpots = { spots: [[45, 28, 10], [2, 36, 9.5], [92, 32, 9.5], [30, 62, 10], [-28, 14, 8], [18, 10, 7], [70, 9, 7], [118, 12, 8], [140, 48, 9]], inner: "#8dffe2", outer: "#36cfae", bare: "#a5dccd", power: 0.75 };
    // the great red house
    const M = [-3, -3];
    dormer(c, { x: M[0], y: M[1], z: 8.75, a: deg(47), out: 6.4, r: 0.68 });
    drum(c, { x: M[0], y: M[1], z: 1, h: 7.2, r: (t) => 2.15 + 0.75 * (1 - t) ** 4 + 0.25 * t * t, skin: stem(1), windows: [{ a: deg(92), up: 3.7, r: 0.38 }, { a: deg(0), up: 3.5, r: 0.42 }], doors: [{ a: deg(20), h: 1.75, w: 0.5, row: PAINTED }, { a: deg(47), h: 1.25, w: 0.34, from: 3.02, row: ["#5d2418", "#803224", "#a04432", "#bd5c47"] }] });
    frill(c, { x: M[0], y: M[1], z: 5.75, r: 2.3, wide: 0.75, row: CREAM });
    cap(c, { x: M[0], y: M[1], z: 7.3, R: 6.2, H: 4.3, row: SCARLET, seed: 2, ...warmSpots });
    for (let i = 0; i < 10; i++) shelf(c, { x: M[0], y: M[1], z: 1.32 + i * 0.3, a: deg(128 - i * 8.9), r: 2.3 + 0.6 * max(0, 1 - i / 4), size: 0.5, seed: i });
    // the teal house and the little red one
    const T = [7.6, -6.6], S = [-6.8, 7.4];
    drum(c, { x: T[0], y: T[1], z: 1, h: 4.4, r: (t) => 1.5 + 0.55 * (1 - t) ** 3 + 0.2 * t * t, skin: stem(2), windows: [{ a: deg(4), up: 1.9, r: 0.36, glow: "#ffb45a" }], doors: [{ a: deg(58), h: 1.6, w: 0.44, row: ["#5d2418", "#803224", "#a04432", "#bd5c47"] }] });
    frill(c, { x: T[0], y: T[1], z: 3.5, r: 1.6, wide: 0.55, row: CREAM });
    cap(c, { x: T[0], y: T[1], z: 5.1, R: 4.3, H: 3.1, row: LAGOON, seed: 5, ...coolSpots });
    drum(c, { x: S[0], y: S[1], z: 1, h: 3.1, r: (t) => 1.25 + 0.45 * (1 - t) ** 3 + 0.15 * t * t, skin: stem(3), windows: [{ a: deg(82), up: 1.4, r: 0.3 }], doors: [{ a: deg(18), h: 1.5, w: 0.42, row: PAINTED }] });
    cap(c, { x: S[0], y: S[1], z: 3.8, R: 3.4, H: 2.5, row: SCARLET, seed: 8, ...warmSpots, spots: spots.slice(0, 9).map(([a, u, s]) => [a + 20, u, s * 1.1]) });
    // a tall one nobody has moved into yet, behind
    drum(c, { x: -9.6, y: 1.4, z: 1, h: 6.2, r: (t) => 0.65 + 0.3 * (1 - t) ** 2, skin: stem(4) });
    cap(c, { x: -9.6, y: 1.4, z: 6.7, R: 2.8, H: 2.1, row: LAGOON, seed: 9, ...coolSpots });
    chimney(c, [[-0.9, -6, 9, 0.42], [-0.8, -6, 11, 0.4], [-0.6, -5.9, 11.9, 0.4]]);
    // what goes on between them
    steppingStones(c, g, [[[8.4, 7.2], [6, 5.4], [3.4, 4], [1.6, 1.2], [0.4, -1.4]], [[3.6, 2.2], [6.4, -0.8], [8.6, -3.8]], [[3, 4.4], [-0.4, 6.8], [-4.4, 8.2]]]);
    washing(c, [-1.6, 7.9], [1.7, 4.6], 1);
    const lamps = [[4.6, 0.1, 160], [4.7, 7.3, -30], [-2.9, 6, 70]].map(([x, y, a]) => caplamp(c, x, y, g(floor(x), floor(y)) ?? 1, deg(a)));
    snail(c, 1.9, 7.9, g(1, 7) ?? 1, deg(-20));
    c.bake();
    for (const at of lamps) w.light(...at, { power: 6, colour: "#ffb45e", radius: 0.2 });
    for (const [x, y] of [[6.6, 2.4], [8, 3.8]]) w.light(x, y, 0.1, { power: 3, colour: "#37e0c0", radius: 0.3 });
    const small = glowcaps("glowcaps", "#2f9c84", "#3be8b4", 2.4), pink = glowcaps("rosecaps", "#a3427f", "#ff62bf", 1.8);
    for (const [x, y, k] of [[-5, 2, 1], [-4, 3, 2], [-6, 3, 0], [2, -4, 2], [3, -5, 0], [9, 2, 2], [9, 1, 1], [7, 6, 0], [-1, 9, 1], [-2, 10, 2], [10, -5, 0]]) { const z = g(x, y); if (z !== null) w.add(x, y, z, small[k]); }
    for (const [x, y, k] of [[-3, 2, 1], [4, -4, 0], [-9, 6, 2], [8, 5, 0], [0, 9, 0]]) { const z = g(x, y); if (z !== null) w.add(x, y, z, pink[k]); }
    for (const [x, y, z] of pond) if (hash(x, y, 3) < 0.3) w.add(x, y, z + 1, "lily");
    w.light(0.6, -0.8, 2.6, { power: 5 }); w.light(9, -3.4, 2.4, { power: 4 }); w.light(-3.6, 8, 2.2, { power: 4 }); w.light(2.2, 2.2, 9.8, { power: 5 }); w.light(-2, 1, 5, { power: 3 });
    const blades = tufts("lilacgrass", ["#4a378a", "#6d53b8", "#9477d8", "#c9abf5"], 7);
    w.scatter(g, [...blades, ...blades, "flowerPink", "flowerWhite", "mushroomRed"], 0.3); creepers(w, g, ivy("violet", ["#3b2766", "#56398c", "#7a55b4", "#a87fd6"], "#5cf0c4"), 0.28);
  },
};
/** A round window in the side of a cap, under a little pointed gable, facing angle a. */
function dormer(c, { x, y, z, a, out, r, glow = WARM, tiles = SLATE }) {
  const X = x + cos(a) * out, Y = y + sin(a) * out, side = r + 0.3, peak = r + 1.15;
  c.form([X - 2.6, Y - 2.6, z - side - 0.1], [X + 1.6, Y + 1.6, z + peak + 0.4], (px, py, pz) => {
    const o = (px - x) * cos(a) + (py - y) * sin(a) - out, s = (py - y) * cos(a) - (px - x) * sin(a), h = pz - z, q = hypot(s, h); if (o < -2.6 || o > 1.5) return 0;
    if (o > 0.45) return h > -side && h < peak - abs(s) * 1.15 && abs(s) < side + 0.1 ? AIR : 0;
    const edge = h - (peak - abs(s) * 1.15 - 0.06 * cos(s * 2)); // above the slope of the gable
    if (h > -0.05 && edge > -0.2 && edge < 0.08 && abs(s) < side + 0.32) { const k = floor((abs(s) + 9) / 0.27), f = (abs(s) + 9) / 0.27 - k; return edge > -0.2 + f * 0.12 || o < 0.4 ? (f < 0.16 || mod(o * 3.4 + (k % 2) * 0.5, 1) < 0.14 ? tiles[0] : tiles[1 + floor(hash(k, floor(o * 3.4 + (k % 2) * 0.5), s > 0 ? 1 : 2) * 3.4)]) : 0; }
    if (h > peak - abs(s) * 1.15 - 0.15 || abs(s) > side) return 0; if (o > 0.12) return AIR;
    if (q < r) return o > -0.1 ? AIR : min(abs(s), abs(h)) < 0.055 ? OAK[0] : lit(glow, 2 - 0.7 * (q / r));
    if (q < r + 0.17) return tone([OAK[0], OAK[1]], px, py, pz);
    if (o > 0) return AIR; return h < -side + 0.05 ? 0 : o < 0 ? (mod(s, 0.24) < 0.04 ? CREAM[0] : tone(CREAM, px, py, pz / 3, { size: 0.2 })) : 0;
  });
}
/** A street lamp that is a little mushroom on a bent stalk, leaning towards a. Returns where its light hangs. */
function caplamp(c, x, y, z, a) {
  const ux = cos(a), uy = sin(a), X = x + ux * 0.85, Y = y + uy * 0.85, Z = z + 2.15;
  c.form([X - 0.7, Y - 0.7, Z - 0.75], [X + 0.7, Y + 0.7, Z + 0.55], (px, py, pz) => {
    const d = hypot(px - X, py - Y), h = pz - Z; if (d > 0.62) return 0; if (h < 0) return hypot(d, h + 0.34) < 0.3 ? lit(hypot(d, h + 0.34) < 0.24 || h > -0.3 ? "#ffe2a0" : "#ffb450", 3.2, "#b98f56") : d < 0.09 ? CREAM[2] : d > 0.48 && d < 0.58 && h > -0.07 ? SCARLET[1] : 0;
    if (h > 0.46 * sqrt(max(0, 1 - (d / 0.6) ** 2))) return 0; const q = mod(atan2(py - Y, px - X), TAU / 5) - TAU / 10; return hypot(q * d, h - 0.3) < 0.11 || (h > 0.42 && d < 0.13) ? "#f1e6d2" : tone(SCARLET, px, py, pz, { size: 0.3, lift: 0.1 });
  });
  c.rod(curve([[x, y, z - 0.05, 0.15], [x - ux * 0.08, y - uy * 0.08, z + 1.1, 0.1], [x + ux * 0.12, y + uy * 0.12, z + 2.2, 0.09], [x + ux * 0.6, y + uy * 0.6, z + 2.62, 0.08], [X, Y, Z + 0.4, 0.08]]), (px, py, pz) => tone(CREAM, px, py, pz / 3, { size: 0.2 }));
  return [X + 0.32, Y + 0.32, Z - 0.7];
}
/** A snail out for a walk towards a, its shell glowing like a lamp. */
function snail(c, x, y, z, a) {
  const ux = cos(a), uy = sin(a), skin = ["#a8785a", "#c49472", "#dcb18c", "#eecaa6"], to = (s, h, r, n = 0) => [x + ux * s - uy * n, y + uy * s + ux * n, z + h, r];
  c.form([x - 1.3, y - 1.3, z], [x + 1.3, y + 1.3, z + 1.45], (px, py, pz) => {
    const s = (px - x) * ux + (py - y) * uy, n = (py - y) * ux - (px - x) * uy, h = pz - z, u = s + 0.12, v = h - 0.72, q = hypot(u, v); if (h < 0) return 0;
    if (q < 0.62 && abs(n) < 0.36 * sqrt(1 - (q / 0.62) ** 2) + 0.03) { const k = mod(q - (atan2(v, u) / TAU) * 0.27, 0.27); return k < 0.075 ? "#7a3f22" : lit(q < 0.25 ? "#ffe0a0" : "#ffab4a", 1.5 - q, "#c98a4c"); }
    const w2 = 0.24 * (s > 0.5 ? 1 : ease((s + 1.15) / 0.8)); return s > -1.15 && s < 0.85 && abs(n) < w2 && h < 0.2 + 0.06 * cos(n * 6) ? tone(skin, px, py, pz, { size: 0.2, lift: h > 0.12 ? 0.15 : -0.15 }) : 0;
  });
  c.rod(curve([to(0.45, 0.12, 0.19), to(0.85, 0.25, 0.19), to(1.02, 0.6, 0.15)]), (px, py, pz) => tone(skin, px, py, pz, { size: 0.2, lift: 0.1 })); for (const n of [-0.09, 0.09]) c.rod([to(1.02, 0.6, 0.065, n), to(1.15, 1.02, 0.065, n * 2.4)], (px, py, pz) => (pz > z + 0.97 ? "#2a2030" : skin[2]));
}
/** The torn skirt round the top of a stem. */
function frill(c, { x, y, z, r, wide, row }) {
  c.form([x - r - wide - 0.1, y - r - wide - 0.1, z - 0.5], [x + r + wide + 0.1, y + r + wide + 0.1, z + 0.5], (px, py, pz) => {
    const dx = px - x, dy = py - y, d = hypot(dx, dy), t = (d - r + 0.2) / (wide + 0.2); if (t < 0 || t > 1) return 0;
    const a = atan2(dy, dx), zc = z + 0.35 - 0.6 * t * t + 0.09 * sin(a * 16) * t; return t < 0.9 + 0.1 * sin(a * 23) && abs(pz - zc) < 0.075 ? tone(row, px, py, pz, { size: 0.2, lift: 0.1 }) : 0;
  });
}
/** A bracket fungus growing from a stem: one step of a stair. */
function shelf(c, { x, y, z, a, r, size, seed = 1 }) {
  const X = x + cos(a) * r, Y = y + sin(a) * r;
  c.form([X - size - 0.1, Y - size - 0.1, z - 0.22], [X + size + 0.1, Y + size + 0.1, z + 0.01], (px, py, pz) => { const d = hypot(px - X, py - Y), h = z - pz; if (h < 0 || h > 0.3 || d > size - h * h * 3.4) return 0; return d > size - 0.12 && h < 0.09 ? "#f3dfb4" : tone(["#9a5a26", "#b87232", "#d28c42", "#e4a65a"], px, py, pz, { size: 0.2, seed, lift: (mod(d, 0.16) < 0.06 ? -0.2 : 0.1) }); });
}
/** A crooked chimney of small stones with a hat. */
function chimney(c, points) {
  const [x, y, z, r] = points[points.length - 1];
  c.form([x - r - 0.3, y - r - 0.3, z], [x + r + 0.3, y + r + 0.3, z + 0.6], (px, py, pz) => { const d = hypot(px - x, py - y), h = pz - z; if (h < 0.24) return d < r + 0.02 && d > r - 0.12 && mod(atan2(py - y, px - x), TAU / 4) < 0.5 ? "#4d535f" : 0; return d < (r + 0.24) * (1 - (h - 0.24) / 0.36) ? tone(["#7a3b2a", "#9a4f36", "#b96a48"], px, py, pz) : 0; });
  c.rod(points, (px, py, pz) => (mod(pz, 0.27) < 0.05 || mod(atan2(py - y, px - x) * 2 + floor(pz / 0.27), 1.2) < 0.14 ? "#6b645e" : tone(["#8f8880", "#aaa298", "#c4bbae", "#d8cfc0"], px, py, pz, { size: 0.3 })));
}
/** Two posts and a line of washing. */
function washing(c, a, b, z) {
  const L = hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  for (const p of [a, b]) c.rod([[p[0], p[1], z, 0.09], [p[0], p[1], z + 2, 0.08]], OAK[1]);
  const line = (t) => z + 1.85 - 0.8 * t * (1 - t), clothes = [[0.13, 0.13, 0.8, ["#b9822b", "#d8982f", "#eab04c"]], [0.32, 0.1, 0.6, ["#cfc3aa", "#e6dcc3", "#f5eedd"]], [0.52, 0.13, 0.95, ["#1f6d70", "#2c8b8c", "#47a7a6"]], [0.72, 0.09, 0.55, ["#8a2a28", "#a8322f", "#c94e45"]], [0.88, 0.07, 0.7, ["#cfc3aa", "#e6dcc3", "#f5eedd"]]];
  c.form([min(a[0], b[0]) - 0.2, min(a[1], b[1]) - 0.2, z + 0.4], [max(a[0], b[0]) + 0.2, max(a[1], b[1]) + 0.2, z + 2], (x, y, pz) => {
    const u = ((x - a[0]) * ux + (y - a[1]) * uy) / L, v = -(x - a[0]) * uy + (y - a[1]) * ux; if (u < 0 || u > 1 || abs(v) > 0.2) return 0; const top = line(u);
    if (abs(v) < 0.045 && abs(pz - top) < 0.04) return ROPE[2];
    for (const [at, half, drop, row] of clothes) if (abs(u - at) < half && pz < top + 0.03 && pz > top - drop && abs(v - 0.05 * sin(u * 34) * (top - pz)) < 0.045) return tone(row, x, y, pz, { size: 0.3 });
    return 0;
  });
}

/* ── 3. A temple the jungle has taken ──────────────────────────────────── */

const TEAL = "#4fe8d6", FALLS = ["#2b6f9a", "#4793bb", "#78bad8", "#b4e0f0", "#ecfaff"], SAND = ["#5f5446", "#7b6d5b", "#968671", "#afa089", "#c6b9a2"];
/** Water running down a stair along +x: n steps of one block from a tread at height top, its first edge at x0. `back` is how far the stream reaches behind it. */
function cascade(c, { x0, top, n, y0, y1, back = 0, glow = 0 }) {
  c.form([x0 - back, y0, top - n], [x0 + n - 0.01, y1 - 0.01, top + 0.4], (x, y, z) => {
    const i = max(-1, floor(x - x0)), S = top - i - 1, u = x - x0 - i, h = z - S; if (h < 0 || (i < 0 && h > 0.3)) return 0;
    const side = min(y - y0, y1 - y), rip = smoothNoise3(x * 3.1, y * 4.2, 1, 7), edge = side < 0.12 ? 0.05 : 0;
    const sheet = 0.1 + rip * 0.07 - edge, fall = i >= 0 ? 0.13 + 0.2 * (1 - h) ** 2 + (smoothNoise3(y * 5, z * 1.5, i, 9) - 0.5) * 0.12 - edge : 0, foam = i >= 0 && u < 0.62 && h < 0.34 * (1 - u / 0.62) + (hash(cubeAt(x) >> 1, cubeAt(y) >> 1, i, 4) - 0.4) * 0.3;
    if (h > 1 || !(h < sheet || u < fall || foam)) return 0;
    const near = clamp(1 - (i + 1) / (n * 0.8)), shine = (k) => (glow && near > 0.02 && k > 1 ? { glow: round(glow * near * k * 2) / 10, glowColour: TEAL, group: 1 } : {});
    if (foam && !(u < fall && h > 0.4)) { const k = 3 + (hash(cubeAt(x), cubeAt(y), cubeAt(z), 3) < 0.6 ? 1 : 0); return { c: FALLS[k], ...shine(2) }; }
    const v = u < fall && h > sheet ? smoothNoise3(y * 7, z * 1.1 - i, 2, 11) * 0.75 + hash(cubeAt(y), cubeAt(z) >> 2, i, 5) * 0.3 : smoothNoise3(x * 3, y * 6, 5, 12) * 0.8, k = clamp(floor(v * 5.4), 0, 4);
    return { c: FALLS[k], gloss: 0.2, rough: 0.15, ...shine(k) };
  });
}
/** A palm: a leaning ringed trunk and a burst of arching fronds. */
function palm(c, points, { fronds = 9, long = 2.7, seed = 1, row = ["#1f4a2a", "#2c6335", "#3f7f42", "#5d9d50", "#83bb63"] } = {}) {
  const trunk = curve(points, 6), [X, Y, Z] = points[points.length - 1], step = TAU / fronds;
  c.rod(trunk, (x, y, z) => (mod(z, 0.3) < 0.07 ? "#5b4630" : tone(["#7a6244", "#927652", "#aa8d64"], x, y, z)));
  c.form([X - long - 0.3, Y - long - 0.3, Z - 1.6], [X + long + 0.3, Y + long + 0.3, Z + 1.1], (x, y, z) => {
    const dx = x - X, dy = y - Y, a = atan2(dy, dx), i = round(a / step), phi = i * step + (hash(mod(i, fronds), 1, seed) - 0.5) * 0.3, L = long * (0.78 + hash(mod(i, fronds), 2, seed) * 0.32);
    if (hypot(dx, dy, z - Z) < 0.3) return "#5a4a2c";
    const s = dx * cos(phi) + dy * sin(phi), l = abs(dy * cos(phi) - dx * sin(phi)), t = s / L; if (t < 0 || t > 1) return 0;
    const lift = 0.62 + hash(mod(i, fronds), 3, seed) * 0.35, half = 0.46 * sin(Math.PI * clamp(t * 0.88 + 0.1)) ** 0.7; if (l > half) return 0;
    if (abs(z - (Z + 0.12 + lift * s - (0.3 + lift * 0.12) * s * s - l * 0.6)) > 0.075) return 0;
    return l < 0.05 ? row[4] : mod(s * 5.2 - l * 4, 1) < 0.24 ? 0 : tone(row.slice(0, 4), x, y, z, { size: 0.35, seed: seed + i, lift: 0.1 });
  });
}
/** Ferns and broad leaves for the forest floor. */
const FERN = [0, 1, 2].map((v) => defineShape(`wilds:fern:${v}`, (x, y, z) => {
  const dx = x - 7.5, dy = y - 7.5, n = 7 + v, step = TAU / n, a = atan2(dy, dx), i = round(a / step), phi = i * step + (hash(mod(i, n), v, 3) - 0.5) * 0.5, s = dx * cos(phi) + dy * sin(phi), l = abs(dy * cos(phi) - dx * sin(phi)), tall = 6 + hash(mod(i, n), v, 4) * 6;
  if (s < 0 || s > 8 || l > 1.6 * sin(Math.PI * clamp(s / 8.5 + 0.08))) return 0; if (abs(z - tall * sin(Math.PI * 0.72 * (s / 8)) - 0.5) > 1) return 0;
  return l < 0.6 ? "#6fa04f" : (cubeAt(s / 16) + (l > 1 ? 1 : 0)) % 2 ? "#3c7038" : "#4f8a42";
}));
const BROAD = [0, 1].map((v) => defineShape(`wilds:broadleaf:${v}`, (x, y, z) => {
  for (let i = 0; i < 5; i++) { const phi = (i / 5) * TAU + v * 0.7, tilt = 0.75 + hash(i, v, 5) * 0.6, dx = x - 7.5, dy = y - 7.5, s = dx * cos(phi) + dy * sin(phi), l = abs(dy * cos(phi) - dx * sin(phi)); if (s < 0.5 || s > 7.6) continue; const zc = 1 + s * 1.5 * tilt - (s * s * 0.13) * tilt, half = 2.9 * sin(Math.PI * clamp((s - 0.5) / 7.4)) ** 0.8; if (l <= half && abs(z - zc - l * 0.35) < 0.95) return l < 0.6 ? "#8fbf62" : hash(x, y, z, i) < 0.3 ? "#2f6b3c" : "#3c7f47"; }
  return 0;
}));

export const jungletemple = {
  title: "Drowned jungle temple",
  seed: 8,
  build(w) {
    const g = w.island({ radius: 9.2, hills: 0.4, depth: 4.6, ragged: 0.42, top: "moss", flat: [{ x: -3, y: -3, r: 7.5 }, { x: -8, y: 3, r: 3.8 }, { x: 3, y: -8, r: 3.8 }, { x: 10, y: -3, r: 3.8 }, { x: 3, y: 7, r: 3.4 }] });
    const pool = w.pond(g, 10, -3, 3.1, { depth: 2, floor: "gravel" }), cx = -3, cy = -3;
    // Three great steps, gnawed at the edges. Only the outer ring of each needs fine stone.
    const stone = (x, y, z) => { const n = smoothNoise3(x / 2.6, y / 2.6, z / 1.6, 21); return n > 0.6 ? "warmHewnMossy" : hash(x, y, z, 4) < 0.1 ? "mossCobble" : "warmHewn"; };
    for (const [half, z0, z1] of [[7, 1, 2], [5, 3, 4], [3, 5, 6]]) for (let x = cx - half; x <= cx + half; x++) for (let y = cy - half; y <= cy + half; y++) for (let z = z0; z <= z1; z++) {
      const rim = max(abs(x - cx), abs(y - cy)) === half, along = abs(x - cx) === half ? y - cy : x - cx;
      w.set(x, y, z, !rim ? "warmHewn" : z === z1 ? (mod(along, 3) === 0 ? "warmHewnCarved" : hash(x, y, z, 5) < 0.5 ? "warmHewnMossy" : "warmHewn") : stone);
      if (rim && z === z1 && x + y > cx + cy && hash(x, y, z, 6) < 0.13) w.set(x, y, z, hash(x, y, 7) < 0.5 ? slab("warmHewn") : null);
    }
    // The stair stands one block out from the slope; its sides are stepped walls.
    for (let i = 0; i <= 6; i++) { const x = 1 + i, S = 7 - i; for (let y = -6; y <= 0; y++) { if (S > 1) w.box(x, y, 1, x, y, S - 1, y === -6 || y === 0 ? "warmHewn" : "darkHewnMossy"); if (S >= 1 && i > 0 && (y === -5 || y === -1)) w.set(x, y, S, stairs(hash(x, y, 1) < 0.4 ? "warmHewnMossy" : "warmHewn", "w")); if (i > 0 && i < 7 && (y === -6 || y === 0)) { w.set(x, y, S, "warmHewn"); w.set(x, y, S + 1, stairs(hash(x, y, 2) < 0.35 ? "warmHewnMossy" : "warmHewnPlate", "w")); } } }
    // The shrine on top, open toward the stair, with a stream rising inside it
    const room = (x, y, z) => (z === 10 ? "warmHewnCarved" : stone(x, y, z));
    w.box(-5, -5, 7, -1, -1, 10, room, { hollow: true }); w.box(-1, -4, 7, -1, -2, 10, null); w.box(-4, -4, 7, -2, -2, 10, null);
    for (const y of [-4, -2]) w.set(-1, y, 10, stairs("warmHewn", y === -4 ? "n" : "s", { top: true }));
    for (const y of [-5, -1]) w.box(0, y, 7, 0, y, 10, "warmHewnPillar");
    w.box(-6, -6, 11, 0, 0, 11, (x, y) => (x === 0 || y === 0 ? (mod(x + y, 2) ? "warmHewnCarved" : "warmHewnPlate") : "warmHewn")); w.box(-5, -5, 12, -1, -1, 12, (x, y) => (hash(x, y, 9) < 0.4 ? "warmHewnMossy" : "warmHewn"));
    // the crest: a tall wall with holes the night shows through
    for (let y = -5; y <= -1; y++) for (let z = 13; z <= 15; z++) { const s2 = abs(y + 3); if (z === 14 && s2 === 1) continue; if (z === 15 && s2 === 2) { w.set(-3, y, z, slab("warmHewn")); continue; } w.set(-3, y, z, z === 14 && s2 === 0 ? "warmHewnCarved" : stone(y, z, 3)); }
    w.set(-3, -3, 16, slab("warmHewnPlate"));
    const c = clay(w, "temple");
    cascade(c, { x0: 2, top: 7, n: 6, y0: -4, y1: -1, back: 6, glow: 1.6 });
    // the light deep in the room: a sun cut in the wall that shows through the doorway
    c.form([-4, -4, 7], [-1.01, -3.8, 10.99], (x, y, z) => { const u = x + 2.35, v = z - 9, q = hypot(u, v), a = atan2(v, u), d = y + 4; if (q < 0.42) return d < 0.19 ? lit("#c4fff6", 5, "#5b8f8a") : 0; if (q < 0.56) return d < 0.19 ? SAND[1] : 0; if (q < 1.15 && mod(a + 0.13, TAU / 10) < 0.3) return d < 0.13 ? lit(TEAL, 3, "#3f6f6b") : 0; if (q > 1.24 && q < 1.36) return d < 0.13 ? lit(TEAL, 2.2, "#3f6f6b") : 0; return d < 0.07 ? tone(SAND, x, y, z) : 0; });
    // foam where the stream meets the pool
    c.form([8, -4.6, 1], [10.4, -0.4, 1.07], (x, y, z) => { const d = hypot((x - 8) / 2.2, (y + 2.5) / 2); return z < 1.06 && d < 1 && smoothNoise3(x * 2.6, y * 2.6, 1, 14) * 0.7 + hash(cubeAt(x) >> 1, cubeAt(y) >> 1, 2) * 0.3 > 0.42 + d * 0.32 ? FALLS[4] : 0; });
    for (const [x, y, z, big] of [[1, -5.5, 8, 1], [1, 0.5, 8, 1], [8.4, -5.5, 1, 0.9], [8.4, 0.5, 1, 0.9]]) brazier(c, x + 0.5, y, z - (big === 1 ? 1 : 0), big);
    // A strangler tree sits on the left shoulder; its roots pour down the steps.
    const wood = bark(["#3b3024", "#544533", "#6e5c45", "#89755a", "#a38e70"], 5);
    c.rod(curve([[-7.4, 3, 3, 0.95], [-7.7, 3.2, 5, 0.65], [-8.4, 3.9, 7.4, 0.5], [-8.8, 4.4, 8.8, 0.35]]), wood); c.rod(curve([[-7.8, 3.3, 5.6, 0.4], [-6.6, 2.2, 7.4, 0.3], [-6.2, 1.6, 8.4, 0.2]]), wood);
    for (const [x, r, out] of [[-9.2, 0.24, 6.6], [-8.4, 0.34, 7.4], [-7.5, 0.4, 7], [-6.6, 0.32, 7.6], [-5.7, 0.22, 6.4]]) c.rod(curve([[-7.4 + (x + 7.4) * 0.3, 3.2, 4.2, r + 0.12], [x * 0.75 - 1.85, 4.4, 3.35, r + 0.05], [x, 5.12, 2.9, r], [x - 0.1, 5.25, 1.7, r * 0.95], [x + (x + 7.4) * 0.3, out, 0.95, r * 0.5]], 4), wood);
    // a big tree behind on the right, and two palms leaning out over the edge
    c.rod(curve([[4.5, -10, 0.6, 0.9], [4.4, -10, 2, 0.55], [4.8, -10.2, 6, 0.42], [5, -10.4, 9, 0.35]]), wood); for (const [a, l] of [[30, 2], [95, 2.1], [150, 1.8]]) c.rod([[4.5, -10, 2.4, 0.3], [4.5 + cos(deg(a)) * l, -10 + sin(deg(a)) * l, 0.9, 0.16]], wood);
    palm(c, [[11.6, -7.6, 0.9, 0.3], [12, -7.8, 3, 0.22], [13, -7.6, 5.2, 0.2], [13.6, -7, 6.6, 0.19]], { seed: 3, long: 2.6 }); palm(c, [[-5.6, 9.4, 0.9, 0.3], [-6, 9.7, 2.6, 0.22], [-6.9, 10.6, 4.4, 0.2], [-7.4, 11.2, 5.4, 0.19]], { seed: 7, long: 2.5 });
    tent(c, 0.2, 6.4, 1);
    mask(c, -2.45, 0, 7.05);
    c.bake();
    const canopy = (x, y, z, r, f = 0.55) => w.ball(x, y, z, r, foliage(z, r * f, ["pineLeaf", "leaf", "leaf"]), { flat: f, rough: 0.55, add: true });
    canopy(-9, 4, 9.4, 3.2); canopy(-6, 1, 9, 1.9); canopy(-10, 6, 8.2, 2); canopy(5, -11, 9.6, 3.5); canopy(7, -9, 8.6, 2.2); canopy(2, -11, 8.6, 2.4);
    // green on every ledge: moss, ferns, hanging vines
    for (const [x, y, z] of list(w)) if (z >= 2 && z <= 12 && !(x >= -5 && x < 1 && y >= -5 && y < -1 && z > 6 && z < 11) && /Hewn/.test(w.get(x, y, z)) && !/^(stairs|slope|slab)/.test(w.get(x, y, z))) {
      const n = smoothNoise3(x / 2.2, y / 2.2, z, 33), top = !w.has(x, y, z + 1) && !(x >= 0 && y >= -5 && y <= -1);
      if (top && z < 13) { if (n > 0.66 && z < 7) w.set(x, y, z + 1, hash(x, y, z, 8) < 0.5 ? FERN[(x + y + 90) % 3] : hash(x, y, z, 9) < 0.5 ? "leaf" : BROAD[(x + 90) % 2]); else if (n > 0.42) w.set(x, y, z + 1, layer("moss", 1 + floor(hash(x, y, z, 10) * 3))); }
      if (z % 2 === 0 && hash(x, y, z, 11) < 0.34) { for (let k = 0, m = 1 + floor(hash(x, y, z, 12) * 3); k < m; k++) if (w.has(x, y, z - k)) w.add(x, y + 1, z - k, "vine:n"); }
      if (z % 2 === 0 && hash(x, y, z, 13) < 0.3 && (y < -6 || y > 0)) { for (let k = 0, m = 1 + floor(hash(x, y, z, 14) * 3); k < m; k++) if (w.has(x, y, z - k)) w.add(x + 1, y, z - k, "vine:w"); }
    }
    drape(w, VINE, (n) => /^(leaf|pineLeaf)$/.test(n), 0.2, 4, 3);
    w.set(1, 4, 1, "crate"); w.set(2, 4, 1, "crate"); w.set(1, 4, 2, "barrel"); w.lamppost(4, 6, g(4, 6) ?? 1, 1); w.light(1.9, 6.4, 1.6, { power: 3 });
    w.light(-2.4, -2.5, 8.6, { power: 15, colour: "#6ff0e0" }); w.light(1.6, -2.5, 8.8, { power: 7, colour: "#6ff0e0" }); w.light(-2, 2.1, 7.7, { power: 3, colour: "#6ff0e0", radius: 0.3 });
    for (const [x, y, z] of pool) if (hash(x, y, 3) < 0.16 && x > 9) w.add(x, y, z + 1, "lily");
    w.scatter(g, [...FERN, ...BROAD, "grass", "grass", "flowerRed"], 0.42); w.hangings(g, 0.55);
  },
  view: { az: 43 },
};
/** A great carved face on a wall that looks towards +y, with the temple's light behind its eyes and teeth. */
function mask(c, x, y, z) {
  c.form([x - 1.85, y, z], [x + 1.85, y + 0.75, z + 3.5], (px, py, pz) => {
    const s = px - x, m = abs(s), h = pz - z, o = py - y; if (o < 0 || m > 1.8 || h < 0 || h > 3.4) return 0;
    const eye = max(abs(m - 0.58) / 0.3, abs(h - 1.88) / 0.21), jaw = max(m / 0.86, abs(h - 0.76) / 0.32), stone = (thick, lift = 0) => (o < thick + (smoothNoise3(px / 0.4, pz / 0.4, 2, 9) - 0.5) * 0.08 ? (h > 2.3 && smoothNoise3(px / 0.6, py / 0.6, pz / 0.6, 19) > 0.66 ? tone(MOSS, px, py, pz) : tone(["#6f6252", "#8a7c69", "#a39681", "#baad97", "#cfc3ac"], px, py, pz, { lift: lift + (o > thick - 0.09 ? 0.12 : -0.3), speck: 0.2 })) : 0);
    if (eye < 1) return o < 0.3 ? lit(eye < 0.6 ? "#c4fff6" : TEAL, eye < 0.6 ? 5 : 3, "#3f6f6b") : 0;
    if (jaw < 1) return mod(s + 0.14, 0.38) < 0.28 && (h > 0.84 || h < 0.64) ? stone(0.36, 0.25) : o < 0.2 ? lit(TEAL, 2.8, "#3f6f6b") : 0; // teeth, with a glow between them
    if (hypot(m - 1.42, h - 1.55) < 0.36) return stone(hypot(m - 1.42, h - 1.55) < 0.15 ? 0.2 : 0.42); // ear rings
    if (h > 2.55) { const wide = 1.35 - 0.35 * floor((h - 2.55) / 0.28) * 0.6; return m < wide ? stone(mod(s + 0.13, 0.42) < 0.07 ? 0.2 : 0.36 + 0.06 * floor((h - 2.55) / 0.28), 0.05) : 0; } // a stepped headdress
    if (h > 2.2) return m < 1.22 ? stone(0.6 - 0.12 * m, 0.2) : 0; if (m < 0.15 + 0.13 * (2.2 - h) && h > 1.2) return stone(0.64 - 0.2 * abs(h - 1.4), 0.15); // brow and nose
    if (m > 1.18 - 0.3 * clamp((0.5 - h) / 0.5) ** 2) return 0; const lip = eye < 1.4 || jaw < 1.24; return stone(lip ? 0.44 : 0.28, lip ? 0.15 : -0.2);
  });
}
/** A stone bowl of teal fire. */
function brazier(c, x, y, z, k = 1, { row = SAND, flame = TEAL, core = "#c9fff6", cold = "#3f6f6b" } = {}) {
  c.form([x - 0.6, y - 0.6, z], [x + 0.6, y + 0.6, z + 1.95], (px, py, pz) => {
    const d = hypot(px - x, py - y) / k, h = (pz - z) / k; if (h < 0) return 0;
    if (h < 0.2) return d < 0.42 ? tone(row, px, py, pz) : 0; if (h < 0.62) return d < 0.22 ? tone(row, px, py, pz) : 0;
    if (h < 0.98) return d < 0.24 + (h - 0.62) * 0.72 && !(h > 0.86 && d < 0.38) ? tone(row, px, py, pz) : 0;
    const f = 0.36 * (1 - (h - 0.86) / 0.95) + 0.07 * sin(h * 9 + atan2(py - y, px - x) * 2); return h < 1.8 && d < f ? { ...lit(d < f * 0.5 ? core : flame, d < f * 0.5 ? 6 : 3.4, cold), lamp: true } : 0;
  });
}
/** A small canvas tent lit from inside, its door toward the viewer's right. */
function tent(c, x, y, z) {
  const L = 2.5, W = 1.15, H = 1.75, cloth = ["#a89470", "#c2ad86", "#d6c39b", "#e6d6b2"];
  c.form([x - L / 2 - 0.2, y - W - 0.3, z], [x + L / 2 + 0.2, y + W + 0.3, z + H + 0.35], (px, py, pz) => {
    const u = px - x, v = abs(py - y), h = pz - z, roof = H * (1 - v / W) - 0.05 * sin(u * 2.6) ** 2; if (abs(u) > L / 2 + 0.1 || h < 0) return 0;
    if (v < 0.05 && abs(u) > L / 2 - 0.12 && h < H + 0.25) return OAK[1];
    if (abs(u) > L / 2 || h > roof || v > W) return 0;
    const flap = u > L / 2 - 0.09 && v > 0.12 + 0.62 * (1 - h / H) ** 1.5 * 0.9; if (h < roof - 0.13 && !flap && u > -L / 2 + 0.08) return 0;
    const k = clamp(1 - hypot(u * 0.7, h - 0.5) / 1.5); return { c: tone(cloth, px, py, pz, { size: 0.4 }), glow: round((0.12 + 0.75 * k) * 10) / 10, glowColour: "#ff9f45", group: 1 };
  });
}

/* ── 4. A crooked hut over still water ─────────────────────────────────── */

const VIOLET = "#a964ff", GREEN = "#7dff5c", SODDEN = ["#2b2321", "#413530", "#594a41", "#726054", "#8c7868"], PLUM = ["#33214a", "#5a3b7c", "#7a54a2", "#9670c0", "#b799dc"], BEARD = ["#394637", "#52634a", "#6d7f5e", "#8fa07a"];
/** A hanging lantern with a flame of any colour. */
const lamp = (name, colour, core, power = 16) => defineShape(`wilds:lamp:${name}`, (x, y, z) => {
  const dx = abs(x - 7.5), dy = abs(y - 7.5), d = max(dx, dy), h = z - 3, dark = { c: "#2b2e37", metal: true, rough: 0.5 }, bright = { c: "#4a4f5c", metal: true, rough: 0.45 };
  if (h === 0 || h === 8) return d < 3.6 ? dark : 0; if (h >= 1 && h <= 6) return dx > 2.9 && dy > 2.9 && d < 4 ? bright : d < 3 ? { c: core, glow: d < 1.6 && h > 1 && h < 6 ? 8 : 3.6, glowColour: colour, group: 1, lamp: true } : 0; if (h === 7) return d < 4 ? bright : 0;
  return h > 8 && d < 1 && (h % 3 !== 0 || dx < 1) ? dark : 0;
}, { light: { at: [0.5, 0.5, 0.42], radius: 0.17, power, colour, group: 1 } });
const FIREFLY = [0, 1, 2].map((v) => defineShape(`wilds:firefly:${v}`, (x, y, z) => { const [a, b, d] = [1, 2, 3].map((k) => 3 + floor(hash(7, k, v, 31) * 9)); return x >= a && x < a + 2 && y >= b && y < b + 2 && z >= d && z < d + 2 ? lit("#d6ff6a", 4, "#59603a") : 0; }));
const STRANDS = trailing("beard", BEARD, { strands: 7, leafy: 0.35 });
/** Hanging moss along a branch from a to b, up to `long` blocks. */
function beard(c, a, b, long = 1.6, seed = 1) {
  const L = hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L;
  c.form([min(a[0], b[0]) - 0.15, min(a[1], b[1]) - 0.15, min(a[2], b[2]) - long], [max(a[0], b[0]) + 0.15, max(a[1], b[1]) + 0.15, max(a[2], b[2])], (x, y, z) => {
    const u = (x - a[0]) * ux + (y - a[1]) * uy, v = -(x - a[0]) * uy + (y - a[1]) * ux; if (u < 0 || u > L || abs(v) > 0.15) return 0;
    const k = floor(u / 0.085), top = mix(a[2], b[2], u / L), len = long * (0.15 + 0.85 * smoothNoise3(k * 0.23, seed, 1, 5)) * (hash(k, seed, 2) < 0.8 ? 1 : 0.2); if (z > top || z < top - len) return 0;
    return abs(v - (hash(k, seed, 3) - 0.5) * 0.2) < (z < top - len * 0.7 ? 0.035 : 0.06) ? tone(BEARD, x, y, z, { size: 0.3, lift: (z - top) / long * 0.2 }) : 0;
  });
}
/** Worn planks on posts just above the water. */
function boardwalk(c, a, b, { wide = 1.1, seed = 1, row = SODDEN, feet = 0.88 } = {}) {
  const L = hypot(b[0] - a[0], b[1] - a[1]), ux = (b[0] - a[0]) / L, uy = (b[1] - a[1]) / L, W = wide / 2 + 0.15;
  for (let u = 0.3; u < L; u += 1.5) for (const v of [-wide / 2, wide / 2]) { const k = hash(floor(u * 10), v > 0 ? 1 : 2, seed), x = a[0] + ux * u - uy * v, y = a[1] + uy * u + ux * v, z = mix(a[2], b[2], u / L); c.rod([[x + (k - 0.5) * 0.2, y + (k - 0.5) * 0.2, feet, 0.1], [x, y, z + 0.15 + k * 0.5, 0.09]], bark(row, 4)); }
  c.form([min(a[0], b[0]) - W, min(a[1], b[1]) - W, min(a[2], b[2]) - 0.25], [max(a[0], b[0]) + W, max(a[1], b[1]) + W, max(a[2], b[2]) + 0.15], (x, y, z) => {
    const u = (x - a[0]) * ux + (y - a[1]) * uy, v = -(x - a[0]) * uy + (y - a[1]) * ux; if (u < 0 || u > L) return 0;
    const s = u / 0.3, k = floor(s), top = mix(a[2], b[2], u / L) + (hash(k, seed, 1) - 0.5) * 0.09 + v * (hash(k, seed, 2) - 0.5) * 0.12, h = z - top; if (h > 0) return 0;
    if (h > -0.12) return s - k > 0.16 && hash(k, seed, 6) > 0.06 && abs(v + (hash(k, seed, 3) - 0.5) * 0.12) < wide / 2 + (hash(k, seed, 4) - 0.5) * 0.16 ? tone(row, x, y, z, { size: 0.2, seed: seed + k, lift: 0.1 + (hash(k, seed, 5) - 0.5) * 0.35 }) : 0;
    return h > -0.26 && abs(abs(v) - wide / 2 + 0.16) < 0.07 ? row[1] : 0;
  });
}
/** A rowing boat lying along the direction `a`, its keel at height z. */
function rowboat(c, x, y, z, a) {
  const ux = cos(a), uy = sin(a), half = 1.8, hull = ["#3a2b22", "#54402f", "#6e553e", "#8a6d50"], band = ["#1f4a46", "#2b645d", "#3a8076"];
  for (const [s, v] of [[-0.35, 0.95], [0.25, -0.95]]) c.rod([[x + ux * s - uy * v * 1.5, y + uy * s + ux * v * 1.5, z + 0.42, 0.055], [x + ux * (s + 0.5) + uy * v * 0.5, y + uy * (s + 0.5) - ux * v * 0.5, z + 0.72, 0.05]], "#a58a62");
  c.form([x - 2, y - 2, z], [x + 2, y + 2, z + 1], (px, py, pz) => {
    const u = (px - x) * ux + (py - y) * uy, v = abs(-(px - x) * uy + (py - y) * ux), t = abs(u) / half, h = pz - z; if (t > 1) return 0;
    const w = 0.74 * (1 - t ** 2.6), top = 0.46 + 0.3 * t * t, keel = 0.34 * t ** 4, low = keel + 0.26 * (v / max(0.05, w)) ** 3; if (v > w || h > top || h < low) return 0;
    if (v > w - 0.11 || h < low + 0.1 || t > 0.94) return h > top - 0.13 ? tone(band, px, py, pz) : mod(h, 0.17) < 0.04 ? hull[0] : tone(hull, px, py, pz, { size: 0.25 });
    return h > 0.27 && h < 0.36 && (abs(u + 0.55) < 0.16 || abs(u - 0.6) < 0.16) ? tone(hull, px, py, pz, { lift: 0.2 }) : 0;
  });
}
/** A round iron pot on a tripod of sticks, boiling over with green light. */
function cauldron(c, x, y, z) {
  const iron = ["#1c1f27", "#292d38", "#383e4c", "#4b5263"];
  for (const a of [20, 140, 260]) c.rod([[x + cos(deg(a)) * 1.35, y + sin(deg(a)) * 1.35, z, 0.08], [x - cos(deg(a)) * 0.12, y - sin(deg(a)) * 0.12, z + 3.1, 0.06]], bark(SODDEN, 6));
  c.rod([[x, y, z + 1.4, 0.05], [x, y, z + 2.9, 0.05]], (px, py, pz) => (mod(pz, 0.2) < 0.1 ? iron[3] : iron[1]));
  c.form([x - 1.1, y - 1.1, z + 0.2], [x + 1.1, y + 1.1, z + 2.7], (px, py, pz) => {
    const dx = px - x, dy = py - y, d = hypot(dx, dy), h = pz - z - 0.95, body = 0.82 * sqrt(max(0, 1 - (h / 0.68) ** 2));
    if (h > 0.42) { // brew and bubbles
      for (const [bx, by, bz, r] of [[0.2, 0.1, 0.5, 0.24], [-0.28, 0.22, 0.46, 0.2], [0.05, -0.32, 0.47, 0.18], [0.32, 0.36, 0.74, 0.12], [-0.12, 0.42, 0.95, 0.1], [0.24, 0.2, 1.2, 0.09], [0.04, 0.44, 1.5, 0.07]]) if (hypot(dx - bx, dy - by, h - bz) < r) return lit(hypot(dx - bx + 0.05, dy - by - 0.05, h - bz - 0.05) < r * 0.5 ? "#e2ffb8" : GREEN, 2.6, "#5f8f4a");
      if (h < 0.5) return d < 0.66 ? lit(hash(cubeAt(px) >> 1, cubeAt(py) >> 1, 3) < 0.25 ? "#d4ff9a" : GREEN, 2.4, "#4f7f3f") : 0;
    }
    if (h > 0.42 && h < 0.6) return d < 0.84 && d > 0.62 ? iron[3] : 0;
    if (h > 0.42) return 0;
    return d < body ? (d > body - 0.06 && abs(h) < 0.07 ? iron[3] : tone(iron, px, py, pz)) : 0;
  });
  // the fire under it, and stones round the fire
  c.form([x - 0.9, y - 0.9, z], [x + 0.9, y + 0.9, z + 0.45], (px, py, pz) => { const dx = px - x, dy = py - y, d = hypot(dx, dy), h = pz - z, a = atan2(dy, dx); if (d > 0.62 && d < 0.88 && h < 0.24 - abs(mod(a * 1.6, 1) - 0.5) * 0.3) return tone(["#4d535f", "#676f7d", "#858d9a"], px, py, pz); return d < 0.55 && h < 0.34 * (1 - d) + 0.12 * hash(cubeAt(px) >> 1, cubeAt(py) >> 1, 2) ? lit(d < 0.3 ? "#ffc266" : "#ff7a2c", 3, "#4a2a1c") : 0; });
}
/** A lily pad with a flower on it that opens at night. */
const WATERLILY = [0, 1].map((v) => defineShape(`wilds:waterlily:${v}`, (x, y, z) => { const d = hypot(x - 7.5, y - 7.5), a = atan2(y - 7.5, x - 7.5); if (z === 0) return d < 6.6 && !(abs(turn(a - v * 2)) < 0.25 && d > 1) ? (hash(x, y, 1, 3) < 0.4 ? "#33613a" : "#437a45") : 0; const open = z < 3 ? 1.2 + z * 0.9 : z < 6 ? 4.4 - z * 0.35 : 0, petal = 0.62 + 0.38 * cos(a * 6 + z); if (d < 1.2 && z < 5) return lit("#ffe07a", 1.4, "#e0b04a"); return d < open * petal && d > open * petal - 1.7 ? { c: z > 3 ? "#e6c8ee" : "#b987cc", glow: 0.25, glowColour: "#d48cff", group: 1 } : 0; }));

export const swamphut = {
  title: "Witch hut in the swamp",
  seed: 23,
  build(w) {
    const g = w.island({ radius: 10, hills: 0, depth: 4, ragged: 0.5, top: "moss", core: "deep", flat: [{ x: 0, y: 0, r: 7 }, { x: -8, y: 7, r: 3.3 }, { x: 8, y: -8, r: 3 }] }), water = [];
    for (const [x, y, r] of [[0, 0, 7.6], [5, -3, 5.4], [-3, 5, 5], [4, 4, 4.4]]) for (const cell of w.pond(g, x, y, r, { depth: 2, floor: "dirt" })) if (!water.some((q) => q[0] === cell[0] && q[1] === cell[1])) water.push(cell);
    const mud = (x, y, r) => { for (const [a, b] of water) if (hypot(a - x, b - y) + hash(a, b, 4) * 0.5 <= r) { w.set(a, b, 0, hash(a, b, 5) < 0.55 ? "moss" : "dirt"); w.set(a, b, -1, "dirt"); } };
    mud(-1, 6, 2); mud(-6, 0, 1.6); mud(3, -6, 1.6);
    const c = clay(w, "swamp"), X = -2.1, Y = -1.9, base = 3.9, BIG = 1.2, hut = enlarged(c, [X, Y, base], BIG), D = Math.SQRT1_2, damp = bark(SODDEN, 2);
    // stilts, no two alike, with braces between them
    const feet = [[-2.3, -2.3, -0.3, 0.1], [2.5, -2.4, 0.35, -0.3], [-2.4, 2.5, -0.4, 0.35], [2.5, 2.5, 0.3, 0.4], [2.6, 0.1, 0.15, 0], [0, 2.6, 0, 0.25]];
    for (const [a, b, da, db] of feet) hut.rod(curve([[X + a + da, Y + b + db, 0.87, 0.24], [X + a + da * 0.2 + 0.08, Y + b + db * 0.2, 2.4, 0.2], [X + a, Y + b, base - 0.1, 0.22]], 4), damp);
    for (const [p, q, z0, z1] of [[3, 4, 1.4, 3.4], [3, 5, 3.3, 1.5], [1, 4, 3.4, 1.6]]) hut.rod([[X + feet[p][0], Y + feet[p][1], z0, 0.09], [X + feet[q][0], Y + feet[q][1], z1, 0.09]], SODDEN[2]);
    // the floor, with a crooked rail
    hut.form([X - 3.3, Y - 3.3, base - 0.35], [X + 3.4, Y + 3.4, base + 0.95], (x, y, z) => {
      const u = x - X, v = y - Y, m = max(abs(u), abs(v)), h = z - base; if (m > 3.2) return 0;
      if (h < 0) { const s = v / 0.32, k = floor(s); if (h < -0.16) return h > -0.33 && m > 2.7 && m < 3 ? SODDEN[1] : 0; return s - k < 0.12 || m > 3 + hash(k, u > 0 ? 1 : 2, 3) * 0.2 ? 0 : tone(SODDEN, x, y, z, { size: 0.2, seed: k + 20, lift: 0.1 + (hash(k, 3) - 0.5) * 0.3 }); }
      if (u > 2.7 && v > -0.6 && v < 0.75) return 0; // the head of the steps
      const along = u > 2.8 ? v : u, out = u > 2.8 ? u : v; if (!(u > 2.75 || v > 2.75) || abs(out - 2.93) > 0.09) return 0;
      const s = (along + 3) / 0.98, k = round(s), tall = 0.72 + hash(k, u > 2.8 ? 1 : 2, 8) * 0.22; if (abs(s - k) < 0.085) return h < tall ? tone(SODDEN, x, y, z) : 0;
      return abs(out - 2.93) < 0.05 && abs(h - 0.56 - 0.06 * sin(along * 3)) < 0.06 ? SODDEN[3] : 0;
    });
    // The house itself is straight in its own bent space: it leans to the right and turns as it rises.
    const bend = (h) => 0.05 * h + 0.014 * h * h, into = (x, y, z) => { const h = z - base, a = 0.035 * h, p = x - X + 0.25 - bend(h) * D, q = y - Y + 0.25 + bend(h) * D; return [p * cos(a) + q * sin(a), q * cos(a) - p * sin(a), h]; };
    hut.form([X - 3.2, Y - 3.4, base], [X + 3.2, Y + 3, base + 3.4], (x, y, z) => {
      const [u, v, h] = into(x, y, z), r = 2.12 + 0.13 * h, right = u > abs(v) * 0.999, left = !right && v > abs(u) * 0.999, d = r - max(abs(u), abs(v)); if (d < -0.24 || h > 3.08) return 0;
      const s = right ? -v : u; // runs to the viewer's right on both faces we see
      if (right) { // a tall leaded window between shutters
        const p = s - 0.05 - 0.1 * (h - 1.7), q = h - 1.72; if (abs(p) < 0.6 && abs(q) < 0.78) return d < 0.12 ? 0 : abs(mod(p + 0.6, 0.4) - 0.0) < 0.05 || abs(mod(q + 0.78, 0.52)) < 0.05 ? SODDEN[0] : lit(q > 0.2 ? "#b679ff" : "#9a4dff", 1.3 - 0.4 * hypot(p, q));
        if (abs(p) < 0.76 && abs(q) < 0.94) return d > -0.08 ? SODDEN[3] : 0; if (abs(p) < 0.9 && q > -1.06 && q <= -0.9) return d > -0.2 ? SODDEN[4] : 0;
        if (abs(abs(p) - 1.12) < 0.3 && abs(q) < 0.8) return d > -0.07 ? (mod(p, 0.2) < 0.045 || abs(abs(q) - 0.45) < 0.05 ? "#1b3a33" : tone(["#25493f", "#30604f", "#3d7761"], x, y, z)) : 0;
      }
      if (left) { // the door, and a little round window beside it
        const p = s + 0.55 - 0.06 * h; if (abs(p) < 0.78 && h < 2.35) { const k = { w: 0.56, h: 1.95, row: ["#33204a", "#4a3068", "#614184", "#7a58a0"], glow: GREEN }, q = h < k.h - k.w ? abs(p) : hypot(p, h - k.h + k.w); if (q < k.w) return d < 0.1 ? 0 : doorPaint(p, h, k, x, y, z); if (q < k.w + 0.16) return d > -0.09 ? SODDEN[3] : 0; }
        const q = hypot(s - 1.12, h - 1.75); if (q < 0.4) return d < 0.12 ? 0 : min(abs(s - 1.12), abs(h - 1.75)) < 0.045 ? SODDEN[0] : lit(GREEN, 1.7); if (q < 0.55) return d > -0.08 ? SODDEN[3] : 0;
      }
      if (abs(s) > r - 0.3) return d > -0.09 ? damp(x, y, z) : 0; if (h < 0.24 || h > 2.95) return d > -0.07 ? tone(SODDEN.slice(0, 3), x, y, z) : 0;
      const k = h / 0.36 + 0.12 * sin(s * 1.4 + (right ? 1 : 3)), n = floor(k); if (k - n < 0.13) return d > 0.07 ? SODDEN[0] : 0;
      return d > (hash(n, right ? 1 : 2, 5) < 0.3 ? -0.05 : 0.01) ? tone(SODDEN, x, y / 1, z, { size: 0.24, seed: n + (right ? 9 : 30), lift: (hash(n, right ? 3 : 4, 6) - 0.5) * 0.35 }) : 0;
    });
    // a witch's hat for a roof: a wide wavy brim, a tall crown whose tip has bent over, and an attic window where the buckle would be
    const at = (along, h, r) => [X - 0.25 + along * D, Y - 0.25 - along * D, base + h, r], tile = (n, f, col, over, x, y, z) => { // one shingle, or 0 where the gap shows
      const i = floor(col), id = hash(i, n, 4); if (over > -0.02 - hash(i, n, 3) * 0.05 + 0.1 * (1 - f)) return 0; if (col - i < 0.14 || hash(i, n, 9) < 0.025) return over > -0.1 ? 0 : hash(i, n, 9) < 0.025 ? PLUM[1] : PLUM[0];
      return smoothNoise3(x / 0.8, y / 0.8, z / 0.8, 15) > 0.7 ? tone(MOSS, x, y, z, { seed: 3 }) : f > 0.86 ? PLUM[0] : PLUM[clamp(1 + floor(id * 2.8) + (f < 0.22 ? 1 : 0), 0, 4)]; };
    dormer(hut, { x: X - 0.05, y: Y - 0.45, z: base + 4.3, a: deg(45), out: 2.15, r: 0.46, glow: VIOLET, tiles: [PLUM[1], PLUM[2], PLUM[3], PLUM[3], PLUM[4]] });
    const spine = curve([at(0.28, 3, 2.42), at(0.34, 3.8, 1.78), at(0.46, 5, 1.26), at(0.82, 6.5, 0.84), at(1.7, 7.8, 0.5), at(2.8, 8.15, 0.27), at(3.45, 7.5, 0.1)], 5);
    const segs = spine.slice(1).map((b, i) => { const a = spine[i], d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]; return { a, b, d, q: 1 / (d[0] ** 2 + d[1] ** 2 + d[2] ** 2), l: hypot(...d) }; }); let run = 0; for (const q of segs) { q.from = run; run += q.l; }
    hut.form([X - 4, Y - 6, base + 3], [X + 5, Y + 4, base + 8.7], (x, y, z) => {
      const [hx, hy] = at(0.28, 0, 0), dx = x - hx, dy = y - hy, m = (abs(dx) ** 5 + abs(dy) ** 5) ** 0.2, a0 = atan2(dy, dx), zb = base + 3.12 + 0.26 * max(0, (m - 2.4) / 1.1) ** 2 + 0.1 * sin(a0 * 3 + 1);
      if (m < 3.6 && z > zb - 0.16 && z < zb + 0.14) { const k = (3.6 - m) / 0.36, n = floor(k), v = tile(n + 40, 1 - (k - n), (a0 / TAU) * 44 + (n % 2) * 0.5, z - zb - 0.06, x, y, z); if (v) return v; if (z < zb - 0.02) return PLUM[0]; }
      let best = 1e9, here = null; for (const q of segs) { const t = clamp(((x - q.a[0]) * q.d[0] + (y - q.a[1]) * q.d[1] + (z - q.a[2]) * q.d[2]) * q.q), ex = x - q.a[0] - q.d[0] * t, ey = y - q.a[1] - q.d[1] * t, ez = z - q.a[2] - q.d[2] * t, r = mix(q.a[3], q.b[3], t), p = 2 + 2.4 * clamp((r - 1.2) / 1.4), e = hypot((abs(ex) ** p + abs(ey) ** p) ** (1 / p), ez) - r; if (e < best) { best = e; here = [q.from + q.l * t, r, ex, ey]; } }
      if (best > 0.1) return 0; const [way, r, ex, ey] = here, k = way / 0.36, n = floor(k), a = atan2(ey, ex), around = max(4, round((r * TAU) / 0.42));
      if (way > 0.12 && way < 0.62) return best < 0.03 ? tone(["#1b3a33", "#25493f", "#30604f"], x, y, z, { size: 0.2 }) : 0; // the band
      return tile(n, k - n, mod((a / TAU) * around + (n % 2) * 0.5, around), best, x, y, z);
    });
    chimney(hut, [[X - 2.7, Y + 0.6, base + 2.6, 0.44], [X - 2.9, Y + 0.7, base + 5, 0.42], [X - 3.3, Y + 0.9, base + 6.6, 0.38]]);
    const [bx, by, bz] = at(0.28, 3.12, 0); beard(hut, [bx + 3.45, by + 3.2, bz + 0.1], [bx + 3.45, by - 3.2, bz + 0.1], 0.9, 1); beard(hut, [bx - 3.2, by + 3.45, bz + 0.1], [bx + 3.2, by + 3.45, bz + 0.1], 0.9, 2);
    // steps down to a jetty, a boat beside it, and the pot on its island of mud
    for (let i = 0; i < 6; i++) { const x = X + 3.75 + i * 0.36, z = base - 0.24 - i * 0.36; c.form([x - 0.05, Y - 0.7, z - 0.14], [x + 0.46, Y + 0.8, z + 0.02], (px, py, pz) => (pz < z && pz > z - 0.12 && px > x && px < x + 0.42 && abs(py - Y - 0.05) < 0.66 ? tone(SODDEN, px, py, pz, { seed: i, lift: 0.15 }) : 0)); }
    for (const v of [-0.58, 0.68]) c.rod([[X + 3.65, Y + v, base - 0.3, 0.08], [X + 5.9, Y + v, 1.6, 0.08]], SODDEN[1]);
    boardwalk(c, [X + 5.6, Y + 0.1, 1.62], [X + 10.2, Y + 0.5, 1.55], { wide: 1.2, seed: 2 });
    rowboat(c, 6.1, 1.6, 1, deg(-8)); c.rod(curve([[7.8, 1.3, 1.65, 0.04], [7.9, 0.2, 1.35, 0.04], [7.4, -0.8, 1.9, 0.04]]), ROPE[1]);
    cauldron(enlarged(c, [-0.6, 6.6, 1], 1.15), -0.6, 6.6, 1);
    // the water keeps a glow of whatever burns above it: a shallow bed that shines through
    const sheen = [[2.9, 1.2, 2.5, 0, 1.3], [5.2, -1.2, 1.7, 0, 0.9], [1.5, 5.4, 1.6, 1, 0.8], [-3.6, 4.6, 1.9, 1, 0.8]], hues = ["#ff52f4", "#f068dc", "#dc80c0", "#c29ea0", "#aab884", "#9adc6c", "#8dff5a"];
    const near = (x, y) => { const k = [0, 0]; for (const [a, b, r, which, power] of sheen) k[which] += power * Math.exp(-(((x - a) ** 2 + (y - b) ** 2) / (r * r))); const sum = k[0] + k[1]; return [sum, hues[round((k[1] / max(1e-6, sum)) * 6)]]; };
    for (const [x, y] of water) if (w.get(x, y, -1) === "water" && near(x + 0.5, y + 0.5)[0] > 0.06) { w.set(x, y, -1, null); c.form([x, y, -1], [x + 0.99, y + 0.99, -0.01], (px, py, pz) => { if (pz < -0.07) return "#2a2d33"; const [k, colour] = near(px, py), v = k * (0.7 + 0.6 * smoothNoise3(px / 0.5, py / 0.5, 1, 24)); return v < 0.05 ? "#2a2d33" : lit(colour, v, "#2a2d33"); }); }
    // an old willow on the left, a dead tree on the right, both bearded with moss
    for (const p of [[[-8, 6, 0.8, 0.95], [-7.8, 5.8, 2.4, 0.6], [-8.3, 5.4, 4.4, 0.48], [-7.9, 4.8, 6, 0.4], [-8.4, 4.2, 7.4, 0.3]], [[-8, 5.4, 4.2, 0.4], [-6.9, 6.4, 5.6, 0.3], [-6, 7.4, 6.6, 0.2]], [[-8, 6, 1.7, 0.45], [-6.8, 6.7, 1.3, 0.3], [-6, 7, 0.8, 0.2]], [[-8, 6, 1.7, 0.45], [-7.8, 7.4, 1.2, 0.3], [-8, 8.4, 0.8, 0.2]], [[-8, 6, 1.8, 0.4], [-9.2, 6.8, 1.1, 0.25], [-9.8, 7.2, 0.8, 0.15]]]) c.rod(curve(p.map(([x, y, ...r]) => [x - 0.8, y + 0.9, ...r])), damp);
    for (const p of [[[7, -7.4, 0.8, 0.6], [7.2, -7.4, 2.4, 0.38], [7.9, -7.7, 4.4, 0.32], [7.7, -8.2, 6.4, 0.24], [8.3, -8.9, 7.8, 0.12]], [[7.8, -7.6, 4, 0.26], [8.8, -6.8, 5.4, 0.18], [10, -6.4, 6, 0.09]], [[7.8, -8, 5.6, 0.2], [6.8, -8, 6.8, 0.14], [5.8, -7.6, 7.2, 0.07]], [[7, -7.4, 1.5, 0.3], [8, -6.6, 1.1, 0.2], [8.6, -6, 0.8, 0.12]]]) c.rod(curve(p.map(([x, y, ...r]) => [x + 0.7, y - 0.8, ...r])), damp);
    beard(c, [9.2, -7.9, 5], [10.7, -7.2, 5.95], 2, 5); beard(c, [8, -8.8, 6.2], [6.5, -8.4, 7.1], 1.8, 6); beard(c, [8.3, -8.4, 3.9], [8.6, -8.9, 6], 1.2, 7);
    const tip = hut.at(at(3.45, 7.5, 0)), hook = [floor(tip[0]), floor(tip[1]), floor(tip[2] - 1.05)]; c.rod([[tip[0], tip[1], tip[2], 0.07], [hook[0] + 0.5, hook[1] + 0.5, hook[2] + 0.98, 0.07]], ROPE[0]);
    c.bake();
    for (const [x, y, z, r, f] of [[-10, 5, 8, 3, 0.5], [-8, 8, 7.2, 2.3, 0.5], [-11, 8, 7, 2, 0.55], [-7, 6, 7.6, 1.7, 0.55]]) w.ball(x, y, z, r, foliage(z, r * f, ["pineLeaf", "pineLeaf", "leaf"]), { flat: f, rough: 0.5, add: true });
    drape(w, STRANDS, (n) => /^(leaf|pineLeaf)$/.test(n), 0.55, 4, 5);
    w.set(...hook, lamp("violet", VIOLET, "#7a5a9a", 22)); w.set(8, -2, 2, "lanternPost"); w.set(8, -2, 3, "lantern");
    for (const [x, y, z, power, colour] of [[3.6, 0.2, 1.9, 13, VIOLET], [0, 3.7, 1.7, 12, GREEN], [2.6, 2.2, 4.4, 6, VIOLET], [1.2, 1, -1.5, 9, "#8f5cff"], [2.4, -5, 5.6, 8, VIOLET]]) w.light(...hut.at([X + x, Y + y, base + z]), { power, colour }); w.light(-0.6, 6.6, 3.5, { power: 16, colour: GREEN }); w.light(0.9, 5, 1.6, { power: 4, colour: GREEN });
    for (const [x, y, z] of water) { const n = smoothNoise3(x / 2.4, y / 2.4, 1, 41), edge = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => w.get(x + a, y + b, 0) !== "water"); if (w.get(x, y, 0) !== "water" || w.has(x, y, 1)) continue; if (edge && hash(x, y, 6) < 0.34) w.set(x, y, 1, "reeds"); else if (n > 0.55 && hash(x, y, 7) < 0.6 && x + y > -2) w.set(x, y, 1, hash(x, y, 8) < 0.2 ? WATERLILY[(x + 90) % 2] : "lily"); }
    glints(w, FIREFLY, (n) => /^(reeds|wilds:beard:1)$/.test(n), 0.06, 4);
    w.scatter(g, ["grass", "reeds", ...FERN, "reeds", "grass"], 0.45, { on: ["moss", "dirt"] }); creepers(w, g, ivy("swamp", ["#2b3f2a", "#3c5636", "#527046", "#6f8d5a"]), 0.5);
  },
};

/* ── 5. Standing stones on a hill ──────────────────────────────────────── */

const RUNE = "#22dccb", MENHIR = ["#333947", "#454d5d", "#596273", "#6f798a", "#8993a3"], FLAG = ["#6d6a66", "#868178", "#a09a8e", "#b9b3a4"];
/** Marks to cut into stone: plain figures (coils, rings, moons, waves), about 1.2 across. Each says whether (u, v) lies in a groove. */
const MARKS = {
  coil: (u, v) => { const q = hypot(u, v); return q < 0.64 && abs(mod(q - (atan2(v, u) / TAU) * 0.25, 0.25) - 0.125) < 0.058; },
  rings: (u, v) => { const q = hypot(u, v); return abs(q - 0.52) < 0.06 || abs(q - 0.27) < 0.055 || q < 0.08; },
  peaks: (u, v) => abs(u) < 0.46 && abs(v) < 0.62 && abs(mod(v + abs(u) * 0.9, 0.38) - 0.19) < 0.062,
  moon: (u, v) => (hypot(u, v) < 0.52 && hypot(u - 0.2, v - 0.14) > 0.45) || hypot(u - 0.24, v - 0.16) < 0.1,
  sun: (u, v) => { const q = hypot(u, v); return abs(q - 0.24) < 0.058 || (q > 0.37 && q < 0.63 && abs(turn(atan2(v, u) * 8) ) < 0.95); },
  waves: (u, v) => abs(u) < 0.48 && [-0.34, 0, 0.34].some((k) => abs(v - k - 0.1 * sin(u * 8)) < 0.058),
  gem: (u, v) => { const d = abs(u) * 1.25 + abs(v) * 0.8; return abs(d - 0.52) < 0.066 || abs(d - 0.2) < 0.075; },
  drops: (u, v) => [[0, 0.44, 0.11], [0, 0.12, 0.09], [0, -0.16, 0.075], [0, -0.4, 0.06]].some(([a, b, r]) => hypot(u - a, v - b) < r),
};
/** One standing stone. `face` is the side its marks are on: x (viewer's right), y (viewer's left) or d (straight at the viewer). marks: [name, height, scale]. */
function menhir(c, { x, y, z, w, t = 0.42, h, face = "x", lean = 0, marks = [], cut = 0.2, seed = 1 }) {
  const reach = w + 0.5 + abs(lean) * h;
  c.form([x - reach, y - reach, z - 0.3], [x + reach, y + reach, z + h + 0.6], (px, py, pz) => {
    const up = pz - z, k = up / h, a = px - x, b = py - y, n = face === "x" ? a : face === "y" ? b : (a + b) * Math.SQRT1_2, s = (face === "x" ? -b : face === "y" ? a : (a - b) * Math.SQRT1_2) - lean * up;
    const rough1 = (smoothNoise3(px / 0.5, py / 0.5, pz / 0.6, seed) - 0.5) * 0.17, W = w * (1.04 - 0.2 * k * k) + rough1, T = t * (1.08 - 0.2 * k) + rough1 * 0.7; if (abs(s) > W || abs(n) > T) return 0;
    if (up > h + s * cut - 0.22 * abs(s) + (smoothNoise3(s / 0.4, seed, 1, 6) - 0.5) * 0.4 || (abs(s) / W) ** 7 + (abs(n) / T) ** 7 > 1) return 0;
    const deep = T - n; if (deep < 0.2) for (const [name, at, size = 1] of marks) if (MARKS[name](s / size, (up - at) / size)) return deep < 0.075 ? AIR : lit(RUNE, 2.3, "#2c5a58");
    const damp = smoothNoise3(px / 0.7, py / 0.7, pz / 0.7, seed + 9); if (up < 0.9 + rough1 * 3 && damp > 0.5) return tone(["#5f5a2e", "#7a7038", "#938646"], px, py, pz); if (damp > 0.74) return tone(["#77754c", "#8f8a58"], px, py, pz);
    return tone(MENHIR, px, py, pz, { size: 0.32, seed, lift: (k - 0.5) * 0.18 + (up > h - 0.25 ? 0.12 : 0) });
  }, { bulk: true });
}
/** A capstone laid across two others, along x or y. */
function capstone(c, axis, from, to, across, z, { half = 0.55, high = 0.78, seed = 1, marks = [] } = {}) {
  const lo = axis === "x" ? [from, across - half - 0.1, z - 0.05] : [across - half - 0.1, from, z - 0.05], hi = axis === "x" ? [to, across + half + 0.1, z + high + 0.2] : [across + half + 0.1, to, z + high + 0.2], mid = (from + to) / 2;
  c.form(lo, hi, (px, py, pz) => {
    const s = (axis === "x" ? px : py) - mid, n = (axis === "x" ? py : px) - across, up = pz - z, L = (to - from) / 2, r = (smoothNoise3(px / 0.5, py / 0.5, pz / 0.5, seed) - 0.5) * 0.16;
    if (abs(s) > L - 0.1 + r || abs(n) > half + r * 0.6 || up < -0.02 || up > high + r - 0.05 * s * (seed % 2 ? 1 : -1) || (abs(s) / L) ** 9 + (abs(up - high / 2) / (high / 2 + 0.08)) ** 9 > 1) return 0;
    const q = axis === "x" ? s : -s, deep = half + r * 0.6 - n; if (deep < 0.2) for (const [name, at, size = 1] of marks) if (MARKS[name]((q - at) / size, (up - high / 2) / size)) return deep < 0.075 ? AIR : lit(RUNE, 2.1, "#2c5a58");
    return tone(MENHIR, px, py, pz, { size: 0.32, seed: seed + 3, lift: up > high - 0.16 ? 0.16 : 0.02 });
  });
}
/** Leaves blown along the ground. */
const LITTER = [0, 1].map((v) => defineShape(`wilds:litter:${v}`, (x, y, z) => (z === 0 && hash(x >> 1, y >> 1, v, 9) < 0.13 ? ["#a64d1e", "#c96a2a", "#dc8a3a", "#8a3a18"][floor(hash(x >> 1, y >> 1, v, 10) * 4)] : 0)));

export const stonecircle = {
  title: "Stone circle on a hill",
  seed: 17,
  build(w) {
    const base = w.island({ radius: 10.6, hills: 0, depth: 3.9, ragged: 0.4, top: "autumnTurf", flat: [{ x: -1, y: -1, r: 9 }, { x: 7, y: -7, r: 2.6 }, { x: -7, y: 7, r: 2.6 }] });
    // One long path winds up the hill: `way` is how many turns below the entrance, which faces the viewer.
    const TOP = 4, ENTRY = deg(45), TURNS = 1.24, flat = 5.6, ring = (way) => 6.25 + 2.65 * way, level = (way) => (way >= TURNS ? 1 : TOP - (TOP - 1) * (way / TURNS)), heights = new Map();
    const ways = (x, y) => { const dx = x + 0.5, dy = y + 0.5, r = hypot(dx, dy), way = mod((atan2(dy, dx) - ENTRY) / TAU, 1); return { r, way }; };
    for (const { x, y } of base.cells()) {
      const { r, way } = ways(x + 0.5, y + 0.5), stops = [[flat, TOP], [ring(way) - 0.7, level(way)], [ring(way) + 0.7, level(way)], [ring(way + 1) - 0.7, level(way + 1)], [ring(way + 1) + 0.9, level(way + 1)], [ring(way + 1) + 2.2, 1]].filter(([q], i) => i === 0 || q > flat);
      let h = TOP; if (r > flat) { h = 1; for (let i = 1; i < stops.length; i++) if (r <= stops[i][0]) { h = mix(stops[i - 1][1], stops[i][1], clamp((r - stops[i - 1][0]) / max(0.01, stops[i][0] - stops[i - 1][0]))); break; } }
      const onWay = [way, way + 1].some((k) => k < TURNS + 0.02 && abs(r - ring(k)) < 1.05), H = clamp(onWay ? floor(h + 0.02) : round(h), 1, TOP);
      for (let z = 0; z < H; z++) w.set(x, y, z, z === H - 1 ? "autumnTurf" : hash(x, y, z, 6) < 0.12 ? "rock" : "dirt"); heights.set(`${x},${y}`, H);
    }
    const g = (x, y) => heights.get(`${floor(x)},${floor(y)}`) ?? null; g.cells = () => [...heights].map(([k, z]) => { const [x, y] = k.split(",").map(Number); return { x, y, z }; });
    const c = clay(w, "stones");
    // flagstones: a cell pattern bent along the path
    const flags = (u, v, x, y, z) => { let a = 9, b = 9, id = 0; const i = floor(u), j = floor(v); for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) { const d = hypot(i + p + 0.2 + 0.6 * hash(i + p, j + q, 1, 3) - u, j + q + 0.2 + 0.6 * hash(i + p, j + q, 2, 3) - v); if (d < a) { b = a; a = d; id = hash(i + p, j + q, 3, 3); } else if (d < b) b = d; } return b - a < 0.13 ? null : tone(FLAG, x, y, z, { size: 0.3, lift: (id - 0.5) * 0.4 }); };
    c.form([-11, -11, 1], [10, 10, TOP], (x, y, z) => {
      const { r, way } = ways(x, y);
      for (const k of [way, way + 1]) { if (k > TURNS) continue; const off = r - ring(k), edge = 0.68 + (smoothNoise3(x / 0.6, y / 0.6, 1, 8) - 0.5) * 0.3; if (abs(off) > edge) continue; const top = level(k); if (z > top + 0.06 || z < top - 1.2) continue; const f = flags((k * TAU * ring(k)) / 0.62, off / 0.52 + 20, x, y, z); if (!f) return z < top - 0.02 ? "#6b5b2c" : 0; return z > top - 0.35 ? f : "#5b4630"; }
      return 0;
    });
    // on the flat top the way goes in and coils round the altar
    c.form([-5, -5, TOP], [5, 5, TOP + 0.07], (x, y, z) => { if (z > TOP + 0.065) return 0; const { r, way } = ways(x, y), straight = abs((x - y) * Math.SQRT1_2) < 0.55 && x + y > 0 && r > 3.4 && r < 6; if (straight) return flags((x + y) * 1.15, (x - y) * 1.3 + 40, x, y, z) ?? 0; for (const k of [way, way + 1]) { const rr = 3.75 - 1.75 * (1 - mod(k, 1)) ; if (abs(r - rr) < 0.36) return flags((k * TAU * rr) / 0.6, (r - rr) / 0.45 + 9, x, y, z) ?? 0; } return 0; });
    // small way-stones, each with a point of light, lead round and up
    for (let i = 0; i < 17; i++) { const k = 0.045 + i * 0.0735, a = ENTRY + k * TAU, r = ring(k) + 0.86, X = -0.5 + cos(a) * r, Y = -0.5 + sin(a) * r, z = g(X, Y); if (z === null) continue; const zz = max(z, floor(level(k))); menhir(c, { x: X, y: Y, z: zz, w: 0.24, t: 0.2, h: 0.78 + hash(i, 3) * 0.3, face: "d", seed: 40 + i, marks: [["drops", 0.42, 0.62]] }); if (i < 4 || i > 9) w.light(X + 0.45, Y + 0.45, zz + 0.6, { power: 0.9, colour: RUNE, radius: 0.15 }); }
    // the ring: a king stone at the back, a gateway on each side of it, single stones round to the entrance
    menhir(c, { x: -4.5, y: -4.5, z: TOP, w: 1.25, t: 0.62, h: 7.9, face: "d", seed: 3, marks: [["coil", 6.1, 1.4], ["drops", 4.35, 1.25], ["waves", 2.95, 1.2]] });
    for (const [y, m] of [[-2.35, [["moon", 3.85, 1.05], ["peaks", 2.35, 1], ["drops", 1.05, 0.8]]], [0.85, [["rings", 3.85, 1.05], ["drops", 2.4, 1.1]]]]) menhir(c, { x: -4.9, y, z: TOP, w: 0.84, h: 5.25, face: "x", seed: 11 + round(y), cut: 0, marks: m });
    capstone(c, "y", -3.5, 2, -4.9, TOP + 5.1, { seed: 5, high: 0.85 });
    for (const [x, m] of [[-2.35, [["sun", 3.85, 1.05], ["drops", 2.4, 1.1]]], [0.85, [["gem", 3.8, 1.05], ["waves", 2.3, 1], ["drops", 1.05, 0.8]]]]) menhir(c, { x, y: -4.9, z: TOP, w: 0.84, h: 5.25, face: "y", seed: 21 + round(x), cut: 0, marks: m });
    capstone(c, "x", -3.5, 2, -4.9, TOP + 5.1, { seed: 6, high: 0.85 });
    menhir(c, { x: -2.9, y: 3.7, z: TOP, w: 0.84, h: 4.7, face: "x", lean: -0.05, seed: 31, cut: 0.35, marks: [["coil", 3.4, 1.05], ["drops", 2, 1]] });
    menhir(c, { x: 3.7, y: -2.9, z: TOP, w: 0.84, h: 4.9, face: "y", lean: 0.06, seed: 32, cut: -0.35, marks: [["moon", 3.6, 1.05], ["peaks", 2.15, 0.95]] });
    menhir(c, { x: 0.9, y: 4.8, z: TOP, w: 0.76, h: 2.5, face: "y", lean: -0.08, seed: 33, cut: 0.7, marks: [["gem", 1.25, 0.9]] });
    menhir(c, { x: 4.8, y: 0.9, z: TOP, w: 0.76, h: 3.1, face: "x", lean: 0.05, seed: 34, cut: -0.5, marks: [["rings", 1.6, 0.95]] });
    // the altar and its slow light
    c.form([-2.4, -2.4, TOP], [1.4, 1.4, TOP + 1.5], (x, y, z) => { const dx = x + 0.5, dy = y + 0.5, d = hypot(dx, dy), a = atan2(dy, dx), h = z - TOP; if (h < 0.3) return d < 1.55 ? tone(MENHIR, x, y, z, { lift: 0.1 }) : 0; if (h < 0.55) return d < 1.22 ? tone(MENHIR, x, y, z, { lift: 0.05 }) : 0; if (h < 1.1) { const R = 0.8 + 0.16 * abs(h - 0.8); if (d > R) return 0; return mod(a * 5, TAU) < 1.5 && h > 0.64 && h < 1.02 ? (d > R - 0.07 ? AIR : lit(RUNE, 2, "#2c5a58")) : tone(MENHIR, x, y, z); } if (h < 1.42) return d < 1.12 && !(d < 0.82 && h > 1.24) ? (d < 0.82 && h > 1.16 ? lit("#7ffaf0", 2.4, "#3d6f6c") : tone(MENHIR, x, y, z, { lift: 0.2 })) : 0; return 0; });
    c.form([-1.2, -1.2, TOP + 1.24], [0.2, 0.2, TOP + 3.95], (x, y, z) => { const dx = x + 0.5, dy = y + 0.5, h = z - TOP - 1.4, t = h / 1.75, sway = 0.1 * sin(h * 3.2), d = hypot(dx - sway, dy + sway); for (const [a, b, e, r] of [[0.24, -0.1, 2.02, 0.07], [-0.14, 0.2, 2.3, 0.055]]) if (abs(dx - a) < r && abs(dy - b) < r && abs(h - e) < r) return lit("#8ffff4", 5, "#4d7f7b"); if (t < -0.05 || t > 1) return 0; const R = 0.5 * sin(Math.PI * clamp(t + 0.12) ** 0.62) ** 0.9 * (1 - t * 0.35); return d < R ? lit(d < R * 0.52 ? "#e4fffb" : d < R * 0.8 ? "#7ffaf0" : "#2fe3d2", d < R * 0.52 ? 6 : 3.4, "#4d7f7b") : 0; });
    // two trees bent by the wind, all their leaves streaming one way
    const wood = bark(["#2f2118", "#463224", "#5f4633", "#795b43"], 7);
    for (const p of [[[-8.4, 7.4, 0.8, 0.62], [-8.6, 7.4, 2.2, 0.4], [-8, 6.6, 4, 0.33], [-6.6, 5.2, 5.6, 0.25], [-5.2, 3.9, 6.3, 0.14]], [[-7.9, 6.5, 4.2, 0.24], [-8.2, 6, 5.6, 0.17], [-7.6, 5, 6.8, 0.1]], [[6.9, -7.7, 0.8, 0.58], [6.5, -7.3, 2, 0.38], [6.8, -7.7, 3.9, 0.32], [7.9, -9, 5.4, 0.24], [9.2, -10.2, 6, 0.12]], [[6.9, -7.8, 4, 0.22], [6.8, -8.8, 5.4, 0.15], [7.6, -9.8, 6.4, 0.08]]]) c.rod(curve(p), wood);
    // a crook with a warm lantern where the path begins
    c.rod(curve([[-2.5, 9.5, 0.9, 0.11], [-2.6, 9.6, 2.6, 0.09], [-2.4, 9.4, 3.5, 0.08], [-1.9, 8.9, 3.75, 0.07], [-1.5, 8.5, 3.45, 0.06]]), OAK[1]);
    menhir(c, { x: -5.4, y: 8.6, z: 1, w: 0.5, t: 0.4, h: 0.9, face: "y", seed: 51 });
    c.bake();
    for (const [x, y, z, r, f] of [[-7, 5, 7.4, 2.3, 0.5], [-5, 3, 7.1, 1.8, 0.5], [-8, 7, 6.8, 1.5, 0.55], [8, -9, 6.7, 2.3, 0.5], [9, -11, 6.4, 1.8, 0.5], [6, -8, 6.3, 1.5, 0.55]]) w.ball(x, y, z, r, (a, b, d) => (hash(a, b, d, 5) < 0.14 ? "goldLeaf" : "autumnLeaf"), { flat: f, rough: 0.6, add: true });
    w.set(-2, 8, 2, "lanternHanging");
    w.light(-0.5, -0.5, TOP + 2.6, { power: 17, colour: "#4ff0e2", radius: 0.45 });
    for (const [x, y, z] of [[-3.6, -2.3, 2.6], [-3.6, 0.9, 2.6], [-2.3, -3.6, 2.6], [0.9, -3.6, 2.6], [-3.1, -3.1, 4.6], [-1.6, 3.7, 2.4], [3.7, -1.6, 2.6], [0.9, 6, 1.2], [6, 0.9, 1.5]]) w.light(x, y, TOP + z, { power: 1.8, colour: RUNE });
    const straw = tufts("moorgrass", ["#6b5722", "#8f7630", "#b39642", "#d6bb62"], 10);
    w.scatter(g, [...straw, ...straw, LITTER[0], LITTER[1], "flowerWhite"], 0.36, { on: ["autumnTurf"] }); creepers(w, base, ivy("moor", ["#5a4a20", "#75602a", "#927a38", "#a8582a"]), 0.35);
  },
};

/* ── 6. A forge in a black fortress ────────────────────────────────────── */

const IRON = ["#242934", "#363d4b", "#4a5465", "#66728a", "#8a99b0"], SLAG = ["#24212d", "#3b3645", "#4f495a", "#645d70", "#7f778c"], COPPER = ["#5a3922", "#8a5a2e", "#b98444", "#e2b468"], HOT = "#ff7a26";
const steel = (c, rough = 0.42) => ({ c, metal: true, rough });
/** Basalt cut into bricks: two courses to a block, with one worn and one soot-stained version. */
const BRICK = [0, 1, 2].map((v) => defineBlock(`wilds:basaltbrick:${v}`, { all: (x, y) => {
  const row = y < 8 ? 0 : 1, left = mod(x + (row ? 8 : 0), 16), down = y % 8; if (down === 7 || left === 15) return { p: "#15141b", h: -2 };
  if (v === 1 && abs(smoothNoise3(x / 3, y / 3, 1, 77) - 0.5) < 0.035) return { p: "#15141b", h: -1.4 };
  const edge = down === 0 || left === 0 ? 4 : down === 6 || left === 14 ? 1 : 2 + (hash(x, y, v, 71) < 0.4 ? 1 : 0) - (hash(x, y, v, 72) < 0.2 ? 1 : 0); return { p: SLAG[v === 2 ? max(0, edge - 1) : edge], h: edge === 4 ? 0.6 : 0.1 + hash(x, y, v, 73) * 0.5 };
} }));
const brick = (x, y, z) => BRICK[hash(x, y, z, 4) < 0.72 ? 0 : hash(x, y, z, 5) < 0.5 ? 1 : 2];
/** A tall slit with fire behind it, for walls. */
const SLIT = defineBlock("wilds:slit", { all: (x, y) => { const s = abs(x - 7.5), top = 3 + max(0, s - 1) * 1.2, open = s < 3 && y > top && y < 15; if (open) return { p: s < 0.6 || y === 9 ? IRON[1] : lit(y > 9 ? "#ff9a3a" : HOT, 1.9 - s * 0.2, "#33211a"), h: -2 }; return { p: s < 4.2 && y > top - 1.6 ? IRON[3] : SLAG[y % 8 === 7 ? 0 : 2 + (hash(x, y, 9) < 0.4 ? 1 : 0)], h: s < 4.2 && y > top - 1.6 ? 1.2 : 0 }; } });
/** Molten rock: bright seams between cooling plates. Most of it goes out when the server stops; the seams keep a dull glow. */
const molten = (u, v, x, y, z) => {
  if (shapeOnly) return "#5a2018"; let a = 9, b = 9; const i = floor(u), j = floor(v);
  for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) { const d = hypot(i + p + 0.15 + 0.7 * hash(i + p, j + q, 1, 61) - u, j + q + 0.15 + 0.7 * hash(i + p, j + q, 2, 61) - v); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
  const e = b - a + (hash(cubeAt(x), cubeAt(y), cubeAt(z), 6) - 0.5) * 0.12;
  if (e < 0.09) return { c: "#a8562a", glow: 1.3, glowColour: "#ff8a2c", group: 0 }; if (e < 0.19) return lit("#ffb648", 3, "#6a2c1a"); if (e < 0.34) return lit("#ff7e24", 2, "#4d211a"); if (e < 0.52) return lit("#ee4a16", 1.3, "#38191a"); return lit("#b32f10", 0.6, "#2a1719");
};
/** A hanging chain of real links between two points. */
function chain(c, a, b, sag, { link = 0.4, thick = 0.075 } = {}) {
  const n = 40, pts = Array.from({ length: n + 1 }, (_, i) => { const t = i / n; return [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t) - sag * 4 * t * (1 - t)]; }), L = hypot(b[0] - a[0], b[1] - a[1]) || 1, sx = -(b[1] - a[1]) / L, sy = (b[0] - a[0]) / L;
  let run = 0; for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[i + 1], d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = hypot(...d), from = run; run += l; const ux = d[0] / l, uy = d[1] / l, uz = d[2] / l, w = link * 0.42;
    c.form([0, 1, 2].map((k) => min(p[k], q[k]) - w), [0, 1, 2].map((k) => max(p[k], q[k]) + w), (x, y, z) => {
      const ex = x - p[0], ey = y - p[1], ez = z - p[2], s = ex * ux + ey * uy + ez * uz; if (s < 0 || s > l) return 0;
      const side = ex * sx + ey * sy, up = sqrt(max(0, ex * ex + ey * ey + ez * ez - s * s - side * side)), k = (from + s) / (link * 0.72), i2 = floor(k), m = (k - i2 - 0.5) * link * 0.72, [wide, flat] = i2 % 2 ? [side, up] : [up, side];
      const ring = hypot(max(0, abs(m) - link * 0.2), wide); return abs(ring - w * 0.62) < thick * 0.62 && abs(flat) < thick * 0.75 ? steel(i2 % 2 ? IRON[4] : IRON[3]) : 0;
    });
  }
}
/** An iron chimney: riveted plates, bands, a flared crown with embers in its throat. */
function stack(c, x, y, z0, z1, r, seed = 1) {
  c.form([x - r - 0.4, y - r - 0.4, z0], [x + r + 0.4, y + r + 0.4, z1 + 0.35], (px, py, pz) => {
    const dx = px - x, dy = py - y, d = hypot(dx, dy), up = pz - z0, H = z1 - z0, a = atan2(dy, dx), band = mod(up, 1.45) < 0.2, crown = up > H - 0.5, R = r * (1.08 - 0.12 * (up / H)) + (crown ? 0.16 + (up - H + 0.5) * 0.18 : band ? 0.09 : 0); if (d > R) return 0;
    if (up > H - 0.62 && d < R - 0.26) return up < H - 0.42 ? lit(d < R * 0.45 ? "#ffc65a" : HOT, 3, "#3a1c16") : 0;
    if (crown && mod(a * 4, TAU) < 1.1 && up > H + 0.1) return 0; // notches in the crown
    if (band || crown) return mod(a * r * 2.1, 0.8) < 0.17 && abs(mod(up, 1.45) - 0.1) < 0.06 ? steel(IRON[4], 0.3) : steel(IRON[2]);
    const seam = mod(a * r + floor(up / 1.45) * 0.7, 1.3) < 0.07; return seam ? IRON[0] : tone([IRON[1], IRON[2], IRON[2], "#4a4048"], px, py, pz / 2, { size: 0.5, seed });
  });
}
/** A round tower of basalt brick with fire slits and a toothed crown. */
function tower(c, x, y, z, r, h, { slits = [], seed = 1 } = {}) {
  c.form([x - r - 0.5, y - r - 0.5, z], [x + r + 0.5, y + r + 0.5, z + h + 0.95], (px, py, pz) => {
    const dx = px - x, dy = py - y, d = hypot(dx, dy), up = pz - z, a = atan2(dy, dx); if (up < 0) return 0;
    const flare = up > h - 0.9 ? 0.32 * ease((up - h + 0.9) / 0.4) : up < 0.6 ? 0.22 : 0, R = r + flare; if (d > R) return 0;
    if (up > h) { if (d < R - 0.5) return 0; if (up > h + 0.9 || mod(a * 8, TAU) > 3.6) return 0; } // teeth
    for (const [sa, su] of slits) { const s = turn(a - sa) * r, v = up - su; if (abs(s) < 0.2 && abs(v) < 0.62) return d > r - 0.16 ? AIR : lit("#ff9a3a", 2, "#33211a"); if (abs(s) < 0.34 && abs(v) < 0.78 && d < r + 0.07) return IRON[3]; }
    const row = floor(up / 0.5), n = round((TAU * r) / 0.95), k = (a / TAU) * n + (row % 2) * 0.5, id = hash(mod(floor(k), n), row, seed), gap = mod(up, 0.5) < 0.06 || k - floor(k) < 0.07; if (gap) return d > R - 0.06 ? 0 : SLAG[0];
    return tone(SLAG, px, py, pz, { size: 0.3, seed, lift: (id - 0.5) * 0.35 + (mod(up, 0.5) > 0.44 ? 0.2 : 0) });
  });
}
/** An anvil fit for giants, its horn to the viewer's right, a hot bar lying on it. */
function anvil(c, x, y, z, k) {
  c.form([x - 1.9 * k, y - 1.9 * k, z], [x + 1.9 * k, y + 1.9 * k, z + 1.7 * k], (px, py, pz) => {
    const s = ((px - x) - (py - y)) * Math.SQRT1_2 / k, n = abs(((px - x) + (py - y)) * Math.SQRT1_2) / k, h = (pz - z) / k; if (h < 0) return 0;
    if (h > 1.27) return h < 1.39 && n < 0.09 && s > -0.75 && s < 0.45 ? lit(s > -0.35 ? "#ffd27a" : "#ff6a22", s > -0.35 ? 4 : 1.6, "#5a4038") : 0;
    const face = (e) => (h > 1.17 ? steel(IRON[4], 0.3) : e ? steel(IRON[3]) : tone([IRON[1], IRON[2], IRON[2]], px, py, pz));
    if (h < 0.3) return abs(s) < 0.8 - h * 0.5 && n < 0.46 - h * 0.3 ? face(h > 0.24) : 0; if (h < 0.76) { const w = 0.44 + 0.5 * ((h - 0.53) / 0.4) ** 2; return abs(s) < w && n < 0.24 + 0.2 * ((h - 0.53) / 0.3) ** 2 ? face(0) : 0; }
    if (s > -1.05 && s < 0.72) return n < 0.38 ? face(abs(n) > 0.33) : 0; const t = (s - 0.72) / 0.95; return s > 0 && t < 1 && n < 0.34 * sqrt(1 - t) && h > 1.27 - 0.5 * sqrt(1 - t) ? face(1) : 0;
  });
}
/** A toothed wheel on a wall that faces +y. */
function wheel(c, x, y, z, r, teeth, row) {
  c.form([x - r - 0.3, y, z - r - 0.3], [x + r + 0.3, y + 0.42, z + r + 0.3], (px, py, pz) => { const dx = px - x, dz = pz - z, d = hypot(dx, dz), a = atan2(dz, dx), o = py - y; if (o < 0 || o > 0.4) return 0; if (d < 0.22 * r) return o < 0.4 ? steel(row[3], 0.3) : 0; if (o > 0.3) return 0; const R = r * (cos(a * teeth) > 0 ? 1.1 : 0.94); if (d > R) return 0; return d > 0.72 * r || abs(sin(a * 2.5)) * d < 0.13 * r + 0.03 ? steel(d > 0.86 * r ? row[2] : row[1]) : 0; });
}

/** Sparks on their way up. */
const SPARK = [0, 1, 2, 3].map((v) => defineShape(`wilds:spark:${v}`, (x, y, z) => { for (let k = 0; k < 7 - v; k++) if (x === 2 + floor(hash(k, v, 1, 91) * 12) && y === 2 + floor(hash(k, v, 2, 91) * 12) && abs(z - 1 - floor(hash(k, v, 3, 91) * 14)) < (k < 3 ? 1 : 0.5)) return { ...lit(k % 2 ? "#ffb648" : HOT, 5, "#1a1210"), lamp: true }; return 0; }));
/** Bars fresh from the mould, stacked crosswise to cool. */
const INGOTS = defineShape("wilds:ingots", (x, y, z) => { const tier = floor(z / 4), u = tier % 2 ? x : y, v = tier % 2 ? y : x, from = [1, 3, 5][tier]; if (tier > 2 || z % 4 === 3 && (u < 2 || u > 13) || u < 1 || u > 14 || v < from || v > 14 - from + 1) return 0; const k = (v - from) % 5; return k > 3 || (z % 4 === 3 && (k === 0 || k === 3)) ? 0 : tier === 0 ? { c: ["#8a94a6", "#a3aec0"][z & 1], metal: true, rough: 0.3 } : lit(tier === 2 ? "#ffb648" : "#ff6e22", tier === 2 ? 2.2 : 1.3, tier === 2 ? "#a07a4a" : "#7d5a48"); });

export const emberforge = {
  title: "Ember forge on black basalt",
  seed: 5,
  build(w) {
    const g = w.island({ radius: 9.8, hills: 0, depth: 4.4, ragged: 0.42, top: "basalt", under: "basalt", core: "deep", ores: 0, flat: [{ x: 1, y: 1, r: 8 }, { x: -5, y: 11, r: 3.5 }, { x: 11, y: -5, r: 3.5 }, { x: 5, y: 5, r: 3.6 }] });
    const c = clay(w, "forge"), D = Math.SQRT1_2, front = (x, y) => (x + y) * D, right = (x, y) => (x - y) * D;
    // the front corner of the island, where the lava leaves it
    let end = 0; while (g(end + 1, end + 1) !== null) end++; for (const [a, b] of [[end + 1, end], [end, end + 1], [end + 1, end - 1], [end - 1, end + 1]]) for (let z = -12; z < 2; z++) w.set(a, b, z, null);
    // Lava leaves the hearth, parts round the anvil's stand, joins again and runs to the edge. `deep` > 0 inside it.
    const HUB = 5.1, deepAt = (x, y) => { const f = front(x, y), s = right(x, y), q = hypot(f - HUB, s), wob = (smoothNoise3(x / 0.9, y / 0.9, 1, 13) - 0.5) * 0.3; return max(f < 3.3 || f > HUB + 1.7 ? (f < 3.3 ? 1.15 : 0.82) - abs(s) : -9, 0.62 - abs(q - 2.2), x > HUB * D + 1.5 ? 0.56 - abs(y - HUB * D - 0.12 * sin(x * 1.7)) : -9) + wob; };
    let side = 0; while (g(side + 1, 3) !== null && g(side + 1, 4) !== null) side++; for (let y = 2; y < 6; y++) for (let z = -12; z < 3; z++) w.set(side + 1, y, z, null);
    for (let x = -1; x <= side; x++) for (let y = -1; y <= end; y++) if (g(x, y) !== null && [0, 0.5, 1].some((a) => [0, 0.5, 1].some((b) => deepAt(x + a, y + b) > -0.05))) w.set(x, y, 0, null);
    c.form([-1, -1, 0], [side + 0.99, end + 0.99, 0.99], (x, y, z) => {
      if (g(floor(x), floor(y)) === null) return 0; const deep = deepAt(x, y), f = front(x, y), s = right(x, y); if (deep > 0) return z < 0.7 + 0.05 * sin(f * 3 + s * 2) ? molten(s / 0.62 + 30, f / 0.8, x, y, z) : 0;
      if (deep > -0.13 && z > 0.86) return 0; if (deep > -0.2) return z > 0.6 ? { c: "#3d2a2c", glow: 0.4, glowColour: "#ff4a14", group: 1 } : SLAG[0];
      const e = max(abs(mod(x, 1) - 0.5), abs(mod(y, 1) - 0.5)); return e > 0.46 ? "#26242e" : e > 0.33 ? "#454252" : hash(cubeAt(x), cubeAt(y), 4) < 0.5 ? "#3a3746" : "#4a4757";
    });
    const spill = (x, y, z, o, s, wide, len) => { if (o < 0) return 0; const down = 0.7 - z, W = wide - 0.1 * down + 0.16 * smoothNoise3(s * 4, z * 0.5, wide, 15), thick = 0.36 - 0.03 * down + 0.08 * sin(z * 3 + s * 5) - (down < 0.3 ? (0.3 - down) * 0.6 : 0); return abs(s) < W && o < thick * sqrt(max(0, 1 - (s / W) ** 2)) + 0.05 && down < len * (0.42 + 0.58 * smoothNoise3(s * 3.4 + 20, wide, 1, 16)) ? molten(s / 0.42 + 12, z / 1.5, x, y, z) : 0; };
    c.form([side + 1, 2.6, -3.4], [side + 1.6, 4.6, 0.75], (x, y, z) => spill(x, y, z, x - side - 1, y - HUB * D - 0.12 * sin((side + 1) * 1.7), 0.6, 3.9));
    // a grating with rails to cross it by
    for (const q of [0.06, 0.94]) { c.rod(curve([[6.75 + q, 2.35, 1.95, 0.07], [6.75 + q, 3.6, 2.2, 0.07], [6.75 + q, 4.85, 1.95, 0.07]]), steel(COPPER[2], 0.34)); for (const y of [2.4, 3.6, 4.8]) c.rod([[6.75 + q, y, 1, 0.08], [6.75 + q, y, 2.1, 0.08]], steel(IRON[3])); }
    c.form([6.7, 2.3, 1], [7.8, 4.9, 1.4], (x, y, z) => { const top = 1.3 - 0.13 * (y - 3.6) ** 2 * 0.9, u = mod(x - 6.75, 0.25), v = mod(y, 0.25); return z < top && z > top - 0.16 && x > 6.75 && x < 7.75 && (u < 0.13 || v < 0.13) ? steel(IRON[3]) : 0; });
    const E = end + 1; c.form([E - 1, E - 1, -4.6], [E + 0.6, E + 0.6, 0.75], (x, y, z) => {
      return spill(x, y, z, max(x, y) - E, right(x, y), 0.86, 4.9);
    });

    // The great furnace stands in the corner between two wings and faces the viewer.
    const FX = -2.2, FY = -2.2, FR = 4, mouth = { half: 1.75, spring: 2.35 };
    c.form([FX - FR - 0.6, FY - FR - 0.6, 1], [FX + FR + 0.7, FY + FR + 0.7, 9.4], (x, y, z) => {
      const dx = x - FX, dy = y - FY, d = hypot(dx, dy), up = z - 1, out = (dx + dy) * D, s = (dx - dy) * D; if (d > FR + 0.55 || up > 8.42) return 0;
      const q = up < mouth.spring ? abs(s) : hypot(s, up - mouth.spring);
      if (out > 0) {
        if (q < mouth.half) {
          if (out > FR - 0.42 && up > 2.6) { const bar = abs(mod(s + 0.25, 0.5) - 0.25) < 0.075, tip = up > 2.9 - 0.25 * (abs(mod(s + 0.25, 0.5) - 0.25) < 0.04 ? 1 : 0); if (out < FR - 0.24 && ((bar && tip) || abs(up - 3.4) < 0.07)) return steel(IRON[2]); return AIR; } // the grille, drawn up
          if (out > FR - 2) { // the fire bed and its flames
            const flame = 0.45 + 1.7 * smoothNoise3(s * 1.7 + 5, 1, floor(out * 1.4), 18) * (1 - abs(s) / 2.1), lick = up - 0.1 * sin(s * 9 + up * 4); if (out < FR - 0.75 && lick < flame) return lit(lick < flame * 0.42 ? "#ffdc86" : lick < flame * 0.75 ? "#ff9c30" : "#ff6a1c", lick < flame * 0.42 ? 3.6 : lick < flame * 0.75 ? 2.5 : 1.8, "#4a231a");
            return up < 0.12 ? molten(s / 0.6 + 30, front(x, y) / 0.8, x, y, z) : AIR; }
          return lit(up < 1.4 ? "#ff7a22" : up < 2.6 ? "#e0481a" : "#9a2c10", round((1.5 - up * 0.3) * 5) / 5, "#3a1d18");
        }
        if (q < mouth.half + 0.62 && out > 1) { // the arch: wedge stones between two iron hoops
          const a = up < mouth.spring ? up / 0.62 : atan2(up - mouth.spring, s) * 3.4 + 7, hoop = q < mouth.half + 0.12 || q > mouth.half + 0.52; if (out > FR + (hoop ? 0.42 : 0.34)) return AIR; if (out < 2) return SLAG[1]; if (!hoop && mod(a, 1) < 0.09) return out > FR + 0.27 ? AIR : SLAG[0]; return hoop ? steel(COPPER[2], 0.34) : tone(["#575160", "#6b6576", "#80798b", "#968fa0"], x, y, z, { lift: (hash(floor(a), s > 0 ? 1 : 2) - 0.5) * 0.4 });
        }
      }
      // riveted plates with bands between
      const a = atan2(dy, dx), tier = up / 2.05, i = floor(tier), band = tier - i < 0.13 || up > 8.1, R = FR * (1.02 - 0.012 * up) + (band ? 0.13 : 0); if (d > R) return 0;
      const p = a * FR / 1.28 + (i % 2) * 0.5, seam = p - floor(p) < 0.05; if (band) return abs(mod(a * FR, 0.42) - 0.21) < 0.07 && abs(mod(tier, 1) * 2.05 - 0.13) < 0.07 ? steel(COPPER[3], 0.3) : steel(COPPER[mod(tier, 1) * 2.05 > 0.2 && up < 8.1 ? 2 : 1], 0.34);
      const rivet = abs(abs(mod(p, 1) - 0.525) - 0.36) < 0.035 && mod(tier * 2.05, 0.34) < 0.09; if (seam) return d > R - 0.05 ? 0 : IRON[0]; if (rivet) return steel(IRON[4], 0.35);
      return tone([IRON[1], IRON[2], IRON[2], IRON[3], "#51424a"], x, y, z / 2, { size: 0.55, seed: 3 + i, lift: (hash(floor(p), i, 7) - 0.5) * 0.25 });
    });
    hat(c, { x: FX, y: FY, z: 9.3, r: 4.35, h: 3.3, tiles: IRON, bow: 1.35, tile: 0.5, tip: null }); const STACKS = [[FX, FY, 10.4, 13.6, 1.05, 2], [-5.4, 5, 6, 11.2, 0.78, 4], [5, -5.6, 6, 10.4, 0.78, 6], [7.2, -5.4, 6, 9, 0.52, 8]]; for (const k of STACKS) stack(c, ...k);
    // the wings: brick below, corbels and a walkway above, fire behind their slits
    const wing = (put) => {
      for (let i = 2; i <= 10; i++) { for (let k = -7; k <= -4; k++) for (let z = 1; z <= 5; z++) put(k, i, z, brick);
        const pier = i % 3 === 2; if (pier) { for (let z = 1; z <= 3; z++) put(-3, i, z, brick); put(-3, i, 4, "pier"); } else put(-4, i, 3, SLIT);
        put(-3, i, 5, "corbel"); put(-3, i, 6, i % 2 ? brick : "stub"); put(-7, i, 6, i % 2 ? brick : "stub"); }
    };
    const place = (x, y, z, n, lean) => w.set(x, y, z, n === "corbel" ? stairs(BRICK[0], lean, { top: true }) : n === "pier" ? slope(BRICK[0], lean, 0, 16) : n === "stub" ? slab(BRICK[0]) : n);
    wing((k, i, z, n) => place(k, i, z, n, "w")); wing((k, i, z, n) => place(i, k, z, n, "n"));
    tower(c, -5.2, 11.6, 1, 2.15, 7.4, { slits: [[deg(8), 5.1], [deg(82), 5.1], [deg(45), 2.4]], seed: 3 }); hat(c, { x: -5.2, y: 11.6, z: 8.5, r: 1.85, h: 2.8, tiles: IRON, bow: 1.3, tile: 0.42, seed: 4, tip: COPPER[3] });
    tower(c, 11.6, -5.2, 1, 2.15, 5.4, { slits: [[deg(8), 3.2], [deg(82), 3.2]], seed: 5 });
    const FIRES = [[-2.5, 3.5, 7], [3.5, -2.5, 7], [-2.5, 9.5, 7], [12.6, -4.2, 6.4]]; for (const at of FIRES) brazier(c, ...at, 0.9, { row: IRON, flame: HOT, core: "#ffd98a", cold: "#4a2a1e" });
    // a crane on the right tower swings a pot of metal over the yard
    c.rod([[11.6, -5.2, 6.2, 0.26], [11.6, -5.2, 9.6, 0.22]], (x, y, z) => steel(mod(z, 0.8) < 0.14 ? IRON[4] : IRON[2])); c.rod([[12.4, -6, 9.3, 0.18], [7.4, -1, 9.3, 0.16]], (x, y, z) => steel(mod(x, 0.7) < 0.12 ? IRON[4] : IRON[2])); c.rod([[11.6, -5.2, 7.4, 0.12], [9.2, -2.8, 9.2, 0.12]], steel(IRON[3]));
    chain(c, [7.6, -1.2, 9.2], [7.62, -1.22, 6], 0); drum(c, { x: 7.6, y: -1.2, z: 4.5, h: 1.3, r: (t) => 0.62 + 0.2 * t, skin: (a, up, d, R) => (d > R ? 0 : up > 1.1 && d < R - 0.13 ? (up < 1.2 ? lit("#ffc65a", 3.6, "#5a2a1c") : 0) : up > 1.1 || abs(up - 0.45) < 0.08 ? steel(IRON[4]) : IRON[2]) });
    for (const q of [-0.6, 0.6]) c.rod([[7.6 + q * D, -1.2 - q * D, 5.6, 0.07], [7.6, -1.2, 6.2, 0.07]], steel(IRON[3]));
    // chains from the great chimney to the towers
    chain(c, [FX - 0.6, FY + 1, 12.4], [-5.2, 10.2, 9.4], 1.2, { link: 0.52, thick: 0.11 }); chain(c, [FX + 1, FY - 0.6, 12.4], [11.5, -5.2, 9.5], 1.5, { link: 0.52, thick: 0.11 });
    // wheels that drive the bellows
    wheel(c, 2.9, -2.95, 3.1, 1.05, 10, ["#4a3420", "#7d5a30", "#a87c40", "#d3a258"]); wheel(c, 4.6, -2.95, 4.2, 0.68, 8, IRON);
    // the anvil on its stand in the middle of the stream
    const A = HUB * D; c.form([A - 1.7, A - 1.7, 0], [A + 1.7, A + 1.7, 1.75], (x, y, z) => { const d = hypot(x - A, y - A), a = atan2(y - A, x - A), R = z < 1.45 ? 1.5 : 1.42; if (d > R || z > 1.72) return 0; if (z > 1.2 && z < 1.4) return steel(IRON[3]); return z > 1.45 ? tone(["#575160", "#6b6576", "#80798b"], x, y, z, { lift: mod(a, TAU / 9) < 0.09 ? -0.9 : 0 }) : mod(a, TAU / 9) < 0.07 ? SLAG[0] : tone(SLAG, x, y, z); });
    anvil(c, A, A, 1.72, 1.12);
    c.form([-2.9, 2.2, 1], [0.2, 5.2, 2.2], (x, y, z) => { const d = hypot(x + 1.4, (y - 3.7) * 1.05), n = smoothNoise3(x / 0.22, y / 0.22, z / 0.22, 33); return z - 1 < 1.05 * (1 - (d / 1.35) ** 1.3) + (n - 0.5) * 0.4 && d < 1.45 ? (n > 0.72 ? "#5b6478" : tone(["#17171d", "#22222b", "#31323e"], x, y, z, { size: 0.12 })) : 0; });
    c.rod([[-0.7, 4.3, 1.5, 0.07], [0.15, 5.1, 3, 0.06]], OAK[2]); c.form([-1.2, 3.8, 1.2], [-0.5, 4.5, 1.7], (x, y, z) => (abs((x + 0.85) - (y - 4.15)) < 0.34 && abs(z - 1.42 - ((x + 0.85) + (y - 4.15)) * 0.4) < 0.07 && abs((x + 0.85) + (y - 4.15)) < 0.5 ? steel(IRON[4]) : 0));
    c.bake();
    for (const [x, y, , z] of STACKS) { const at = [floor(x), floor(y)]; w.light(x, y, z + 0.5, { power: 5, colour: "#ff8430", radius: 0.3 }); for (let k = 0; k < (z > 12 ? 1 : 2); k++) w.set(...at, floor(z + 0.35) + 1 + k, SPARK[k + (z > 12 ? 0 : 1)]); }
    for (const [x, y, z] of FIRES) w.light(x, y, z + 1.85, { power: 6, colour: "#ff9a4a", radius: 0.25 });
    for (const [x, y, a, z] of [[-5.2, 11.6, 8, 6.1], [-5.2, 11.6, 82, 6.1], [-5.2, 11.6, 45, 3.4], [11.6, -5.2, 8, 4.2], [11.6, -5.2, 82, 4.2]]) w.light(x + cos(deg(a)) * 2.9, y + sin(deg(a)) * 2.9, z, { power: 2.6, colour: "#ff9440", radius: 0.2 }); // light spilling from the slits
    // the yard
    for (const [x, y, n] of [[1, 6, "crate"], [0, 6, "crate"], [-1, 7, "barrel"], [5, -1, INGOTS], [6, -1, INGOTS], [7, 0, "barrel"], [8, 0, "crate"], [8, -1, "crate"], [8, 1, "anvil"]]) if (g(x, y) !== null) w.set(x, y, 1, n); w.set(0, 6, 2, "crate"); w.set(1, 8, 1, minecart("#7d4a34")); for (let i = -1; i <= 3; i++) if (g(i, 8) !== null) w.add(i, 8, 1, "railX");
    for (const [x, y, h] of [[4, 9, 2], [5, 9, 1], [3, 10, 1], [2, 10, 2], [8, 6, 1], [6, 8, 1], [12, -2, 1], [13, -2, 2], [13, -1, 1], [-2, 11, 1]]) if (g(x, y) !== null) w.box(x, y, 1, x, y, h, "basalt");
    w.light(2.6, 2.6, 3.5, { power: 34, colour: "#ff7a30", radius: 0.8 });
    for (const [f, s] of [[HUB, 2.3], [HUB, -2.3], [8.4, 0], [10.4, 0]]) w.light((f + s) * D, (f - s) * D, 1.5, { power: 6, colour: "#ff7a30", radius: 0.4 }); w.light(E + 0.7, E + 0.7, -1, { power: 11, colour: "#ff7a30", radius: 0.4 }); w.light(E + 0.8, E + 0.8, -3, { power: 7, colour: "#ff6a24", radius: 0.4 }); w.light(8.7, HUB * D, 1.7, { power: 3, colour: "#ff7a30", radius: 0.3 }); w.light(side + 2, HUB * D, -0.8, { power: 10, colour: "#ff7a30", radius: 0.4 });
    w.light(-1.6, 5.5, 3.6, { power: 4, colour: "#ff9a4a" }); w.light(5.5, -1.6, 3.6, { power: 4, colour: "#ff9a4a" }); w.light(7.6, -1.2, 6.5, { power: 3, colour: "#ff9a4a" });
    for (const [x, y, z] of [[-3, 3, 4], [-3, 7, 4]]) { w.set(x, y, z, banner("clothRed", "w", "top", "#ffb04a")); w.set(x, y, z - 1, banner("clothRed", "w", "bottom", "#ffb04a")); }
  },
};
