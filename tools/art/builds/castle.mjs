import { stairs, slab, slope, layer, sheet, post, beam, fence, wall, pane, banner, defineShape, defineBlock, hash, smoothNoise } from "../world.mjs";
import { blockId, typeOf, catalogue, paint } from "../blocks.mjs";

// The picture behind the sign-in page: a citadel on a floating rock above a sea of moonlit cloud, and other islands
// stepping away into the night, each with something different built on it. "wide" is the picture for a computer, "phone" the
// 4 : 3 one; both show the same world. Light groups: 1 the keep and its great lantern, 2 the rest of the citadel,
// 3 the islands near by, 4 the far ones and the paper lanterns.
//
// The cloud is not built from blocks. It is worked out as a real volume behind everything (night, weather, through), and
// where it stands in front of the rock it is painted over the faces it covers (lap). That painting is right for one lens
// only, so each picture builds its own copy of the world.

/* ── Two views of one world ────────────────────────────────────────────── */

const WIDE = { az: 49, el: 1.6, fov: 32, target: [-19.5, 16.9, 19.8], distance: 176 };
const rad = Math.PI / 180;
/** The same camera sums the photographer makes: where the lens stands, and which way is right and up. */
function lensOf({ az, el, fov, target, distance }, aspect = 1.6) {
  const a = az * rad, e = el * rad, back = [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)], right = [Math.sin(a), -Math.cos(a), 0], up = [-Math.sin(e) * Math.cos(a), -Math.sin(e) * Math.sin(a), Math.cos(e)], tan = Math.tan((fov * rad) / 2), eye = target.map((v, i) => v + back[i] * distance);
  const place = (u, v, far) => [0, 1, 2].map((i) => eye[i] + (-back[i] + right[i] * (u * 2 - 1) * tan * aspect + up[i] * (1 - v * 2) * tan) * far);
  const seen = (x, y, z) => { const d = [x - eye[0], y - eye[1], z - eye[2]], f = -(d[0] * back[0] + d[1] * back[1] + d[2] * back[2]), dot = (q) => d[0] * q[0] + d[1] * q[1] + d[2] * q[2]; return [0.5 + dot(right) / (f * tan * aspect * 2), 0.5 - dot(up) / (f * tan * 2)]; };
  return { eye, right, up, forward: back.map((v) => -v), tan, aspect, place, seen };
}
const LENS = lensOf(WIDE), EYE = LENS.eye;
/** The world place seen `u` across and `v` down the picture (0 to 1), `far` blocks from the lens. */
let FROM = LENS;
const spot = (u, v, far) => FROM.place(u, v, far).map(Math.round);

const MOONLIGHT = [-0.62, 0.5, 0.6], AIR = { thin: 0.0031, start: 165, colour: [0.026, 0.045, 0.095] };

/* ── The cloud sea ─────────────────────────────────────────────────────── */

const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), mix = (a, b, t) => a + (b - a) * t, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** Round heads of cloud: the tallest of the domes that stand near this point, 0 to about 1. */
function domes(x, y, size, seed) {
  const i = Math.floor(x / size), j = Math.floor(y / size); let best = 0;
  for (let b = j - 1; b <= j + 1; b++) for (let a = i - 1; a <= i + 1; a++) {
    const r = size * (0.55 + hash(a, b, 3, seed) * 0.5), dx = x - (a + 0.15 + hash(a, b, 1, seed) * 0.7) * size, dy = y - (b + 0.15 + hash(a, b, 2, seed) * 0.7) * size, d = 1 - (dx * dx + dy * dy) / (r * r);
    if (d > 0) { const h = d * (1.7 - 0.7 * d) * (0.5 + hash(a, b, 4, seed) * 0.5); if (h > best) best = h; }
  }
  return best;
}
const SEA = -27;
/** Where the sea heaps up round the citadel's foot: x, y, how wide, how high. */
const HEAPS = [[8, 44, 24, 8], [-30, 34, 30, 10], [30, 33, 15, 8], [47, 15, 17, 9], [58, -14, 20, 7], [54, -42, 28, 10], [-48, 0, 34, 9], [2, -10, 52, 6]];
/** Mountains of cloud on the horizon: across the wide picture, how far, how wide, how high. */
const PEAKS_FROM = 440, PEAKS = [[-0.02, 560, 84, 50], [0.1, 610, 60, 34], [0.24, 640, 70, 26], [0.37, 620, 64, 38], [0.48, 600, 46, 24], [0.9, 600, 56, 30], [1.0, 560, 80, 58]].map(([u, far, r, up]) => { const [x, y] = LENS.place(u, 0.5, far); return [x, y, r, up]; });
let peaks = PEAKS;
/** The smooth height of the sea at a point. Billows stand on top of it. */
function cloudTop(x, y) {
  const swell = smoothNoise(x / 95 + 3, y / 95 + 8, 71) * 0.62 + smoothNoise(x / 41, y / 41 + 5, 72) * 0.38, away = Math.hypot(x - EYE[0], y - EYE[1]);
  let bank = smooth(0.4, 0.74, swell), lift = 0; for (const [a, b, r, up] of HEAPS) { const d = ((x - a) ** 2 + (y - b) ** 2) / (r * r); if (d < 1) lift = Math.max(lift, up * (1 - d) ** 2); } bank = Math.max(bank, Math.min(1, lift / 9));
  const wx = (smoothNoise(x / 9, y / 9, 81) - 0.5) * 7, wy = (smoothNoise(x / 9 + 40, y / 9, 82) - 0.5) * 7, big = domes(x + 40 + wx, y + wy, 36, 73), mid = domes(x + wx * 0.7, y + 9 + wy * 0.7, 14, 74), small = domes(x + 5, y, 6, 75);
  let h = SEA - 6 + bank * 5 + lift * 0.55 + big * (3.2 + bank * 4.6) + mid * (2.2 + bank * 6.4) + small * (1 + bank * 2.8);
  if (away > PEAKS_FROM) for (const [a, b, r, up] of peaks) { const d = Math.hypot(x - a, y - b) / r; if (d < 1.25) { const k = smooth(1.25, 0.32, d); h += up * k * (0.2 + domes(x + wx, y + wy, 44, 78) * 0.62 + domes(x + 9, y + wx, 21, 79) * 0.36 + domes(x + wy, y + 5, 10, 80) * 0.17); } }
  return h;
}
/** The near sea as one number for every block, worked out when first asked for and blended between: the picture and the rocks share it. */
const SEAMAP = new Float32Array(1024 * 1024).fill(NaN);
const seaNode = (i, j) => { if (i < -511 || j < -511 || i > 511 || j > 511) return SEA; const k = (j + 512) * 1024 + i + 512; let v = SEAMAP[k]; if (v !== v) v = SEAMAP[k] = cloudTop(i, j); return v; };
/** The sea's height averaged over a few blocks, to tell heads from hollows. */
const SOFTMAP = new Float32Array(512 * 512).fill(NaN);
const softNode = (i, j) => { if (i < 0 || j < 0 || i > 511 || j > 511) return SEA; const k = j * 512 + i; let v = SOFTMAP[k]; if (v !== v) { const x = i * 2 - 512, y = j * 2 - 512; v = 0; for (let n = 0; n < 12; n++) { const r = n < 6 ? 4.5 : 9; v += seaAt(x + Math.cos(n * 1.047) * r, y + Math.sin(n * 1.047) * r) / 12; } SOFTMAP[k] = v; } return v; };
const seaSoft = (x, y) => { const a = (x + 512) / 2, b = (y + 512) / 2, i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, p = softNode(i, j), q = softNode(i + 1, j), r = softNode(i, j + 1), s = softNode(i + 1, j + 1); return p + (q - p) * u + (r - p) * v + (p - q - r + s) * u * v; };
const seaAt = (x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = seaNode(i, j), b = seaNode(i + 1, j), c = seaNode(i, j + 1), d = seaNode(i + 1, j + 1); return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; };

/** Billows in three sizes, worked out once for a cube 24 blocks wide that repeats. 0 in the creases, 1 on the heads. */
const N = 64, BILLOW = (() => {
  const out = new Float32Array(N * N * N);
  for (const [cells, part, seed] of [[4, 0.56, 1], [8, 0.29, 2], [16, 0.15, 3]]) {
    const size = N / cells, pts = new Float32Array(cells ** 3 * 3); for (let i = 0; i < cells ** 3; i++) for (let c = 0; c < 3; c++) pts[i * 3 + c] = hash(i, c, seed, 90);
    for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const px = x / size, py = y / size, pz = z / size, i = Math.floor(px), j = Math.floor(py), k = Math.floor(pz); let best = 9;
      for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const q = (((i + a + cells) % cells) + cells * (((j + b + cells) % cells) + cells * ((k + c + cells) % cells))) * 3, dx = i + a + pts[q] - px, dy = j + b + pts[q + 1] - py, dz = k + c + pts[q + 2] - pz, d = dx * dx + dy * dy + dz * dz; if (d < best) best = d; }
      out[x + N * (y + N * z)] += Math.max(0, 1 - best * 1.15) * part;
    }
  }
  return out;
})();
const billow = (x, y, z) => { const S = N / 24, a = x * S, b = y * S, c = z * S, i = Math.floor(a), j = Math.floor(b), k = Math.floor(c), u = a - i, v = b - j, w = c - k, X0 = i & 63, X1 = (i + 1) & 63, Y0 = (j & 63) * N, Y1 = ((j + 1) & 63) * N, Z0 = (k & 63) * N * N, Z1 = ((k + 1) & 63) * N * N; const p = BILLOW[X0 + Y0 + Z0] * (1 - u) + BILLOW[X1 + Y0 + Z0] * u, q = BILLOW[X0 + Y1 + Z0] * (1 - u) + BILLOW[X1 + Y1 + Z0] * u, r = BILLOW[X0 + Y0 + Z1] * (1 - u) + BILLOW[X1 + Y0 + Z1] * u, s = BILLOW[X0 + Y1 + Z1] * (1 - u) + BILLOW[X1 + Y1 + Z1] * u; return (p * (1 - v) + q * v) * (1 - w) + (r * (1 - v) + s * v) * w; };
/** Loose puffs beside the sea itself: the mist where the water lands, and a few banks drifting past the rock. x, y, z, size across, size up, how thick. */
const DRIFTS = [[5.5, 28, -21, 8, 6, 0.85], [30, 22, -19, 11, 4, 0.7], [-22, 40, -20, 12, 4.5, 0.75], [42, -14, -16, 13, 4, 0.7]];
const RISE = 8; // how far billows can stand above the smooth sea
/** How thick the cloud is at a point, 0 to 1; `top` is the smooth sea's height there. raw() goes below 0 outside it: the lower, the farther away. */
const thickness = (x, y, z, top, fine) => { const d = raw(x, y, z, top, fine); return d <= 0 ? 0 : d >= 1 ? 1 : d; };
function raw(x, y, z, top, fine = 1) {
  const b = billow(x + z * 0.35, y, z * 1.25) + billow(x * 0.37 + 5, y * 0.37, z * 0.5) * 0.55 + (fine > 0 ? (billow(x * 2.6 + 3, y * 2.6, z * 2.6) - 0.42) * 0.3 * fine : 0); let d = (top - z) / 2 + (b - 0.74) * 4.6;
  if (x > -60 && y > -60) for (const [a, c, e, r, up, k] of DRIFTS) { const q = ((x - a) ** 2 + (y - c) ** 2) / (r * r) + ((z - e) / up) ** 2; if (q < 3.2) d = Math.max(d, (1 - q) * 1.6 * k + (b - 0.8) * 4.4); }
  return d;
}
const DENSE = 0.95, CEILING = -3;
/** Follows a line of sight through the near cloud as far as `end`. Returns what is left of the light; calls `each` with every bit of cloud on the way. */
function through(ex, ey, ez, dx, dy, dz, end, each) {
  const down = dz < -1e-4 ? (CEILING - ez) / dz : 1e9; let t = Math.max(0, Math.min(down, PEAKS_FROM)), left = 1, inside = false;
  while (t < end) {
    const z = ez + dz * t; if (t >= PEAKS_FROM && t < down && (dz >= 0 ? z > 70 : false)) return left;
    const x = ex + dx * t, y = ey + dy * t, top = seaAt(x, y), step = 0.26 + Math.max(0, t - 100) * 0.0021; let near = z - top - RISE;
    if (near > 0) { if (t < 240) for (const [a, c, e, r, up] of DRIFTS) { const q = Math.sqrt((x - a) ** 2 + (y - c) ** 2 + ((z - e) * (r / up)) ** 2) - r * 1.8; if (q < near * 1.4) near = Math.min(near, q * (up / r)); } if (near > 0.3) { t += Math.max(step, near * (t < PEAKS_FROM ? 0.8 : 0.5)); inside = false; continue; } }
    if (!inside) { inside = true; t += step * hash(dx * 999983, dy * 999983, dz * 999983, 104); continue; } // a different first step for every line of sight, so the steps never show as rings
    const fine = 1 - smooth(240, 480, t), d = Math.min(1, raw(x, y, z, top, fine)); if (d <= 0) { t += Math.max(step, -d * 0.28); continue; } if (d > 0.004) { const keep = Math.exp(-d * DENSE * Math.min(step, end - t)); if (each) each(x, y, z, t, fine, left * (1 - keep), top); left *= keep; if (left < 0.012) return 0; }
    t += step;
  }
  return left;
}

