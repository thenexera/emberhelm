import { stairs, slab, slope, layer, sheet, post, beam, fence, wall, banner, minecart, defineShape, defineBlock, hash, smoothNoise, smoothNoise3 } from "../world.mjs";

/* ── The camera, and a way to place things by where they should appear in the picture ─────────── */

const RAD = Math.PI / 180;
const CAM = { az: 40, el: 12, fov: 42, across: 0.665, down: 0.635, far: 117 }; // the main island's grass stands here in the frame
function lens({ az, el, fov, across, down, far, target }, aspect = 1.6) {
  const a = az * RAD, e = el * RAD, tan = Math.tan((fov * RAD) / 2);
  const forward = [-Math.cos(e) * Math.cos(a), -Math.cos(e) * Math.sin(a), -Math.sin(e)], right = [Math.sin(a), -Math.cos(a), 0], up = [-Math.sin(e) * Math.cos(a), -Math.sin(e) * Math.sin(a), Math.cos(e)];
  const ray = (ax, dn) => { const u = (ax * 2 - 1) * tan * aspect, v = (1 - dn * 2) * tan; return forward.map((f, i) => f + right[i] * u + up[i] * v); };
  const eye = target ? target.map((v, i) => v - forward[i] * far) : ray(across, down).map((d) => -d * far); // aimed at a point, or with the main island at a place in the frame
  return { eye, forward, target: eye.map((p, i) => p + forward[i] * far), spot: (ax, dn, z) => ray(ax, dn).map((d, i) => Math.round(eye[i] + d * z)) };
}
const HERO = lens(CAM);
const PHONE_CAM = { az: 37, el: 10, fov: 36, target: [1, 1, 16], far: 98 }, PHONE = lens(PHONE_CAM, 4 / 3);
const MOON = [-0.62, 0.45, 0.6];

/* ── The sky and the sea of cloud ─────────────────────────────────────── */

const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v), step = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Puffs: round heaps with creases between them, on a square that repeats. `cells` heaps across. */
function heaps(size, cells, seed) {
  const out = new Float32Array(size * size), k = cells / size, px = new Float32Array(cells * cells), py = new Float32Array(cells * cells), ph = new Float32Array(cells * cells);
  for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) { px[j * cells + i] = 0.12 + 0.76 * hash(i, j, 1, seed); py[j * cells + i] = 0.12 + 0.76 * hash(i, j, 2, seed); ph[j * cells + i] = 0.55 + 0.45 * hash(i, j, 3, seed); }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x * k, v = y * k, i = Math.floor(u), j = Math.floor(v); let top = 0;
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const c = ((j + b + cells) % cells) * cells + ((i + a + cells) % cells), dx = i + a + px[c] - u, dy = j + b + py[c] - v, h = ph[c] * Math.max(0, 1 - (dx * dx + dy * dy) * 0.95); if (h > top) top = h; }
    out[y * size + x] = top;
  }
  return out;
}

/**
 * The backdrop: stars, a square moon, and a rolling sea of cloud with real relief: each ray is walked until it meets
 * the cloud, which is lit from the moon's side and falls into shadow under the islands.
 */
function nightSea({ moonAt = [0, 0.6], moonSize = 0.07, level = -28, light = MOON, isles = () => [], stars = 1, glow = 1, low = 1 } = {}) {
  return ({ camera, origin, seed }) => {
    const { right, up, forward, tan, aspect } = camera, E = camera.eye.map((v, i) => v + origin[i]);
    const S = 1024, PER = 460, big = heaps(S, 9, seed + 1), mid = heaps(S, 24, seed + 2), small = heaps(S, 62, seed + 3), fine = heaps(S, 150, seed + 4);
    const tap = (m, x, y) => { x = (x / PER) * S; y = (y / PER) * S; const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, a = ((i % S) + S) % S, b = ((j % S) + S) % S, c = (a + 1) % S, d = (b + 1) % S; return (m[b * S + a] * (1 - u) + m[b * S + c] * u) * (1 - v) + (m[d * S + a] * (1 - u) + m[d * S + c] * u) * v; };
    const TOP = 17;
    const height = (x, y, far) => {
      const bank = step(0.28, 0.8, smoothNoise(x / 120 + 5.3, y / 120 + 9.1, seed + 40) * 0.68 + smoothNoise(x / 47, y / 47, seed + 41) * 0.32), k = far > 420 ? 0 : 1 - far / 420;
      let h = -13 + bank * 13 + tap(big, x + 60 * smoothNoise(x / 90, y / 90, seed + 42), y) * (3 + bank * 9) + tap(mid, x + 37, y + 11) * (1.6 + bank * 4.2);
      if (far > 430) { const t = Math.max(0, smoothNoise(x / 230 + 3.7, y / 230 + 1.2, seed + 60) - 0.4) * step(430, 760, far); if (t > 0) h += t * (56 + 118 * tap(big, x / 3.1, y / 3.1) + 40 * tap(mid, x / 2.6, y / 2.6)); }
      if (k > 0) h += tap(small, x + 3, y + 71) * (0.5 + bank * 1.9) * Math.min(1, k * 2) + tap(fine, x, y) * 0.62 * k; else h += 0.4 + bank * 0.5;
      return level + h - 4;
    };
    const L = (() => { const n = Math.hypot(...light); return light.map((v) => v / n); })(), shades = isles(), mu = moonAt ? moonAt[0] : 0, mv = moonAt ? moonAt[1] : 0;
    // what the moon leaves dark on the cloud: a soft pool under each island, thrown away from the moon
    const shaded = (x, y, z) => { let s = 1; for (const [ix, iy, iz, r] of shades) { const k = (iz - 4 - z) / L[2], d = Math.hypot(x + L[0] * k - ix, y + L[1] * k - iy); if (d < r * 1.5) s *= 1 - 0.8 * (1 - step(r * 0.5, r * 1.5, d)); } return s; };
    const horizon = (u) => { const near = Math.exp(-((u - mu) ** 2) * 2.4), side = clamp((u - mu) * 0.8); return [mix(0.0135, 0.05, near) + side * 0.009, mix(0.024, 0.092, near) - side * 0.001, mix(0.066, 0.18, near) + side * 0.014]; };

    /* The cloud is soft, so it is worked out once for a grid over the frame and read back smoothly. */
    const W = 1600, Hh = Math.round(W / aspect), grid = new Float32Array((W + 1) * (Hh + 1) * 4).fill(NaN);
    const work = (i, j) => {
      const o = (j * (W + 1) + i) * 4, u = (i / W) * 2 - 1, v = 1 - (j / Hh) * 2;
      let dx = forward[0] + right[0] * u * tan * aspect + up[0] * v * tan, dy = forward[1] + right[1] * u * tan * aspect + up[1] * v * tan, dz = forward[2] + right[2] * u * tan * aspect + up[2] * v * tan; const n = Math.hypot(dx, dy, dz); dx /= n; dy /= n; dz /= n;
      const H = horizon(u); let r = H[0], g = H[1], b = H[2], a = 0;
      if (dz < 0.07) {
        const flat = Math.hypot(dx, dy), top = level + TOP; let t = dz < -1e-4 ? Math.min(430, Math.max(0, (top - E[2]) / dz)) : 430, hit = false;
        for (let k = 0; k < 110 && t < 2600; k++) { const x = E[0] + dx * t, y = E[1] + dy * t, z = E[2] + dz * t, h = height(x, y, t); if (z <= h) { hit = true; break; } if (dz >= 0 && z > level + 175) break; t += Math.max(0.3 + t * 0.0022, (z - h) / (-dz + 1.05 * flat)); }
        if (!hit && dz < -0.004) { t = 2600; }
        const x = E[0] + dx * t, y = E[1] + dy * t, z = hit ? height(x, y, t) : level, e = 0.9 + t * 0.007, nx = -(height(x + e, y, t) - height(x - e, y, t)) / (2 * e), ny = -(height(x, y + e, t) - height(x, y - e, t)) / (2 * e), m = 1 / Math.hypot(nx, ny, 1);
        let open = 1; for (let s = 1; s <= 8; s++) { const q = s * s * 0.8, over = height(x + L[0] * q, y + L[1] * q, t) - (z + L[2] * q); if (over > 0) open = Math.min(open, 1 - clamp(over / (1.4 + q * 0.2))); }
        const face = clamp((nx * L[0] + ny * L[1] + L[2]) * m * 1.25 - 0.24), lit = face * face * (0.25 + 0.75 * open) * (t < 400 ? shaded(x, y, z) : 1), deep = clamp((z - (level - 14)) / 26), sky = 0.25 + 0.75 * deep;
        const toward = Math.exp(-((u - mu) ** 2) * 3), side = clamp((u - mu) * 0.9), silver = lit * (0.4 + 1.1 * toward + 1.5 * toward * step(160, 700, t)) * glow, dim = mix(low, 1, step(-1.02, -0.35, v));
        const cr = (0.0065 + side * 0.003) * sky + 0.0022 + silver * 0.105, cg = 0.0115 * sky + 0.0042 + silver * 0.158, cb = (0.031 + side * 0.004) * sky + 0.0115 + silver * 0.285, fade = Math.exp(-Math.max(0, t - 110) * 0.00115);
        r = mix(H[0], cr * dim, fade); g = mix(H[1], cg * dim, fade); b = mix(H[2], cb * dim, fade); a = hit ? 1 : step(0.004, -0.004, dz);
      }
      grid[o] = r; grid[o + 1] = g; grid[o + 2] = b; grid[o + 3] = a;
    };
    const P = new Float64Array(4), read = (u, v) => {
      const x = clamp((u + 1) / 2, 0, 0.99999) * W, y = clamp((1 - v) / 2, 0, 0.99999) * Hh, i = Math.floor(x), j = Math.floor(y), p = x - i, q = y - j; P.fill(0);
      for (const [a, b, k] of [[0, 0, (1 - p) * (1 - q)], [1, 0, p * (1 - q)], [0, 1, (1 - p) * q], [1, 1, p * q]]) { const o = ((j + b) * (W + 1) + i + a) * 4; if (grid[o] !== grid[o]) work(i + a, j + b); for (let c = 0; c < 4; c++) P[c] += grid[o + c] * k; }
      return P;
    };
    return (dx, dy, dz) => {
      const f = dx * forward[0] + dy * forward[1] + dz * forward[2], u = (dx * right[0] + dy * right[1] + dz * right[2]) / f / (tan * aspect), v = (dx * up[0] + dy * up[1] + dz * up[2]) / f / tan;
      let r = 0, g = 0, b = 0;
      if (dz > -0.03) {
        const H = horizon(u), k = Math.pow(clamp(dz * 2.9), 0.6); r = mix(H[0], 0.0048, k); g = mix(H[1], 0.0095, k); b = mix(H[2], 0.034, k);
        const s = 95, cx = Math.floor(u * aspect * s), cy = Math.floor(v * s), pick = hash(cx, cy, 1, seed); if (pick < 0.012 * stars) { const size = 0.1 + hash(cx, cy, 2, seed) * 0.2, ox = Math.abs(u * aspect * s - cx - 0.5), oy = Math.abs(v * s - cy - 0.5); if (Math.max(ox, oy) < size) { const p = (0.2 + hash(cx, cy, 3, seed) ** 3 * 1.5) * clamp(dz * 6 - 0.1); r += p * 0.85; g += p * 0.92; b += p; } }
        { // a faint river of small stars from the zenith down to the right
          const off = -u * aspect * 0.42 + v * 0.9 - 0.18, dust = smoothNoise(u * 7 + 3, v * 7, seed + 90) * 0.6 + smoothNoise(u * 19, v * 19, seed + 91) * 0.4, band = Math.exp(-off * off * 16) * step(0.25, 0.75, dust) * clamp(dz * 7 - 0.35);
          r += band * 0.011; g += band * 0.0135; b += band * 0.024; const q = 210, ix = Math.floor(u * aspect * q), iy = Math.floor(v * q); if (hash(ix, iy, 6, seed) < 0.0035 + band * 0.03) { const p = (0.05 + hash(ix, iy, 7, seed) * 0.22) * clamp(dz * 7 - 0.2); r += p * 0.8; g += p * 0.9; b += p; }
        }
        if (moonAt) {
          const mx = (u - mu) * aspect, my = v - mv, d = Math.hypot(mx, my), halo = Math.exp(-d * 5.2) * 0.2 + Math.exp(-d * 2) * 0.045; r += halo * 0.6; g += halo * 0.84; b += halo * 1.22;
          if (Math.max(Math.abs(mx), Math.abs(my)) < moonSize) { const q = 12 / (2 * moonSize), i = Math.floor((mx + moonSize) * q), j = Math.floor((my + moonSize) * q), h = smoothNoise(i / 2.6 + 4, j / 2.6 + 7, seed + 70) + (hash(i, j, 5, seed) - 0.5) * 0.16, spot = (h > 0.64 ? 0.52 : h > 0.55 ? 0.72 : hash(i, j, 6, seed) < 0.12 ? 0.86 : 1) * (1 - 0.1 * (mx + my) / moonSize); r = 0.98 * spot; g = 1.03 * spot; b = 1.12 * spot; }
        }
      }
      if (dz < 0.07) { const c = read(u, v), a = c[3]; r = mix(r, c[0], a); g = mix(g, c[1], a); b = mix(b, c[2], a); }
      return [r, g, b];
    };
  };
}

