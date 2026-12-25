// Stone for the interface, drawn one block-pixel at a time and shown with hard edges (image-rendering: pixelated).
// Nothing here has a colour of its own: a picture holds only light (white) and shade (black) at low strength, so the
// stylesheet can lay it over any stone and let the lantern's light fall through it.
//
//   node textures.mjs              writes stone, slab, courses and glint into src/web/assets/textures
//   node textures.mjs some/folder  writes them there instead
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fbm, perlin, rng } from "./noise.mjs";
import { save } from "./render.mjs";

const OUT = path.resolve(process.argv[2] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "../../src/web/assets/textures"));
const mod = (a, n) => ((a % n) + n) % n;

/** A sheet of light and shade that meets itself at every edge. */
class Relief {
  constructor(w, h) { this.w = w; this.h = h; this.d = new Float32Array(w * h); }
  at(x, y) { return this.d[mod(y, this.h) * this.w + mod(x, this.w)]; }
  set(x, y, v) { this.d[mod(y, this.h) * this.w + mod(x, this.w)] = v; }
  add(x, y, v) { this.d[mod(y, this.h) * this.w + mod(x, this.w)] += v; }
  /** Few, even steps of strength: that is what makes stone look cut and not smeared. */
  save(name, step = 80) {
    const out = Buffer.alloc(this.w * this.h * 4);
    this.d.forEach((raw, i) => { const v = Math.round(raw * step) / step; out.set(v >= 0 ? [255, 255, 255] : [2, 3, 8], i * 4); out[i * 4 + 3] = Math.round(Math.min(1, Math.abs(v)) * 255); });
    return `${name}  ${this.w}x${this.h}  ${save(path.join(OUT, name), this.w, this.h, out, { quality: 82, lossless: true })} KB`;
  }
}

/**
 * Cleft stone: flat terraces, each with a lit lip above and to the left and a shaded foot below and to the right.
 * The cells are about as wide as they are high, and both lips nearly as strong as each other: long flat cells
 * with a weak side lip look like planks.
 */
function cleft(w, h, { cells, seed, levels = 4, step = 0.03, lip = 0.05, side = 0.8, octaves = 3 }) {
  const f = fbm(w, h, { cells, octaves, gain: 0.55, seed }).normalize(0, 0.9999), level = (x, y) => Math.floor(f.at(mod(x, w), mod(y, h)) ** 0.9 * levels);
  return (x, y) => {
    const me = level(x, y), up = level(x, y - 1), left = level(x - 1, y);
    return (me - (levels - 1) / 2) * step + (me > up ? lip : me < up ? -lip * 1.1 : 0) + (me > left ? lip * side : me < left ? -lip * side : 0);
  };
}
/** Broad, slow changes of tone in two or three flat steps. */
const patches = (w, h, cells, seed, amount) => { const f = perlin(w, h, { cells, seed }); return (x, y) => Math.round(f.at(mod(x, w), mod(y, h)) * 2) / 2 * amount; };
/** A chisel's nick: shade under its upper lip, light on its lower one. */
function nick(t, x, y, length, depth) {
  for (let i = 0; i < length; i++) { t.add(x + i, y, -depth); t.add(x + i, y + 1, depth * 0.6); }
}

/**
 * The frame, the heads of panels and the blocks you press. The sheet is wide, because it lies along the whole top bar:
 * a small one shows its pattern coming round again.
 */
function stone(name = "stone.webp", { cells = [15, 8], seed = 7, step = 0.03, lip = 0.046, fine = 0.4, nicks = 112 } = {}) {
  const W = 320, H = 160, t = new Relief(W, H), random = rng(63);
  const rock = cleft(W, H, { cells, seed, step, lip }), small = cleft(W, H, { cells: [72, 40], seed: 16, levels: 3, step: 0.012, lip: 0.016 }), broad = patches(W, H, [8, 5], 9, 0.05);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) t.set(x, y, rock(x, y) + small(x, y) * fine + broad(x, y));
  for (let n = 0; n < nicks; n++) nick(t, Math.floor(random() * W), Math.floor(random() * H), 1 + Math.floor(random() * 4), 0.05 + random() * 0.06);
  return t.save(name);
}