/** How cloud close by dims the moon: how far toward the moon to look, and how much it counts. */
const NEAR_SHADE = [[0.45, 0.9], [1.2, 1.1], [2.5, 1.1], [4.3, 1]];
/** The light a line of sight picks up from the open sky and from the near cloud, for one lens and one moon. */
function weather({ eye, right, up, forward, tan, aspect }, { moonAt, haloSize = 1 }) {
  const ll = Math.hypot(...MOONLIGHT), lx = MOONLIGHT[0] / ll, ly = MOONLIGHT[1] / ll, lz = MOONLIGHT[2] / ll, m = [0, 1, 2].map((k) => forward[k] + right[k] * moonAt[0] * tan * aspect + up[k] * moonAt[1] * tan), mh = Math.hypot(m[0], m[1]), mx = m[0] / mh, my = m[1] / mh, C = new Float64Array(3);
  /** The clear sky without stars, for a direction at (u, v) in the picture and height h above the horizon. Fills C, returns how near the moon it is. */
  const air = (dx, dy, u, v, h) => {
    const facing = clamp((dx * mx + dy * my) / Math.hypot(dx, dy)), glow = Math.pow(facing, 30) * 0.6 + Math.pow(facing, 5) * 0.1, t = 1 - Math.exp(-h * 10), d = Math.hypot(u - moonAt[0] * aspect, v - moonAt[1]);
    const halo = (Math.exp(-d * 7.5) * 0.17 + Math.exp(-d * 2.4) * 0.034) * haloSize;
    C[0] = mix(0.0215 + glow * 0.036, 0.0052, t) + halo * 0.6; C[1] = mix(0.0375 + glow * 0.055, 0.0098, t) + halo * 0.82; C[2] = mix(0.082 + glow * 0.085, 0.0315, t) + halo * 1.2; return glow;
  };
  /** The near cloud between the lens and `end`: puts its light in out[0..2] and what is left of the light behind it in out[3]. Call air() for the same direction first. */
  const front = (dx, dy, dz, end, glow, out) => {
    const hr = C[0], hg = C[1], hb = C[2]; let ar = 0, ag = 0, ab = 0;
    out[3] = through(eye[0], eye[1], eye[2], dx, dy, dz, end, (x, y, z, t, fine, part, top) => {
      let block = 0; for (const [s, k] of NEAR_SHADE) block += thickness(x + lx * s, y + ly * s, z + lz * s, seaAt(x + lx * s, y + ly * s), fine) * k; for (let s = 5.6; s < 62; s *= 1.34) { const over = seaAt(x + lx * s, y + ly * s) - (z + lz * s); if (over > 0) block += (over * over) / (over + 1.5) * 0.16; }
      const q = outline(x + (lx * (2 - z)) / lz, y + (ly * (2 - z)) / lz), roof = smooth(-0.06, 0.14, q), sun = (Math.exp(-block * 1.15) * 0.8 + Math.exp(-block * 0.3) * 0.2) * (1 - 0.66 * roof), folds = Math.exp(-thickness(x, y, z + 1.1, top, fine) * 0.9 - thickness(x - 0.6, y + 0.8, z + 2.8, top, fine) * 0.9), open = clamp(0.3 + (z - seaSoft(x, y) + 1.2) * 0.12) * (0.12 + 2 * folds) * (1 - 0.45 * smooth(-0.05, 0.2, outline(x, y)));
      const k = part * Math.exp(-Math.max(0, t - 110) * 0.0029), h = part - k, pool = 0.34 + 0.66 * Math.max(smooth(0.3, 0.66, smoothNoise(x / 74 + 2, y / 74 + 6, 83)), smooth(48, 14, Math.hypot(x - 44, y - 18))), S = sun * pool;
      ar += k * (0.0085 * open + S * (0.066 + glow * 0.2)) + h * hr; ag += k * (0.0165 * open + S * (0.105 + glow * 0.255)) + h * hg; ab += k * (0.047 * open + S * (0.205 + glow * 0.33)) + h * hb;
    });
    out[0] = ar; out[1] = ag; out[2] = ab;
  };
  return { air, front, C, lx, ly, lz };
}
/** The foot of the picture stays dark: v runs from 1 at the top to -1 at the bottom. */
const quiet = (v) => 1 - 0.8 * smooth(-0.42, -0.94, v);

/**
 * Lets the sea stand in front of things. The cloud belongs to the sky, which can only lie behind, so for this one lens every
 * block low enough to be touched by it gets the cloud painted over its faces: its own colour dimmed by what the cloud
 * takes away, plus the light the cloud itself sends. Blocks that are quite covered are taken away.
 */
function lap(w, lens, sky, id) {
  const { eye, right, up, forward, tan } = lens, { air, front } = weather(lens, sky), LOW = [-62, -86, -48], HIGH = [62, 68, -1], SOLID = (n) => { if (!n || n.includes(":")) return false; const t = typeOf(blockId(n)); return !t.shape && !t.water; };
  const seen = new Map(), corner = (x, y, z) => { const k = x + 300 + (y + 300) * 700 + (z + 100) * 490000; let v = seen.get(k); if (v === undefined) { const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2], l = Math.hypot(dx, dy, dz); v = through(eye[0], eye[1], eye[2], dx / l, dy / l, dz / l, l); seen.set(k, v); } return v; };
  const all = (visit) => { for (let z = LOW[2]; z <= HIGH[2]; z++) for (let y = LOW[1]; y <= HIGH[1]; y++) for (let x = LOW[0]; x <= HIGH[0]; x++) { const n = w.get(x, y, z); if (n) visit(x, y, z, n); } };
  const least = new Map(), key = (x, y, z) => x + 300 + (y + 300) * 700 + (z + 100) * 490000, gone = [];
  all((x, y, z) => { let hi = 0, lo = 1; for (let c = 0; c < 8; c++) { const v = corner(x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2)); if (v > hi) hi = v; if (v < lo) lo = v; } if (hi < 0.012) gone.push([x, y, z]); else if (lo < 0.997) least.set(key(x, y, z), lo); });
  for (const [x, y, z] of gone) w.set(x, y, z, null);

  // the cloud in front of a point, worked out on a grid of quarter blocks and blended between
  const grid = new Map(), node = (a, b, c) => { const k = a + 2000 + (b + 2000) * 4096 + (c + 1000) * 16777216; let v = grid.get(k); if (!v) { const dx = a / 4 - eye[0], dy = b / 4 - eye[1], dz = c / 4 - eye[2], l = Math.hypot(dx, dy, dz), f = dx * forward[0] + dy * forward[1] + dz * forward[2], u = (dx * right[0] + dy * right[1] + dz * right[2]) / f / tan, h = (dx * up[0] + dy * up[1] + dz * up[2]) / f / tan; v = new Float64Array(5); front(dx / l, dy / l, dz / l, l, air(dx, dy, u, h, 0), v); const q = quiet(h); v[0] *= q; v[1] *= q; v[2] *= q; v[4] = Math.exp(-AIR.thin * Math.max(0, l - AIR.start)); grid.set(k, v); } return v; };
  const V = new Float64Array(5), veil = (x, y, z) => { const a = x * 4, b = y * 4, c = z * 4, i = Math.floor(a), j = Math.floor(b), k = Math.floor(c), u = a - i, v = b - j, t = c - k; V.fill(0); for (let n = 0; n < 8; n++) { const p = (n & 1 ? u : 1 - u) * (n & 2 ? v : 1 - v) * (n & 4 ? t : 1 - t); if (p > 1e-6) { const q = node(i + (n & 1), j + ((n >> 1) & 1), k + (n >> 2)); for (let c = 0; c < 5; c++) V[c] += q[c] * p; } } };
  const { colour, glow, look, group } = catalogue(), mixed = new Map(), hex = (r, g, b) => "#" + [r, g, b].map((v) => Math.round(255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055)).toString(16).padStart(2, "0")).join("");
  /** Paint p with the cloud over it. Shades are kept to steps small enough not to show, and roughened so the steps never line up. */
  const under = (p, x, y, z, a, b, c) => {
    veil(x, y, z); const left = V[3], thru = V[4], fog = (1 - left) * (1 - thru), g = [0, 1, 2].map((i) => Math.max(0, (V[i] - fog * AIR.colour[i]) / thru + glow[p * 3 + i] * left)), m = Math.max(g[0], g[1], g[2], 1e-5), n1 = hash(a, b, c, 101), n2 = hash(a, b, c, 102), n3 = hash(a, b, c, 103);
    const L = Math.floor(left * 26 + n1), E = Math.floor((Math.log2(m) + 18) * 6 + n2), R = Math.floor((g[0] / m) * 10 + n3), G = Math.floor((g[1] / m) * 10 + n3), k = p + 65536 * (L + 64 * (E + 256 * (R + 32 * G))); let made = mixed.get(k);
    if (made === undefined) { const s = L / 26; made = paint({ c: hex(colour[p * 3] * s, colour[p * 3 + 1] * s, colour[p * 3 + 2] * s), glow: 2 ** (E / 6 - 18), glowColour: hex(Math.min(1, R / 10), Math.min(1, G / 10), g[2] === m ? 1 : g[2] / m), group: 0, gloss: Math.round(look[p * 3] * s * 10) / 10, rough: look[p * 3 + 2] }); mixed.set(k, made); }
    return made;
  };
  all((x, y, z, n) => {
    if (!least.has(key(x, y, z))) return; if (n.includes(":") && /^(wall|fence|pane)/.test(n)) return;
    const t = typeOf(blockId(n, x, y, z)), name = `hcLap${x},${y},${z}~${id}`;
    if (t.light || (t.shape ?? t.faces[2].ids).some((p) => p !== 65535 && group[p] > 0)) return;
    if (t.shape) { w.set(x, y, z, defineShape(name, () => 0)); const cells = typeOf(blockId(name)).shape; for (let i = 0; i < 4096; i++) { const p = t.shape[i]; if (!p) continue; const a = i & 15, b = (i >> 4) & 15, c = i >> 8, own = p === 65535 ? t.faces[2].ids[(15 - c) * 16 + a] : p; cells[i] = under(own, x + (a + 0.5) / 16, y + (b + 0.5) / 16, z + (c + 0.5) / 16, x * 16 + a, y * 16 + b, z * 16 + c); } return; }
    const open = [!SOLID(w.get(x + 1, y, z)), !SOLID(w.get(x, y + 1, z)), !SOLID(w.get(x, y, z + 1))]; if (!open.some(Boolean)) return;
    const faces = [...t.faces], over = (face, at) => { const old = t.faces[face], ids = new Uint16Array(256); for (let v = 0; v < 16; v++) for (let u = 0; u < 16; u++) { const [a, b, c, i, j, k] = at((u + 0.5) / 16, (v + 0.5) / 16, u, v); ids[v * 16 + u] = under(old.ids[v * 16 + u], a, b, c, i, j, k); } faces[face] = { ids, tilt: old.tilt }; };
    if (open[0]) over(0, (u, v, i, j) => [x + 1, y + u, z + 1 - v, x * 16 + 16, y * 16 + i, z * 16 - j]); if (open[1]) over(2, (u, v, i, j) => [x + u, y + 1, z + 1 - v, x * 16 + i, y * 16 + 16, z * 16 - j]); if (open[2]) over(4, (u, v, i, j) => [x + u, y + v, z + 1, x * 16 + i, y * 16 + j, z * 16 + 16]);
    w.set(x, y, z, defineBlock(name, { all: () => "#000000" })); typeOf(blockId(name)).faces = faces;
  });
}

/* ── The night behind everything ───────────────────────────────────────── */