/* ── Tools: a plot with its own origin, and fine work in sixteenths of a block ─────────────────── */

/** The world seen from one island: every call is moved by (ox, oy, oz). */
class Plot {
  constructor(w, ox = 0, oy = 0, oz = 0) { Object.assign(this, { w, ox, oy, oz }); }
  n(name) { return typeof name === "function" ? (x, y, z) => name(x - this.ox, y - this.oy, z - this.oz) : name; }
  set(x, y, z, name) { this.w.set(x + this.ox, y + this.oy, z + this.oz, this.n(name)); return this; }
  add(x, y, z, name) { this.w.add(x + this.ox, y + this.oy, z + this.oz, this.n(name)); return this; }
  get(x, y, z) { return this.w.get(x + this.ox, y + this.oy, z + this.oz); }
  has(x, y, z) { return this.w.has(x + this.ox, y + this.oy, z + this.oz); }
  box(a, b, c, d, e, f, name, o) { this.w.box(a + this.ox, b + this.oy, c + this.oz, d + this.ox, e + this.oy, f + this.oz, this.n(name), o); return this; }
  disc(x, y, z, r, name, o) { this.w.disc(x + this.ox, y + this.oy, z + this.oz, r, this.n(name), o); return this; }
  cylinder(x, y, a, b, r, name, o) { this.w.cylinder(x + this.ox, y + this.oy, a + this.oz, b + this.oz, r, this.n(name), o); return this; }
  ball(x, y, z, r, name, o) { this.w.ball(x + this.ox, y + this.oy, z + this.oz, r, this.n(name), o); return this; }
  lantern(x, y, z, o) { this.w.lantern(x + this.ox, y + this.oy, z + this.oz, o); return this; }
  lamppost(x, y, z, t, o) { this.w.lamppost(x + this.ox, y + this.oy, z + this.oz, t, o); return this; }
  light(x, y, z, o) { this.w.light(x + this.ox, y + this.oy, z + this.oz, o); return this; }
  tree(x, y, z, o) { this.w.tree(x + this.ox, y + this.oy, z + this.oz, o); return this; }
  gable(a, b, c, d, z, o) { this.w.gableRoof(a + this.ox, b + this.oy, c + this.ox, d + this.oy, z + this.oz, o); return this; }
  spire(a, b, c, d, z, o) { this.w.spire(a + this.ox, b + this.oy, c + this.ox, d + this.oy, z + this.oz, o); return this; }
  /** Makes the ground; returns ground(x, y) in the plot's own numbers. */
  island(o = {}) { const { cx = 0, cy = 0, ...rest } = o; this.g = this.w.island({ ...rest, x: this.ox + cx, y: this.oy + cy, z: this.oz }); return (this.ground = (x, y) => { const z = this.g(x + this.ox, y + this.oy); return z === null ? null : z - this.oz; }); }
  path(points, material, o) { this.w.path(this.g, points.map(([x, y]) => [x + this.ox, y + this.oy]), material, o); return this; }
  pond(x, y, r, o) { return this.w.pond(this.g, x + this.ox, y + this.oy, r, o).map(([a, b, c]) => [a - this.ox, b - this.oy, c - this.oz]); }
  scatter(what, chance, o) { this.w.scatter(this.g, what, chance, o); return this; }
  hangings(chance, seed) { this.w.hangings(this.g, chance, seed); return this; }
  fine(name) { return new Fine(this, name); }
}

/** Shapes drawn freely in sixteenths of a block and cut into cells at the end. Numbers are in blocks. */
class Fine {
  constructor(plot, name) { this.p = plot; this.name = name; this.cells = new Map(); }
  dot(X, Y, Z, paint) { const x = X >> 4, y = Y >> 4, z = Z >> 4, k = `${x},${y},${z}`; let c = this.cells.get(k); if (!c) this.cells.set(k, (c = { at: [x, y, z], v: new Map() })); const i = (X & 15) + 16 * ((Y & 15) + 16 * (Z & 15)); if (paint) c.v.set(i, paint); else c.v.delete(i); return this; }
  /** Fills a box, asking paint(x, y, z) for each small cube, with x, y, z in blocks at its middle. */
  fill(x0, y0, z0, x1, y1, z1, paint) { const lo = [x0, y0, z0].map((v) => Math.floor(v * 16)), hi = [x1, y1, z1].map((v) => Math.ceil(v * 16)); for (let Z = lo[2]; Z < hi[2]; Z++) for (let Y = lo[1]; Y < hi[1]; Y++) for (let X = lo[0]; X < hi[0]; X++) { const q = typeof paint === "function" ? paint((X + 0.5) / 16, (Y + 0.5) / 16, (Z + 0.5) / 16, X, Y, Z) : paint; if (q) this.dot(X, Y, Z, q); } return this; }
  /** A bead: a small cube or ball of radius r (blocks). */
  bead(x, y, z, r, paint, round = false) { return this.fill(x - r, y - r, z - r, x + r, y + r, z + r, (a, b, c, X, Y, Z) => (round && Math.hypot(a - x, b - y, c - z) > r ? 0 : typeof paint === "function" ? paint(a, b, c, X, Y, Z) : paint)); }
  /** A straight rod. */
  rod(a, b, r, paint) { const n = Math.ceil(Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) * 16); for (let i = 0; i <= n; i++) { const t = i / n, p = a.map((v, k) => v + (b[k] - v) * t); if (r <= 0.04) this.dot(...p.map((v) => Math.floor(v * 16)), typeof paint === "function" ? paint(t) : paint); else this.bead(...p, r, typeof paint === "function" ? paint(t) : paint); } return this; }
  /** A rope that sags; each(t, x, y, z, i) is called every `every` blocks along it. */
  rope(a, b, sag, { r = 0.04, paint = "#3a3029", every = 0, each = null } = {}) {
    const span = Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), at = (t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - 4 * sag * t * (1 - t)], n = Math.ceil(span * 20);
    for (let i = 0; i <= n; i++) { const p = at(i / n); if (r <= 0.04) this.dot(...p.map((v) => Math.floor(v * 16)), paint); else this.bead(...p, r, paint); }
    if (every && each) { const k = Math.max(1, Math.round(span / every)); for (let i = 1; i < k; i++) each(i / k, ...at(i / k), i); }
    return at;
  }
  /** Puts it all into the world, leaving out cells that are already taken unless `over`. */
  done({ over = false } = {}) { for (const { at, v } of this.cells.values()) { if (!v.size || (!over && this.p.has(...at))) continue; const name = `${this.name}:${at.join(",")}`; defineShape(name, (x, y, z) => v.get(x + 16 * (y + 16 * z)) ?? 0); this.p.set(...at, name); } return this; }
}

const GOLD = { c: "#e0aa44", metal: true, rough: 0.3 }, GOLD_DARK = { c: "#a87422", metal: true, rough: 0.35 }, IRON = { c: "#2b2e37", metal: true, rough: 0.5 };
const bulb = (group, glow = 6, colour = "#ffc070") => ({ c: "#a07a48", glow, glowColour: colour, lamp: true, group });
const lampShape = (x, y, z) => { const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5), d = Math.max(dx, dy), h = z - 4; if (h < 0) return 0; if (h === 0 || h === 7) return d < 3 ? IRON : 0; if (h < 7) return dx > 1.9 && dy > 1.9 && d < 3 ? IRON : d < 2 ? { c: "#a07a48", glow: 6, glowColour: "#ffc070", lamp: true } : 0; if (h === 8) return d < 2 ? IRON : 0; return d < 1 ? IRON : 0; };
const LAMP = defineShape("archLamp", lampShape, { light: { at: [0.5, 0.5, 0.46], radius: 0.17, power: 7, colour: "#ffb557", group: 1 } });
/** One plan for two halls: `flip` swaps x and y, so u runs along the hall and v across it. */
const turn = (p, flip) => {
  const D = flip ? { "u+": "s", "u-": "n", "v+": "e", "v-": "w" } : { "u+": "e", "u-": "w", "v+": "s", "v-": "n" };
  return { d: (...k) => k.map((q) => D[q]).join(""), set: (u, v, z, n) => (flip ? p.set(v, u, z, n) : p.set(u, v, z, n)), add: (u, v, z, n) => (flip ? p.add(v, u, z, n) : p.add(u, v, z, n)), box: (a, b, c, d, e, f, n, o) => (flip ? p.box(b, a, c, e, d, f, n, o) : p.box(a, b, c, d, e, f, n, o)), light: (u, v, z, o) => (flip ? p.light(v, u, z, o) : p.light(u, v, z, o)), at: (u, v, z) => (flip ? [v, u, z] : [u, v, z]), roof: (u0, v0, u1, v1, z, o) => (flip ? p.gable(v0, u0, v1, u1, z, { ...o, ridge: "y" }) : p.gable(u0, v0, u1, v1, z, { ...o, ridge: "x" })) };
};

/* ── The main island: two halls and a lantern tower round a plaza ─────── */

const STONE = "hewn", TRIM = "darkHewn", TILE = "tealTiles";

function hall(p, flip) {
  const t = turn(p, flip), F = 3, E = 11; // F: floor height; E: the far wall
  t.box(-1, -9, F, E, -3, F + 5, STONE, { hollow: true }); t.box(-1, -9, F, E, -3, F, TRIM); t.box(-1, -9, F + 5, E, -3, F + 5, `${STONE}Carved`, { hollow: true });
  // the long front: three wide windows set back, with slim buttresses between them
  for (const a of [0, 4, 8]) {
    t.box(a, -3, F + 1, a + 2, -3, F + 4, null); t.box(a, -4, F + 1, a + 2, -4, F + 4, "window"); t.box(a, -3, F + 1, a + 2, -3, F + 1, slab(TRIM));
    t.set(a, -3, F + 4, stairs(STONE, t.d("u-"), { top: true })); t.set(a + 2, -3, F + 4, stairs(STONE, t.d("u+"), { top: true })); t.set(a + 1, -3, F + 4, slab(STONE, { top: true }));
    t.light(a + 1.5, -1.1, F + 2.8, { power: 8 });
  }
  for (const u of [3, 7, 11]) { t.box(u, -2, F, u, -2, F + 3, sheet(STONE, t.d("v-"), 9)); t.set(u, -2, F, STONE); t.set(u, -2, F + 1, stairs(TRIM, t.d("v-"))); }
  // the roof, with a dark edge under its open end and a gilded ridge
  t.roof(-1, -9, E, -3, F + 6, { material: TILE, gable: STONE });
  for (let i = 0; i < 4; i++) { t.set(E + 1, -10 + i, F + 4 + i, stairs("pinePlanks", t.d("v+"), { top: true })); t.set(E + 1, -2 - i, F + 4 + i, stairs("pinePlanks", t.d("v-"), { top: true })); }
  for (let u = 0; u <= E + 1; u++) t.set(u, -6, F + 9, slab(u % 4 === 1 ? "gold" : "goldTiles"));
  t.set(E + 1, -6, F + 10, post("gold", 2)); t.set(E + 1, -6, F + 9, "gold");
  // dormers over the windows
  for (const u of [3, 8]) { t.set(u, -2, F + 6, "window"); for (const q of [u - 1, u + 1]) { t.set(q, -2, F + 6, "pinePlanks"); t.set(q, -3, F + 6, TILE); } for (const v of [-2, -3]) { t.set(u - 1, v, F + 7, stairs(TILE, t.d("u+"))); t.set(u + 1, v, F + 7, stairs(TILE, t.d("u-"))); t.set(u, v, F + 7, TILE); t.set(u, v, F + 8, slab(TILE)); } t.set(u, -4, F + 8, slab(TILE)); t.light(u + 0.5, -0.4, F + 6.6, { power: 2 }); }
  // the end wall: a deep doorway under a hood, and a rose window standing proud of the gable
  t.box(E, -7, F, E, -5, F + 3, null); t.box(E - 1, -7, F, E - 1, -5, F + 2, "pinePlanks"); t.box(E - 1, -7, F + 2, E - 1, -5, F + 3, "window");
  t.set(E, -7, F + 3, stairs(STONE, t.d("v-"), { top: true })); t.set(E, -5, F + 3, stairs(STONE, t.d("v+"), { top: true }));
  for (const v of [-9, -3]) { t.box(E + 1, v, F, E + 1, v, F + 3, sheet(STONE, t.d("u-"), 9)); t.set(E + 1, v, F, STONE); t.set(E + 1, v, F + 1, stairs(TRIM, t.d("u-"))); }
  for (const v of [-8, -4]) t.set(E + 1, v, F + 2, LAMP), t.set(E + 1, v, F + 3, slab("pinePlanks", { top: true }));
  t.light(E + 2.2, -5.5, F + 3.2, { power: 7 });
  rose(p, t, E);
  // a long banner on either side of the inner corner
  cloth(p, t, -0.5, 7.7, 1.7, 3.9, "#9c2b2b");
}

