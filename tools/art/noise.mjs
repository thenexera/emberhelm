// Repeatable randomness and rolling patterns that meet themselves at every edge. Same seed, same picture.

export function rng(seed = 1) {
  let state = (seed * 2654435761) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const mod = (a, n) => ((a % n) + n) % n;

/** A grid of numbers. */
class Field {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Float32Array(w * h); }
  at(x, y) { return this.d[mod(y | 0, this.h) * this.w + mod(x | 0, this.w)]; }
  map(fn) { const f = new Field(this.w, this.h); for (let i = 0; i < f.d.length; i++) f.d[i] = fn(this.d[i], i); return f; }
  /** Stretch to lo..hi. */
  normalize(lo = 0, hi = 1) {
    let a = Infinity, b = -Infinity; for (const v of this.d) { if (v < a) a = v; if (v > b) b = v; }
    const k = b > a ? (hi - lo) / (b - a) : 0; return this.map((v) => lo + (v - a) * k);
  }
}

/** Smooth hills and hollows, about -1 to 1. `cells` is how many go across and down. */
export function perlin(w, h, { cells: [cx, cy], seed = 1 }) {
  const random = rng(seed), gx = new Float32Array(cx * cy), gy = new Float32Array(cx * cy), out = new Field(w, h);
  for (let i = 0; i < cx * cy; i++) { const a = random() * Math.PI * 2; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const X = (x / w) * cx, Y = (y / h) * cy, x0 = Math.floor(X), y0 = Math.floor(Y), u = X - x0, v = Y - y0;
    const dot = (i, j, dx, dy) => { const k = mod(j, cy) * cx + mod(i, cx); return gx[k] * dx + gy[k] * dy; };
    const a = dot(x0, y0, u, v), b = dot(x0 + 1, y0, u - 1, v), c = dot(x0, y0 + 1, u, v - 1), e = dot(x0 + 1, y0 + 1, u - 1, v - 1), s = fade(u), t = fade(v);
    out.d[y * w + x] = (a + (b - a) * s + (c + (e - c) * s - (a + (b - a) * s)) * t) * 1.45;
  }
  return out;
}

/** Hills on hills: the shape of broken stone. */
export function fbm(w, h, { cells: [cx, cy], octaves, gain = 0.5, seed = 1 }) {
  let sum = new Field(w, h), amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = perlin(w, h, { cells: [cx << o, cy << o], seed: seed * 31 + o * 101 }), k = amp;
    sum = sum.map((v, i) => v + k * n.d[i]); total += amp; amp *= gain;
  }
  return sum.map((v) => v * (1 / total));
}