const MOON = ["333223333333", "332112332233", "321111232123", "321112233223", "332122333333", "333223332333", "233333321233", "332333211123", "321233211223", "332333322333", "333323333323", "333333333333"];
function night({ moonAt, moonSize, haloSize = 1, bright = 1, foot = 1, calm = () => 1 }) {
  return ({ camera, origin }) => {
    const { right, up, forward, tan, aspect } = camera, eye = camera.eye.map((v, i) => v + origin[i]);
    // two height maps over the wedge the lens can see: a fine one near by, a coarse one far away
    const sheetOf = (cell, reach) => {
      const half = reach * 0.62, x0 = eye[0] + forward[0] * reach * 0.5 - half, y0 = eye[1] + forward[1] * reach * 0.5 - half, n = Math.ceil((half * 2) / cell), map = new Float32Array(n * n).fill(NaN);
      const node = (i, j) => { if (i < 0 || j < 0 || i >= n || j >= n) return SEA; const k = j * n + i; let v = map[k]; if (v !== v) { const x = x0 + i * cell, y = y0 + j * cell; v = map[k] = cloudTop(x, y); } return v; };
      return (x, y) => { const a = (x - x0) / cell, b = (y - y0) / cell, i = Math.floor(a), j = Math.floor(b), u = a - i, v = b - j, p = node(i, j), q = node(i + 1, j), r = node(i, j + 1), s = node(i + 1, j + 1); return p + (q - p) * u + (r - p) * v + (p - q - r + s) * u * v; };
    };
    const NEAR = 650, FAR = 1100, coarse = sheetOf(3, FAR);
    const { air, front, C, lx, ly, lz } = weather({ eye, right, up, forward, tan, aspect }, { moonAt, haloSize });
    const clouds = (dx, dy, dz, u, v, out) => {
      const glow = air(dx, dy, u, v, Math.max(0, dz)), ez = eye[2], lid = 62, hr = C[0], hg = C[1], hb = C[2]; front(dx, dy, dz, NEAR, glow, out); const [ar, ag, ab, left] = out;
      if (left < 0.02) { out[0] = ar; out[1] = ag; out[2] = ab; out[3] = 1; return; }
      const finishWith = (r, g, b, a) => { out[0] = ar + r * left; out[1] = ag + g * left; out[2] = ab + b * left; out[3] = 1 - left * (1 - a); };
      let t = NEAR, hit = false, was = t;
      for (let i = 0; i < 130 && t < FAR; i++) { const z = ez + dz * t; if (dz > 0 && z > lid) break; const gap = z - coarse(eye[0] + dx * t, eye[1] + dy * t); if (gap < 0) { hit = true; break; } was = t; t += Math.max(0.35 + t * 0.0028, gap * 0.75); }
      if (!hit) { finishWith(hr, hg, hb, dz < 0 ? 1 : 0); return; }
      const top = coarse; for (let i = 0; i < 7; i++) { const q = (was + t) / 2; if (ez + dz * q < top(eye[0] + dx * q, eye[1] + dy * q)) t = q; else was = q; }
      const x = eye[0] + dx * t, y = eye[1] + dy * t, h = top(x, y), e = 0.9 + t * 0.0035;
      const px = top(x + e, y), nx = top(x - e, y), py = top(x, y + e), ny = top(x, y - e), gx = (px - nx) / (2 * e), gy = (py - ny) / (2 * e), k = 1 / Math.sqrt(1 + gx * gx + gy * gy);
      const E = 5 + t * 0.012, around = (top(x + E, y) + top(x - E, y) + top(x, y + E) + top(x, y - E) + top(x + E * 0.7, y + E * 0.7) + top(x - E * 0.7, y - E * 0.7) + top(x - E * 0.7, y + E * 0.7) + top(x + E * 0.7, y - E * 0.7)) / 8;
      const open = clamp(0.5 + ((h - around) * 0.95) / E), lit = clamp((-gx * lx - gy * ly + lz) * k * 0.92 + 0.08); let shade = 1;
      for (let i = 1, s = 1.2; i <= 15; i++, s *= 1.33) { const over = top(x + lx * s, y + ly * s) - (h + lz * s); if (over > 0) shade = Math.min(shade, 1 - clamp(over / (0.3 + s * 0.12))); }
      const sun = lit * lit * (0.12 + 0.88 * shade) * (0.4 + 0.6 * open), sky = (0.4 + 0.6 * k) * (0.18 + 0.82 * open);
      const thru = Math.exp(-Math.max(0, t - 110) * 0.0029 * mix(1, 0.3, smooth(-16, 26, h))) * (1 - smooth(FAR * 0.9, FAR, t));
      finishWith(mix(hr, 0.0115 * sky + sun * (0.066 + glow * 0.2), thru), mix(hg, 0.0205 * sky + sun * (0.098 + glow * 0.255), thru), mix(hb, 0.052 * sky + sun * (0.178 + glow * 0.33), thru), 1);
    };
    // the sea is worked out once per small square of the picture and blended between them
    const gw = 1920, gh = 1200, W = gw + 2, sheet = new Float32Array(W * (gh + 2) * 4).fill(NaN), tmp = [0, 0, 0, 0], highest = 0.075;
    const at = (i, j) => { const k = (j * W + i) * 4; if (sheet[k] !== sheet[k]) { const u = ((i / gw) * 2 - 1) * aspect, v = 1 - (j / gh) * 2, dx = forward[0] + right[0] * u * tan + up[0] * v * tan, dy = forward[1] + right[1] * u * tan + up[1] * v * tan, dz = forward[2] + right[2] * u * tan + up[2] * v * tan, l = 1 / Math.hypot(dx, dy, dz); clouds(dx * l, dy * l, dz * l, u, v, tmp); for (let c = 0; c < 4; c++) sheet[k + c] = tmp[c]; } return k; };
    const wisp = (x, y) => { let s = 0, a = 0.5; for (let i = 0; i < 5; i++) { s += smoothNoise(x, y, 91 + i) * a; a *= 0.55; x = x * 2.03 + 3; y = y * 2.03 + 1; } return s; };
    const out = [0, 0, 0];
    return (dx, dy, dz) => {
      const f = dx * forward[0] + dy * forward[1] + dz * forward[2], u = (dx * right[0] + dy * right[1] + dz * right[2]) / f / tan, v = (dx * up[0] + dy * up[1] + dz * up[2]) / f / tan;
      const sx = u - moonAt[0] * aspect, sy = v - moonAt[1], h = Math.max(0, dz); let r = 0, g = 0, b = 0, solid = 0;
      if (dz < highest) {
        const a = clamp(((u / aspect + 1) / 2) * gw, 0, gw), e = clamp(((1 - v) / 2) * gh, 0, gh), i = Math.floor(a), j = Math.floor(e), p = a - i, q = e - j, k0 = at(i, j), k1 = at(i + 1, j), k2 = at(i, j + 1), k3 = at(i + 1, j + 1);
        const bl = (c) => { const m0 = sheet[k0 + c] + (sheet[k1 + c] - sheet[k0 + c]) * p, m1 = sheet[k2 + c] + (sheet[k3 + c] - sheet[k2 + c]) * p; return m0 + (m1 - m0) * q; };
        const low = 1 - (1 - quiet(v)) * foot; r = bl(0) * low; g = bl(1) * low; b = bl(2) * low; solid = bl(3);
      } else { air(dx, dy, u, v, h); r = C[0]; g = C[1]; b = C[2]; }
      if (solid < 0.999 && dz > -0.01) {
        const across = u * 0.62 + v * 0.78 + 0.18, river = Math.exp(-((across / 0.3) ** 2)) * (0.35 + smoothNoise(u * 3.1 + 8, v * 3.1, 95) * 0.9), dust = river * smooth(0.02, 0.2, h) * (0.4 + wisp(u * 2.4 + 20, v * 2.4) * 0.9); r += dust * 0.0034; g += dust * 0.0052; b += dust * 0.0105;
        const clear = clamp(h * 6 - 0.1) * (1 - solid), S = 78, a = Math.floor(u * S), e = Math.floor(v * S), k = hash(a, e, 1, 5);
        if (k < 0.016 + river * 0.016 && clear > 0) { const size = 0.07 + hash(a, e, 2, 5) ** 3 * 0.17, ox = Math.abs(u * S - a - 0.5), oy = Math.abs(v * S - e - 0.5); if (Math.max(ox, oy) < size) { const p = (0.09 + hash(a, e, 3, 5) ** 3 * 1.25) * clear * calm((u / aspect + 1) / 2, (1 - v) / 2), c = hash(a, e, 4, 5); r += p * (0.75 + c * 0.25); g += p * 0.88; b += p * (1.05 - c * 0.15); } }
        const near = Math.exp(-Math.hypot(sx, sy) * 3), band = Math.max(0, wisp(u * 0.9 + 4 + v * 0.5, v * 3.4 + 2) - 0.43) * 2.6 * smooth(0.0, 0.05, h) * (1 - solid); r += band * (0.007 + near * 0.06); g += band * (0.013 + near * 0.08); b += band * (0.031 + near * 0.115);
        const veil = smooth(0.42, 0.62, wisp(u * 1.5 + 11, v * 7 + 4)) * 0.42 * smooth(moonAt[1] + moonSize * 0.4, moonAt[1] - moonSize, v);
        if (Math.max(Math.abs(sx), Math.abs(sy)) < moonSize) { const i = Math.min(11, Math.floor(((sx + moonSize) / moonSize) * 6)), j = Math.min(11, Math.floor(((moonSize - sy) / moonSize) * 6)), tone = [0, 0.56, 0.78, 1][Number(MOON[j][i])] * (0.96 + hash(i, j, 1, 97) * 0.06); const on = (1 - solid) * (1 - veil); r = mix(r, 0.74 * tone, on); g = mix(g, 0.86 * tone, on); b = mix(b, 1.08 * tone, on); }
      }
      out[0] = r * bright; out[1] = g * bright; out[2] = b * bright; return out;
    };
  };
}

/* ── Stone, tools and small parts ──────────────────────────────────────── */

const M = "hewn", D = "darkHewn", ROOF = "tealTiles", TOWN = "hcTiles";
const tone = (hex, k) => "#" + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k)).toString(16).padStart(2, "0")).join("");
/** Old clay tiles for the town: wine, brick and brown side by side, so a street of roofs glows without shouting. */
const clayTile = (x, y) => {
  const row = y >> 2, ax = (x + (row % 2) * 2) & 15, col = ax >> 2, down = y & 3, across = ax & 3, k = 0.86 + hash(col, row, 1, 77) * 0.28, base = ["#7b4038", "#8a4a3d", "#683435", "#955846", "#71403c"][Math.floor(hash(col, row, 2, 77) * 5)];
  if (across === 3 && down < 3) return { p: { c: "#371b1a" }, h: -1.1 }; if (down === 3) return across === 3 || across === 0 ? { p: { c: "#2d1616" }, h: -1.8 } : { p: { c: tone(base, 0.74 * k) }, h: 0.7 };
  return { p: { c: tone(base, (down === 0 ? 0.92 : 1.1) * k), gloss: 0.1, rough: 0.4 }, h: 0.3 + down * 0.5 };
};
defineBlock("hcTiles", { all: clayTile }); defineBlock("hcTiles~", { all: clayTile, top: (x, y) => clayTile(y, x) });
/** Walls that have stood in the rain: moss low down and in patches. */
const STONE = (x, y, z) => { const n = smoothNoise((x + y) / 5 + 3, z / 4, 31), k = hash(x, y, z, 32); return (z < 2 && k < 0.45) || n > 0.78 ? "hewnMossy" : "hewn"; };
/** Terrace fronts: dressed stone with living rock showing through. */
const TERRACE = (x, y, z) => (smoothNoise((x + y) / 6 + 20, z / 5 + 4, 33) > 0.66 ? (hash(x, y, z, 34) < 0.4 ? "mossCobble" : "rock") : STONE(x, y, z));
const inward = (dx, dy) => (Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? "w" : "e") : dy > 0 ? "n" : "s");
const ROUND = (dx, dy) => Math.hypot(dx, dy), SQUARE = (dx, dy) => Math.max(Math.abs(dx), Math.abs(dy)), EIGHT = (dx, dy) => Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * 0.73);

/** Fills every cell whose distance from (cx, cy) is at most r. */
function plate(w, cx, cy, z, r, name, far = ROUND) { for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if (far(x - cx, y - cy) <= r) w.set(x, y, z, name); }
/** A pointed roof with a wide brim: R across at the eaves, H high, its steps cut to follow the outline. */
function cone(w, cx, cy, z, R, H, name, { far = ROUND, flare = 0.26, tip = true } = {}) {
  const at = (i) => { const t = 1 - i / H; return i >= H ? -1 : R * ((1 - flare) * t + flare * t ** 4); };
  for (let i = 0; i < H; i++) {
    const r = at(i), next = at(i + 1); if (r < 0.95) { w.set(cx, cy, z + i, post(name, Math.max(2, Math.min(7, Math.round(r * 7) + 1)))); continue; }
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
      const dx = x - cx, dy = y - cy, out = (a, b) => far(dx + a, dy + b) > r; if (out(0, 0)) continue;
      const e = out(1, 0), o = out(-1, 0), s = out(0, 1), n = out(0, -1), high = (s && !n ? "n" : n && !s ? "s" : "") + (e && !o ? "w" : o && !e ? "e" : "");
      w.set(x, y, z + i, far(dx, dy) > next && high ? stairs(name, high) : name);
    }
  }
  if (tip) { w.set(cx, cy, z + H, post("gold", 2)); w.set(cx, cy, z + H + 1, post("gold", 1)); }
}
/** A ring of brackets carrying an overhang, then a parapet with gaps. */
function crown(w, cx, cy, z, r, { far = ROUND, name = M } = {}) {
  for (let y = Math.floor(cy - r - 1.5); y <= cy + r + 1.5; y++) for (let x = Math.floor(cx - r - 1.5); x <= cx + r + 1.5; x++) {
    const dx = x - cx, dy = y - cy, d = far(dx, dy); if (d > r + 1) continue;
    if (d > r) { w.set(x, y, z, stairs(name, inward(dx, dy), { top: true })); w.set(x, y, z + 1, name); w.set(x, y, z + 2, (x + y) % 2 === 0 ? name : slab(name)); } else { w.set(x, y, z, name); w.set(x, y, z + 1, "hewnPlate"); }
  }
}
/** Ivy on the outer faces of whatever stone stands in the box, thickest near the foot. */
function ivy(w, x0, y0, z0, x1, y1, z1, much = 0.5) {
  for (let z = z0; z <= z1; z++) for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const here = w.get(x, y, z); if (!here || !/^(hewn|darkHewn|rock|mossCobble|cobble)/.test(here)) continue;
    if (smoothNoise((x + y) / 3.3, z / 5.5, 36) * (1.25 - (z - z0) / (z1 - z0 + 1) * 0.6) < 1 - much) continue;
    if (Math.abs(x - AX) < 5 && y > 15) continue; if (!w.has(x, y + 1, z)) w.set(x, y + 1, z, "vine:n"); if (!w.has(x + 1, y, z)) w.set(x + 1, y, z, "vine:w");
  }
}
/** A long banner on a wall: `side` s hangs in front of a left-hand wall, e in front of a right-hand one. */
const flag = (w, x, y, z, cloth, side = "s") => { const on = side === "s" ? "n" : "w"; w.set(x, y, z, banner(cloth, on, "top")); w.set(x, y, z - 1, banner(cloth, on, "bottom")); };
const lampPost = (w, x, y, z, tall = 2) => { for (let i = 0; i < tall; i++) w.set(x, y, z + i, "lanternPost"); w.lantern(x, y, z + tall); };