/** A round window three blocks wide in the gable of a hall, standing out from the wall by a third of a block. */
function rose(p, t, E) {
  const f = p.fine("archRose"), glass = { a: ["#ffb24d", "#ffcb74"], b: ["#37c6bd", "#6fe6d3"], c: ["#ff8a5c", "#ffa877"] };
  for (let A = -3; A < 51; A++) for (let B = -3; B < 51; B++) {
    const x = A - 23.5, y = B - 23.5, r = Math.hypot(x, y), a = Math.atan2(y, x), petal = Math.abs(Math.sin(a * 4)), n = hash(A >> 1, B >> 1, 1, 7);
    if (r > 26.6) continue; let q, out = 7;
    if (r > 22) { q = r > 25 ? "#6c7382" : r > 23.4 ? "#b8bfcb" : "#949cab"; } else {
      const lead = petal < 0.16 * (12 / Math.max(6, r)) || Math.abs(r - 7) < 0.8 || Math.abs(r - 15.5) < 0.7; out = lead ? 5 : 4;
      const kind = r < 7 ? glass.a : r < 15.5 ? (Math.floor((a + Math.PI) / (Math.PI / 4)) % 2 ? glass.b : glass.a) : glass.c; q = lead ? "#262932" : { c: "#4a3a28", glow: r < 7 ? 2.4 : 1.5, glowColour: kind[n < 0.5 ? 0 : 1], group: 1, gloss: 0.1, rough: 0.1 };
    }
    for (let d = 0; d <= out; d++) { const [x0, y0, z0] = t.at((E + 1) * 16 + d, -7 * 16 + A, 8 * 16 + B - 4); f.dot(x0, y0, z0, d === out ? q : "#6c7382"); }
  }
  f.done(); t.light(E + 2.4, -5.5, 9.4, { power: 7, colour: "#ffc27a" });
}

/** A long hanging cloth with a gilded diamond, against the long wall of a hall: middle at u, top at z. */
function cloth(p, t, u, z, wide, tall, colour, v = -2, name = "archCloth") {
  const f = p.fine(name), W = Math.round(wide * 16), H = Math.round(tall * 16), dim = (k) => "#" + [1, 3, 5].map((i) => Math.min(255, Math.round(parseInt(colour.slice(i, i + 2), 16) * k)).toString(16).padStart(2, "0")).join("");
  for (let A = 0; A < W; A++) for (let B = 0; B < H; B++) {
    const x = A - (W - 1) / 2, notch = Math.abs(x) * 0.55; if (B < 7 - notch) continue; const wave = 1 + Math.round(Math.sin(A * 0.55 + B * 0.1) * 0.9 + 0.5), m = Math.abs(x) + Math.abs(B - H * 0.6) * 0.8, edge = Math.abs(x) > W / 2 - 2.4;
    const q = edge ? "#d9a441" : m < 7.5 && m > 4.6 ? "#e8bb58" : m < 2.4 ? "#e8bb58" : wave > 1 ? dim(1.12) : dim(0.88);
    const [x0, y0, z0] = t.at(Math.round(u * 16 - W / 2) + A, v * 16 + wave, Math.round(z * 16) - H + B); f.dot(x0, y0, z0, q);
  }
  for (let A = -2; A < W + 2; A++) for (const [d, e] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const [x0, y0, z0] = t.at(Math.round(u * 16 - W / 2) + A, v * 16 + d + 1, Math.round(z * 16) + e); f.dot(x0, y0, z0, "#a87422"); }
  f.done();
}

function tower(p) {
  const F = 3, [a, b] = [-8, -2]; // seven blocks square, corners standing proud of the walls between them
  p.box(a - 1, a - 1, F, b + 1, b + 1, F, TRIM);
  p.box(a, a, F, b, b, 21, STONE, { hollow: true });
  for (let z = 14; z <= 20; z++) for (let i = a + 1; i < b; i++) { p.set(i, b, z, null); p.set(b, i, z, null); p.set(i, b - 1, z, STONE); p.set(b - 1, i, z, STONE); }
  for (const [x, y] of [[a, b], [b, b], [b, a]]) p.box(x, y, 13, x, y, 21, `${STONE}Pillar`);
  // tall slots of light in both open faces
  for (const [q, h] of [[-6, 18], [-5, 19], [-4, 18]]) { p.box(q, b - 1, 15, q, b - 1, h, "window"); p.box(b - 1, q, 15, b - 1, q, h, "window"); }
  for (let i = a; i <= b; i++) { p.set(i, b + 1, 13, slab(TRIM)); p.set(b + 1, i, 13, slab(TRIM)); p.set(i, b, 14, i === a || i === b ? `${STONE}Pillar` : stairs(TRIM, "n")); p.set(b, i, 14, i === a || i === b ? `${STONE}Pillar` : stairs(TRIM, "w")); }
  for (const [d, f1] of [[a + 1, "w"], [b - 1, "e"]]) p.set(d, b, 20, stairs(STONE, f1, { top: true })); for (const [d, f1] of [[a + 1, "n"], [b - 1, "s"]]) p.set(b, d, 20, stairs(STONE, f1, { top: true }));
  for (let i = a + 2; i < b - 1; i++) { p.set(i, b, 20, slab(STONE, { top: true })); p.set(b, i, 20, slab(STONE, { top: true })); }
  p.light(-4.5, 0.2, 17, { power: 9 }); p.light(0.2, -4.5, 17, { power: 9 });
  // the gallery on its brackets
  for (let i = a - 1; i <= b + 1; i++) { const m = i % 2 === 0; p.set(i, b + 1, 21, m ? stairs(TRIM, "n", { top: true }) : null); p.set(b + 1, i, 21, m ? stairs(TRIM, "w", { top: true }) : null); }
  p.box(a - 1, a - 1, 22, b + 1, b + 1, 22, `${STONE}Plate`); for (let i = a - 1; i <= b + 1; i++) for (const q of [a - 1, b + 1]) { p.set(i, q, 23, wall(TRIM)); p.set(q, i, 23, wall(TRIM)); }
  for (const [x, y] of [[a - 1, b + 1], [b + 1, a - 1]]) p.lantern(x, y, 24);
  // the lantern room: open arches on stone corners; before the light itself only a slim gilded post
  for (const [x, y] of [[a, a], [a, b], [b, a], [b, b]]) { p.box(x, y, 23, x, y, 27, x === b && y === b ? post("gold", 2) : `${STONE}Pillar`); p.set(x, y, 28, "goldRiveted"); }
  for (let i = a + 1; i < b; i++) for (const [x, y, lo, hi] of [[i, a, "w", "e"], [i, b, "w", "e"], [a, i, "n", "s"], [b, i, "n", "s"]]) { p.set(x, y, 28, `${STONE}Carved`); if (i === a + 1) p.set(x, y, 27, stairs(STONE, lo, { top: true })); else if (i === b - 1) p.set(x, y, 27, stairs(STONE, hi, { top: true })); }
  greatLantern(p);
  // the spire: a broad skirt, then steep to a gold tip
  let z = 29; for (const [r, rows] of [[5, 1], [4, 1], [3, 2], [2, 2], [1, 2], [0, 1]]) { const c = -5; for (let k = 0; k < rows; k++, z++) for (let x = c - r; x <= c + r; x++) for (let y = c - r; y <= c + r; y++) { const e = x === c + r, w0 = x === c - r, s0 = y === c + r, n0 = y === c - r; if (!(e || w0 || s0 || n0)) continue; if (r === 0) { p.set(x, y, z, k === rows - 1 ? "gold" : TILE); continue; } const corner = (n0 || s0) && (e || w0), m = corner ? "goldTiles" : TILE; p.set(x, y, z, k === rows - 1 ? stairs(m, `${n0 ? "s" : s0 ? "n" : ""}${w0 ? "e" : e ? "w" : ""}`) : m); } }
  for (const flip of [false, true]) { const t = turn(p, flip); t.set(-5, -1, 31, "window"); for (const q of [-6, -4]) { t.set(q, -1, 31, "pinePlanks"); t.set(q, -1, 32, stairs(TILE, t.d(q < -5 ? "u+" : "u-"))); t.set(q, -2, 32, TILE); } t.set(-5, -1, 32, TILE); t.set(-5, -1, 33, slab("goldTiles")); t.set(-5, -2, 33, TILE); t.light(-4.5, 0.6, 31.6, { power: 3 }); }
  p.box(-9, -9, 29, -1, -1, 29, TRIM); for (let i = -10; i <= 0; i++) { p.set(i, 0, 28, i % 2 ? null : stairs("pinePlanks", "n", { top: true })); p.set(0, i, 28, i % 2 ? null : stairs("pinePlanks", "w", { top: true })); }
  p.set(-5, -5, z, post("gold", 2)); p.set(-5, -5, z + 1, post("gold", 1));
}

/** The light everybody steers by: a gilded cage as tall as four men round a white-hot heart. */
function greatLantern(p) {
  const f = p.fine("archLantern"), cx = -4.5, cy = -4.5, z0 = 23.25, z1 = 27.5;
  f.fill(cx - 2.1, cy - 2.1, 23, cx + 2.1, cy + 2.1, 28, (x, y, z) => {
    const dx = Math.abs(x - cx), dy = Math.abs(y - cy), d = Math.max(dx, dy, (dx + dy) * 0.74), r = 1.95 - Math.max(0, z - 26.5) * 0.8 - Math.max(0, 23.9 - z) * 0.7;
    if (z < z0) return d < 1.4 ? GOLD_DARK : 0; if (z > z1) return d < 0.7 ? GOLD : 0;
    if (d > r || d < r - 0.24) return 0;
    const rib = Math.abs(dx - dy) < 0.1 || dx < 0.1 || dy < 0.1, ring = z < 23.42 || z > 27.3 || Math.abs(z - 24.55) < 0.07 || Math.abs(z - 26.1) < 0.07;
    if (rib || ring) return d > r - 0.12 ? GOLD : 0; if (d > r - 0.12) return 0;
    const hot = clamp(1 - Math.abs(z - 25.3) / 2.4); return { c: "#a07a48", glow: Math.round((2.4 + hot * hot * 4.8) * 4) / 4, glowColour: hot > 0.72 ? "#ffd08a" : "#ffac4a", lamp: true, group: 1 };
  });
  f.done({ over: true });
  for (const [x, y] of [[2.5, 0], [0, 2.5], [-2.5, 0], [0, -2.5]]) p.light(cx + x, cy + y, 25.4, { power: 54, radius: 0.5, colour: "#ffad50" });
}

/** A string of small lamps between two hooks, sagging in the middle. */
function lampString(p, name, a, b, sag, group, { every = 1.5, glow = 6, colour = "#ffc070", power = 0, size = 0.1, drop = 0.16, cabin = null } = {}) {
  const f = p.fine(name), at = f.rope(a, b, sag, { every, each: (t, x, y, z, i) => { f.dot(...[x, y, z - 0.07].map((v) => Math.floor(v * 16)), IRON); f.bead(x, y, z - drop, size, bulb(group, glow, colour), true); if (power && i % 3 === 1) p.light(x, y, z - drop - 0.35, { power, group, radius: 0.2, colour }); } }); if (cabin !== null) gondola(p, f, ...at(cabin), group); f.done();
}

function fountain(p, x, y, z) {
  for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const d = Math.hypot(a, b); if (d < 2.3) p.set(x + a, y + b, z, "water"), p.set(x + a, y + b, z - 1, "tealTiles"); else if (d < 3.2) p.set(x + a, y + b, z, layer((a + b) % 2 ? "hewnPlate" : "hewn", 12)); }
  p.set(x, y, z, "hewnPillar"); p.set(x, y, z + 1, "hewnPillar");
  const f = p.fine("archFountain"), c = [x + 0.5, y + 0.5, z + 2];
  f.fill(c[0] - 1.05, c[1] - 1.05, c[2], c[0] + 1.05, c[1] + 1.05, c[2] + 1.1, (a, b, h) => { const r = Math.hypot(a - c[0], b - c[1]), k = h - c[2]; if (k < 0.36) return r < 0.35 + k * 1.6 && (r > 0.2 + k * 1.6 || k < 0.12) ? (k > 0.28 ? GOLD : "#949cab") : 0; if (k < 0.4) return r < 0.8 ? { c: "#5ea3cc", gloss: 0.3, rough: 0.15 } : 0; return r < 0.13 ? "#cfe6f2" : 0; });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2 + 0.2; for (let k = 0; k < 40; k++) { const t = k / 40, r = 0.9 + t * 0.75, h = 2.35 + 0.35 * Math.sin(t * Math.PI * 0.9) - t * t * 2.1; if (h > 0.9 && hash(i, k, 3, 4) < 0.8) f.dot(...[c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r, z + h].map((v) => Math.floor(v * 16)), ["#8cc4e0", "#d3edf8", "#b4dcf0"][k % 3]); } }
  f.done();
}