/** The field of a slab. People read on this one, so it is the same stone honed almost smooth. */
function slab() {
  const S = 192, t = new Relief(S, S), random = rng(7);
  const rock = cleft(S, S, { cells: [10, 11], seed: 21, step: 0.014, lip: 0.02 }), broad = patches(S, S, [4, 5], 22, 0.035);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) t.set(x, y, rock(x, y) + broad(x, y));
  for (let n = 0; n < 110; n++) nick(t, Math.floor(random() * S), Math.floor(random() * S), 1 + Math.floor(random() * 3), 0.025 + random() * 0.02);
  return t.save("slab.webp", 100);
}

/**
 * The wall under the last link of the menu: whole courses of hewn, 20 block-pixels each, no upright joint above
 * another. One stone carries the panel's mark, as a mason signs a stone.
 */
function courses() {
  const W = 124, C = 20, rows = 13, t = new Relief(W, C * rows), random = rng(77);
  const cuts = [[34, 92], [62], [22, 84], [48, 104], [74], [30, 98], [56], [18, 80], [44, 108], [68], [26, 90], [58, 112], [40, 76]];
  cuts.forEach((row, n) => {
    const edges = [0, ...row, W];
    for (let k = 0; k + 1 < edges.length; k++) {
      const x0 = edges[k], wide = edges[k + 1] - x0, tone = (random() - 0.5) * 0.11, y0 = n * C;
      for (let v = 0; v < C; v++) for (let u = 0; u < wide; u++) {
        if (v === 0 || (u === 0 && k > 0)) { t.set(x0 + u, y0 + v, -0.72); continue; }
        const left = k > 0 ? u - 1 : u, up = v - 1, right = wide - 1 - u, low = C - 1 - v;
        let s = tone + 0.03 - 0.05 * (v / C);
        if (up === 0) s += random() < 0.12 ? 0.02 : 0.12 - 0.05 * (u / wide); else if (up === 1) s += random() < 0.25 ? 0.05 : 0;
        if (left === 0 && k > 0) s += random() < 0.14 ? 0 : 0.07;
        if (low === 0) s -= random() < 0.15 ? 0.06 : 0.2;
        if (right === 0 && k + 2 < edges.length) s -= 0.13;
        t.set(x0 + u, y0 + v, s);
      }
      if (random() < 0.35) { const x = x0 + (random() < 0.5 && k > 0 ? 1 : wide - 1); t.set(x, y0 + C - 1, -0.6); }
    }
  });
  // The mark: a block with a visor, seen from its corner, cut two pixels to the step so its sides run true.
  const mark = ["......##......", "....##..##....", "..##......##..", "##..........##", "#.##......##.#", "#...##..##...#", "#.....##.....#", "#.##......##.#", "#.####..####.#", "#...######...#", "##....##....##", "..##..##..##..", "....##..##...."];
  const mx = 88, my = 4 * C + 4;
  mark.forEach((line, y) => [...line].forEach((c, x) => { if (c !== "#") return; t.set(mx + x, my + y, -0.42); if (mark[y + 1]?.[x] !== "#") t.add(mx + x, my + y + 1, 0.13); if (mark[y][x + 1] !== "#") t.add(mx + x + 1, my + y, 0.06); }));
  return t.save("courses.webp");
}

/** The glint on a pane of block glass: two stepped stripes, once per pane. */
function glint() {
  const W = 40, H = 24, t = new Relief(W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const d = x + y; t.set(x, y, d >= 17 && d < 25 ? 0.2 : d >= 27 && d < 30 ? 0.13 : 0); }
  return t.save("glint.webp", 100);
}
console.log([stone(), slab(), courses(), glint()].join("\n"));