/** A round tower: flared foot, dark bands, a brim of battlements and a pointed roof. */
function roundTower(w, cx, cy, r, z0, z1, { roof = ROOF, high = 9, lit = [], name = STONE, bands = true } = {}) {
  for (let z = z0; z <= z1; z++) plate(w, cx, cy, z, z < z0 + 2 ? r + 0.55 : r, bands && (z === z1 - 1 || z === Math.round(z0 + (z1 - z0) * 0.5)) ? D : name);
  crown(w, cx, cy, z1, r); plate(w, cx, cy, z1 + 2, r - 0.4, D); plate(w, cx, cy, z1 + 3, r - 0.4, M); cone(w, cx, cy, z1 + 4, r + 1, high, roof);
  const n = Math.floor(r); for (const [side, z] of lit) if (side === "s") { w.box(cx, cy + n, z, cx, cy + n, z + 1, "windowDark"); w.light(cx + 0.5, cy + n + 2, z + 1, { power: 3 }); } else { w.box(cx + n, cy, z, cx + n, cy, z + 1, "windowDark"); w.light(cx + n + 2, cy + 0.5, z + 1, { power: 3 }); }
}

/* ── The main island ───────────────────────────────────────────────────── */

const TIERS = [{ z: 20, w: -21, e: 5, n: -30, s: -8 }, { z: 12, w: -23, e: 11, n: -35, s: 2 }, { z: 6, w: -25, e: 18, n: -39, s: 10 }, { z: 0, w: -27, e: 26, n: -43, s: 20 }];
const floorAt = (x, y) => { for (const t of TIERS) if (x >= t.w && x <= t.e && y >= t.n && y <= t.s) return t.z; return null; };
const AX = -14; // the line of the bridge, the gate, the stair and the hall's door
const FALL = [3, 8]; // the water runs between these two x

/** How far inside the island's smooth outline a point is: 0 at the edge, 1 in the middle. */
function outline(x, y) { const p = 3.2; return 1 - Math.pow(Math.pow(Math.abs(x + 0.5) / 33, p) + Math.pow(Math.abs(y + 12) / 37.5, p), 1 / p); }
function mainland(w) {
  const heights = new Map(), key = (x, y) => x + 200 + (y + 200) * 1000;
  const solid = (x, y) => outline(x, y) + (smoothNoise(x / 7 + 30, y / 7 + 30, 11) - 0.5) * 0.12 + (smoothNoise(x / 3 + 9, y / 3 + 50, 12) - 0.5) * 0.06;
  const fingers = [[5, 5, 8, 15], [-10, -4, 9, 13], [15, -14, 8, 12], [-19, 9, 6, 10], [3, -30, 9, 9], [18, 8, 6, 11], [-5, 14, 5, 9], [12, -2, 6, 8], [-17, -14, 7, 8]];
  for (let y = -58; y <= 34; y++) for (let x = -42; x <= 40; x++) {
    const s = solid(x, y); if (s <= 0) continue;
    const inner = floorAt(x, y), calm = inner !== null || (Math.abs(x - AX) < 5 && y > 18) || (x > 1 && x < 11 && y > 18);
    const up = calm ? 0 : clamp(Math.round((smoothNoise(x / 4.5, y / 4.5, 13) - 0.42) * 3.2 * Math.min(1, s * 14)), -1, 2);
    let down = 4 + 17 * Math.pow(clamp(s * 2.3), 0.9) * (0.66 + smoothNoise(x / 5, y / 5, 14) * 0.5) + smoothNoise(x / 2.2, y / 2.2, 15) * 3.4;
    for (const [fx, fy, r, len] of fingers) down += len * Math.max(0, 1 - Math.hypot(x - fx, y - fy) / r) ** 1.2;
    down = Math.round(down);
    for (let z = -down; z <= up; z++) {
      const deep = up - z, bed = (z + smoothNoise(x / 9, y / 9, 19) * 6 + 60) % 8, k = smoothNoise((x + y) / 5, z / 4, 16);
      w.set(x, y, z, deep === 0 ? "turf" : deep <= 2 + (hash(x, y, 1, 17) < 0.4 ? 1 : 0) ? "dirt" : bed < 1.4 ? "deep" : k > 0.74 ? "mossCobble" : hash(x, y, z, 20) < 0.012 ? "crystalOre" : "rock");
    }
    if (inner > 0) w.box(x, y, 1, x, y, inner, TERRACE);
    if (inner !== null) w.set(x, y, inner, inner === 20 ? "hewnPlate" : hash(x, y, 2, 18) < 0.3 ? "gravel" : "cobble");
    heights.set(key(x, y), (inner ?? up) + 1);
  }
  const g = (x, y) => heights.get(key(Math.round(x), Math.round(y))) ?? null; g.cells = () => [...heights].map(([k, z]) => ({ x: (k % 1000) - 200, y: Math.floor(k / 1000) - 200, z }));
  return g;
}

/* ── Walls, gate, bridge, stair ────────────────────────────────────────── */

function curtain(w) {
  const [f0, f1] = FALL, merlon = (i) => (((i % 3) + 3) % 3 === 0 ? slab(M) : M);
  for (let x = -27; x <= 26; x++) {
    if (Math.abs(x - AX) <= 2) continue; const gap = x >= f0 && x <= f1;
    w.box(x, 19, gap ? 3 : 1, x, 20, 4, STONE); w.set(x, 21, 4, stairs(M, "n", { top: true })); w.set(x, 21, 5, merlon(x)); if (((x % 3) + 3) % 3 === 1) w.set(x, 21, 6, slab(M));
    if (Math.abs(x - AX) > 5 && !gap && (x + 60) % 6 === 1) w.box(x, 21, 0, x, 21, 3, D);
  }
  for (const y of [19, 20]) { w.set(f0, y, 2, stairs(M, "w", { top: true })); w.set(f1, y, 2, stairs(M, "e", { top: true })); }
  for (let y = -43; y <= 20; y++) {
    w.box(25, y, 1, 26, y, 4, STONE); w.set(27, y, 4, stairs(M, "w", { top: true })); w.set(27, y, 5, merlon(y)); if (((y % 3) + 3) % 3 === 1) w.set(27, y, 6, slab(M));
    if ((y + 60) % 6 === 1) w.box(27, y, 0, 27, y, 3, D);
  }
  for (const x of [13, 19]) flag(w, x, 21, 3, "clothBlue"); for (const y of [9, 3, -21, -27]) flag(w, 27, y, 3, "clothBlue", "e");
  roundTower(w, -26, 19, 3.3, -2, 11, { high: 9, lit: [["s", 7]] }); roundTower(w, 26, -42, 3.3, -2, 13, { high: 10, lit: [["e", 9]] }); roundTower(w, 27, -13, 3.3, -2, 9, { high: 9, lit: [["e", 5]] });
  // the bastion in front: broad and low, with a watch fire and a mast
  for (let z = -3; z <= 6; z++) plate(w, 25, 18, z, z < -1 ? 5.6 : 5, z === 2 ? D : STONE); crown(w, 25, 18, 6, 5);
  w.set(25, 23, 3, "windowDark"); w.set(30, 18, 3, "windowDark"); w.light(25.5, 25, 3.6, { power: 4 }); w.light(32.2, 18.5, 3.6, { power: 4 });
  w.set(26, 19, 8, D); w.set(26, 19, 9, "campfire"); for (const [x, y, n] of [[23, 21, "barrel"], [22, 20, "crate"], [28, 16, "crate"], [28, 15, "barrel"]]) w.set(x, y, 8, n);
  w.box(23, 16, 8, 23, 16, 17, post("pinePlanks", 1)); w.set(23, 16, 18, post("gold", 2)); w.set(24, 16, 17, beam("pinePlanks", "x", 2, 1)); for (const [z, n] of [[16, "top"], [15, "bottom"]]) w.set(24, 16, z, banner("clothAmber", "n", n));
}

function gate(w) {
  for (const x of [AX - 5, AX + 5]) {
    w.box(x - 1, 17, 1, x + 1, 21, 14, STONE); w.box(x - 1, 21, 5, x + 1, 21, 5, D); w.box(x - 1, 21, 13, x + 1, 21, 13, D); w.box(x + 1, 17, 13, x + 1, 21, 13, D);
    for (const a of [x - 1, x + 1]) { w.box(a, 22, 0, a, 22, 3, D); w.set(a, 22, 4, stairs(D, "n")); }
    crown(w, x, 19, 14, 2.2, { far: SQUARE }); w.box(x - 1, 18, 16, x + 1, 20, 17, M); cone(w, x, 19, 18, 3, 9, ROOF, { far: SQUARE });
    w.box(x, 21, 7, x, 21, 8, "windowDark"); w.box(x, 21, 10, x, 21, 11, "windowDark"); w.light(x + 0.5, 23.6, 9, { power: 5 }); if (x > AX) { w.box(x + 1, 19, 10, x + 1, 19, 11, "windowDark"); w.light(x + 3.6, 19.5, 10.6, { power: 4 }); }
  }
  w.box(AX - 3, 18, 7, AX + 3, 20, 11, STONE); for (let x = AX - 3; x <= AX + 3; x++) { w.set(x, 21, 10, stairs(M, "n", { top: true })); w.set(x, 21, 11, M); if ((x - AX) % 2 === 0) w.set(x, 21, 12, M); w.set(x, 20, 7, D); }
  for (const y of [18, 19, 20]) { w.box(AX - 3, y, 1, AX - 3, y, 6, D); w.box(AX + 3, y, 1, AX + 3, y, 6, D); w.set(AX - 2, y, 6, stairs(D, "w", { top: true })); w.set(AX + 2, y, 6, stairs(D, "e", { top: true })); }
  for (let x = AX - 2; x <= AX + 2; x++) { w.set(x, 18, 6, fence("blackIron")); w.box(x, 17, 0, x, 21, 0, "cobble"); }
  for (const x of [AX - 2, AX + 2]) flag(w, x, 21, 9, "clothBlue"); w.set(AX, 20, 9, "stainedTeal"); w.light(AX + 0.5, 22.4, 9, { power: 3 });
  w.set(AX, 19, 6, "lanternHanging"); w.light(AX + 0.5, 21.6, 4, { power: 12 }); w.light(AX + 0.5, 17, 4, { power: 6 });
}

function greatBridge(w, y0, y1) {
  const n = y1 - y0, rise = (y) => Math.round(Math.sin(clamp((y - y0) / n) * Math.PI) * 2.4);
  for (let y = y0; y <= y1; y++) {
    const arch = Math.sin(((y - y0) / n) * Math.PI), z = rise(y), thick = 1 + Math.round((1 - arch) ** 1.5 * 9);
    for (let x = AX - 2; x <= AX + 2; x++) {
      const side = Math.abs(x - AX) === 2; w.box(x, y, z - thick, x, y, z, side ? STONE : "cobble");
      if (!side && rise(y + 1) > z) w.set(x, y, z + 1, stairs(M, "s")); if (!side && rise(y - 1) > z) w.set(x, y, z + 1, stairs(M, "n"));
      if (side) w.set(x, y, z + 1, wall(M));
    }
    for (const x of [AX - 3, AX + 3]) w.set(x, y, z, stairs(D, x < AX ? "e" : "w", { top: true }));
    if (y > y0 && (y - y0) % 5 === 2) for (const x of [AX - 2, AX + 2]) { w.set(x, y, z + 1, M); w.set(x, y, z + 2, "lanternPost"); w.lantern(x, y, z + 3); }
  }
}

function grandStair(w) {
  const run = (y, z, n) => { for (let i = 0; i < n; i++) { for (let x = AX - 2; x <= AX + 2; x++) { w.box(x, y - i, 1, x, y - i, z + i - 1, M); w.set(x, y - i, z + i, stairs("warmHewn", "n")); } for (const x of [AX - 3, AX + 3]) { w.box(x, y - i, 1, x, y - i, z + i, STONE); w.set(x, y - i, z + i + 1, stairs(D, "n")); } } };
  run(16, 1, 6); run(8, 7, 6); run(0, 13, 8);
  for (const [y, z] of [[10, 6], [9, 6], [2, 12], [1, 12]]) for (let x = AX - 2; x <= AX + 2; x++) w.set(x, y, z, "warmHewnPlate");
  for (const [y, z] of [[17, 1], [13, 5], [9, 7], [5, 11], [1, 13], [-3, 17], [-8, 21]]) for (const x of [AX - 3, AX + 3]) { w.set(x, y, z, D); w.set(x, y, z + 1, "lanternPost"); w.lantern(x, y, z + 2); }
}

/* ── The town ──────────────────────────────────────────────────────────── */