/** Small paper lights drifting on a pond. */
function floats(p, name, pool, group, every = 5) {
  const f = p.fine(name); pool.forEach(([x, y, z], i) => { if ((x * 5 + y * 3 + 300) % every !== 0 || p.has(x, y, z + 1)) return; const a = x + 0.25 + hash(x, y, 1, 3) * 0.3, b = y + 0.25 + hash(x, y, 2, 3) * 0.3; f.fill(a, b, z + 1 - 0.12, a + 0.32, b + 0.32, z + 1.26, (u, v, h) => (h < z + 0.96 ? "#6c513a" : { c: "#a07a48", glow: 4.6, glowColour: "#ffb050", lamp: true, group })); if (i % 2 === 0) p.light(a + 0.16, b + 0.16, z + 1.6, { power: 2.2, group, radius: 0.15 }); }); f.done();
}

/** Fireflies over open ground: tiny warm sparks on the given switch. */
function fireflies(p, name, group, count, { high = 3.2, colour = "#ffd98a", seed = 5 } = {}) {
  const cells = p.g.cells(), f = p.fine(name); for (let i = 0; i < count; i++) { const c = cells[Math.floor(hash(i, 1, seed, 41) * cells.length)], x = c.x - p.ox + hash(i, 2, seed, 41), y = c.y - p.oy + hash(i, 3, seed, 41), z = c.z - p.oz + 0.5 + hash(i, 4, seed, 41) * high; if (p.has(Math.floor(x), Math.floor(y), Math.floor(z))) continue; const q = { c: "#59658a", glow: 3 + Math.floor(hash(i, 5, seed, 41) * 5), glowColour: colour, group }; f.dot(Math.floor(x * 16), Math.floor(y * 16), Math.floor(z * 16), q); if (hash(i, 6, seed, 41) < 0.5) f.dot(Math.floor(x * 16) + 1, Math.floor(y * 16), Math.floor(z * 16), q); } f.done();
}

/** A round clipped bush. */
function bush(p, x, y, z, big = false, leaf = "leaf") { p.add(x, y, z, leaf); if (big) for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1]]) p.add(x + a, y + b, z + c, leaf); }

/** A line of small cloth flags. */
function pennants(p, name, a, b, sag, colours) { const f = p.fine(name); f.rope(a, b, sag, { every: 0.62, each: (t, x, y, z, i) => { const c = colours[i % colours.length], dx = b[0] - a[0], dy = b[1] - a[1], n = Math.hypot(dx, dy); for (let k = -4; k <= 4; k++) for (let h = 1; h < 8 - Math.abs(k) * 1.5; h++) f.dot(Math.floor((x + (dx / n) * k * 0.055) * 16), Math.floor((y + (dy / n) * k * 0.055) * 16), Math.floor(z * 16) - h, c); } }); f.done(); }

/** A cellar cut into the cliff under the rim: a timbered mouth two blocks wide in the +y face at y, a landing on struts, a ladder. */
function cellar(p, x, y, z) {
  p.box(x - 2, y - 4, z - 2, x + 3, y, z + 4, (a, b, c) => p.get(a, b, c) ?? "rock"); p.box(x, y - 3, z, x + 1, y, z + 2, null); p.box(x, y - 4, z, x + 1, y - 4, z + 2, "window"); p.box(x, y - 3, z - 1, x + 1, y, z - 1, "oakPlanks");
  for (const a of [x - 1, x + 2]) p.box(a, y, z, a, y, z + 2, "pineLog"); p.box(x - 1, y, z + 3, x + 2, y, z + 3, "pineLogX"); for (let a = x - 1; a <= x + 2; a++) p.set(a, y + 1, z + 3, stairs("shingles", "n"));
  p.box(x - 1, y + 1, z - 1, x + 2, y + 2, z - 1, "oakPlanks"); for (let a = x - 1; a <= x + 2; a++) p.set(a, y + 2, z, fence("oakPlanks")); for (const a of [x - 1, x + 2]) for (let k = 0; k < 2; k++) p.set(a, y + 2 - k, z - 2 - k, stairs("pinePlanks", "n", { top: true }));
  for (let h = z; h <= 1; h++) p.set(x + 2, y + 1, h, "ladder:n"); p.set(x - 1, y + 1, z, "barrel"); p.set(x - 1, y + 1, z + 2, LAMP); p.light(x + 1, y + 2.6, z + 2.2, { power: 10 }); p.light(x + 1, y - 1.4, z + 1.8, { power: 6 });
}

/** A market stall: counter, four poles, a striped awning, a lamp. `side` is the way it faces. */
function stall(p, x, y, z, side, stripes, goods) {
  const alongX = side === "s" || side === "n", W = alongX ? [3, 2] : [2, 3], [a, b] = W;
  for (const [i, j] of [[0, 0], [a - 1, 0], [0, b - 1], [a - 1, b - 1]]) p.box(x + i, y + j, z, x + i, y + j, z + 2, post("oakLog", 1));
  for (let i = 0; i < a; i++) for (let j = 0; j < b; j++) { const front = side === "s" ? j === b - 1 : side === "e" ? i === a - 1 : false; p.set(x + i, y + j, z + 3, front ? slope(stripes, side === "s" ? "n" : "w", 0, 10) : slope(stripes, side === "s" ? "n" : "w", 10, 16)); if (front) p.set(x + i, y + j, z, goods[(i + j) % goods.length]); }
  p.set(x + (alongX ? 1 : 0), y + (alongX ? 0 : 1), z + 2, LAMP);
}

/** A small timber-framed house. Doors and windows on the +y and +x sides. */
function cottage(p, x0, y0, x1, y1, z, { high = 4, roof = "redTiles", ridge = "x", wall: skin = "clayWhite", base = "cobble", frame = "pineLog", smoke = null, windows = [], door = null, glare = 5.5 } = {}) {
  p.box(x0, y0, z, x1, y1, z, base); p.box(x0, y0, z + 1, x1, y1, z + high - 1, skin, { hollow: true }); p.box(x0 + 1, y0 + 1, z + 1, x1 - 1, y1 - 1, z + high - 1, null);
  for (const [x, y] of [[x0, y0], [x1, y0], [x0, y1], [x1, y1]]) p.box(x, y, z + 1, x, y, z + high - 1, frame);
  p.box(x0 + 1, y1, z + high - 1, x1 - 1, y1, z + high - 1, `${frame}X`); p.box(x1, y0 + 1, z + high - 1, x1, y1 - 1, z + high - 1, `${frame}Y`);
  for (const [x, y, h = 2] of windows) { p.set(x, y, z + h, "window"); if (y === y1) p.light(x + 0.5, y + 2.1, z + h + 0.6, { power: glare }); else p.light(x + 2.1, y + 0.5, z + h + 0.6, { power: glare }); }
  if (door) { const [x, y, side] = door; p.set(x, y, z, "oakPlanks"); p.set(x, y, z + 1, `door:${side}`); p.set(x, y, z + 2, `door:${side}`); }
  p.gable(x0, y0, x1, y1, z + high, { material: roof, ridge, gable: skin });
  if (smoke) { const [x, y] = smoke; p.box(x, y, z + high - 1, x, y, z + high + 4, "brick"); p.set(x, y, z + high + 5, wall("brick")); }
}

function mainIsland(w, G = { heart: 1, rest: 2 }) {
  const p = new Plot(w), g = p.island({ cx: 2, cy: 2, radius: 19, depth: 17, hills: 1.1, ragged: 0.5, flat: [{ x: -1, y: -1, r: 16.5 }, { x: 11, y: -7, r: 5 }, { x: -7, y: 12, r: 5 }] });
  const square = (x, y) => Math.max(x, y), plaza = (x, y) => x >= -3 && y >= -3 && square(x, y) <= 9, wings = (x, y) => (x >= -10 && x <= 13 && y >= -11 && y <= -1) || (y >= -10 && y <= 13 && x >= -11 && x <= -1);
  // the terrace: two courses of stone and a paved top; broad steps lead down from the plaza on both open sides
  for (let x = -12; x <= 17; x++) for (let y = -12; y <= 17; y++) {
    if (g(x, y) === null) continue;
    if (plaza(x, y) || wings(x, y)) {
      p.box(x, y, 1, x, y, 2, (a, b, c) => (hash(a, b, c, 5) < 0.2 ? `${STONE}Mossy` : STONE)); const d = Math.hypot(x - 4, y - 4), ring = Math.round(d);
      p.set(x, y, 2, wings(x, y) ? (x === 13 || y === 13 ? `${STONE}Plate` : STONE) : square(x, y) === 9 ? `${STONE}Plate` : ring === 5 ? "warmHewnPlate" : ring === 7 ? "darkHewnPlate" : (x + y) % 2 ? "hewnPlate" : "warmHewn");
    } else if (x >= 0 && y >= 0 && square(x, y) <= 12) { const k = square(x, y) - 10; if (k < 2) p.set(x, y, 1, `${STONE}Plate`); if (k === 0) p.set(x, y, 2, slab(`${STONE}Plate`)); if (k === 2) p.set(x, y, 1, slab(`${STONE}Plate`)); }
  }
  // steps down from the two end doors
  for (const flip of [false, true]) { const t = turn(p, flip); for (let v = -8; v <= -4; v++) { t.set(14, v, 2, slab(`${STONE}Plate`)); t.set(14, v, 1, STONE); t.set(15, v, 1, `${STONE}Plate`); t.set(16, v, 1, slab(`${STONE}Plate`)); } }
  w.group(G.heart, () => {
    hall(p, false); hall(p, true); tower(p); fountain(p, 4, 4, 3);
    // strings of lamps over the plaza, hooked to the eaves and to two tall posts on the front corners
    for (const [x, y] of [[9, 0], [0, 9]]) { p.set(x, y, 3, post("darkHewn", 3)); p.box(x, y, 4, x, y, 8, post("blackIron", 1)); p.set(x, y, 9, post("gold", 1)); }
    const S = { power: 5, every: 1.35 };
    lampString(p, "archStringA", [5.5, -1.6, 8.4], [-1.6, 5.5, 8.4], 1.1, G.heart, S); lampString(p, "archStringB", [9.5, 0.5, 8.6], [0.5, 9.5, 8.6], 1.7, G.heart, S); lampString(p, "archStringC", [9.5, 0.5, 8.6], [-1.6, 1.5, 8.6], 1.3, G.heart, S); lampString(p, "archStringD", [0.5, 9.5, 8.6], [1.5, -1.6, 8.6], 1.3, G.heart, S);
    // long tables
    for (const [x, y] of [[1, 6], [6, 1]]) { const lx = x > y; for (let i = 0; i < 3; i++) p.set(x + (lx ? i : 0), y + (lx ? 0 : i) - (lx ? 0 : 1), 3, slab("oakPlanks", { top: true })); }
  });
  w.group(G.rest, () => {
    // a cottage at each end, a market along the lower path
    cottage(p, -9, 15, -4, 19, 1, { roof: "redTiles", ridge: "x", smoke: [-8, 16], windows: [[-7, 19], [-4, 17], [-4, 16]], door: [-5, 19, "s"], glare: 4.5 });
    cottage(p, 15, -10, 19, -5, 1, { high: 5, roof: "shingles", ridge: "y", wall: "warmHewn", base: "darkHewn", smoke: [16, -9], windows: [[19, -8], [19, -6, 3], [18, -5, 2], [18, -5, 3]], door: [16, -5, "s"], glare: 7 });
    stall(p, 3, 15, 1, "s", "stripesRed", ["crate", "barrel", "pumpkin"]); stall(p, 15, 2, 1, "e", "stripesTeal", ["barrel", "crate", "hay"]); stall(p, -1, 16, 1, "s", "stripesAmber", ["hay", "crate", "crate"]);
    for (const [x, y] of [[13, 0], [0, 13]]) { p.box(x, y, 1, x, y, 2, TRIM); p.lantern(x, y, 3); }
    cellar(p, 16, 18, -5);
    const M = { power: 6, every: 1.3, size: 0.12, glow: 7 }; for (const [x, y] of [[9, 18], [-2, 20], [18, 4], [19, -2]]) if (g(x, y) !== null && !p.has(x, y, g(x, y))) { p.box(x, y, g(x, y), x, y, g(x, y) + 4, post("oakLog", 1)); }
    lampString(p, "archMarketA", [-3.4, 18.5, 5.4], [3.5, 18.6, 5.2], 1, G.rest, M); lampString(p, "archMarketB", [3.5, 18.6, 5.2], [9.5, 18.5, 5.6], 0.9, G.rest, M); p.box(3, 18, g(3, 18) ?? 1, 3, 18, 4, post("oakLog", 1)); lampString(p, "archMarketC", [18.6, -4.4, 6.2], [18.5, 4.5, 4.8], 1.1, G.rest, M);
    
    for (const [x, y] of [[18, 4], [9, 18], [15, 9]]) if (g(x, y) !== null) p.lamppost(x, y, g(x, y), 2);
  });
  p.path([[13, 6], [16, 6], [16, 10], [21, 10]], "path", { wide: 2 }); p.path([[6, 13], [6, 22]], "path", { wide: 2 });
  const pool = p.pond(13.5, 14.5, 2.6, { depth: 2, floor: "gravel", rim: "mossCobble" }); rimFall(p, pool, 13, 15); floats(p, "archFloat", pool.filter(([x, y]) => p.get(x, y, pool[0][2]) === "water"), G.rest, 4);
  for (const [x, y, k, t] of [[-13, 8, "pine", 9], [-12, 12, "pine", 7], [9, -14, "pine", 9], [13, -13, "pine", 8], [20, -1, "oak", 5], [-12, 17, "oak", 5], [21, 3, "birch", 4]]) if (g(x, y) !== null) p.tree(x, y, g(x, y), { kind: k, tall: t });
  // hedges along the terrace, flags from the halls to the cottages, fireflies over the grass
  for (const [x, y, b] of [[14, -1, 1], [-1, 14, 1], [14, 1, 0], [1, 14, 0], [13, 10, 0], [13, 11, 1], [10, 13, 0], [12, 13, 0], [20, 9, 0], [19, -3, 1], [-3, 19, 1], [2, 19, 0], [-11, 14, 1], [13, 9, 0], [21, -1, 1]]) if (g(x, y) !== null) bush(p, x, y, g(x, y), !!b, b ? "leaf" : hash(x, y, 1, 8) < 0.5 ? "leaf" : "birchLeaf");
  pennants(p, "archFlagA", [12.6, -2.6, 7.4], [15.2, -4.4, 7.2], 0.35, ["#b23a34", "#e6dcc3", "#2c8b8c", "#d8912e"]); pennants(p, "archFlagB", [-2.6, 12.6, 7.4], [-4.4, 15.4, 6.2], 0.35, ["#d8912e", "#2c8b8c", "#e6dcc3", "#b23a34"]);
  p.scatter(["grass", "grass", "grass", "flowerWhite", "flowerYellow"], 0.3); p.hangings(0.35); fireflies(p, "archFly", G.rest, 46);
  return p;
}

/* ── The nearer islands ───────────────────────────────────────────────── */

/** The gate: a ring of stone with a pool of light standing in it, among violet grass and crystals. */
function gateIsle(p, G) {
  const g = p.island({ radius: 5.6, depth: 8, hills: 0.6, ragged: 0.4, top: "violetTurf", core: "deep", ores: 0.03, flat: [{ x: 0, y: 0, r: 4.7 }] });
  // steps and a plinth
  p.box(-2, -3, 1, 0, 3, 1, "darkHewn"); p.box(1, -2, 1, 1, 2, 1, slab("darkHewnPlate")); for (const y of [-3, 3]) { p.box(-1, y, 2, -1, y, 2, "darkHewnCarved"); }
  const f = p.fine("archGate"), cy = 0.5, cz = 4.75, R = 3.1, r0 = 2.3;
  f.fill(-1.05, cy - R - 0.2, 1.9, 0.05, cy + R + 0.2, cz + R + 0.2, (x, y, z, X, Y, Z) => {
    const a = y - cy, b = z - cz, r = Math.hypot(a, b), t = Math.atan2(b, a), dx = Math.abs(x + 0.5), seg = ((t / Math.PI) * 9 + 18) % 1, k = Math.floor((t / Math.PI) * 9 + 18), n = hash(X >> 1, Y >> 1, Z >> 1, 3);
    if (r > R || dx > 0.5) return 0;
    if (r >= r0) { const band = r > r0 + 0.2 && r < R - 0.16; if (dx > (band ? 0.42 : 0.5)) return 0; if (seg < 0.05) return "#1c2029"; if (band && dx > 0.36 && Math.abs(seg - 0.52) < 0.13 && Math.abs(r - (r0 + R) / 2) < 0.12) return { c: "#7a55c0", glow: 1.6, glowColour: "#a77cff", group: G }; return ["#3a4150", "#464e5f", "#404857", "#566073"][Math.floor((hash(k, 1, 1, 5) * 0.7 + n * 0.3) * 4)]; }
    if (dx > 0.1) return 0;
    const wob = smoothNoise(a * 2.1 + 40, b * 2.1 + 40, 382), arm = 0.5 + 0.5 * Math.sin(t * 3 - r * 3.4 + wob * 3.2), rim = Math.exp(-(r0 - r) * 4.2), heart = Math.exp(-r * 2.6), v = Math.min(1, arm * arm * 0.62 * (0.35 + r / r0 * 0.65) + wob * 0.16 + rim * 0.5 + heart * 0.75), spark = hash(Y, Z, 4, 9) < 0.012;
    return { c: ["#1d4658", "#2a6474", "#3f8a90", "#6cbcb6"][Math.min(3, Math.floor(v * 4))], glow: spark ? 5 : Math.round((0.22 + v * v * 2.5) * 6) / 6, glowColour: spark ? "#e8fffb" : v > 0.78 ? "#9dfbea" : v > 0.5 ? "#36d6cc" : v > 0.3 ? "#1fa3c0" : "#2368b8", group: G, gloss: 0.4, rough: 0.12 };
  });
  f.done({ over: true });
  p.light(1.8, 0.5, 4.4, { power: 20, colour: "#4fdcd4", radius: 1 }); p.light(-2.4, 0.5, 4.6, { power: 10, colour: "#59e0d6", radius: 1 });
  // crystals leaning out of the ground
  const c = p.fine("archShard"), shard = (x, y, z, tall, wide, lx, ly) => c.fill(x - 2.2, y - 2.2, z - 0.4, x + 2.2, y + 2.2, z + tall + 0.2, (a, b, h, X, Y, Z) => { const k = (h - z) / tall; if (k < -0.2 || k > 1) return 0; const dx = a - x - lx * k, dy = b - y - ly * k, w = wide * (k > 0.72 ? (1 - k) / 0.28 : 1), d = Math.max(Math.abs(dx), Math.abs(dy), (Math.abs(dx) + Math.abs(dy)) * 0.72); if (d > w) return 0; const face = dx > dy ? 1 : 0, vein = smoothNoise3(X / 5, Y / 5, Z / 9, 7); return { c: ["#5a3a9a", "#7a55c0", "#9a78da", "#c3a8f4"][Math.max(0, Math.min(3, Math.floor(vein * 2.4 + face * 0.8 + k * 0.9)))], gloss: 0.35, rough: 0.12, glow: vein > 0.55 ? 1.5 : 0.5, glowColour: "#9a6cff", group: G }; });
  shard(-2.6, -3.4, 1, 5.2, 0.75, -0.5, -0.9); shard(-1.4, -4.3, 1, 3.4, 0.55, 0.3, -1); shard(-3.7, -2.6, 1, 3.2, 0.5, -1, 0.1); shard(-3, 4.2, 1, 3.6, 0.6, -0.6, 0.8); shard(-2, 4.9, 1, 2.2, 0.42, 0.4, 0.6); shard(3.2, -2.6, 1, 1.7, 0.36, 0.5, -0.4); c.done();
  p.light(-0.9, -2.6, 2.4, { power: 5, colour: "#9a6cff" }); p.light(-1.4, 4.4, 2.6, { power: 4, colour: "#9a6cff" });
  p.path([[2, 0], [3, 0], [3, -3], [0, -5]], "gravel"); for (const [x, y] of [[2, -3], [2, 3]]) if (g(x, y)) p.lamppost(x, y, g(x, y), 1);
  p.scatter(["grass", "flowerBlue", "flowerPink", "crystals"], 0.22); p.hangings(0.3); fireflies(p, "archMote", G, 26, { colour: "#8ff5e6", high: 5, seed: 9 });
  return p;
}

/** The garden: a pavilion by a pond, a red bridge, blossom. */
function gardenIsle(p, G) {
  const g = p.island({ radius: 6.8, wide: 1.08, depth: 4.6, hills: 0.6, ragged: 0.42, top: "moss", flat: [{ x: -1, y: -3, r: 3.6 }, { x: 1, y: 2, r: 4 }] });
  const pond = p.pond(1.6, 2.4, 3, { depth: 2, floor: "gravel" });
  // pavilion: a deck on stones, red posts, two tiers of tiles with turned-up corners
  const [x0, y0, x1, y1] = [-4, -6, 1, -2], M = "violetTiles";
  p.box(x0, y0, 1, x1, y1, 1, "darkHewn"); p.box(x0 + 1, y0 + 1, 1, x1 - 1, y1 - 1, 1, "cherryPlanks"); p.box(-2, y1 + 1, 1, -1, y1 + 1, 1, stairs("darkHewn", "n"));
  for (const x of [x0, x1]) for (const y of [y0, y1]) p.box(x, y, 2, x, y, 5, post("clothRed", 3)); for (const x of [-2.5]) { p.box(-3, y0, 2, 0, y0, 4, "clayWhite"); }
  p.box(-3, y0, 2, 0, y0, 4, (x) => (x === -3 || x === 0 ? "cherryLog" : "window"));
  for (let x = x0; x <= x1; x++) if (![-2, -1].includes(x)) p.add(x, y1, 2, fence("cherryPlanks")); for (let y = y0; y <= y1; y++) p.add(x1, y, 2, fence("cherryPlanks"));
  const skirt = (ax, ay, bx, by, z) => { for (let x = ax; x <= bx; x++) { p.set(x, ay, z, stairs(M, "s")); p.set(x, by, z, stairs(M, "n")); } for (let y = ay; y <= by; y++) { p.set(ax, y, z, stairs(M, "e")); p.set(bx, y, z, stairs(M, "w")); } for (const [x, y] of [[ax, ay], [bx, ay], [ax, by], [bx, by]]) p.set(x, y, z, M); };
  skirt(x0 - 1, y0 - 1, x1 + 1, y1 + 1, 6); skirt(x0, y0, x1, y1, 7); p.box(x0 + 1, y0 + 1, 7, x1 - 1, y1 - 1, 7, M);
  p.box(-3, -5, 8, 0, -3, 8, (x, y) => (x === -3 || x === 0 ? "cherryLog" : "window")); skirt(-4, -6, 1, -2, 9); skirt(-3, -5, 0, -3, 10); p.box(-2, -4, 10, -1, -4, 11, M); p.box(-2, -4, 11, -1, -4, 11, "goldTiles");
  // gilded eaves with small tabs, corners that curl up to a gold tip, and a finial
  const f = p.fine("archEave"), tile = ["#3b2f7a", "#4a3d92", "#5a4ca8"];
  const eave = (ax, ay, bx, by, z) => {
    const line = (u, h) => (h < z + 0.13 ? GOLD : (u * 2) % 1 > 0.3 && (u * 2) % 1 < 0.7 && h > z + 0.4 ? GOLD_DARK : 0);
    f.fill(ax, by + 1, z, bx + 1, by + 1.06, z + 0.5, (x, y, h) => line(x + 40, h)); f.fill(bx + 1, ay, z, bx + 1.06, by + 1, z + 0.5, (x, y, h) => line(y + 40, h));
    for (let x = ax; x <= bx; x += 0.5) f.fill(x + 0.16, by + 0.94, z - 0.2, x + 0.34, by + 1.06, z, GOLD_DARK); for (let y = ay; y <= by; y += 0.5) f.fill(bx + 0.94, y + 0.16, z - 0.2, bx + 1.06, y + 0.34, z, GOLD_DARK);
    for (const [x, y, a, b] of [[ax, ay, -1, -1], [bx, ay, 1, -1], [ax, by, -1, 1], [bx, by, 1, 1]]) for (let i = 0; i <= 24; i++) { const k = i / 24, out = 0.05 + k * 0.62, r = 0.36 * (1 - k) + 0.1; f.bead(x + 0.5 + a * out, y + 0.5 + b * out, z + 0.95 + k ** 1.7 * 1.05, r, k > 0.8 ? GOLD : tile[i % 3], true); }
  };
  eave(x0 - 1, y0 - 1, x1 + 1, y1 + 1, 6); eave(-4, -6, 1, -2, 9);
  f.fill(-1.5, -4, 12, -0.5, -3, 12.12, GOLD_DARK); for (const [h, r] of [[0.32, 0.32], [0.62, 0.2], [0.86, 0.26], [1.14, 0.15], [1.36, 0.19], [1.6, 0.1], [1.8, 0.07], [1.98, 0.05]]) f.bead(-1, -3.5, 12 + h, r, GOLD, true); f.done();
  for (const [x, y] of [[x0 - 1, y1 + 1], [x1 + 1, y1 + 1], [x1 + 1, y0 - 1]]) p.set(x, y, 5, "lampionRed"); p.set(-2, -4, 6, "lampionGold"); p.light(-1, -1.4, 4, { power: 7 }); p.light(-1, -0.6, 8.8, { power: 3 });
  // the red bridge
  const red = "clothRed"; for (let i = 0; i < 9; i++) { const x = -2 + i, z = [1, 1, 2, 2, 2, 2, 2, 1, 1][i], up = [0, 1, 0, 0, 0, 0, 0, -1, 0][i]; for (const y of [2, 3]) p.set(x, y, z, up > 0 ? stairs("cherryPlanks", "e") : up < 0 ? stairs("cherryPlanks", "w") : slab("cherryPlanks")); for (const y of [1, 4]) { if (i % 2 === 0) p.set(x, y, z, post(red, 2)); p.add(x, y, z, beam(red, "x", 13, 1)); } }
  for (const [x, y, z] of pond) if ((x * 7 + y * 3 + 200) % 5 === 0 && !p.has(x, y, z + 1)) p.set(x, y, z + 1, "lily"); floats(p, "archFloatG", pond, G, 4);
  p.tree(6, -3, g(6, -3) ?? 1, { kind: "blossom", tall: 5 }); p.tree(-6, 2, g(-6, 2) ?? 1, { kind: "blossom", tall: 4 });
  for (const [x, y] of [[-3, 5], [5, 5], [5, 0]]) if (g(x, y)) { p.set(x, y, g(x, y), post("darkHewn", 3)); p.lantern(x, y, g(x, y) + 1); p.set(x, y, g(x, y), "darkHewnPillar"); }
  p.path([[-8, -1], [-3, -1], [-3, 2]], "gravel"); p.path([[-1, -1], [-1, 1]], "gravel");
  p.scatter(["grass", "grass", "flowerPink", "flowerWhite"], 0.34); p.hangings(0.4); fireflies(p, "archGlowfly", G, 22, { seed: 14 });
  return p;
}