/** A town house. Its front is the side the picture sees best: "s" (left) or "e" (right). */
function house(w, x, y, a, b, z, { front = "s", floors = 2, roof = TOWN, walls = "clayCream", base = "cobble", ridge = front === "s" ? "y" : "x", chimney = true, glow = 4.5, dark = 0.12 } = {}) {
  const x1 = x + a - 1, y1 = y + b - 1, top = z + floors * 3 - 1;
  w.box(x, y, z, x1, y1, top, (i, j, k) => (k - z < 3 ? (hash(i, j, k, 41) < 0.25 ? "mossCobble" : base) : walls));
  for (const [i, j] of [[x, y1], [x1, y1], [x1, y]]) w.box(i, j, z + 3, i, j, top, "pineLog");
  for (let f = 1; f < floors; f++) { w.box(x, y1, z + f * 3, x1, y1, z + f * 3, "pineLogX"); w.box(x1, y, z + f * 3, x1, y1, z + f * 3, "pineLogY"); w.set(x1, y1, z + f * 3, "pineLog"); }
  let lit = 0; const put = (i, j, h, f, n) => { if (hash(i + j * 7, f, x + y, 42) < dark) { w.set(i, j, h, "bookshelf"); return; } w.box(i, j, h, i, j, h + (f ? 1 : 0), "window"); lit++; };
  for (let f = 0; f < floors; f++) {
    const h = z + f * 3 + 1;
    for (let i = x + 1; i < x1; i += 2) put(i, y1, h, f); for (let j = y + 1; j < y1; j += 2) put(x1, j, h, f);
    if (f === 0) { if (front === "s") { w.box(x + 1, y1, z, x + 1, y1, z + 1, "hcHouseDoor"); w.set(x + 1, y1 + 1, z + 2, stairs(roof, "n")); w.set(x + 2, y1 + 1, z + 2, stairs(roof, "n")); } else { w.box(x1, y + 1, z, x1, y + 1, z + 1, "hcHouseDoor"); w.set(x1 + 1, y + 1, z + 2, stairs(roof, "w")); w.set(x1 + 1, y + 2, z + 2, stairs(roof, "w")); } }
  }
  w.gableRoof(x, y, x1, y1, top + 1, { material: roof, ridge, gable: walls });
  if (ridge === "y") { if (a > 4) w.set(Math.floor((x + x1) / 2), y1, top + 1, "window"); } else if (b > 4) w.set(x1, Math.floor((y + y1) / 2), top + 1, "window");
  if (chimney) { const i = ridge === "y" ? x : x + 1, j = ridge === "y" ? y + 1 : y; w.box(i, j, top, i, j, top + 4, "brick"); w.set(i, j, top + 5, slab(D)); }
  if (lit) { w.light((x + x1 + 1) / 2, y1 + 3.1, top - 1.3, { power: glow * (front === "s" ? 1.3 : 0.75) }); w.light(x1 + 3.3, (y + y1 + 1) / 2, top - 1.3, { power: glow * 1.3 }); }
}
defineBlock("hcHouseDoor", { side: (x, y) => { const rim = x < 2 || x > 13; return { p: { c: rim ? "#33241a" : x % 4 === 1 ? "#4d3420" : ["#6e4d2c", "#785532"][Math.floor(hash(x >> 1, y, 1, 4) * 2)] }, h: rim ? 1 : 0 }; }, top: () => "#33241a" });

/** A market stall: two posts, a striped awning, goods, a lamp. */
function stall(w, x, y, z, cloth, front = "s") {
  if (front === "s") { w.box(x, y, z, x + 2, y, z, "crate"); w.set(x + 1, y, z, "barrel"); for (const i of [x, x + 2]) w.box(i, y + 1, z, i, y + 1, z + 1, fence("pinePlanks")); for (let i = x; i <= x + 2; i++) { w.set(i, y + 1, z + 2, slope(cloth, "n", 2, 9)); w.set(i, y, z + 2, slope(cloth, "n", 9, 16)); } w.set(x + 1, y + 1, z + 1, "lanternHanging"); }
}

/** A round library on the second terrace: tall lit windows between pillars, under a dome of green copper. */
function library(w, cx, cy, z) {
  for (let k = 0; k < 10; k++) plate(w, cx, cy, z + k, k < 1 ? 4.3 : 3.7, k < 1 || k === 9 ? D : k === 5 ? M : "clayWhite");
  for (const [a, b] of [[3, 0], [0, 3], [3, -2], [2, 3]]) { w.box(cx + a, cy + b, z + 1, cx + a, cy + b, z + 4, "window"); w.box(cx + a, cy + b, z + 6, cx + a, cy + b, z + 7, "window"); }
  for (let y = cy - 5; y <= cy + 5; y++) for (let x = cx - 5; x <= cx + 5; x++) { const d = Math.hypot(x - cx, y - cy); if (d > 3.7 && d <= 4.7) w.set(x, y, z + 9, stairs(M, inward(x - cx, y - cy), { top: true })); }
  for (let i = 0; i < 5; i++) plate(w, cx, cy, z + 10 + i, Math.sqrt(1 - (i / 5) ** 2) * 4.3, "patina"); plate(w, cx, cy, z + 15, 1, "patina"); w.set(cx, cy, z + 16, "lantern"); w.set(cx, cy, z + 17, post("gold", 1));
  w.light(cx + 6, cy + 0.5, z + 5, { power: 8 }); w.light(cx + 0.5, cy + 6, z + 5, { power: 4 });
}

function town(w, g) {
  const S = "shingles", B = "slateTiles", C = "clayCream", W = "clayWhite", O = "clayCream";
  // left-hand rows, lowest first: x, y, wide, deep, floor
  house(w, -24, 11, 5, 5, 1, { walls: W }); house(w, -4, 12, 5, 4, 1, { ridge: "x", walls: C, roof: S });
  house(w, 10, 12, 5, 4, 1, { floors: 1, ridge: "x", walls: C, roof: S }); house(w, 16, 11, 4, 5, 1, { walls: W });
  house(w, -23, 3, 5, 5, 7, { walls: O, roof: S }); house(w, -4, 3, 6, 5, 7, { walls: W, floors: 3, ridge: "x" });
  house(w, -22, -6, 4, 5, 13, { walls: W });
  // right-hand rows, front to back
  for (const [y, b, o] of [[3, 6, { walls: W }], [-3, 5, { walls: C, roof: B, ridge: "y" }], [-9, 5, { walls: O }], [-20, 5, { walls: W, roof: B }], [-26, 5, { walls: C, ridge: "y", floors: 3 }], [-32, 5, { walls: W, roof: S }], [-38, 5, { walls: O }]]) house(w, 19, y, 4, b, 1, { front: "e", ...o });
  for (const [y, b, o] of [[-6, 5, { walls: C, roof: B }], [-20, 5, { walls: O, floors: 3 }], [-26, 5, { walls: W, roof: B, ridge: "y" }], [-32, 5, { walls: C, floors: 3 }], [-38, 5, { walls: W, roof: S }]]) house(w, 12, y, 4, b, 7, { front: "e", ...o });
  for (const [y, b, o] of [[-22, 5, { walls: C }], [-29, 5, { walls: W, roof: B }]]) house(w, 6, y, 4, b, 13, { front: "e", ...o });
  library(w, 13, -11, 7);
  // the square on the corner of the second terrace
  stall(w, 10, 5, 7, "stripesRed"); stall(w, 14, 6, 7, "stripesBlue"); w.set(16, 3, 7, "hay"); w.set(16, 2, 7, "hay"); w.set(16, 2, 8, "hay"); w.set(12, 2, 7, "barrel");
  // parapets along the terrace edges, with lamps
  const rail = (x, y, z) => { if (!w.has(x, y, z)) w.set(x, y, z, wall(M)); }, stairway = (x) => Math.abs(x - AX) <= 3, stream = (x) => x >= FALL[0] && x <= FALL[1];
  for (let x = -24; x <= 18; x++) if (!stairway(x) && !stream(x)) rail(x, 10, 7); for (let y = -38; y <= 10; y++) rail(18, y, 7);
  for (let x = -22; x <= 11; x++) if (!stairway(x) && !stream(x)) rail(x, 2, 13); for (let y = -34; y <= 2; y++) rail(11, y, 13);
  for (const [x, y, z] of [[-19, 9, 7], [1, 9, 7], [13, 9, 7], [17, 9, 7], [17, 0, 7], [17, -7, 7], [17, -16, 7], [17, -25, 7], [17, -34, 7], [10, -7, 13], [10, -18, 13], [10, -26, 13], [1, 1, 13], [10, 1, 13], [1, 17, 1], [-20, 17, 1], [23, 9, 1], [24, -5, 1], [24, -22, 1], [24, -34, 1]]) lampPost(w, x, y, z);
  // gardens beside the stair: lawn, clipped hedges, a well, small trees
  for (const [y0, y1, z] of [[11, 18, 0], [3, 9, 6], [-6, 1, 12]]) for (let y = y0; y <= y1; y++) for (let x = -10; x <= (z === 12 ? 1 : -6); x++) if (!w.has(x, y, z + 1)) { w.set(x, y, z, "turf"); const k = hash(x, y, z, 45); if (y === y1 - 1 && x % 3 !== 0) w.set(x, y, z + 1, "leaf"); else if (k < 0.4) w.set(x, y, z + 1, ["flowerWhite", "flowerPink", "grass", "flowerBlue", "grass"][Math.floor(k * 12.4)]); }
  w.tree(-8, 5, 7, { kind: "blossom", tall: 3 }); w.tree(-7, 13, 1, { kind: "birch", tall: 4 });
  lampPost(w, -7, 8, 7, 1); lampPost(w, -7, 17, 1, 1); lampPost(w, -7, 0, 13, 1);
}

/* ── Water: a spring on the garden terrace, two pools, and the long fall ─ */

const WIDE_FALL = FALL[1] - FALL[0] + 1, LONG_FALL = 36;
/** The whole fall is one picture, 96 small squares wide and 576 long, cut into blocks: it leaves the rim in one sheet and frays into threads. */
function fallPaint(i, k, x, y, z) {
  const X = i * 16 + x, Z = k * 16 + 15 - z, t = Z / (LONG_FALL * 16), edge = Math.min(X, WIDE_FALL * 16 - 1 - X), sway = Math.sin(Z * 0.013 + 1) * 3 + Math.sin(X * 0.2) * 1.5;
  const thread = smoothNoise((X + sway) * 0.42, Z * 0.022, 63) * 0.55 + smoothNoise((X + sway) * 0.17 + 5, Z * 0.012, 64) * 0.45, froth = smoothNoise(X * 0.6, Z * 0.11, 65), need = 0.05 + t * 0.46 + (edge < 6 ? (6 - edge) * 0.03 : 0);
  if (thread + (froth - 0.5) * 0.16 * (0.4 + t) < need) return 0; const face = 5 + Math.round(thread * 6 + t * 3); if (y > face || y < face - 3) return 0;
  const s = clamp((thread - need) * 1.7 + froth * 0.42 + t * 0.12), n = Math.min(4, Math.floor(s * 5)); return { c: ["#3d7ea8", "#5fa3c9", "#8dc6e2", "#bfe4f4", "#eefaff"][n], glow: [0.012, 0.022, 0.04, 0.07, 0.12][n], glowColour: "#9fd0ff", group: 0, gloss: 0.1, rough: 0.35 };
}
for (let i = 0; i < WIDE_FALL; i++) for (let k = 0; k < LONG_FALL; k++) defineShape(`hcFall${i}_${k}`, (x, y, z) => fallPaint(i, k, x, y, z));
function water(w) {
  const [a, b] = FALL, pool = (y0, y1, z) => { w.box(a - 1, y0, z, b + 1, y1, z, D); w.box(a, y0, z, b, y1, z, "water"); w.box(a, y0, z - 1, b, y1, z - 1, "gravel"); };
  pool(-4, 2, 12); pool(3, 10, 6); pool(11, 25, 0);
  for (let x = a; x <= b; x++) { for (let z = 7; z <= 12; z++) w.set(x, 3, z, `hcFall${x - a}_${21 - z}`); for (let z = 1; z <= 6; z++) w.set(x, 11, z, `hcFall${x - a}_${22 - z}`); for (let k = 0; k < LONG_FALL; k++) w.set(x, 26, -k, `hcFall${x - a}_${k}`); w.box(x, 21, 1, x, 24, 1, null); }
  for (const x of [a - 1, b + 1]) { w.box(x, 12, 1, x, 18, 1, slab(M)); w.box(x, 21, 0, x, 25, 0, "mossCobble"); w.set(x, 25, 1, "mossCobble"); w.set(x, 24, 1, slab("mossCobble")); }
  for (const [x, y, z] of [[4, -2, 13], [7, 0, 13], [5, 6, 7], [8, 8, 7]]) w.set(x, y, z, "lily");
}

/** A door in the cliff beside the fall: planks on brackets just above the cloud, two lamps, a barrel for whoever comes home that way. */
function cliffDoor(w) {
  const z = -10; w.box(-9, 21, z + 1, -3, 25, z + 4, (x, y, h) => (y > 22 || (x > -8 && x < -4) ? null : w.get(x, y, h) ?? null)); w.box(-9, 21, z, -3, 25, z, "pinePlanks");
  for (const x of [-9, -6, -3]) { w.set(x, 25, z, "pineLogY"); w.set(x, 24, z - 1, stairs("pinePlanks", "n", { top: true })); w.set(x, 23, z - 1, "pineLog"); w.set(x, 22, z - 2, stairs("pinePlanks", "n", { top: true })); w.set(x, 22, z - 1, "pineLog"); }
  w.box(-8, 21, z + 1, -4, 21, z + 4, D); w.box(-7, 21, z + 1, -5, 21, z + 3, "hcDoor"); w.set(-8, 22, z + 4, stairs(D, "n", { top: true })); w.box(-7, 22, z + 4, -5, 22, z + 4, slab(D, { top: true })); w.set(-4, 22, z + 4, stairs(D, "n", { top: true }));
  for (let x = -9; x <= -3; x++) if (x !== -9 && x !== -3) w.set(x, 25, z + 1, fence("pinePlanks")); for (let y = 23; y <= 24; y++) for (const x of [-9, -3]) w.set(x, y, z + 1, fence("pinePlanks")); for (const x of [-9, -3]) { w.set(x, 25, z + 1, "pineLog"); w.lantern(x, 25, z + 2); } w.set(-8, 23, z + 1, "barrel"); w.set(-4, 23, z + 1, "crate");
  w.light(-5.5, 23.8, z + 3.6, { power: 9 });
}