/** Sails of a mill, turned to face `az`, their arms at `turn` degrees. */
function sails(p, name, h, az, turn, R, group) {
  const f = p.fine(name), a = az * RAD, n = [Math.cos(a), Math.sin(a)], s = [-Math.sin(a), Math.cos(a)], e = R + 0.6;
  f.fill(h[0] - e, h[1] - e, h[2] - e, h[0] + e, h[1] + e, h[2] + e, (x, y, z) => {
    const X = x - h[0], Y = y - h[1], d = X * n[0] + Y * n[1]; if (d < -0.3 || d > 0.42) return 0; const u = X * s[0] + Y * s[1], v = z - h[2], r = Math.hypot(u, v); if (r > R + 0.2) return 0;
    if (r < 0.5) return d < 0.4 ? (r < 0.22 ? GOLD : "#4a3525") : 0;
    for (let i = 0; i < 4; i++) { const t = (turn + i * 90) * RAD, along = u * Math.cos(t) + v * Math.sin(t), off = -u * Math.sin(t) + v * Math.cos(t); if (along < 0) continue;
      if (Math.abs(off) < 0.13 && along < R && d > 0 && d < 0.3) return "#5b432f";
      if (along > 1.5 && along < R - 0.1 && off > 0 && off < 1.75) { const cross = ((along - 1.5) % 0.92) < 0.13, edge = off > 1.6 || Math.abs(off - 0.85) < 0.07 || along > R - 0.26; if ((cross || edge) && d > 0.06 && d < 0.2) return "#6c513a"; if (d > -0.04 && d < 0.07) return hash(Math.floor(along * 3), Math.floor(off * 5), i, 3) < 0.5 ? "#e0d6bf" : "#d3c8b0"; } }
    return 0;
  });
  for (let i = 0; i < 4; i++) { const t = (turn + i * 90) * RAD; for (const q of [R - 0.1, R * 0.66, R * 0.36]) { const u = Math.cos(t) * q, v = Math.sin(t) * q; f.bead(h[0] + s[0] * u + n[0] * 0.42, h[1] + s[1] * u + n[1] * 0.42, h[2] + v, 0.15, bulb(group, 7), true); } }
  f.rod([h[0] - n[0] * 3, h[1] - n[1] * 3, h[2]], [h[0] + n[0] * 0.3, h[1] + n[1] * 0.3, h[2]], 0.22, "#3b2c20"); f.done();
  p.light(h[0] + n[0] * 1.6, h[1] + n[1] * 1.6, h[2] + 0.4, { power: 9, group, radius: 0.5 });
}

/** The windmill in its field. */
function millIsle(p, G) {
  const g = p.island({ radius: 8.4, depth: 10, hills: 0.8, ragged: 0.45, top: "autumnTurf", flat: [{ x: -1, y: -1, r: 5 }] }), c = -1;
  for (let z = 1; z <= 12; z++) { const r = 3.7 - Math.min(1.25, Math.max(0, z - 2) * 0.13); p.disc(c, c, z, r, z <= 2 ? "cobble" : z === 6 || z === 11 ? "pinePlanks" : "clayWhite"); }
  for (let i = -5; i <= 5; i++) for (let j = -5; j <= 5; j++) { const d = Math.hypot(i, j); if (d > 3.4 && d < 4.6) { p.set(c + i, c + j, 6, slab("oakPlanks", { top: true })); if (d > 3.9) p.set(c + i, c + j, 7, fence("oakPlanks")); } }
  // cap
  p.disc(c, c, 13, 3.3, "pinePlanks"); for (const [z, r] of [[14, 3.4], [15, 2.8], [16, 2.1], [17, 1.2]]) p.disc(c, c, z, r, "redTiles"); p.set(c, c, 18, post("gold", 2));
  for (const [x, y, z] of [[2, -1, 4], [-1, 2, 4], [2, -1, 9], [-1, 2, 9]]) p.set(x, y, z, "window"); p.set(1, 2, 3, "window"); p.set(0, 3, 1, null); for (const z of [1, 2]) { p.set(2, 0, z, null); }
  p.light(3.6, -0.5, 4.8, { power: 4 }); p.light(-0.5, 3.6, 4.8, { power: 4 }); p.light(3, -0.5, 9.4, { power: 4 }); p.light(-0.5, 3, 9.4, { power: 4 });
  sails(p, "archSail", [c + 0.5 + 3.6 * Math.cos(39 * RAD), c + 0.5 + 3.6 * Math.sin(39 * RAD), 14.4], 39, 27, 8.2, G);
  // the field, bales, a cart shed
  for (let x = -8; x <= 9; x++) for (let y = 3; y <= 9; y++) { const z = g(x, y); if (z !== null && x < 1 && hash(x, y, 1, 4) < 0.9) { p.set(x, y, z - 1, "farmland"); p.set(x, y, z, "wheat"); } }
  for (const [x, y] of [[5, 3], [6, 3], [5, 4]]) if (g(x, y)) p.set(x, y, g(x, y), "hay"); if (g(5, 3)) p.set(5, 3, g(5, 3) + 1, "hay");
  cottage(p, 4, -5, 7, -2, 1, { high: 3, roof: "redTiles", ridge: "y", wall: "oakPlanks", windows: [[7, -4, 1]], door: null }); p.set(6, -2, 1, "door:s"); p.set(6, -2, 2, "door:s");
  p.lamppost(4, 1, g(4, 1) ?? 1, 2); p.lamppost(1, 6, g(1, 6) ?? 1, 2);
  p.tree(-7, -2, g(-7, -2) ?? 1, { kind: "gold", tall: 5 }); p.tree(3, -7, g(3, -7) ?? 1, { kind: "autumn", tall: 5 });
  p.scatter(["dryGrass", "dryGrass", "flowerYellow", "grass"], 0.35); p.hangings(0.25);
  return p;
}

/** Molten metal on a switch: a dull crust while it is off, white-hot veins when lit. */
const molten = (G) => defineBlock(`archMolten${G}`, { all: (x, y) => { const n = smoothNoise((x / 16) * 4, (y / 16) * 4, 320, 4) * 0.7 + hash(x, y, 1, 2) * 0.3; return n > 0.58 ? { p: { c: "#a5682e", glow: 4.2, glowColour: "#ffb550", group: G } } : n > 0.36 ? { p: { c: "#7a3718", glow: 2.3, glowColour: "#ff7a24", group: G } } : { p: { c: "#4a1d12", glow: 1.1, glowColour: "#ff4a16", group: G } }; } });

/** Rock with one glowing crack through it, on a switch. */
const cooling = (G) => [0, 1, 2].map((v) => defineBlock(`archCooling${G}${v}`, { all: (x, y) => { const bend = (smoothNoise(y / 5 + v * 7, 3, 500 + v) - 0.5) * 9, d = Math.abs(v === 1 ? x - 7.5 + bend + (y - 7.5) * 0.5 : v ? y - 9 + (smoothNoise(x / 5, 9, 511) - 0.5) * 9 : x - 7.5 + bend - (y - 7.5) * 0.7); return d < 0.7 ? { p: { c: "#7a3718", glow: 2.6, glowColour: "#ff9a3a", group: G }, h: -1.4 } : d < 1.7 ? { p: { c: "#4a1d12", glow: 0.8, glowColour: "#ff5a22", group: G }, h: -0.8 } : { p: { c: ["#26242e", "#322f3c", "#3f3c4b"][Math.floor(hash(x, y, v, 77) * 3)] }, h: 0.6 }; } }));