/** A boat moored below the cliff door, riding on the cloud: a lamp fore and aft, a striped awning, a little cargo. z is the height of its rail. */
function boat(w, x, y, z) {
  const P = "pinePlanks", T = "oakPlanks"; w.box(x - 3, y, z - 2, x + 2, y, z - 2, P); for (let i = -4; i <= 3; i++) { w.box(x + i, y - 1, z - 1, x + i, y + 1, z - 1, P); for (const j of [-1, 1]) { w.set(x + i, y + j, z, sheet(T, j > 0 ? "s" : "n", 5)); if (i > -4 && i < 3) w.set(x + i, y + j, z - 2, stairs(P, j > 0 ? "n" : "s", { top: true })); } }
  for (const [i, high] of [[4, "e"], [-5, "w"]]) { const o = Math.sign(i); w.set(x + i, y, z - 1, P); w.set(x + i, y, z, T); w.set(x + i + o, y, z, stairs(P, high)); w.set(x + i + o, y, z + 1, post(T, 2)); w.lantern(x + i + o, y, z + 2); }
  for (const i of [-2, 1]) for (const j of [-1, 1]) w.set(x + i, y + j, z + 1, post(T, 1)); for (let i = -2; i <= 1; i++) { w.set(x + i, y + 1, z + 2, slope("stripesTeal", "n", 2, 9)); w.set(x + i, y, z + 2, layer("stripesTeal", 10)); w.set(x + i, y - 1, z + 2, slope("stripesTeal", "s", 2, 9)); }
  w.set(x, y, z + 1, "lanternHanging"); w.set(x - 4, y, z, "barrel"); w.set(x + 3, y, z, "crate"); for (let h = z; h <= -11; h++) w.set(-9, 26, h, "ladder:n");
}
/** Small windows cut into the living rock: somebody lives down there as well. */
function cellars(w) {
  const lamp = (x, y, z, a, b) => { w.box(x + a, y + b, z, x + a * 4, y + b * 4, z + 1, null); w.box(x, y, z, x, y, z + 1, "window"); w.light(x + 0.5 + a * 1.9, y + 0.5 + b * 1.9, z + 1.2, { power: 3.2 }); };
  for (const [y, z] of [[5, -7], [1, -7], [-19, -8], [-23, -8], [-24, -12]]) { let x = 44; while (x > 0 && !(w.has(x, y, z) && w.has(x, y, z + 1))) x--; lamp(x, y, z, 1, 0); }
  for (const [x, z] of [[12, -9], [16, -9], [21, -12]]) { let y = 36; while (y > 0 && !(w.has(x, y, z) && w.has(x, y, z + 1))) y--; lamp(x, y, z, 0, 1); }
}
/** A swallow-tailed pennant, four blocks long, streaming from a mast. */
for (let i = 0; i < 4; i++) defineShape(`hcPennant${i}`, (x, y, z) => { const a = i * 16 + x, wave = Math.sin(a * 0.17) * 1.6 * Math.min(1, a / 12), mid = 8 + wave * 0.8, half = 6.2 - a * 0.045, notch = a > 46 ? (a - 46) * 0.32 : 0, d = Math.abs(z - mid); if (Math.round(7.5 + wave) !== y || d > half || d < notch) return 0; return { c: d > half - 1.3 ? "#e8c66a" : ["#c8812a", "#d8912e"][(a >> 1) % 2] }; });
const pennant = (w, x, y, z) => { for (let i = 0; i < 4; i++) w.add(x + 1 + i, y, z, `hcPennant${i}`); };

/* ── The keep ──────────────────────────────────────────────────────────── */

/** The rose window: seven blocks across, one picture cut into squares. */
const ROSE = 7;
for (let i = 0; i < ROSE; i++) for (let j = 0; j < ROSE; j++) defineBlock(`hcRose${i}_${j}`, { side: (x, y) => {
  const px = i * 16 + x - ROSE * 8 + 0.5, py = j * 16 + y - ROSE * 8 + 0.5, r = Math.hypot(px, py), a = Math.atan2(py, px), R = ROSE * 8, petal = Math.abs(Math.sin(a * 6)), half = Math.abs(Math.cos(a * 6)), leaf = Math.floor((a + 9) / (Math.PI / 6));
  const lead = { p: { c: "#232734" }, h: 1 }, glass = (c, g) => ({ p: { c: "#2a2a30", glow: g * (0.85 + hash(x >> 1, y >> 1, i * 9 + j, 3) * 0.35), glowColour: c, group: 1, gloss: 0.1, rough: 0.1 }, h: -1 });
  if (r > R - 1) return { p: { c: "#5b6476" }, h: 0 }; if (r > R - 5) return lead;
  if (r < 7) return glass("#ffe0a0", 2.4); if (r < 9.5) return lead;
  if (r < 24) return petal < 0.2 ? lead : glass(leaf % 2 ? "#ffa04a" : "#ffc262", 1.9); if (r < 27) return lead;
  if (r < 45) { const tip = r > 37 && half < (r - 37) * 0.11; return petal * r < 5 || (tip && half * r > 0 && r > 43) ? lead : tip ? glass("#3a62c8", 0.9) : glass(leaf % 2 ? "#ff7d4a" : "#ffad4c", 1.55); }
  return r < 46.5 || petal < 0.22 ? lead : glass("#3f78d8", 0.9);
}, top: () => "#3a4150" });
const warmth = (t) => { const k = Math.round(clamp(t) * 12) / 12, c = [[255, 150, 48], [255, 184, 88], [255, 212, 146]], i = k < 0.45 ? 0 : 1, f = i ? (k - 0.45) / 0.55 : k / 0.45; return "#" + [0, 1, 2].map((n) => Math.round(mix(c[i][n], c[i + 1][n], f)).toString(16).padStart(2, "0")).join(""); };
/** The panes of the great lantern: hottest in the middle, like a flame behind glass. */
const LAMP = { wide: 9, high: 7 };
for (let i = 0; i < LAMP.wide; i++) for (let j = 0; j < LAMP.high; j++) defineBlock(`hcPane${i}_${j}`, { side: (x, y) => {
  const px = i * 16 + x, py = j * 16 + y, W = LAMP.wide * 16, H = LAMP.high * 16;
  if (px < 14 || px > W - 15 || py < 5 || py > H - 6 || [W * 0.36, W * 0.64].some((m) => Math.abs(px - m) < 2) || Math.abs(py - H * 0.3) < 2) return { p: { c: "#2b2e37", metal: true, rough: 0.5 }, h: 1.4 };
  const heat = Math.max(0, 1 - Math.hypot((px - W / 2) / (W * 0.44), (py - H * 0.58) / (H * 0.5))); return { p: { c: "#5a4020", glow: 1.5 + heat * 3.8 + hash(x, y, i, 8) * 0.12, glowColour: warmth(heat), group: 1 }, h: 0 };
}, top: () => "#2b2e37" });
defineBlock("hcDoor", { side: (x, y) => { const rim = x < 1 || x > 14; return { p: { c: rim ? "#3a2a1a" : "#6b4a22", glow: rim ? 0 : 1.5 + (1 - Math.abs(x - 7.5) / 9) * 0.8, glowColour: "#ffb152", group: 1 }, h: rim ? 1 : 0 }; }, top: () => "#3a2a1a" });

function keep(w) {
  // the arcade that carries the court: deep arches, lamps in every other one
  const arch = (x, lamp) => { w.box(x, -8, 13, x + 2, -8, 17, null); w.set(x, -8, 17, stairs(M, "w", { top: true })); w.set(x + 2, -8, 17, stairs(M, "e", { top: true })); w.box(x, -9, 13, x + 2, -9, 17, "deep"); if (lamp) { w.set(x + 1, -8, 17, "lanternHanging"); } else w.set(x + 1, -8, 13, "leaf"); };
  for (const [x, lamp] of [[-9, true], [-5, true], [-1, true]]) arch(x, lamp); for (const x of [-10, -6, -2, 2]) { w.box(x, -7, 13, x, -7, 17, D); w.set(x, -7, 18, stairs(D, "n")); } w.box(-10, -7, 12, 2, -7, 12, D);
  const rail = (x, y) => { if (!w.has(x, y, 21)) w.set(x, y, 21, wall(M)); }; for (let x = -20; x <= 5; x++) if (Math.abs(x - AX) > 3) rail(x, -8); for (let y = -30; y <= -8; y++) rail(5, y);
  // the hall
  const [x0, x1, y0, y1] = [AX - 5, AX + 5, -26, -11]; w.box(x0, y0, 21, x1, y1, 32, STONE);
  for (let i = 0; i <= 7; i++) for (let y = y0 - 1; y <= y1 + 1; y++) { const a = x0 - 1 + i, b = x1 + 1 - i, z = 32 + i; if (a > b) break; if (a === b) { w.set(a, y, z, slab(ROOF)); w.set(a, y, z - 1, ROOF); break; } w.set(a, y, z, stairs(ROOF, "e")); w.set(b, y, z, stairs(ROOF, "w")); if (y < y1 + 1 && y > y0 - 1) for (let x = a + 1; x < b; x++) w.set(x, y, z, y === y1 ? STONE : ROOF); }
  for (const x of [x0, x1]) { w.box(x, y1 + 1, 21, x, y1 + 1, 33, D); w.box(x, y1 + 1, 34, x, y1 + 1, 35, M); cone(w, x, y1 + 1, 36, 1.45, 5, ROOF, { far: SQUARE }); }
  for (let i = 0; i < ROSE; i++) for (let j = 0; j < ROSE; j++) if (Math.hypot(i - 3, j - 3) < 3.7) w.set(AX - 3 + i, y1, 35 - j, `hcRose${i}_${j}`);
  for (let x = AX - 4; x <= AX + 4; x++) w.set(x, y1 + 1, 27, stairs(D, "n", { top: true }));
  w.box(AX - 2, y1, 21, AX + 2, y1, 26, D); w.box(AX - 1, y1, 21, AX + 1, y1, 25, "hcDoor"); w.box(AX - 2, y1 + 1, 21, AX - 2, y1 + 1, 26, "hewnPillar"); w.box(AX + 2, y1 + 1, 21, AX + 2, y1 + 1, 26, "hewnPillar"); for (const x of [AX - 4, AX + 4]) flag(w, x, y1 + 1, 26, "clothAmber");
  w.light(AX + 0.5, y1 + 3.2, 31, { power: 14, colour: "#ffb868", radius: 1.2 }); w.light(AX + 0.5, y1 + 2.8, 23.6, { power: 9 });
  for (const y of [-15, -20, -25]) { w.box(x1, y, 23, x1, y + 2, 28, "windowDark"); w.set(x1, y + 1, 29, "windowDark"); w.box(x1 + 1, y, 22, x1 + 1, y + 2, 22, slab(D, { top: true })); w.light(x1 + 3, y + 1.5, 26.5, { power: 5 }); }
  for (const y of [-12, -17, -22]) { w.box(x1 + 1, y, 21, x1 + 1, y, 28, STONE); w.set(x1 + 1, y, 29, stairs(D, "w")); w.set(x1 + 2, y, 21, stairs(M, "w")); }
  for (const [x, y] of [[-8, -9], [0, -9]]) lampPost(w, x, y, 21, 1);

  // the great tower
  const cx = -1, cy = -19, body = (z, r, name = STONE) => plate(w, cx, cy, z, r, name, EIGHT);
  for (let z = 13; z <= 27; z++) body(z, 6.2); body(28, 6.6, D); for (let y = cy - 7; y <= cy + 7; y++) for (let x = cx - 7; x <= cx + 7; x++) { const d = EIGHT(x - cx, y - cy); if (d > 5.2 && d <= 6.6) w.set(x, y, 29, stairs(D, inward(x - cx, y - cy))); }
  for (let z = 29; z <= 42; z++) body(z, 5.2, z === 35 ? D : STONE);
  for (const [a, b] of [[6, 2], [6, -2], [2, 6], [-2, 6]]) { w.box(cx + a, cy + b, 30, cx + a, cy + b, 41, "hewnPillar"); w.set(cx + a, cy + b, 35, D); }
  for (const [z0, z1] of [[31, 34], [37, 40]]) for (const d of [-1, 0, 1]) { const h = d ? z1 - 1 : z1; w.box(cx + d, cy + 5, z0, cx + d, cy + 5, h, "windowDark"); w.box(cx + 5, cy + d, z0, cx + 5, cy + d, h, "windowDark"); }
  for (const d of [-2, 2]) { w.box(cx + d, cy + 6, 22, cx + d, cy + 6, 25, "windowDark"); w.box(cx + 6, cy + d, 22, cx + 6, cy + d, 25, "windowDark"); }
  w.light(cx + 0.5, cy + 8, 36, { power: 9, radius: 1 }); w.light(cx + 8, cy + 0.5, 36, { power: 9, radius: 1 }); for (const [a, b] of [[-2.5, 8], [3.5, 8], [8, 3.5], [8, -2.5]]) w.light(cx + a, cy + b, 30.6, { power: 7, colour: "#ffb868" }); w.light(cx + 0.5, cy + 9, 23, { power: 7 }); w.light(cx + 9, cy + 0.5, 23, { power: 7 });
  crown(w, cx, cy, 42, 5.8, { far: EIGHT, name: M });
  // its crown is a lantern as big as a house
  const z0 = 44, z1 = z0 + LAMP.high - 1, h = 4; for (let j = 0; j < LAMP.high; j++) for (let i = 0; i < LAMP.wide; i++) { w.set(cx - h + i, cy + h, z1 - j, `hcPane${i}_${j}`); w.set(cx + h, cy + h - i, z1 - j, `hcPane${i}_${j}`); w.set(cx - h + i, cy - h, z1 - j, "blackIron"); w.set(cx - h, cy + h - i, z1 - j, "blackIron"); }
  for (const [a, b] of [[h, h], [h, -h], [-h, h]]) { w.box(cx + a, cy + b, z0, cx + a, cy + b, z1, "blackIron"); } plate(w, cx, cy, z1 + 1, 5, "blackIron", SQUARE); cone(w, cx, cy, z1 + 2, 6, 11, ROOF, { far: SQUARE, flare: 0.34 });
  for (const [a, b] of [[0.5, 7], [7, 0.5]]) w.light(cx + a, cy + b, z0 + 3.4, { power: 34, colour: "#ffb860", radius: 1.4 });

  roundTower(w, -21, -10, 2.4, 8, 31, { high: 9, lit: [["s", 26], ["s", 16]] }); roundTower(w, 5, -9, 2.3, 14, 25, { high: 8, lit: [["s", 22], ["e", 22]] }); roundTower(w, 5, -30, 2.8, 13, 37, { high: 9, lit: [["e", 33], ["e", 25]] });
}

/** The observatory: a rock of its own beside the citadel, reached by a slender bridge. */
function observatory(w) {
  const cx = 5, cy = -68, base = 29;
  for (let z = base - 22; z <= base; z++) { const t = (z - (base - 22)) / 22, r = 0.8 + 7.4 * t ** 0.62; for (let y = Math.floor(cy - r - 3); y <= cy + r + 3; y++) for (let x = Math.floor(cx - r - 3); x <= cx + r + 3; x++) if (Math.hypot(x - cx, y - cy) + (smoothNoise(x / 2.6, y / 2.6 + z * 0.1, 51) - 0.5) * 3.6 < r) w.add(x, y, z, z === base ? "turf" : z > base - 3 ? "dirt" : smoothNoise(x / 4, z / 3, 52) > 0.72 ? "mossCobble" : "rock"); }
  for (let z = base; z <= base + 11; z++) plate(w, cx, cy, z, z < base + 3 ? 4.7 : 4.1, z === base + 6 ? D : STONE); crown(w, cx, cy, base + 11, 4.1); for (let i = 0; i <= 5; i++) plate(w, cx, cy, base + 13 + i, Math.sqrt(Math.max(0, 1 - (i / 5.7) ** 2)) * 4.6, (x, y) => (x === cx && y > cy ? "windowDark" : "patina")); w.set(cx, cy, base + 19, post("gold", 2)); w.set(cx, cy, base + 20, post("gold", 1));
  for (const z of [base + 3, base + 8]) { w.box(cx + 4, cy, z, cx + 4, cy, z + 1, "windowDark"); w.box(cx, cy + 4, z, cx, cy + 4, z + 1, "windowDark"); w.light(cx + 6.4, cy + 0.5, z + 1, { power: 4 }); } w.light(cx + 0.5, cy + 6.4, base + 15, { power: 5 }); w.tree(cx + 5, cy + 4, base + 1, { kind: "pine", tall: 6 });
  const y0 = cy + 5, y1 = -33, n = y1 - y0, deck = (y) => base + Math.round(Math.sin(((y - y0) / n) * Math.PI) * 1.6);
  for (let y = y0; y <= y1; y++) { const a = Math.sin(((y - y0) / n) * Math.PI), z = deck(y), thick = Math.round((1 - a) ** 1.6 * 6); w.box(cx - 1, y, z - thick, cx + 1, y, z, M); for (const x of [cx - 1, cx + 1]) w.set(x, y, z + 1, wall(M)); if ((y - y0) % 6 === 2) { w.set(cx + 1, y, z + 1, M); w.lantern(cx + 1, y, z + 2); } }
}

function citadel(w) {
  const g = mainland(w);
  w.group(2, () => { curtain(w); town(w, g); grandStair(w); gate(w); greatBridge(w, 22, 46); cliffDoor(w); cellars(w); for (const [x, y] of [[30, 9], [31, -4], [31, -22], [30, -33]]) if (g(x, y) !== null && !w.has(x, y, g(x, y))) lampPost(w, x, y, g(x, y), 1); });
  water(w);
  w.group(1, () => keep(w));
  ivy(w, -27, 14, 0, 3, 21, 9, 0.42); ivy(w, 9, 14, -2, 32, 24, 5, 0.42); ivy(w, 25, -44, -2, 31, 14, 6, 0.42); ivy(w, -23, -9, 12, 12, -6, 20, 0.4); ivy(w, 5, -30, 12, 6, -9, 20, 0.42); ivy(w, -10, 1, 7, 12, 3, 12, 0.5);
  for (const [x, y, k, t] of [[-25, 24, "pine", 7], [-29, 11, "pine", 8], [-3, 24, "pine", 6], [13, 24, "oak", 4], [31, 6, "pine", 7], [31, -28, "pine", 7], [30, -35, "pine", 8]]) if (g(x, y) !== null && !w.has(x, y, g(x, y))) w.tree(x, y, g(x, y), { kind: k, tall: t });
  w.tree(0, -3, 13, { kind: "blossom", tall: 4 }); w.tree(10, -3, 13, { kind: "blossom", tall: 4 }); w.tree(15, 0, 7, { kind: "blossom", tall: 4 });
  w.scatter(g, ["grass", "grass", "grass", "flowerWhite"], 0.4); w.hangings(g, 0.4);
  pennant(w, -1, -19, 64); for (const x of [AX - 5, AX + 5]) pennant(w, x, 19, 28);
  return g;
}

/* ── The other islands: every one its own ──────────────────────────────── */

const land = (w, u, v, far, o) => { const [x, y, z] = spot(u, v, far), g = w.island({ x, y, z, hills: 0.5, ...o }); return { x, y, z, g: (a, b) => g(a, b) ?? z + 1, ground: g }; };

/** The landing at the far end of the bridge: a toll house, a tree, two lamps. */
function landing(w) {
  const x = AX, y = 52, g = w.island({ radius: 7, depth: 11, hills: 0.6, x, y, z: 0, seed: 4, flat: [{ x: 0, y: -4, r: 4 }] });
  for (let j = 46; j < 54; j++) for (let i = -1; i <= 1; i++) w.set(x + i, j, 0, "cobble"); house(w, x - 6, y - 4, 4, 4, 1, { floors: 1, roof: ROOF, walls: "clayWhite", chimney: false }); w.tree(x - 4, y + 3, g(-4, 3) ?? 1, { kind: "blossom", tall: 5 }); for (const i of [-3, 3]) lampPost(w, x + i, y - 5, g(i, -5) ?? 1); lampPost(w, x + 2, y + 2, g(2, 2) ?? 1);
  w.scatter(g, ["grass", "grass", "flowerPink"], 0.4); w.hangings(g, 0.4);
}
/** Four lattice sails, one picture 23 blocks across cut into squares, so they can stand at a slant. */
const SAIL = 11;
function sailPaint(X, Z) { // from the hub, in small squares
  for (let q = 0; q < 4; q++) { const t = (q * 90 + 24) * rad, a = X * Math.cos(t) + Z * Math.sin(t), b = -X * Math.sin(t) + Z * Math.cos(t); if (a < 0 || a > 172) continue; if (Math.abs(b) < 3.4 - a * 0.008) return { c: "#5a4027" }; if (a > 34 && b > 0 && b < 40) { if (b > 36.5 || a > 168.5 || a < 37.5 || (a - 34) % 22 < 2.4) return { c: "#6b4d30" }; return { c: (Math.floor(a) + Math.floor(b)) % 2 ? "#d8cdb2" : "#cabfa4" }; } }
  return Math.hypot(X, Z) < 9 ? { c: "#4a331e" } : 0;
}
function windmill(w, place = [0.952, 0.345, 300]) {
  const { x, y, z, g, ground } = land(w, ...place, { radius: 10, depth: 11, wide: 1.1, seed: 31, flat: [{ x: 0, y: -1, r: 4 }] }), hub = z + 13;
  for (let i = 1; i <= 12; i++) plate(w, x, y - 1, z + i, 3.8 - i * 0.1, i < 3 ? "cobble" : i === 7 ? "pinePlanks" : "clayWhite"); plate(w, x, y - 1, z + 13, 3.6, "pinePlanks"); cone(w, x, y - 1, z + 14, 3.8, 5, TOWN, { tip: false });
  for (let j = -SAIL; j <= SAIL; j++) for (let i = -SAIL; i <= SAIL; i++) { let any = false; for (let c = 0; c < 256 && !any; c++) any = sailPaint(i * 16 + (c % 16) - 7.5, j * 16 + (c >> 4) - 7.5) !== 0; if (any) w.set(x + i, y + 4, hub + j, defineShape(`hcSail${i}_${j}`, (a, b, c) => (b > 5 && b < 9 ? sailPaint(i * 16 + a - 7.5, j * 16 + c - 7.5) : 0))); }
  w.set(x, y + 3, hub, "pineLogY"); for (const [a, b] of [[0, 2], [3, -1]]) for (const h of [4, 9]) w.box(x + a, y + b, z + h, x + a, y + b, z + h + 1, "window"); w.light(x + 5.4, y - 0.5, z + 6, { power: 9 }); w.light(x + 0.5, y + 6.4, z + 5, { power: 8 }); lampPost(w, x + 4, y + 5, g(4, 5)); lampPost(w, x - 5, y + 5, g(-5, 5)); lampPost(w, x + 7, y - 1, g(7, -1));
  for (let j = -8; j <= 2; j++) for (let i = 4; i <= 9; i++) if (ground(i, j) !== null && !w.has(x + i, y + j, g(i, j))) { w.set(x + i, y + j, g(i, j) - 1, "farmland"); w.set(x + i, y + j, g(i, j), "wheat"); } w.tree(x - 7, y - 3, g(-7, -3), { kind: "autumn", tall: 5 }); w.scatter(ground, ["grass", "dryGrass"], 0.4);
}
/** A striped lighthouse on a bare rock. */
defineBlock("hcBeacon", { all: (x, y) => (x < 1 || x > 14 ? { p: { c: "#2b2e37" }, h: 1 } : { p: { c: "#6a4a20", glow: 3.4 + Math.min(y, 15 - y) * 0.16, glowColour: "#ffcf86", group: 1 }, h: 0 }) });
function lighthouse(w, place = [0.426, 0.4, 262]) {
  const { x, y, z, g, ground } = land(w, ...place, { radius: 8.5, depth: 12, seed: 5, top: "moss", hills: 1.4, flat: [{ x: 0, y: 0, r: 3 }] });
  for (let i = 1; i <= 15; i++) plate(w, x, y, z + i, 3.1 - i * 0.07, Math.floor((i - 1) / 3) % 2 ? "clothRed" : "clayWhite"); plate(w, x, y, z + 16, 3.4, D); for (const [a, b] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1], [-1, 1], [1, -1], [-1, -1]]) w.box(x + a, y + b, z + 17, x + a, y + b, z + 18, "hcBeacon"); w.light(x + 4.5, y + 0.5, z + 17.6, { power: 16, colour: "#ffc878" }); w.light(x + 0.5, y + 4.5, z + 17.6, { power: 16, colour: "#ffc878" }); plate(w, x, y, z + 19, 2.4, "blackIron"); cone(w, x, y, z + 20, 2.4, 4, TOWN);
  house(w, x - 6, y - 2, 4, 5, g(-5, 0), { floors: 1, walls: "clayWhite", chimney: true }); lampPost(w, x + 3, y + 5, g(3, 5)); w.tree(x + 5, y - 4, g(5, -4), { kind: "pine", tall: 6 }); w.scatter(ground, ["grass"], 0.4, { on: ["moss"] });
}
/** Three roofs, one above the other, among blossom. */
function pagoda(w, place) {
  const { x, y, z, g } = land(w, ...place, { radius: 10, depth: 12, seed: 7, flat: [{ x: 0, y: 0, r: 5 }] });
  for (const [i, r] of [[0, 4], [1, 3], [2, 2]]) { const h = z + 1 + i * 5; w.box(x - r, y - r, h, x + r, y + r, h + 3, "clayWhite"); for (const d of [-r + 1, 0, r - 1]) { w.box(x + d, y + r, h + 1, x + d, y + r, h + 2, "window"); w.box(x + r, y + d, h + 1, x + r, y + d, h + 2, "window"); } cone(w, x, y, h + 4, r + 2.4, 2, "violetTiles", { far: SQUARE, tip: false, flare: 0 }); w.light(x + r + 3, y + 0.5, h + 2, { power: 8 }); w.light(x + 0.5, y + r + 3, h + 2, { power: 8 }); } cone(w, x, y, z + 15, 4, 5, "violetTiles", { far: SQUARE });
  w.tree(x + 7, y + 2, g(7, 2), { kind: "blossom", tall: 4 }); w.tree(x - 7, y + 3, g(-7, 3), { kind: "blossom", tall: 5 }); w.tree(x + 2, y + 8, g(2, 8), { kind: "blossom", tall: 4 });
}
/** A ring of stone with light standing in it: one swirling picture cut into squares. */
for (let a = -6; a <= 6; a++) for (let b = -6; b <= 6; b++) defineShape(`hcSwirl${a}_${b}`, (x, y, z) => { if (y < 6 || y > 9) return 0; const p = a * 16 + x - 7.5, q = b * 16 + z - 7.5, r = Math.hypot(p, q); if (r > 101) return 0; const t = Math.atan2(q, p), arm = 0.5 + 0.5 * Math.sin(t * 3 + r * 0.115), v = arm * 0.62 + smoothNoise(p / 9 + 40, q / 9 + 40, 66) * 0.38, k = Math.min(4, Math.floor(v * 5)); return { c: "#12383c", glow: [0.35, 0.6, 0.95, 1.5, 2.3][k] * (0.75 + 0.45 * (1 - r / 101)), glowColour: ["#1f9fa6", "#2fc3c0", "#48dccf", "#7df0dd", "#c8fff2"][k], group: 1 }; });
function ring(w, place) {
  const { x, y, z, g } = land(w, ...place, { radius: 11, depth: 14, seed: 9, top: "violetTurf", flat: [{ x: 0, y: 0, r: 6 }] });
  for (let a = -8; a <= 8; a++) for (let b = 0; b <= 16; b++) { const d = Math.hypot(a, b - 8); if (d <= 8.4 && d > 6) { w.set(x + a, y, z + 1 + b, "basalt"); w.set(x + a, y + 1, z + 1 + b, "basalt"); } else if (d <= 6) w.set(x + a, y, z + 1 + b, `hcSwirl${a}_${b - 8}`); } w.light(x + 0.5, y + 5, z + 8, { power: 90, colour: "#59e0d6", radius: 2 }); w.light(x + 0.5, y + 5, z + 3.5, { power: 26, colour: "#59e0d6", radius: 1 }); w.tree(x - 8, y + 3, g(-8, 3), { kind: "violet", tall: 5 }); w.tree(x + 8, y - 3, g(8, -3), { kind: "violet", tall: 6 });
}
/** One enormous tree hung with lamps. */
function greatTree(w, place = [0.175, 0.44, 380]) {
  const { x, y, z } = land(w, ...place, { radius: 10, depth: 13, seed: 12, hills: 1 });
  for (let i = 0; i < 9; i++) plate(w, x, y, z + i, 2.4 - i * 0.12, "oakLog"); w.ball(x, y, z + 14, 8.5, "goldLeaf", { flat: 0.72, rough: 0.5 }); for (const [a, b, c] of [[6, 3, 8], [2, 7, 8], [-4, 6, 9], [7, -3, 9], [4, 5, 7]]) { for (let k = c + 1; k < c + 6 && !w.has(x + a, y + b, z + k); k++) w.set(x + a, y + b, z + k, k === c + 5 ? "goldLeaf" : "chain"); w.set(x + a, y + b, z + c, "lampionGold"); }
}
/** A glasshouse, glowing from inside. */
function glasshouse(w, place = [0.968, 0.545, 420]) {
  const { x, y, z, g } = land(w, ...place, { radius: 10, depth: 12, seed: 15, flat: [{ x: 0, y: 0, r: 5 }] });
  w.box(x - 6, y - 4, z + 1, x + 6, y + 4, z + 1, M); w.box(x - 6, y - 4, z + 2, x + 6, y + 4, z + 6, (i, j) => ((i - x) % 3 === 0 && (j - y) % 4 === 0 ? "blackIron" : "window")); for (let i = 0; i < 4; i++) w.box(x - 5 + i, y - 3 + i, z + 7 + i, x + 5 - i, y + 3 - i, z + 7 + i, i === 3 ? "patina" : "window"); w.light(x + 9, y, z + 4, { power: 26 }); w.light(x, y + 7, z + 4, { power: 26 }); w.tree(x - 8, y + 4, g(-8, 4), { kind: "pine", tall: 8 }); w.tree(x + 8, y + 3, g(8, 3), { kind: "pine", tall: 6 });
}