/** The forge: black stone, a furnace mouth, a stack that glows at the lip, metal running off the rim. */
function forgeIsle(p, G) {
  const crack = cooling(G), g = p.island({ radius: 7.6, wide: 1.1, depth: 11, hills: 0.7, ragged: 0.5, top: (x, y, z) => (hash(x, y, 3, 9) < 0.12 ? crack[Math.floor(hash(x, y, 4, 9) * 3)] : "basalt"), under: "basalt", core: "deep", ores: 0.015, flat: [{ x: -1, y: -1, r: 6 }] }), M = molten(G);
  // the house: x runs along the front, y toward the viewer
  p.box(-5, -5, 1, 3, 0, 6, "darkHewn", { hollow: true }); p.box(-5, -5, 1, 3, 0, 1, "basalt"); p.box(-5, 0, 6, 3, 0, 6, "darkHewnCarved"); p.box(3, -5, 6, 3, 0, 6, "darkHewnCarved");
  p.gable(-5, -5, 3, 0, 7, { material: "slateTiles", ridge: "x", gable: "darkHewn" }); for (let x = -5; x <= 4; x++) p.set(x, -2, 10, x % 3 ? slab("copper") : slab("copperRiveted")), p.set(x, -3, 10, x % 3 ? slab("copper") : slab("copperRiveted"));
  for (const x of [-5, -1, 3]) { p.box(x, 1, 1, x, 1, 3, "darkHewn"); p.set(x, 1, 4, stairs("copper", "n")); }
  // the mouth
  p.box(-4, 0, 1, -2, 0, 4, null); p.box(-4, -1, 1, -2, -1, 4, M); p.set(-4, 0, 4, stairs("darkHewn", "w", { top: true })); p.set(-2, 0, 4, stairs("darkHewn", "e", { top: true })); p.set(-3, 0, 1, M); p.light(-2.5, 1.6, 2.6, { power: 34, colour: "#ff8a3c", radius: 0.6 });
  // a second arch with the hammer floor
  p.box(0, 0, 1, 2, 0, 3, null); p.box(0, -1, 1, 2, -1, 3, "windowDark"); p.set(1, 1, 1, "anvil"); p.light(1.5, 1.7, 3.4, { power: 7, colour: "#ffb060" });
  p.set(3, -3, 4, "window"); p.set(3, -2, 4, "window"); p.light(5, -2, 4.5, { power: 5 });
  // stacks
  p.box(-5, -6, 1, -3, -4, 13, "darkHewn"); p.box(-5, -6, 8, -3, -4, 8, "copperRiveted"); p.box(-5, -6, 14, -3, -4, 14, "blackIronRiveted", { hollow: true }); p.set(-4, -5, 14, M); for (const [x, y] of [[-5, -4], [-3, -4], [-3, -6]]) p.set(x, y, 15, "blackIron"); p.light(-3.5, -4.5, 16.2, { power: 16, colour: "#ff7a30", radius: 0.5 });
  p.box(-4, -4, 10, -4, -4, 12, M); p.set(-3, -5, 11, M); p.light(-3.5, -2.4, 11.6, { power: 8, colour: "#ff7a30", radius: 0.4 });
  const sparks = p.fine("archSpark"); for (let i = 0; i < 26; i++) { const k = i / 26, h = 15.4 + k * 5.5, q = 0.35 + k * 1.5; sparks.bead(-3.5 + (hash(i, 1, 1, 6) - 0.5) * 2 * q + k * 1.6, -4.5 + (hash(i, 2, 1, 6) - 0.5) * 2 * q, h, 0.07 - k * 0.02, { c: "#2e3a66", glow: 6 - k * 3, glowColour: hash(i, 3, 1, 6) < 0.5 ? "#ffb550" : "#ff7a24", group: G }); } sparks.done();
  p.box(1, -5, 9, 2, -4, 13, "darkHewn"); p.box(1, -5, 13, 2, -4, 13, "blackIronRiveted");
  for (let z = 2; z <= 8; z++) p.add(4, 0, z, "pipeZ"); p.box(4, 0, 9, 4, 0, 9, "copperRiveted");
  // metal runs from the mouth to the rim and falls
  let rim = null; for (let y = 1; y <= 12; y++) { if (g(-3, y) === null) { rim = y; break; } p.set(-3, y, g(-3, y) - 1, M); for (const x of [-4, -2]) if (g(x, y) !== null) p.set(x, y, g(x, y) - 1, "darkHewn"); }
  if (rim) { const top = g(-3, rim - 1) - 1, f = p.fine("archPour"); f.fill(-2.85, rim, top - 7.5, -2.15, rim + 0.5, top + 0.9, (x, y, z, X, Y, Z) => { const k = (top + 0.9 - z) / 8.4, w = 0.33 - k * 0.24; if (Math.abs(x + 2.5) > w || y - rim > 0.44 - k * 0.2) return 0; const n = hash(X, Z >> 2, 1, 6); if (k > 0.55 && hash(X >> 1, Z >> 2, 5, 6) < (k - 0.55) * 1.7) return 0; return { c: "#7a3718", glow: n > 0.5 ? 4.6 : 2.6, glowColour: n > 0.5 ? "#ffb550" : "#ff7a24", group: G }; }); f.done(); p.light(-2.5, rim + 1.6, top - 1, { power: 14, colour: "#ff7a30", radius: 0.5 }); }
  // rails, a cart of ore, coal and ingots
  for (let x = 1; x <= 7; x++) if (g(x, 4) !== null) p.set(x, 4, g(x, 4), "railX"); if (g(4, 4)) p.set(4, 4, g(4, 4), minecart("#ff9a3a")); for (const [x, y, b] of [[6, 1, "crate"], [6, 2, "barrel"], [5, -5, "goldOre"], [6, -5, "copperOre"], [5, -5, "copperOre"]]) if (g(x, y)) p.add(x, y, g(x, y), b);
  for (const [x, y, h] of [[-8, 1, 3], [-7, 2, 2], [-7, -1, 4], [8, -2, 3], [7, 3, 2]]) if (g(x, y) !== null) p.box(x, y, g(x, y), x, y, g(x, y) + h - 1, "basalt");
  if (g(6, 3)) p.lamppost(6, 3, g(6, 3), 2);
  return p;
}

/* ── Water, bridges, rope ways ────────────────────────────────────────── */

/** Leads a pool to the rim beside (x, y) and lets it fall, breaking into drops on the way down. */
function rimFall(p, pool, x, y, long = 11.5) {
  if (!pool.length) return; const level = pool[0][2]; let k = 0;
  for (const dx of [0, 1]) { let q = y; while (p.ground(x + dx, q) !== null && k++ < 40) { for (let z = level + 1; z < level + 4; z++) if (!/Post|lantern/.test(p.get(x + dx, q, z) ?? "")) p.set(x + dx, q, z, null); p.set(x + dx, q, level, "water"); p.set(x + dx, q, level - 1, "gravel"); q++; }
    const f = p.fine(`archFall${dx}`); f.fill(x + dx, q, level - long, x + dx + 1, q + 0.8, level + 0.9, (a, b, h, X, Y, Z) => { const t = (level + 0.9 - h) / (long + 0.9), out = 0.12 + Math.min(0.42, t * 1.6), n = smoothNoise(X * 0.8, Z * 0.13 + dx * 7, 391) * 0.72 + hash(X, Z >> 2, 2, 7) * 0.28; if (Math.abs(b - q - out) > 0.13 + (n > 0.6 ? 0.1 : 0)) return 0; if (t > 0.35 && hash(X, Z >> 1, 3, 7) < (t - 0.35) * 1.5) return 0; return { c: ["#4f94bf", "#74b3d6", "#a4d2ea", "#dcf1fa"][Math.min(3, Math.floor(n * 4.2))], gloss: 0.12, rough: 0.2 }; }); f.done(); }
}

/** A hanging bridge of planks between two points at deck height, lamps along its ropes. */
function ropeBridge(w, name, A, B, G, { sag = 1.5, half = 0.85, power = 7 } = {}) {
  const p = new Plot(w), f = p.fine(name), L = Math.hypot(B[0] - A[0], B[1] - A[1]), n = [(B[0] - A[0]) / L, (B[1] - A[1]) / L], s = [-n[1], n[0]], at = (t, up = 0) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t, A[2] + (B[2] - A[2]) * t - 4 * sag * t * (1 - t) + up];
  const N = Math.round(L / 0.42), put = (c, a, b, z, q) => f.dot(Math.floor((c[0] + s[0] * a + n[0] * b) * 16), Math.floor((c[1] + s[1] * a + n[1] * b) * 16), Math.floor((c[2] + z) * 16), q);
  for (let i = 0; i < N; i++) { const c = at((i + 0.2) / N), q = ["#7b5c37", "#6c513a", "#8a6a42", "#927045"][Math.floor(hash(i, 1, 1, 8) * 4)]; for (let a = -half; a <= half; a += 0.05) for (let b = 0; b < 0.3; b += 0.05) for (const z of [0, -0.07]) put(c, a, b, z, q); }
  for (const e of [-half, half]) for (const up of [0.02, 1.05]) for (let i = 0; i <= L * 22; i++) put(at(i / (L * 22), up), e, 0, 0, "#8d7a5c");
  for (let i = 0; i <= N; i += 3) for (const e of [-half, half]) for (let z = 0; z < 1.05; z += 0.05) put(at(i / N), e, 0, z, "#6b5a42");
  const lamps = Math.max(2, Math.round(L / 2.6)); for (let i = 1; i < lamps; i++) for (const e of [-half, half]) { const c = at(i / lamps, 1.0); f.bead(c[0] + s[0] * e, c[1] + s[1] * e, c[2] - 0.14, 0.15, bulb(G, 7), true); if (e > 0) p.light(c[0], c[1], c[2] + 0.2, { power, group: G, radius: 0.2 }); }
  f.done();
}

/** A cable car: a lamp-lit cabin on the line. */
function gondola(p, f, x, y, z, G, up = 1.1) {
  const [a, b, c] = [1.25, 0.9, 1.8];
  f.fill(x - a - 0.2, y - b - 0.2, z - c - up, x + a + 0.2, y + b + 0.2, z + 0.1, (X, Y, Z) => { const dx = Math.abs(X - x), dy = Math.abs(Y - y), h = Z - (z - c - up); if (h > c) return dx < 0.07 && dy < 0.07 ? IRON : h < c + 0.18 && dx < 0.4 && dy < 0.3 ? IRON : 0; if (h > c - 0.28) return dx < a + 0.14 && dy < b + 0.14 && h < c - 0.28 + 0.28 * (1.25 - Math.max(dx / a, dy / b) * 0.7) ? "#1f6a74" : 0; if (dx > a || dy > b) return 0; const skin = dx > a - 0.08 || dy > b - 0.08; if (!skin) return 0; if (h > 0.6 && h < 1.25 && (dx > a - 0.08 ? dy < b - 0.16 && dy > 0.05 : dx < a - 0.16 && Math.abs(dx - 0.45) > 0.05)) return { c: "#4a3a28", glow: 2.4, glowColour: "#ffb050", group: G }; return h < 0.1 || (h > 0.52 && h < 0.6) ? GOLD_DARK : "#d8cbb0"; });
  p.light(x + 2, y + 1.8, z - 2, { power: 6, group: G });
}

/* ── The far islands: big plain shapes, few and strong lights ─────────── */

const FROST = defineBlock("archFrost", { all: (x, y) => ({ p: { c: ["#cfdbe8", "#dbe5ef", "#e6eef5", "#f0f5fa"][Math.floor((smoothNoise(x / 3, y / 3, 61, 5) * 0.6 + hash(x, y, 1, 61) * 0.4) * 4)] }, h: hash(x, y, 2, 61) * 0.6 }) });

function snowIsle(p) {
  const g = p.island({ radius: 9, depth: 11, hills: 0.7, ragged: 0.5, top: "snow", under: "rock", core: "rock", flat: [{ x: 2, y: 3, r: 5 }] });
  // the peak behind
  for (let x = -10; x <= 8; x++) for (let y = -10; y <= 3; y++) { const z = g(x, y); if (z === null) continue; const d = Math.hypot(x + 3, (y + 4) * 1.1), h = Math.round(15 - d * 2.35 + (smoothNoise(x / 2.1 + 9, y / 2.1 + 3, 5) - 0.5) * 7); if (h > 0) for (let k = 0; k < h; k++) p.set(x, y, z + k, k >= h - 1 - (h > 8 ? 2 : 0) || smoothNoise3(x / 1.8, y / 1.8, k / 2.2, 9) < 0.42 ? FROST : "rock"); }
  // the cabin, deep in snow
  const z = 1; p.box(-1, 0, z, 5, 4, z, "cobble"); p.box(-1, 0, z + 1, 5, 4, z + 3, "pineLogX", { hollow: true }); p.box(5, 0, z + 1, 5, 4, z + 3, "pineLogY"); for (const [x, y] of [[-1, 4], [5, 4], [5, 0]]) p.box(x, y, z + 1, x, y, z + 3, "pineLog");
  p.gable(-1, 0, 5, 4, z + 4, { material: FROST, ridge: "x", gable: "pinePlanks" }); p.box(0, 1, z + 5, 0, 1, z + 8, "cobble"); p.set(0, 1, z + 9, slab(FROST));
  for (const x of [0, 1, 3, 4]) for (const h of [1, 2]) p.set(x, 4, z + h, "window"); p.set(2, 4, z, "door:s"); p.set(2, 4, z + 1, "door:s"); for (const y of [1, 2, 3]) for (const h of [1, 2]) p.set(5, y, z + h, "window"); p.set(5, 2, z + 4, "window");
  p.light(1, 7.6, 2.6, { power: 5 }); p.light(4.5, 7.6, 2.6, { power: 4 }); p.light(8, 2.5, 2.8, { power: 6 });
  for (const [x, y, t] of [[8, -4, 8], [-5, 4, 7], [-7, 1, 9]]) if (g(x, y) !== null) p.tree(x, y, g(x, y), { kind: "frost", tall: t });
  const F = p.fine("archPineLamp"); for (const [x, y, t] of [[8, -4, 8], [-5, 4, 7]]) if (g(x, y) !== null) for (let i = 0; i < t * 5; i++) { const k = i / (t * 5), h = g(x, y) + 2.2 + k * (t - 1.6), a = i * 1.15, r = (1 - k) * 2.9 + 0.35; F.bead(x + 0.5 + Math.cos(a) * r, y + 0.5 + Math.sin(a) * r, h, 0.17, bulb(p.w.now ?? 1, 8, i % 3 ? "#ffc070" : "#ff9a5c"), true); } F.done(); p.light(11.4, -2, 5, { power: 6 }); p.light(-4, 7.4, 5, { power: 5 });
  p.lamppost(-2, 7, g(-2, 7) ?? 1, 2); const top = p.w.ground(p.ox - 3, p.oy - 4) - p.oz; p.lamppost(-3, -4, top, 2);
  const ic = p.fine("archIce"); for (let i = 0; i < 26; i++) { const x = -1.8 + (i / 25) * 7.6, l = 0.1 + hash(i, 1, 1, 5) * 0.42; ic.rod([x, 5.7, z + 2.95], [x, 5.7, z + 2.95 - l], 0.07, "#cfe9f7"); } ic.done();
  for (const { x, y, z: h } of p.g.cells()) { const X = x - p.ox, Y = y - p.oy; if (!p.w.has(x, y + 1, h - 1) && smoothNoise(X / 1.7, 3, 12) > 0.52) for (let k = 0; k < 1 + hash(X, Y, 2, 12) * 5; k++) p.add(X, Y + 1, h - p.oz - 1 - k, "ice"); }
}

function lighthouseIsle(p) {
  const g = p.island({ radius: 7.6, depth: 9, hills: 1.4, ragged: 0.6, top: "rock", under: "rock", core: "deep", flat: [{ x: -1, y: -1, r: 3.6 }, { x: 4, y: 1, r: 2.6 }] }), c = -1;
  for (let z = 1; z <= 15; z++) p.disc(c, c, z, 2.9 - z * 0.065, z < 3 ? "darkHewn" : Math.floor((z - 3) / 3) % 2 ? "clothRed" : "clayWhite");
  p.disc(c, c, 16, 3.3, "blackIron"); for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) { const d = Math.hypot(i, j); if (d > 2.6 && d < 3.4) p.set(c + i, c + j, 17, fence("darkHewn")); }
  for (const h of [17, 18, 19]) p.disc(c, c, h, 1.5, "lampBlock"); p.disc(c, c, 20, 2.4, "blackIron"); p.disc(c, c, 21, 1.6, "redTiles"); p.set(c, c, 22, "redTiles"); p.set(c, c, 23, post("gold", 2));
  for (const [x, y] of [[2.2, 0], [0, 2.2]]) p.light(c + 0.5 + x * 1.4, c + 0.5 + y * 1.4, 18.8, { power: 120, colour: "#ffd9a0", radius: 0.8 });
  for (const z of [6, 11]) { p.set(1, -1, z, "window"); p.set(-1, 1, z, "window"); }
  cottage(p, 3, 0, 6, 3, 1, { high: 3, roof: "slateTiles", ridge: "x", wall: "clayWhite", windows: [[6, 1, 1], [6, 2, 1], [4, 3, 1]] }); p.light(7.6, 1.5, 3, { power: 8 }); p.lamppost(1, 5, g(1, 5) ?? 1, 2);
  for (const [x, y, h] of [[-5, 3, 3], [-4, 4, 2], [-6, 2, 2], [6, -3, 3], [5, -4, 4]]) if (g(x, y) !== null) p.box(x, y, g(x, y), x, y, g(x, y) + h - 1, "rock");
}

function desertIsle(p) {
  const g = p.island({ radius: 9.5, depth: 10, hills: 0.5, ragged: 0.45, top: "sand", under: "sandstone", core: "clayOrange", flat: [{ x: 0, y: 0, r: 7 }], ores: 0 });
  for (let i = 0; i < 4; i++) { const r = 6 - i * 1.5 | 0, z = 1 + i * 2; p.box(-r, -r, z, r, r, z + 1, (x, y, h) => (h === z + 1 ? "clayCream" : "sandstone")); p.box(-1, r + 1, z, 1, r + 1, z, stairs("clayCream", "n")); p.box(r + 1, -1, z, r + 1, 1, z, stairs("clayCream", "w")); }
  p.box(-1, 1, 9, 1, 1, 11, "sandstone"); for (const [x, y] of [[-2, -2], [2, -2], [-2, 2], [2, 2]]) p.box(x, y, 9, x, y, 11, "clayCream"); p.box(-1, 1, 9, 1, 1, 11, null); p.box(-3, -3, 12, 3, 3, 12, "clayOrange"); p.box(-2, -2, 13, 2, 2, 13, "goldTiles"); p.box(-1, -1, 14, 1, 1, 14, "goldTiles"); p.set(0, 0, 15, "gold");
  p.box(0, 0, 9, 0, 0, 10, "lampBlock"); p.light(3.6, 0.5, 10.5, { power: 40, colour: "#ff9a45" }); p.light(0.5, 3.6, 10.5, { power: 40, colour: "#ff9a45" });
  p.box(-1, 6, 1, 1, 6, 3, "window"); p.box(6, -1, 1, 6, 1, 3, "window"); p.light(0.5, 8.6, 2.6, { power: 14, colour: "#ff9a45" }); p.light(8.6, 0.5, 2.6, { power: 14, colour: "#ff9a45" });
  for (const [x, y] of [[7, 7], [7, -6], [-6, 7]]) if (g(x, y) !== null) { p.box(x, y, g(x, y), x, y, g(x, y) + 1, "clayCream"); p.set(x, y, g(x, y) + 2, "campfire"); }
  for (const [x, y, h] of [[8, 3, 5], [3, 8, 4]]) if (g(x, y) !== null) { const z = g(x, y); p.box(x, y, z, x, y, z + h - 1, "oakLog"); p.set(x, y, z + h, "leaf"); for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { p.set(x + a, y + b, z + h, "leaf"); p.set(x + 2 * a, y + 2 * b, z + h, "leaf"); p.set(x + 3 * a, y + 3 * b, z + h - 1, "leaf"); } }
}

function treeIsle(p) {
  const g = p.island({ radius: 9, depth: 11, hills: 1.2, ragged: 0.5, top: "turf", flat: [{ x: 0, y: 0, r: 3 }] });
  for (let z = 1; z <= 11; z++) p.disc(0, 0, z, z < 3 ? 2.6 : z < 9 ? 1.6 : 2.2, "oakLog"); for (const [x, y, z, r] of [[0, 0, 14, 6], [5, 1, 11, 3.6], [-5, 2, 12, 3.8], [1, 5, 11, 3.6], [2, -4, 13, 3.8], [0, 1, 18, 3.4]]) p.ball(x, y, z, r, "leaf", { flat: 0.62, rough: 0.5, add: true });
  for (const [x, y, z] of [[6, 2, 8], [2, 7, 8], [-4, 5, 9], [4, 5, 7], [7, -1, 9], [3, -4, 9], [-6, 1, 9], [5, 3, 9], [1, 4, 6]]) { let top = z; while (top < 20 && !p.has(x, y, top)) top++; if (top < 20) { for (let k = z + 1; k < top; k++) p.set(x, y, k, "chain"); p.set(x, y, z, "lampionGold"); } }
  p.light(4, 3, 5, { power: 60 }); p.lamppost(3, 4, g(3, 4) ?? 1, 2);
}

function shroomIsle(p, G) {
  const g = p.island({ radius: 8, depth: 9, hills: 1, ragged: 0.5, top: "moss", core: "deep", flat: [{ x: 0, y: 0, r: 3 }] }), cap = defineBlock(`archCap${G}`, { all: (x, y) => { const spot = Math.hypot(((x + 5) % 11) - 4, ((y + 4) % 9) - 4) < 2.4; return spot ? { p: { c: "#5fb8a4", glow: 3, glowColour: "#7dffdc", group: G }, h: 0.8 } : { p: { c: "#1f6d66", glow: 0.5, glowColour: "#2fb8a4", group: G }, h: 0 }; } });
  for (const [x, y, h, r] of [[-1, -1, 12, 5], [5, 1, 7, 3.4], [-1, 6, 5, 2.6]]) { const z0 = g(x, y) ?? 1; for (let z = z0; z < z0 + h; z++) p.disc(x, y, z, r > 4 ? 1.2 : 0.6, "mushroomStem"); p.disc(x, y, z0 + h, r, cap); p.disc(x, y, z0 + h + 1, r * 0.82, cap); p.disc(x, y, z0 + h + 2, r * 0.45, cap); p.light(x + 0.5, y + r * 0.5, z0 + h - 1.5, { power: r * 5, colour: "#5cf0c4", radius: 0.6 }); }
}

/* ── Everything together ──────────────────────────────────────────────── */

const ISLES = []; // where they stand, so their shadows can fall on the cloud
const PLACES = { garden: [0.9, 0.785, 80, 7], gate: [0.46, 0.8, 75, 5.5], mill: [0.472, 0.405, 144, 8.4], forge: [0.94, 0.405, 134, 8], snow: [0.815, 0.25, 178, 9], light: [0.408, 0.592, 182, 8], desert: [0.775, 0.43, 235, 9], tree: [0.2, 0.36, 265, 9], shroom: [0.387, 0.285, 290, 8] };

/** Builds the world. The wide picture places the islands by PLACES; the phone picture may move a few of the far ones, by where they stand in its own frame. */
const build = (moved = {}) => (w) => {
  ISLES.length = 0; ISLES.push([2, 2, 0, 19]); const at = {};
  const plot = (name) => { const [ax, dn, far, r] = moved[name] ?? PLACES[name], q = (moved[name] ? PHONE : HERO).spot(ax, dn, far); at[name] = q; ISLES.push([...q, r]); return new Plot(w, ...q); };
  const main = mainIsland(w), all = new Plot(w);
  w.group(3, () => {
    const gate = gateIsle(plot("gate"), 3), garden = gardenIsle(plot("garden"), 3); millIsle(plot("mill"), 3); forgeIsle(plot("forge"), 3);
    // a stone bridge to the garden
    { const c = 10; let a = 13, b = at.garden[0]; while (main.ground(a + 1, c + 1) !== null) a++; while (garden.ground(b - 1 - at.garden[0], c + 1 - at.garden[1]) !== null) b--; w.bridge({ along: "x", a, b, c, wide: 3, z: main.ground(a, c + 1), rise: 3, material: "hewn", rail: wall("darkHewn"), lamps: true }); }
    // a hanging bridge to the gate
    { let y = 14; while (main.ground(7, y + 1) !== null) y++; let q = 0; while (gate.ground(-2, q - 1) !== null) q--; const A = [7.5, y + 1, main.ground(7, y)], B = [at.gate[0] - 1.5, at.gate[1] + q, at.gate[2] + gate.ground(-2, q)]; for (const e of [-1, 1]) { all.lamppost(7 + e, y, main.ground(7 + e, y) ?? A[2], 1); gate.lamppost(-2 + e, q, gate.ground(-2 + e, q) ?? 1, 1); } ropeBridge(w, "archHang", A, B, 3, { sag: 2.6 }); }
    // rope ways: from the tower to the mill with a cabin on the line, and from the right-hand cottage to the forge
    const m = at.mill, q = at.forge; lampString(all, "archLineMill", [-9.5, -0.5, 23.6], [m[0] + 1.6, m[1] - 3, m[2] + 12.4], 3.4, 3, { every: 2, size: 0.15, glow: 8, cabin: 0.47 });
    w.box(q[0] + 5, q[1] + 4, q[2] + 1, q[0] + 5, q[1] + 4, q[2] + 4, post("pineLog", 2)); lampString(all, "archLineForge", [16.5, -8.5, 11], [q[0] + 5.5, q[1] + 4.5, q[2] + 5], 4.5, 3, { every: 2.3, size: 0.15, glow: 8 });
  });
  w.group(4, () => {
    snowIsle(plot("snow")); lighthouseIsle(plot("light")); desertIsle(plot("desert")); treeIsle(plot("tree")); shroomIsle(plot("shroom"), 4);
    const q = at.snow; lampString(all, "archLineSnow", [-0.5, -9.5, 23.6], [q[0] + 6.5, q[1] + 5.5, q[2] + 5], 5, 4, { every: 2.4, size: 0.16, glow: 9 }); w.box(q[0] + 6, q[1] + 5, q[2] + 1, q[0] + 6, q[1] + 5, q[2] + 4, post("pineLog", 2));
  });
};

const NIGHT_AIR = { zenith: [0.085, 0.115, 0.19], horizon: [0.14, 0.175, 0.265], below: [0.15, 0.18, 0.27], moon: { dir: MOON, power: 0.98 } };

export const wide = {
  title: "The whole network",
  seed: 21,
  build: build(),
  look: { exposure: 1.45, richness: 0.95, bloom: 1.3 },
  view: { az: CAM.az, el: CAM.el, fov: CAM.fov, target: HERO.target, distance: CAM.far, lens: 0.05, focus: [0, 0, 8] },
  backdrop: nightSea({ moonAt: [0.02, 0.62], moonSize: 0.1, isles: () => ISLES, low: 0.45 }),
  air: { thin: 0.0032, thick: 0.03, level: -30, rise: 5, start: 80, colour: [0.024, 0.044, 0.1] },
  sky: NIGHT_AIR,
};
export const phone = {
  ...wide,
  build: build({ light: [0.1, 0.645, 162, 8], shroom: [0.068, 0.3, 235, 8], tree: [-0.4, 0.36, 265, 9], desert: [0.755, 0.485, 225, 9], forge: [0.945, 0.47, 134, 8] }),
  view: { ...PHONE_CAM, distance: PHONE_CAM.far, lens: 0.05, focus: [0, 0, 8] },
  backdrop: nightSea({ moonAt: [-0.3, 0.71], moonSize: 0.105, isles: () => ISLES, low: 0.45 }),
};