/** A paper lantern, drawn as a scatter of bright specks. While it is out it is about as bright as the sky behind it: 0 far from the moon, 2 in its halo. */
["#5b6c7e", "#7f909b", "#aebac6"].forEach((c, n) => defineShape(`hcPaper${n}`, (x, y, z) => { const r = Math.hypot(x - 7.5, y - 7.5), wide = z < 10 ? 4.1 + z * 0.22 : 6.3 - (z - 9) ** 1.7 * 0.24; if (wide < 0.5 || r > wide || (r < wide - 2 && z < 13) || hash(x, y, z, 96) > (z < 4 ? 0.4 : 0.24)) return 0; return { c, glow: z < 4 ? 4.4 : 2.7 - z * 0.1, glowColour: z < 4 ? "#ffd592" : z < 9 ? "#ffac4c" : "#f58a34", group: 1 }; }));
/** The same lantern for the ones that drift close by: a whole paper body on hoops, brightest where the flame is. Its three tones run from the moonlit side to the shaded one, so that it stays quiet while it is out. */
[["#364150", "#55667d", "#707d8b"], ["#485261", "#5f6c80", "#868b98"], ["#6e7884", "#929faf", "#cdccd0"]].forEach((tones, n) => defineShape(`hcPaperNear${n}`, (x, y, z) => {
  const r = Math.hypot(x - 7.5, y - 7.5), wide = z < 11 ? 4.6 + z * 0.19 : 6.5 - (z - 10) ** 1.55 * 0.34; if (wide < 0.6 || r > wide || (r < wide - 1.7 && z < 13)) return 0;
  const turn = Math.atan2(y - 7.5, x - 7.5), paper = tones[turn > 1.5 || turn < -2.4 ? 0 : turn > 1 ? 1 : 2];
  if (z === 0) return { c: paper }; const rib = Math.abs(Math.sin(turn * 4 + 0.4)) < 0.2, heat = clamp(1 - Math.abs(z - 3.5) / 12);
  return { c: paper, glow: (0.72 + heat ** 1.5 * 1.9) * (rib ? 0.55 : 1) * (0.92 + hash(x, y, z, 97) * 0.16), glowColour: z < 6 ? "#ffcb7c" : z < 11 ? "#ffa845" : "#f4862c", group: 1 };
}));
/** Paper lanterns let go from the town square: a loose stream that climbs past the moon and comes toward the viewer. Each one is set by hand in the picture: across, down and how tall it looks, in points of a picture `high` points tall. */
function skyLanterns(w, lens, { moonAt, high, stream }) {
  for (const [across, down, tall] of stream) {
    const u = across / (high * lens.aspect), v = down / high, far = high / (2 * lens.tan * tall), [x, y, z] = lens.place(u, v, far).map((c) => Math.round(c - 0.5)), away = Math.hypot((u * 2 - 1 - moonAt[0]) * lens.aspect, 1 - v * 2 - moonAt[1]);
    if (!w.has(x, y, z)) w.add(x, y, z, `${far < 135 ? "hcPaperNear" : "hcPaper"}${away < 0.3 ? 2 : away < 0.6 ? 1 : 0}`);
  }
}

/** Moves lights that ended up inside a wall into the nearest open air, and lights among leaves out of the crown, or they would burn the leaves white. */
function unbury(w) {
  const solid = (x, y, z) => { const n = w.get(Math.floor(x), Math.floor(y), Math.floor(z)); if (!n || /^(fence|wall|pane):/.test(n)) return false; const t = typeOf(blockId(n)); return !t.shape && !t.water; };
  const gap = (x, y, z, which) => { let d = 9; for (let k = -1; k <= 1; k++) for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const a = Math.floor(x) + i, b = Math.floor(y) + j, c = Math.floor(z) + k, n = w.get(a, b, c); if (n && which.test(n)) d = Math.min(d, Math.hypot(Math.max(a - x, 0, x - a - 1), Math.max(b - y, 0, y - b - 1), Math.max(c - z, 0, z - c - 1))); } return d; };
  const moves = []; for (let c = -2; c <= 2; c++) for (let b = 0; b <= 4; b++) for (let a = 0; a <= 4; a++) moves.push([a, b, c, Math.hypot(a, b, c * 1.5)]); moves.sort((p, q) => p[3] - q[3]);
  w.lights = w.lights.filter((l) => { for (const [a, b, c] of [[0, 0, 0], [0, 0, 1], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 2], [1, 0, 1], [0, 1, 1], [2, 0, 0], [0, 2, 0]]) if (!solid(l.x + a, l.y + b, l.z + c)) { l.x += a; l.y += b; l.z += c; return true; } return false; });
  for (const l of w.lights) if (gap(l.x, l.y, l.z, /blossom|leaf/i) < 0.4) { const to = moves.find(([a, b, c]) => gap(l.x + a, l.y + b, l.z + c, /./) > 0.75); if (to) { l.x += to[0]; l.y += to[1]; l.z += to[2]; } }
}

/** `all` is false for the phone, whose narrower picture would cut the boat and two of the far islands in half. */
const world = (view, id, aspect, sky, all = true) => (w) => {
  const lens = lensOf(view, aspect), near = [0.404, 0.57, 430], away = [0.295, 0.475, 420]; citadel(w);
  w.group(3, () => { observatory(w); landing(w); if (all) boat(w, -8, 31, -14); windmill(w); lighthouse(w); });
  w.group(4, () => { ring(w, all ? near : away); if (all) { pagoda(w, away); greatTree(w); glasshouse(w); } skyLanterns(w, lens, sky); });
  unbury(w); lap(w, lens, sky, id);
};

const NIGHT = { seed: 21, air: AIR, sky: { zenith: [0.05, 0.07, 0.125], horizon: [0.085, 0.11, 0.175], below: [0.12, 0.155, 0.25], moon: { dir: MOONLIGHT, power: 0.85, colour: [0.7, 0.83, 1] } }, look: { exposure: 1.45, richness: 1.05, bloom: 1 } };
const WIDE_SKY = { moonAt: [0.14, 0.42], moonSize: 0.1, high: 800, stream: [[672, 266, 8.5], [650, 250, 8.5], [668, 232, 9], [658, 206, 9.5], [630, 200, 9.5], [642, 178, 10], [612, 172, 10], [662, 158, 10], [630, 150, 11], [598, 146, 11], [654, 130, 12], [614, 120, 13], [642, 98, 14], [596, 92, 17], [556, 106, 14], [664, 74, 13], [622, 62, 15], [566, 66, 22], [540, 136, 13], [524, 60, 14], [507, 104, 19], [468, 72, 14], [444, 120, 14], [412, 84, 23]] };
export const wide = { ...NIGHT, build: world(WIDE, "w", 1.6, WIDE_SKY), view: WIDE, backdrop: night(WIDE_SKY) };
const PHONE = { az: 49, el: 2, fov: 32, target: [0.9, -7.4, 23.6], distance: 154 }, PHONE_SKY = { moonAt: [-0.3, 0.47], moonSize: 0.13, high: 540, stream: [[242, 194, 6], [220, 190, 6], [203, 178, 6.2], [203, 156, 6.5], [189, 144, 6.5], [204, 132, 7], [186, 120, 7], [202, 108, 7.5], [176, 104, 7.5], [208, 88, 9], [186, 82, 9], [154, 98, 8], [164, 66, 10], [206, 60, 10], [138, 78, 8.5], [180, 40, 15], [218, 34, 10], [142, 46, 9], [116, 96, 9], [114, 62, 12], [146, 22, 10], [90, 84, 10], [88, 38, 16], [56, 62, 11]] };
export const phone = { ...NIGHT, build: world(PHONE, "p", 4 / 3, PHONE_SKY, false), view: PHONE, backdrop: night(PHONE_SKY) };

/* ── The same night from far away ──────────────────────────────────────────
   "vista" lies behind every page of the panel: the citadel is a small warm light across the cloud, low on the right,
   where the pages leave room, and the upper left stays calm for the words. "sea" is the cloud alone, a wide
   strip of it: every server's island floats above a part of its own. */

const VISTA = { az: 49, el: -3.3, fov: 32, target: [-89, 66, 54.7], distance: 430 }, VISTA_SKY = {
  moonAt: [-0.62, 1.3], moonSize: 0.1, haloSize: 1.3,
  calm: (x, y) => 1 - 0.85 * smooth(0.32, 0.24, y) * smooth(0.72, 0.6, x), // no bright star beside a title: two of them looked like stray dots
};
export const vista = {
  ...NIGHT, view: VISTA, backdrop: night(VISTA_SKY),
  build: (w) => {
    const lens = lensOf(VISTA); FROM = lens; peaks = PEAKS.slice(0, 5); citadel(w); // the last two would crowd the citadel from here
    w.group(3, () => { observatory(w); landing(w); windmill(w, [0.9, 0.452, 480]); lighthouse(w, [0.61, 0.575, 400]); });
    w.group(4, () => { pagoda(w, [0.405, 0.6, 520]); greatTree(w, [0.505, 0.725, 330]); ring(w, [0.135, 0.71, 380]); glasshouse(w, [0.27, 0.56, 600]); });
    unbury(w); lap(w, lens, VISTA_SKY, "v"); FROM = LENS;
  },
};
const ABOVE = { az: 49, el: 6, fov: 34, target: [150, 190, 3], distance: 100 }, ABOVE_SKY = { moonAt: [-0.3, 1.5], moonSize: 0.1, foot: 0.25 };
export const sea = { ...NIGHT, view: ABOVE, backdrop: night(ABOVE_SKY), build: (w) => { w.set(400, 400, -60, "rock"); } };
