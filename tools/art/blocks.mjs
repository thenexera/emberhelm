// The blocks the panel's pictures are built from. Every texture is 16 by 16 pixels and every shaped
// block is 16 by 16 by 16 small cubes, all drawn here by rule: nothing is downloaded or copied.
//
// Axes: x runs toward the viewer's right, y toward the viewer's left, z up. The viewer sees each
// block's top, its +y side (on the left) and its +x side (on the right).

/* ── Repeatable randomness ─────────────────────────────────────────────── */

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
/** One steady random number, 0 to 1, for a whole-number position. */
export function hash(x, y = 0, z = 0, seed = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(z | 0, 2147483647) + Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h = Math.imul(h ^ (h >>> 16), 2246822519);
  return ((h ^ (h >>> 14)) >>> 0) / 4294967296;
}
const mod = (a, n) => ((a % n) + n) % n;
const ease = (t) => t * t * (3 - 2 * t);
/** Smooth noise, 0 to 1. `wrap` makes it repeat after that many cells. */
export function smoothNoise(x, y, seed = 0, wrap = 0) {
  const i = Math.floor(x), j = Math.floor(y), u = ease(x - i), v = ease(y - j);
  const at = (a, b) => (wrap ? hash(mod(a, wrap), mod(b, wrap), 0, seed) : hash(a, b, 0, seed));
  const top = at(i, j) + (at(i + 1, j) - at(i, j)) * u, low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
  return top + (low - top) * v;
}
/** The same in three dimensions. */
export function smoothNoise3(x, y, z, seed = 0) {
  const k = Math.floor(z), w = ease(z - k);
  const a = smoothNoise(x, y, seed + k * 131), b = smoothNoise(x, y, seed + (k + 1) * 131);
  return a + (b - a) * w;
}

/* ── Paints: what one small square or cube is made of ──────────────────── */

const linear = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const hexToLinear = (hex) => [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16)));

const paints = [null]; // paint 0 is "nothing here"
const paintIndex = new Map();

/**
 * A paint: `c` colour; `glow` how strongly it shines and `glowColour` in what colour; `group` which
 * switch turns that glow on (0 always, 1 and up only while lit); `gloss` 0-1 mirror-like sheen over
 * the colour; `clear` 0-1 how much light passes through (glass); `metal` true for bare metal; `rough` 0-1 how blurred its reflections are; `lamp` true
 * for the bright part of a real light source.
 */
export function paint(spec) {
  const p = typeof spec === "string" ? { c: spec } : spec;
  const key = JSON.stringify([p.c, p.glow ?? 0, p.glowColour ?? p.c, p.group ?? 1, p.gloss ?? 0, p.metal ?? false, p.rough ?? 0.5, p.lamp ?? false, p.clear ?? 0]);
  let id = paintIndex.get(key);
  if (id === undefined) {
    id = paints.length;
    paintIndex.set(key, id);
    paints.push({ rgb: hexToLinear(p.c), glow: hexToLinear(p.glowColour ?? p.c).map((v) => v * (p.glow ?? 0)), group: p.glow ? p.group ?? 1 : 0, gloss: p.gloss ?? 0, metal: p.metal ? 1 : 0, rough: p.rough ?? 0.5, lamp: p.lamp ? 1 : 0, clear: p.clear ?? 0 });
  }
  return id;
}

/* ── Textures ──────────────────────────────────────────────────────────── */

const shade = (hex, k) => "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
const blend = (a, b, t) => "#" + [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - t) + parseInt(b.slice(i, i + 2), 16) * t).toString(16).padStart(2, "0")).join("");

/** fn(x, y) => a paint, or { paint, h } where h is the height of that square (used to tilt the light). y runs down. */
function texture(fn, relief = 1) {
  const ids = new Uint16Array(256), heights = new Float32Array(256);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const made = fn(x, y), full = typeof made === "object" && made !== null && "p" in made ? made : { p: made, h: 0 };
    ids[y * 16 + x] = full.p === 0 ? 0 : paint(full.p); heights[y * 16 + x] = full.h ?? 0;
  }
  const tilt = new Float32Array(512);
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const at = (a, b) => heights[mod(b, 16) * 16 + mod(a, 16)], i = y * 16 + x;
    tilt[i * 2] = -(at(x + 1, y) - at(x - 1, y)) * 0.5 * relief; tilt[i * 2 + 1] = -(at(x, y + 1) - at(x, y - 1)) * 0.5 * relief;
  }
  return { ids, tilt };
}

/** Ranks noise and hands out colours in fixed shares, so a texture always has the same balance. Returns (x, y) => { p, h }. */
function mottle(colours, { seed = 1, cells = 4, speck = 0.5, shares, stretch = 1, relief = 1, extra = {} } = {}) {
  const values = [];
  for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const n = smoothNoise((x / 16) * cells, (y / 16) * cells * stretch, seed, 0) * 0.5 + smoothNoise((mod(x, 16) / 16) * cells, (mod(y, 16) / 16) * Math.round(cells * stretch), seed + 7, Math.max(1, Math.round(cells))) * 0.5;
    values.push({ i: y * 16 + x, v: n * (1 - speck) + hash(x, y, 3, seed) * speck });
  }
  values.sort((a, b) => a.v - b.v);
  const parts = shares ?? colours.map(() => 1), total = parts.reduce((a, b) => a + b, 0), out = new Array(256);
  let from = 0;
  colours.forEach((c, k) => {
    const to = k === colours.length - 1 ? 256 : Math.round(from + (parts[k] / total) * 256);
    for (let n = from; n < to; n++) out[values[n].i] = { p: { c, ...extra }, h: ((k / Math.max(1, colours.length - 1)) - 0.5) * relief };
    from = to;
  });
  return (x, y) => out[mod(y, 16) * 16 + mod(x, 16)];
}

/* ── The register of blocks ────────────────────────────────────────────── */

// face order: +x, -x, +y, -y, top, bottom
const types = [null]; // block 0 is air
const byName = new Map();
const families = new Map();

function register(name, def) {
  const id = types.length;
  types.push({ name, faces: null, shape: null, water: 0, light: null, ...def });
  byName.set(name, id);
  return id;
}
function sixFaces({ all, side, top, bottom, px, py }) {
  const s = side ?? all, t = top ?? all ?? s;
  return [px ?? s, s, py ?? s, s, t, bottom ?? all ?? t];
}
/** A family of look-alikes: each place in the world gets one of them, so big areas do not repeat. */
function natural(name, versions, make) {
  const ids = [];
  for (let v = 0; v < versions; v++) ids.push(register(`${name}#${v}`, make(v)));
  families.set(name, ids);
}
const cube = (faces) => ({ faces: sixFaces(faces) });

/** A block with a shape. solid(x, y, z) => true where there is material (it takes the colours of `faces`), or a paint of its own. */
function shaped(name, solid, faces = null, more = {}) {
  const cells = new Uint16Array(4096);
  for (let z = 0; z < 16; z++) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) {
    const v = solid(x, y, z);
    cells[x + 16 * (y + 16 * z)] = v === true ? 65535 : v ? paint(v) : 0; // 65535: use the face texture
  }
  return register(name, { faces: faces ? sixFaces(faces) : null, shape: cells, ...more });
}

/* ── Ground and rock ───────────────────────────────────────────────────── */

const DIRT = ["#4a3222", "#5b3f2a", "#6b4b33", "#7b593d", "#8d6a4b"];
const ROCK = ["#4d535f", "#5a616e", "#676f7d", "#757d8b", "#858d9a"];
const DEEP = ["#23262f", "#2c303b", "#353a47", "#404655", "#4c5363"];

const dirtTex = (v) => mottle(DIRT, { seed: 11 + v, cells: 5, speck: 0.55, shares: [2, 4, 5, 3, 1], relief: 1 });
natural("dirt", 4, (v) => cube({ all: texture(dirtTex(v)) }));

function groundCover(name, greens, { seed = 20, fringe = [3, 6], versions = 4, speck = 0.6, under = dirtTex } = {}) {
  natural(name, versions, (v) => {
    const top = mottle(greens, { seed: seed + v * 3, cells: 5, speck, shares: [2, 4, 5, 3, 1], relief: 1.2 }), below = under(v);
    const side = texture((x, y) => {
      const deep = fringe[0] + Math.floor(hash(x, v, 5, seed) * (fringe[1] - fringe[0] + 1)) - (hash(x, v, 9, seed) < 0.25 ? 1 : 0);
      if (y < deep) return { p: { c: shade(top(x, y * 3 + v).p.c, y === deep - 1 ? 0.72 : 1 - y * 0.03) }, h: 1.4 };
      return y === deep ? { p: { c: shade(below(x, y).p.c, 0.72) }, h: -0.4 } : below(x, y);
    });
    return { faces: sixFaces({ side, top: texture(top), bottom: texture(below) }) };
  });
}
groundCover("turf", ["#4a6b36", "#567a3e", "#648a47", "#739a52", "#88ae63"], { speck: 0.5 });
groundCover("moss", ["#38552f", "#456537", "#53763f", "#638848", "#7a9d57"], { seed: 44 });
groundCover("snow", ["#cfdbe8", "#dbe5ef", "#e6eef5", "#f0f5fa", "#fbfdff"], { seed: 60, fringe: [4, 7], speck: 0.4 });
groundCover("autumnTurf", ["#6d5b25", "#806a2a", "#947b31", "#a98d3b", "#c0a24a"], { seed: 77 });
groundCover("violetTurf", ["#4a3a72", "#584685", "#675399", "#7862ad", "#8f78c4"], { seed: 92 });

const rockTex = (seed, colours = ROCK) => {
  const base = mottle(colours, { seed, cells: 3, stretch: 2, speck: 0.32, shares: [2, 4, 5, 4, 2], relief: 1.6 });
  return (x, y) => { // a few short cracks
    const crack = hash(Math.floor((x + y * 0.5) / 5), Math.floor(y / 4), 2, seed) < 0.16 && (x + y * 2 + Math.floor(seed)) % 5 === 0;
    return crack ? { p: { c: shade(colours[0], 0.75) }, h: -1.2 } : base(x, y);
  };
};
natural("rock", 5, (v) => cube({ all: texture(rockTex(100 + v * 7)) }));
natural("deep", 4, (v) => cube({ all: texture(rockTex(140 + v * 7, DEEP)) }));
const ore = (name, metal, extra, seed) => natural(name, 2, (v) => {
  const base = rockTex(seed + v);
  return cube({ all: texture((x, y) => {
    const cx = 4 + Math.floor(hash(1, v, 0, seed) * 4), spots = [[cx, 4], [11, 6 + v], [6, 11], [12, 13]];
    for (const [sx, sy] of spots) { const d = Math.abs(x - sx) + Math.abs(y - sy); if (d <= 1 || (d === 2 && hash(x, y, v, seed) < 0.4)) return { p: { c: shade(metal, d === 0 ? 1.12 : d === 1 ? 1 : 0.8), ...extra }, h: 1 }; }
    return base(x, y);
  }) });
});
ore("goldOre", "#e8b04a", { gloss: 0.3 }, 170);
ore("copperOre", "#d07a4e", { gloss: 0.2 }, 176);
ore("crystalOre", "#6fe0dc", { glow: 0.5, group: 0 }, 182);

const cobble = (seed, colours) => {
  const points = []; const r = rng(seed); for (let i = 0; i < 9; i++) points.push([((i % 3) + 0.2 + r() * 0.6) * 5.33, (Math.floor(i / 3) + 0.2 + r() * 0.6) * 5.33, r()]);
  return (x, y) => {
    let a = 99, b = 99, tone = 0;
    for (const [px, py, t] of points) for (const ox of [-16, 0, 16]) for (const oy of [-16, 0, 16]) { const d = Math.hypot(px + ox - x - 0.5, py + oy - y - 0.5); if (d < a) { b = a; a = d; tone = t; } else if (d < b) b = d; }
    if (b - a < 1) return { p: { c: shade(colours[0], 0.62) }, h: -1.6 };
    return { p: { c: colours[1 + Math.min(3, Math.floor(tone * 3 + hash(x, y, 1, seed) * 1.3))] }, h: Math.min(1, (b - a) / 3) };
  };
};
natural("cobble", 3, (v) => cube({ all: texture(cobble(200 + v, ROCK)) }));
natural("mossCobble", 3, (v) => { const base = cobble(210 + v, ROCK); return cube({ all: texture((x, y) => (smoothNoise(x / 4, y / 4, 60 + v, 4) + hash(x, y, 8, v) * 0.35 > 0.82 ? { p: { c: ["#45633a", "#547543", "#64874d"][Math.floor(hash(x, y, 2, v) * 3)] }, h: 1 } : base(x, y))) }); });

natural("gravel", 2, (v) => cube({ all: texture(mottle(["#555761", "#666873", "#777984", "#8a8c96", "#9a968f"], { seed: 220 + v, cells: 7, speck: 0.8 })) }));
natural("path", 2, (v) => cube({ side: texture(dirtTex(v)), top: texture(mottle(["#7a6343", "#8b724d", "#9b8159", "#ab9166"], { seed: 230 + v, cells: 4, speck: 0.45 })) }));
natural("farmland", 1, () => cube({ side: texture(dirtTex(1)), top: texture((x, y) => { const furrow = y % 4 < 2; const d = mottle(DIRT, { seed: 240, cells: 5 })(x, y); return { p: { c: shade(d.p.c, furrow ? 0.62 : 0.92) }, h: furrow ? -1 : 1 }; }) }));

/* ── Sand, clay, ice, fire ─────────────────────────────────────────────── */

const SAND = ["#c2a468", "#d0b377", "#dcc288", "#e7d09a", "#f0ddae"];
natural("sand", 3, (v) => cube({ all: texture(mottle(SAND, { seed: 250 + v, cells: 6, speck: 0.65, relief: 0.6 })) }));
const strata = (colours, seed) => (x, y) => {
  const layer = Math.floor((y + smoothNoise((x / 16) * 4, seed, seed, 4) * 2.2) / 3);
  const c = colours[Math.floor(hash(layer, seed, 1, 7) * colours.length)];
  const line = Math.floor((y + 1 + smoothNoise((x / 16) * 4, seed, seed, 4) * 2.2) / 3) !== layer;
  return { p: { c: shade(c, line ? 0.8 : 0.96 + hash(x, y, 2, seed) * 0.08) }, h: line ? -0.8 : 0.3 };
};
natural("sandstone", 3, (v) => cube({ side: texture(strata(SAND, 260 + v)), top: texture(mottle(SAND.slice(1, 4), { seed: 266 + v, cells: 3, speck: 0.3, relief: 0.4 })) }));
const CLAYS = { clayRed: ["#8d4227", "#9c4c2d", "#ab5735", "#b9643f"], clayOrange: ["#b06a35", "#bf773d", "#cd8547", "#d99453"], clayCream: ["#cdae82", "#d8bb90", "#e2c89f", "#ead3ae"], clayBrown: ["#5b3a29", "#684431", "#754f3a", "#825a43"], clayWhite: ["#c9bcb1", "#d3c7bc", "#ddd2c8", "#e6dcd3"] };
for (const [name, colours] of Object.entries(CLAYS)) natural(name, 2, (v) => cube({ all: texture(mottle(colours, { seed: name.length * 9 + v, cells: 4, speck: 0.35, relief: 0.5 })) }));

natural("ice", 2, (v) => cube({ all: texture((x, y) => { const vein = Math.abs(smoothNoise((x / 16) * 3, (y / 16) * 3, 280 + v, 3) - 0.5) < 0.05; const m = mottle(["#8fc3e6", "#9fcfec", "#afdaf2", "#c0e4f7"], { seed: 284 + v, cells: 3, speck: 0.2 })(x, y); return { p: { c: vein ? "#e2f5ff" : m.p.c, gloss: 0.35, rough: 0.12 }, h: vein ? 0.6 : 0 }; }) }));
natural("basalt", 3, (v) => cube({
  side: texture((x, y) => { const column = [0, 0, 1, 2, 2, 3, 3, 1, 0, 1, 2, 3, 2, 1, 1, 0][(x + v * 5) % 16]; const c = ["#26242e", "#322f3c", "#3f3c4b", "#4d4a5b"][column]; return { p: { c: shade(c, 0.92 + hash(x, y >> 1, 1, v) * 0.18) }, h: column * 0.8 - 1 }; }),
  top: texture((x, y) => { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); const c = d > 7 ? "#26242e" : d > 5 ? "#454252" : ["#3a3746", "#4a4757"][Math.floor(hash(x, y, 4, v) * 2)]; return { p: { c }, h: d > 7 ? -1 : 0.4 }; }),
}));
const emberTex = (seed) => (x, y) => {
  const v = Math.abs(smoothNoise((x / 16) * 3, (y / 16) * 3, seed, 3) - 0.5) + Math.abs(smoothNoise((x / 16) * 6, (y / 16) * 6, seed + 3, 6) - 0.5) * 0.35;
  if (v < 0.055) return { p: { c: "#ffb04a", glow: 3.2, glowColour: "#ff9a3a", group: 0 }, h: -1.4 };
  if (v < 0.12) return { p: { c: "#e0582a", glow: 1.1, glowColour: "#ff5a22", group: 0 }, h: -0.8 };
  return { p: { c: ["#2a2229", "#352a31", "#413339"][Math.floor(hash(x, y, 1, seed) * 3)] }, h: 0.8 };
};
natural("ember", 3, (v) => cube({ all: texture(emberTex(300 + v * 5)) }));
natural("lava", 2, (v) => cube({ all: texture((x, y) => { const n = smoothNoise((x / 16) * 4, (y / 16) * 4, 320 + v, 4) * 0.7 + hash(x, y, 1, v) * 0.3; return n > 0.62 ? { p: { c: "#ffd27a", glow: 2.6, glowColour: "#ffae48", group: 0 } } : n > 0.38 ? { p: { c: "#ff8b32", glow: 1.5, glowColour: "#ff6d1c", group: 0 } } : { p: { c: "#cf4a1e", glow: 0.8, glowColour: "#ff4512", group: 0 } }; }) }));

/* ── Cut stone ─────────────────────────────────────────────────────────── */

const PALE = ["#6c7382", "#838b9a", "#949cab", "#a4acba", "#b8bfcb"];
const DARK = ["#1e222b", "#2f3541", "#3a4150", "#464e5f", "#566073"];
const WARM = ["#6f6251", "#8c7d69", "#9e8f79", "#afa089", "#c2b49d"];

/** Two courses of dressed stone to a block, each stone with a smoother lit margin round a rougher middle. */
const courses = (colours, seed, { crack = 0, moss = 0 } = {}) => (x, y) => {
  const row = y < 8 ? 0 : 1, joint = row === 0 ? 15 : 7, left = row === 0 ? mod(x, 16) : mod(x - 8, 16), down = y % 8;
  if (moss && smoothNoise((x / 16) * 4, (y / 16) * 4, seed + 50, 4) + hash(x, y, 6, seed) * 0.4 - (down > 5 ? 0.12 : 0) > 0.95 - moss) return { p: { c: ["#44603a", "#527243", "#62844c"][Math.floor(hash(x, y, 2, seed) * 3)] }, h: 1.2 };
  if (down === 7 || x === joint) return { p: { c: shade(colours[0], 0.62) }, h: -2.2 };
  if (crack && Math.abs(smoothNoise((x / 16) * 5, (y / 16) * 5, seed + 21, 5) - 0.5) < 0.035 * crack) return { p: { c: shade(colours[0], 0.7) }, h: -1.4 };
  const tone = hash(row, Math.floor(seed), 0, 3) * 0.1 + 0.95;
  const edge = down === 0 || left === 0 ? 4 : down === 6 || left === 14 ? 1 : 2 + (hash(x, y, 1, seed) < 0.36 ? 1 : 0) - (hash(x, y, 4, seed) < 0.2 ? 1 : 0);
  return { p: { c: shade(colours[edge], tone) }, h: edge === 4 ? 0.5 : edge === 1 ? -0.1 : 0.2 + hash(x, y, 7, seed) * 0.6 };
};
const plate = (colours, seed, extra = {}) => (x, y) => {
  const rim = x === 0 || y === 0 ? 4 : x === 15 || y === 15 ? 0 : x === 1 || y === 1 ? 3 : x === 14 || y === 14 ? 1 : 2;
  return { p: { c: shade(colours[rim], 0.97 + hash(x, y, 1, seed) * 0.07), ...extra }, h: rim === 0 ? -1 : 0 };
};
const carved = (colours, seed) => (x, y) => { // a square within a square: the mason's mark
  const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5));
  if (d > 7) return plate(colours, seed)(x, y);
  const lit = x + y < 15;
  if (d > 5 && d < 6) return { p: { c: colours[lit ? 0 : 3] }, h: -1.4 };
  if (d > 2 && d < 3) return { p: { c: colours[lit ? 4 : 1] }, h: 1.2 };
  if (d < 2) return { p: { c: colours[1] }, h: -0.6 };
  return { p: { c: shade(colours[2], 0.96 + hash(x, y, 2, seed) * 0.08) }, h: 0 };
};
const STONES = { hewn: PALE, darkHewn: DARK, warmHewn: WARM };
for (const [name, colours] of Object.entries(STONES)) {
  const s = name.length * 31;
  natural(name, 4, (v) => cube({ side: texture(courses(colours, s + v, { crack: v === 3 ? 1 : 0 })), top: texture(v % 2 ? courses(colours, s + 9 + v) : plate(colours, s + v)) }));
  natural(`${name}Mossy`, 3, (v) => cube({ side: texture(courses(colours, s + 20 + v, { crack: 0.6, moss: 0.3 })), top: texture(courses(colours, s + 26 + v, { moss: 0.4 })) }));
  register(`${name}Plate`, cube({ all: texture(plate(colours, s + 40, { gloss: 0.12, rough: 0.35 })) }));
  register(`${name}Carved`, cube({ side: texture(carved(colours, s + 41)), top: texture(plate(colours, s + 42)) }));
  register(`${name}Pillar`, cube({ side: texture((x, y) => { const f = x % 4; return { p: { c: shade(colours[f === 0 ? 0 : f === 1 ? 4 : f === 2 ? 3 : 2], 0.95 + hash(x, y, 3, s) * 0.08) }, h: f === 0 ? -1.6 : f === 1 ? 0.8 : 0.3 }; }), top: texture(plate(colours, s + 44)) }));
}
register("brick", cube({ all: texture((x, y) => { const row = Math.floor(y / 4), jx = mod(x + (row % 2) * 4, 8); if (y % 4 === 3 || jx === 7) return { p: { c: "#5f4a42" }, h: -1.6 }; const t = hash(row, Math.floor((x + (row % 2) * 4) / 8), 1, 5); return { p: { c: shade(["#8a3f30", "#9a4a38", "#a85643"][Math.floor(t * 3)], y % 4 === 0 ? 1.12 : 0.95 + hash(x, y, 2, 9) * 0.1) }, h: 0.4 }; }) }));

/* ── Wood, leaves and cloth ────────────────────────────────────────────── */

const WOODS = { oak: ["#5c4327", "#7b5c37", "#927045", "#a88453", "#bb9763"], pine: ["#33241a", "#4a3525", "#5b432f", "#6c513a", "#7e6147"], birch: ["#8a7a5a", "#b8a67c", "#cbb98d", "#d8c89e", "#e5d8b4"], cherry: ["#6d3f3f", "#a06463", "#b87a77", "#cc918c", "#dca9a2"] };
const BARK = { oak: ["#3a2a1a", "#4b3723", "#5d452c", "#6f5436"], pine: ["#1f1710", "#2d2118", "#3b2c20", "#4a392a"], birch: ["#2e2b28", "#c9c4ba", "#dad6cd", "#e9e6df"], cherry: ["#2a1b20", "#3b272d", "#4d343b", "#5f434a"] };
for (const [kind, colours] of Object.entries(WOODS)) {
  const s = kind.length * 17;
  const boards = (x, y) => {
    const row = Math.floor(y / 4), end = [3, 11, 6, 14][row];
    if (y % 4 === 3) return { p: { c: colours[0] }, h: -1.6 };
    if (x === end) return { p: { c: shade(colours[0], 1.12) }, h: -1.2 };
    const g = smoothNoise((x / 16) * 4 + row * 3, y * 0.9, s + row, 0) * 0.6 + hash(x >> 1, y, row, s) * 0.4;
    return { p: { c: colours[y % 4 === 0 ? 3 + (g > 0.6 ? 1 : 0) : 1 + Math.floor(g * 2.99)] }, h: y % 4 === 0 ? 0.6 : 0.2 };
  };
  register(`${kind}Planks`, cube({ all: texture(boards) }));
  const bark = BARK[kind];
  const barkTex = (x, y) => {
    if (kind === "birch") { const mark = hash(x >> 2, y, 1, s) < 0.13; return { p: { c: mark ? bark[0] : bark[1 + Math.floor(hash(x, y, 2, s) * 3)] }, h: mark ? -1 : 0.3 }; }
    const g = smoothNoise(x * 0.8, y * 0.18, s + 5, 0) * 0.65 + hash(x, y >> 1, 3, s) * 0.35;
    return { p: { c: bark[Math.min(3, Math.floor(g * 4))] }, h: g * 3 - 1.5 };
  };
  const rings = (x, y) => { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); if (d > 7) return { p: { c: bark[1] }, h: 0.6 }; const r = Math.floor(d + hash(x, y, 1, s) * 0.5); return { p: { c: colours[r % 2 ? 2 : 3] }, h: r % 2 ? -0.4 : 0.2 }; };
  register(`${kind}Log`, cube({ side: texture(barkTex), top: texture(rings) }));
  register(`${kind}LogX`, { faces: [texture(rings), texture(rings), texture((x, y) => barkTex(y, x)), texture((x, y) => barkTex(y, x)), texture((x, y) => barkTex(y, x)), texture((x, y) => barkTex(y, x))] });
  register(`${kind}LogY`, { faces: [texture((x, y) => barkTex(y, x)), texture((x, y) => barkTex(y, x)), texture(rings), texture(rings), texture(barkTex), texture(barkTex)] });
}

const LEAVES = { leaf: ["#2e4d27", "#3b5f30", "#4a723a", "#5b8647", "#729c57"], pineLeaf: ["#16352d", "#1e463a", "#285849", "#356b59", "#47806b"], birchLeaf: ["#4a5f24", "#5d752c", "#728b36", "#8aa244", "#a5ba58"], blossom: ["#b0647f", "#c67c96", "#d995ac", "#e9b0c2", "#f7cedb"], autumnLeaf: ["#8a3a18", "#a64d1e", "#c06427", "#d67f34", "#e89c48"], goldLeaf: ["#9a6f1c", "#b58725", "#cda031", "#dfb743", "#efcd62"], violetLeaf: ["#3f2a6b", "#523984", "#674b9d", "#7f61b6", "#9d81cf"], frostLeaf: ["#7fa3b8", "#98b9cb", "#b0ccdb", "#c9deea", "#e4f0f7"] };
for (const [name, colours] of Object.entries(LEAVES)) {
  const ids = [];
  for (let v = 0; v < 4; v++) {
    ids.push(shaped(`${name}#${v}`, (x, y, z) => {
      const clump = smoothNoise3(x / 3.2, y / 3.2, z / 3.2, name.length * 13 + v * 5), edge = Math.min(x, y, z, 15 - x, 15 - y, 15 - z);
      const need = edge === 0 ? 0.56 : edge < 3 ? 0.42 : 0.3; // loose at the skin, fuller inside
      if (clump * 0.75 + hash(x, y, z, 31 + v) * 0.25 < need) return 0;
      const tone = clump * 2.6 + (z / 15) * 1.7 + hash(x, y, z, 5 + v) * 1.1 - 0.7;
      return { c: colours[Math.max(0, Math.min(4, Math.floor(tone)))] };
    }));
  }
  families.set(name, ids);
}

const CLOTHS = { clothRed: "#a8322f", clothBlue: "#2f57a8", clothGreen: "#2f7d4a", clothAmber: "#d8912e", clothCream: "#e6dcc3", clothViolet: "#6a45a6", clothTeal: "#2c8b8c", clothGrey: "#5a6170", clothBlack: "#23262e" };
for (const [name, c] of Object.entries(CLOTHS)) register(name, cube({ all: texture((x, y) => { const weave = (x + y) % 2 === 0 ? 1.05 : 0.93; return { p: { c: shade(c, weave * (0.95 + smoothNoise(x / 4, y / 4, name.length, 4) * 0.12)) }, h: (x + y) % 2 ? -0.3 : 0.3 }; }) }));
register("hay", cube({ side: texture((x, y) => (y === 4 || y === 11 ? { p: { c: "#8f3b2a" }, h: 0.8 } : { p: { c: ["#a67c24", "#c1952f", "#d8ae42", "#e8c55c"][Math.floor(hash(x, y >> 2, 1, 4) * 4)] }, h: hash(x, y, 2, 4) - 0.5 })), top: texture(mottle(["#a67c24", "#c1952f", "#d8ae42", "#e8c55c"], { seed: 340, cells: 6, speck: 0.8 })) }));

/* ── Metal, glass and light ────────────────────────────────────────────── */

const metal = (name, colours, { rough = 0.35, seed = 1 } = {}) => {
  const m = { metal: true, rough };
  register(name, cube({ all: texture((x, y) => { const b = plate(colours, seed)(x, y); return { p: { c: b.p.c, ...m }, h: b.h }; }) }));
  register(`${name}Riveted`, cube({ all: texture((x, y) => { const rivet = (x === 3 || x === 12) && (y === 3 || y === 12); const b = plate(colours, seed)(x, y); return rivet ? { p: { c: colours[4], ...m }, h: 2 } : { p: { c: b.p.c, ...m }, h: b.h }; }) }));
};
metal("iron", ["#4d5461", "#6f7785", "#8a92a0", "#a3abb8", "#c4cbd6"], { rough: 0.4, seed: 350 });
metal("blackIron", ["#15171d", "#22252d", "#2e323c", "#3a3f4b", "#4b515f"], { rough: 0.45, seed: 351 });
metal("gold", ["#8a5a14", "#c08a28", "#dba53a", "#eebc50", "#ffdc85"], { rough: 0.28, seed: 352 });
metal("copper", ["#6d3420", "#9a4f31", "#b5633f", "#cb7a52", "#e29b74"], { rough: 0.38, seed: 353 });
register("patina", cube({ all: texture((x, y) => { const b = plate(["#1f5a4f", "#2f7a6b", "#3d8f7d", "#52a592", "#76c0ae"], 354)(x, y); const bare = smoothNoise(x / 4, y / 4, 355, 4) > 0.72; return { p: bare ? { c: "#b5633f", gloss: 0.2, rough: 0.4 } : { c: b.p.c, gloss: 0.08, rough: 0.5 }, h: b.h }; }) }));
register("crystal", cube({ all: texture((x, y) => { const f = smoothNoise((x / 16) * 4 + (y / 16) * 2, (y / 16) * 4, 360, 0); const c = ["#4b2f86", "#6440a6", "#8058c4", "#a27ce0", "#cdb0f6"][Math.min(4, Math.floor(f * 5))]; return { p: { c, gloss: 0.3, rough: 0.15, glow: f > 0.75 ? 0.35 : 0.08, group: 0 }, h: f * 3 }; }) }));

const windowTex = (frame, seed) => texture((x, y) => {
  if (x === 0 || y === 0 || x === 15 || y === 15 || x === 7 || x === 8 || y === 7 || y === 8) return { p: { c: frame }, h: 1 };
  const warm = 0.75 + (1 - Math.hypot(x - 7.5, y - 8.5) / 12) * 0.5;
  return { p: { c: "#4a3a28", glow: 1.25 * warm, glowColour: hash(x, y, 1, seed) < 0.5 ? "#ffa944" : "#ffb85c", group: 1, gloss: 0.12, rough: 0.1 }, h: -1 };
});
register("window", cube({ side: windowTex("#3a2a1a", 370), top: texture(plate(WOODS.oak, 371)) }));
register("windowDark", cube({ side: windowTex("#1b1e26", 372), top: texture(plate(DARK, 373)) }));
register("lampBlock", { ...cube({ all: texture((x, y) => { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); if (d > 7 || (d > 6 && (x + y) % 15 < 3)) return { p: { c: "#4a3521" }, h: 1 }; const hot = 1 - d / 9; return { p: { c: "#b98a4a", glow: 1.8 + hot * 2.6, glowColour: "#ffad45", lamp: true }, h: 0 }; }) }), light: { at: [0.5, 0.5, 0.5], radius: 0.42, power: 12, colour: "#ffb45a", group: 1 } });
register("redLamp", { ...cube({ all: texture((x, y) => { const grid = x % 5 === 0 || y % 5 === 0; return grid ? { p: { c: "#4a2a22" }, h: 1 } : { p: { c: "#8a4a3a", glow: 2.6, glowColour: "#ff6a38", lamp: true }, h: 0 }; }) }), light: { at: [0.5, 0.5, 0.5], radius: 0.42, power: 9, colour: "#ff7a48", group: 1 } });
register("beaconGlass", { ...cube({ all: texture((x, y) => { const rim = x === 0 || y === 0 || x === 15 || y === 15; return rim ? { p: { c: "#c9e8f2", gloss: 0.4, rough: 0.1 }, h: 1 } : { p: { c: "#6fb4c8", glow: 2.4, glowColour: "#8fe9ff", lamp: true }, h: 0 }; }) }), light: { at: [0.5, 0.5, 0.5], radius: 0.42, power: 10, colour: "#8fe6ff", group: 1 } });

const IRON_DARK = { c: "#2b2e37", metal: true, rough: 0.5 }, IRON_LIT = { c: "#4a4f5c", metal: true, rough: 0.45 };
const FLAME = { c: "#8a6232", glow: 4.2, glowColour: "#ffa940", lamp: true }, FLAME_CORE = { c: "#a07a48", glow: 9, glowColour: "#ffcf86", lamp: true };
const lanternShape = (lift, hang) => (x, y, z) => {
  const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5), d = Math.max(dx, dy), h = z - lift;
  if (h === 0) return d < 4 ? IRON_DARK : 0;
  if (h >= 1 && h <= 6) { if (dx > 2.9 && dy > 2.9 && d < 4) return IRON_LIT; if (d < 3) return h >= 2 && h <= 5 && d < 1.6 ? FLAME_CORE : FLAME; return 0; }
  if (h === 7) return d < 4 ? IRON_LIT : 0;
  if (h === 8) return d < 3 ? IRON_DARK : 0;
  if (h === 9) return d < 1.6 ? IRON_LIT : 0;
  if (hang && h > 9) return d < 1 && (h % 3 !== 0 || dx < 1) ? IRON_DARK : 0;
  return 0;
};
const LANTERN = { radius: 0.17, power: 21, colour: "#ffb557", group: 1 };
shaped("lantern", lanternShape(0, false), null, { light: { at: [0.5, 0.5, 0.25], ...LANTERN } });
shaped("lanternHanging", lanternShape(3, true), null, { light: { at: [0.5, 0.5, 0.42], ...LANTERN } });
shaped("lanternPost", (x, y, z) => { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); return d < (z < 2 ? 4 : z > 13 ? 3 : 2) ? (z < 2 || z > 13 ? IRON_LIT : IRON_DARK) : 0; });
const TORCH = { at: [0.5, 0.5, 0.72], radius: 0.12, power: 6.5, colour: "#ffa84e", group: 1 };
shaped("torch", (x, y, z) => { const d = Math.max(Math.abs(x - 7.5), Math.abs(y - 7.5)); if (z < 9) return d < 1 ? { c: z % 3 ? "#7a5a36" : "#5d4427" } : 0; if (z < 13) return d < (z < 12 ? 1.6 : 1) ? { ...FLAME, glow: 6 } : 0; return 0; }, null, { light: TORCH });
shaped("campfire", (x, y, z) => {
  if (z < 3 && ((Math.abs(x - 4) < 2 && y > 0 && y < 15) || (Math.abs(x - 11) < 2 && y > 0 && y < 15))) return { c: ["#3a2a1a", "#4b3723"][(x + y) % 2] };
  if (z >= 3 && z < 6 && ((Math.abs(y - 4) < 2 && x > 0 && x < 15) || (Math.abs(y - 11) < 2 && x > 0 && x < 15))) return { c: ["#3a2a1a", "#5a4329"][(x + z) % 2] };
  const r = Math.hypot(x - 7.5, y - 7.5), tall = 12 - r * 1.7 + hash(x, y, 1, 8) * 3; return z >= 2 && z < tall && r < 5 ? (r < 2.2 && z < tall - 3 ? FLAME_CORE : { ...FLAME, glowColour: "#ff9440" }) : 0;
}, null, { light: { at: [0.5, 0.5, 0.45], radius: 0.25, power: 13, colour: "#ff9a45", group: 1 } });
const swirl = (x, y, seed) => { const a = Math.atan2(y - 7.5, x - 7.5), r = Math.hypot(x - 7.5, y - 7.5); return smoothNoise(a * 1.6 + r * 0.55 + 9, r * 0.45, seed, 0); };
for (const [axis, name] of [["x", "portalX"], ["y", "portalY"]]) {
  shaped(name, (x, y, z) => { const across = axis === "x" ? x : y, thick = axis === "x" ? y : x; if (thick < 6 || thick > 9) return 0; const s = swirl(across, z, 380); return { c: ["#2b6a78", "#358a94", "#4aaeb0", "#8fe6df"][Math.min(3, Math.floor(s * 4.4))], glow: 0.35 + s * s * 3.2, glowColour: s > 0.62 ? "#a8ffee" : "#2fc4bf", group: 1, lamp: true }; }, null, { light: { at: [0.5, 0.5, 0.5], radius: 0.4, power: 4.5, colour: "#59e0d6", group: 1 } });
}

/* ── Water ─────────────────────────────────────────────────────────────── */

register("water", { ...cube({ all: texture(() => ({ p: { c: "#2f6f9c" }, h: 0 })) }), water: 1 });
const falls = texture((x, y) => { const s = smoothNoise(x * 0.9, y * 0.16, 390, 0) * 0.7 + hash(x, y >> 2, 1, 390) * 0.3; return { p: { c: ["#3f86b5", "#5ea3cc", "#8cc4e0", "#d3edf8"][Math.min(3, Math.floor(s * 4))], gloss: 0.12, rough: 0.2 }, h: s * 2 }; });
shaped("waterfall", (x, y) => (x > 1 && x < 14 && y > 1 && y < 14 ? true : 0), { all: falls });

/* ── Shapes cut from other blocks ──────────────────────────────────────── */

const facesOf = (material) => { const id = byName.get(material) ?? families.get(material)?.[0]; if (id === undefined) throw new Error(`There is no block called "${material}"`); return types[id].faces ?? (() => { throw new Error(`"${material}" cannot be cut into shapes`); })(); };
/** Makes a cut shape the first time it is asked for. */
function cut(name, material, solid) {
  if (!byName.has(name)) {
    const f = facesOf(material), cells = new Uint16Array(4096);
    for (let z = 0; z < 16; z++) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) cells[x + 16 * (y + 16 * z)] = solid(x, y, z) ? 65535 : 0;
    register(name, { faces: f, shape: cells });
  }
  return name;
}
const toward = { e: (x) => x >= 8, w: (x) => x < 8, s: (x, y) => y >= 8, n: (x, y) => y < 8 };
const turned = (material, high) => ((high === "e" || high === "w") && byName.has(`${material}~`) ? `${material}~` : material);
/** A smooth ramp rising toward e, w, s or n; from and to are the heights (0-16) at its low and high ends. */
export const slope = (material, high, from = 0, to = 16) => cut(`slope:${material}:${high}:${from}:${to}`, turned(material, high), (x, y, z) => { const t = { e: x, w: 15 - x, s: y, n: 15 - y }[high]; return z < from + ((t + 1) / 16) * (to - from); });
/** Stairs whose high side faces e (+x), w (-x), s (+y) or n (-y). Two letters make an outer corner ("se"); add "in" for an inner one ("sein"). `top` turns it upside down. */
export const stairs = (material, high, { top = false } = {}) => cut(`stairs:${material}:${high}:${top ? 1 : 0}`, turned(material, high), (x, y, z) => {
  const up = top ? 15 - z : z; if (up < 8) return true;
  const inner = high.endsWith("in"), sides = (inner ? high.slice(0, -2) : high).split("");
  return inner ? sides.some((s) => toward[s](x, y)) : sides.every((s) => toward[s](x, y));
});
export const slab = (material, { top = false } = {}) => cut(`slab:${material}:${top ? 1 : 0}`, material, (x, y, z) => (top ? z >= 8 : z < 8));
export const layer = (material, height = 2) => cut(`layer:${material}:${height}`, material, (x, y, z) => z < height);
/** A thin sheet standing on one side of its cell: e, w, s or n. */
export const sheet = (material, side, thick = 2) => cut(`sheet:${material}:${side}:${thick}`, material, (x, y) => ({ e: x >= 16 - thick, w: x < thick, s: y >= 16 - thick, n: y < thick })[side]);
export const post = (material, half = 2) => cut(`post:${material}:${half}`, material, (x, y) => Math.abs(x - 7.5) < half && Math.abs(y - 7.5) < half);
/** A beam along x or y, at a height of `at` (0-15) and `half` thick each way. */
export const beam = (material, axis = "x", at = 8, half = 2) => cut(`beam:${material}:${axis}:${at}:${half}`, material, (x, y, z) => Math.abs((axis === "x" ? y : x) - 7.5) < half && Math.abs(z - at + 0.5) < half);
/** Fences and low walls join their neighbours by themselves when the picture is made. */
export const fence = (material = "oakPlanks") => `fence:${material}`;
export const wall = (material = "hewn") => `wall:${material}`;
const LINK = {
  fence: (n, e, s, w) => (x, y, z) => { const mx = Math.abs(x - 7.5) < 1, my = Math.abs(y - 7.5) < 1, rail = (z >= 6 && z < 9) || (z >= 12 && z < 15); if (Math.abs(x - 7.5) < 2 && Math.abs(y - 7.5) < 2) return true; return rail && ((my && ((e && x > 8) || (w && x < 7))) || (mx && ((s && y > 8) || (n && y < 7)))); },
  wall: (n, e, s, w) => (x, y, z) => { const mx = Math.abs(x - 7.5) < 3, my = Math.abs(y - 7.5) < 3; if (Math.abs(x - 7.5) < 4 && Math.abs(y - 7.5) < 4) return true; return z < 13 && ((my && ((e && x > 8) || (w && x < 7))) || (mx && ((s && y > 8) || (n && y < 7)))); },
};
export const linkedShape = (kind, material, n, e, s, w) => kind === "pane" ? linkedPane(n, e, s, w) : cut(`${kind}:${material}:${+n}${+e}${+s}${+w}`, material, LINK[kind](n, e, s, w));

/** A gear standing on edge; `axis` is the way its axle points. */
shaped("gearX", (x, y, z) => gear(y, z, x)); shaped("gearY", (x, y, z) => gear(x, z, y));
function gear(a, b, depth) { if (depth < 5 || depth > 10) return 0; const r = Math.hypot(a - 7.5, b - 7.5), t = Math.atan2(b - 7.5, a - 7.5), tooth = Math.cos(t * 8) > 0.1; if (r > (tooth ? 7.9 : 6.2) || r < 1.4 || (r > 2.8 && r < 4.6 && Math.cos(t * 4) > 0.2)) return 0; return { c: r > 5.6 ? "#c98a4a" : r > 3 ? "#a86c38" : "#7d4d28", metal: true, rough: 0.35 }; }
for (const axis of ["X", "Y", "Z"]) shaped(`pipe${axis}`, (x, y, z) => { const [a, b, along] = axis === "X" ? [y, z, x] : axis === "Y" ? [x, z, y] : [x, y, z], r = Math.hypot(a - 7.5, b - 7.5), ring = along < 2 || along > 13; return r < (ring ? 4.2 : 3.2) ? { c: ring ? "#c97a4e" : r > 2.4 ? "#a85a38" : "#8d4a2e", metal: true, rough: 0.35 } : 0; });

/* ── Small things that make a place lived in ───────────────────────────── */

const tuft = (colours, tall, seed) => (x, y, z) => { const on = x === y || x === 15 - y; if (!on || x < 1 || x > 14) return 0; const h = tall * (0.35 + hash(x, y, 1, seed) * 0.75); return z < h ? { c: colours[Math.min(colours.length - 1, Math.floor((z / tall) * colours.length + hash(x, y, z, seed) * 0.6))] } : 0; };
families.set("grass", [0, 1, 2].map((v) => shaped(`grass#${v}`, tuft(["#3f6e2d", "#558839", "#74a848", "#93c25f"], 11, 400 + v))));
families.set("dryGrass", [0, 1].map((v) => shaped(`dryGrass#${v}`, tuft(["#8a7434", "#a88f42", "#c6ad58"], 10, 410 + v))));
families.set("wheat", [0, 1].map((v) => shaped(`wheat#${v}`, (x, y, z) => { if (x % 4 !== 1 && y % 4 !== 1) return 0; if (hash(x, y, 2, v) < 0.45) return 0; const h = 10 + hash(x, y, 1, v) * 4; return z < h ? { c: z > h - 5 ? ["#d9a93c", "#efc65a"][(x + z) % 2] : "#a98a35" } : 0; })));
for (const [name, petals] of Object.entries({ flowerRed: ["#c23a34", "#e2574a"], flowerWhite: ["#dfe5ee", "#ffffff"], flowerYellow: ["#e0ac2c", "#ffd45a"], flowerBlue: ["#3f6fd0", "#6d9bf0"], flowerPink: ["#d0668d", "#f09abb"] })) shaped(name, (x, y, z) => { const heads = [[4, 5, 9], [10, 4, 7], [8, 11, 10]]; for (const [hx, hy, hz] of heads) { if (x === hx && y === hy && z < hz) return { c: "#4d8038" }; const d = Math.abs(x - hx) + Math.abs(y - hy) + Math.abs(z - hz); if (d === 0) return { c: "#ffd86a" }; if (d <= 1.5 && z >= hz) return { c: petals[(x + y) % 2] }; } return 0; });
shaped("reeds", (x, y, z) => { const at = [[3, 4, 14], [7, 8, 16], [11, 5, 13], [5, 12, 15], [12, 11, 12]]; for (const [rx, ry, h] of at) if (x === rx && y === ry && z < h) return { c: z > h - 5 ? "#7d5a34" : "#6d9444" }; return 0; });
shaped("lily", (x, y, z) => (z === 0 && Math.hypot(x - 7.5, y - 7.5) < 6.5 && !(x > 7 && Math.abs(y - 7.5) < (x - 7) * 0.5) ? { c: hash(x, y, 1, 3) < 0.4 ? "#3f7d3a" : "#4f9145" } : 0));
shaped("crystals", (x, y, z) => { const rods = [[7, 7, 14, 2.2], [3, 6, 8, 1.6], [11, 9, 10, 1.7], [6, 12, 6, 1.4], [10, 3, 7, 1.4]]; for (const [cx, cy, h, r] of rods) { const taper = z > h - 3 ? (h - z) / 3 : 1; if (z < h && Math.abs(x - cx) + Math.abs(y - cy) < r * 1.3 * taper + 0.2) return { c: ["#5a3a9a", "#7a55c0", "#a583e2", "#d3bdfa"][Math.min(3, Math.floor((z / h) * 3.2 + hash(x, y, z, 4) * 0.8))], gloss: 0.3, rough: 0.12, glow: 0.25 + (z / h) * 0.5, glowColour: "#a77cff", group: 0 }; } return 0; });
shaped("cactus", (x, y, z) => { const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5); if (Math.max(dx, dy) > 6.9) return 0; const rib = (x % 4 === 1 || y % 4 === 1); return { c: Math.max(dx, dy) > 6 && rib ? "#9cc06a" : hash(x, y, z, 7) < 0.5 ? "#3f7a48" : "#4a8a52" }; });
shaped("mushroomRed", (x, y, z) => { const r = Math.hypot(x - 7.5, y - 7.5); if (z < 6 && r < 2) return { c: "#e4d9c4" }; if (z >= 5 && z < 11 && r < 6.2 - Math.max(0, z - 7) * 1.4) return { c: hash(x >> 1, y >> 1, z >> 1, 9) < 0.2 ? "#f4ece0" : "#b8332c" }; return 0; });
shaped("mushroomGlow", (x, y, z) => { const r = Math.hypot(x - 7.5, y - 7.5); if (z < 7 && r < 1.6) return { c: "#b9d6c4" }; if (z >= 6 && z < 11 && r < 5.6 - Math.max(0, z - 7) * 1.5) return { c: "#3fae93", glow: 1.8, glowColour: "#5cf0c4", group: 0 }; return 0; });
register("mushroomCapRed", cube({ all: texture((x, y) => { const spot = Math.hypot(mod(x - 4, 11) - 3, mod(y - 3, 9) - 3) < 2.2; return { p: { c: spot ? "#f1e8db" : shade("#a92d28", 0.92 + hash(x, y, 1, 3) * 0.16) }, h: spot ? 0.8 : 0 }; }) }));
register("mushroomCapTeal", cube({ all: texture((x, y) => { const spot = Math.hypot(mod(x - 4, 11) - 3, mod(y - 3, 9) - 3) < 2; return spot ? { p: { c: "#8af0d2", glow: 1.6, glowColour: "#7dffdc", group: 0 }, h: 0.8 } : { p: { c: shade("#1f6d66", 0.9 + hash(x, y, 1, 3) * 0.2) }, h: 0 }; }) }));
register("mushroomStem", cube({ all: texture(mottle(["#c9bda6", "#d7ccb7", "#e4dac7"], { seed: 420, cells: 3, stretch: 3, speck: 0.3 })) }));
const boxed = (colours, band) => (x, y, z) => { if (x < 1 || x > 14 || y < 1 || y > 14 || z > 13) return 0; const edge = [x < 2 || x > 13, y < 2 || y > 13, z < 1 || z > 12].filter(Boolean).length; if (edge >= 2) return { c: colours[0] }; if (band && (z === 9 || z === 10)) return { c: colours[0] }; return { c: colours[1 + ((x >> 2) + (y >> 2) + (z % 4 === 3 ? 1 : 0)) % 2] }; };
shaped("chest", (x, y, z) => { if ((y === 15 && Math.abs(x - 7.5) < 1.2 && z > 6 && z < 11) || (x === 15 && Math.abs(y - 7.5) < 1.2 && z > 6 && z < 11)) return { c: "#d9b45a", metal: true, rough: 0.3 }; return boxed(["#4a2f18", "#9a6a34", "#ab7940"], true)(x, y, z); });
shaped("crate", boxed(["#4d3820", "#8d6c42", "#9c7a4c"], false));
shaped("barrel", (x, y, z) => { const r = Math.hypot(x - 7.5, y - 7.5) - (6.6 + Math.sin((z / 15) * Math.PI) * 0.9); if (r > 0) return 0; if (z === 3 || z === 12) return r > -1.2 ? { c: "#4a4f5c", metal: true, rough: 0.5 } : { c: "#6f5030" }; return { c: ["#7a5833", "#8a663d", "#6b4c2b"][Math.floor((Math.atan2(y - 7.5, x - 7.5) + 3.2) * 2.6) % 3] }; });
register("bookshelf", cube({ side: texture((x, y) => { if (y === 0 || y === 7 || y === 8 || y === 15) return { p: { c: "#8a663d" }, h: 1 }; const book = Math.floor((x + (y > 8 ? 5 : 0)) / 2), c = ["#7a2f2a", "#2f4f7a", "#3c6b42", "#8a6a2c", "#5a3b78", "#6b5a48"][Math.floor(hash(book, y > 8 ? 1 : 0, 1, 6) * 6)], short = hash(book, y > 8 ? 3 : 4, 2, 6) < 0.3 && (y === 1 || y === 9); return short ? { p: { c: "#241a10" }, h: -2 } : { p: { c: shade(c, x % 2 ? 0.8 : 1.1) }, h: 0 }; }), top: texture((x, y) => ({ p: { c: WOODS.oak[1 + Math.floor(hash(x >> 1, y, 1, 8) * 3)] }, h: 0 })) }));
shaped("anvil", (x, y, z) => { const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5); const on = z < 3 ? dx < 6 && dy < 5 : z < 5 ? dx < 4 && dy < 3 : z < 9 ? dx < 2.6 && dy < 2 : z < 15 ? dx < 7.9 && dy < 4 : false; return on ? { c: z > 13 ? "#5a606d" : "#3a3f4a", metal: true, rough: 0.45 } : 0; });
shaped("flag", (x, y, z) => (Math.abs(x - 7.5) < 1 && Math.abs(y - 7.5) < 1 ? { c: "#6b5236" } : 0));
shaped("chain", (x, y, z) => { const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5); return z % 4 < 2 ? (dx < 2 && dy < 1 && !(dx < 1 && z % 4 === 1) ? IRON_DARK : 0) : dy < 2 && dx < 1 ? IRON_LIT : 0; });
for (const [side, on] of Object.entries({ e: (x) => x >= 14, w: (x) => x < 2, s: (x, y) => y >= 14, n: (x, y) => y < 2 })) {
  shaped(`ladder:${side}`, (x, y, z) => { const a = side === "e" || side === "w" ? y : x; if (!on(x, y)) return 0; return a === 3 || a === 4 || a === 11 || a === 12 || (z % 4 === 2 && a > 3 && a < 12) ? { c: a % 2 ? "#8d6b41" : "#a27e4f" } : 0; });
  shaped(`vine:${side}`, (x, y, z) => { const a = side === "e" || side === "w" ? y : x; return on(x, y) && smoothNoise(a / 2.5, z / 3, 430, 0) + hash(a, z, 1, 5) * 0.4 > 0.72 ? { c: ["#2f5a27", "#3d6e30", "#558a3c"][Math.floor(hash(a, z, 2, 5) * 3)] } : 0; });
  shaped(`door:${side}`, (x, y, z) => { const a = side === "e" || side === "w" ? y : x; if (!on(x, y)) return 0; if (a === 12 && z === 7) return { c: "#d9b45a", metal: true, rough: 0.3 }; return { c: a % 4 === 3 ? "#4a331e" : z % 8 === 0 ? "#5c4327" : ["#7b5c37", "#87653d"][Math.floor(hash(a, z >> 2, 1, 5) * 2)] }; });
}
shaped("roots", (x, y, z) => { const strands = [[4, 5, 2], [8, 9, 7], [11, 4, 5], [6, 12, 9]]; for (const [sx, sy, end] of strands) if (Math.abs(x - sx - Math.round(Math.sin(z * 0.7 + sx))) < 1 && y === sy && z >= end) return { c: ["#5d452c", "#6f5436"][z % 2] }; return 0; });


/* ── Roof tiles, coloured glass and other finery ───────────────────────── */

const TILES = { slateTiles: ["#262c3a", "#38414f", "#465061", "#556073", "#6a7689"], redTiles: ["#4f1f17", "#7c3425", "#944231", "#a8523e", "#c26d55"], tealTiles: ["#123a40", "#1d5a60", "#276f74", "#348587", "#4fa3a0"], violetTiles: ["#2c1f4c", "#443070", "#543d86", "#66509c", "#8570b8"], greenTiles: ["#1d3a26", "#2c5638", "#376a45", "#458054", "#61a06f"], goldTiles: ["#6b4310", "#a26c1c", "#bd8428", "#d49c38", "#eebc5c"], shingles: ["#2f2117", "#4a3424", "#5b422e", "#6c5039", "#846549"] };
for (const [name, colours] of Object.entries(TILES)) {
  const s = name.length * 23 + name.charCodeAt(0), tile = (x, y) => {
    const row = Math.floor(y / 4), ax = mod(x + (row % 2) * 2, 16), col = Math.floor(ax / 4), down = y % 4, across = ax % 4, tone = hash(col, row, 1, s);
    if (across === 3 && down < 3) return { p: { c: shade(colours[0], 1.05) }, h: -1.1 };
    if (down === 3) return across === 3 || across === 0 ? { p: { c: colours[0] }, h: -1.8 } : { p: { c: shade(colours[1], 0.95 + tone * 0.2) }, h: 0.7 };
    return { p: { c: shade(colours[down === 0 ? 2 : 3], 0.86 + tone * 0.3), gloss: name === "shingles" ? 0 : 0.1, rough: 0.4 }, h: 0.3 + down * 0.5 };
  };
  const up = texture(tile), across = texture((x, y) => tile(y, x));
  register(name, { faces: [up, up, up, up, up, up] }); register(`${name}~`, { faces: [up, up, up, up, across, up] });
}

const stained = (name, tones, glowColour) => register(name, cube({ side: texture((x, y) => {
  if (x === 0 || y === 0 || x === 15 || y === 15) return { p: { c: "#1b1e26" }, h: 1 };
  const d = Math.abs(x - 7.5) + Math.abs(y - 7.5), lead = Math.abs(d - 6) < 0.6 || (d < 6 && (x === 7 || y === 7) && d > 1.5) || (d > 6 && (x + y) % 15 === 7);
  if (lead) return { p: { c: "#23262f" }, h: 0.8 };
  const t = Math.floor(hash(x >> 2, y >> 2, 1, name.length) * tones.length); return { p: { c: shade(tones[t], 0.5), glow: 0.9 + hash(x, y, 2, 3) * 0.35, glowColour: tones[t], group: 1, gloss: 0.12, rough: 0.1 }, h: -1 };
}), top: texture(plate(DARK, 374)) }));
stained("stainedBlue", ["#3f8dff", "#66c2ff", "#8f7bff", "#ffd27a"]); stained("stainedRose", ["#ff6f91", "#ffb35c", "#ff5a5a", "#c79bff"]); stained("stainedTeal", ["#3fe0c8", "#68f0ff", "#9ff5b0", "#ffe08a"]); stained("stainedViolet", ["#a06bff", "#d18cff", "#6f8bff", "#ff9ad5"]);

/** Clear glass in an iron frame. pane() stands in the middle of its block and joins its neighbours; glassTop lies flat; glassSlope leans. */
const GLASS = { c: "#bfe2ee", clear: 0.9 }, MULLION = { c: "#343946", metal: true, rough: 0.5 };
shaped("glass", (x, y, z) => { const e = [x === 0 || x === 15, y === 0 || y === 15, z === 0 || z === 15].filter(Boolean).length; return e >= 2 ? MULLION : e === 1 ? GLASS : 0; });
shaped("glassTop", (x, y, z) => (z > 1 ? 0 : x === 0 || y === 0 || x === 15 || y === 15 ? MULLION : z === 0 ? GLASS : 0));
for (const side of ["e", "w", "s", "n"]) shaped(`glassSlope:${side}`, (x, y, z) => { const t = { e: x, w: 15 - x, s: y, n: 15 - y }[side], a = side === "e" || side === "w" ? y : x; return z !== t && z !== t - 1 ? 0 : a === 0 || a === 15 || t === 15 || t === 0 ? MULLION : z === t ? GLASS : 0; });
export const pane = () => "pane:glass";
const paneShape = (n, e, s, w) => (x, y, z) => {
  const mx = x === 7 || x === 8, my = y === 7 || y === 8, arm = (my && ((e && x > 8) || (w && x < 7))) || (mx && ((s && y > 8) || (n && y < 7))), hub = mx && my, lone = !(n || e || s || w);
  if (hub) return n && s && !e && !w ? (z === 0 || z === 15 ? MULLION : GLASS) : e && w && !n && !s ? (z === 0 || z === 15 ? MULLION : GLASS) : MULLION;
  if (lone) return 0;
  return arm ? (z === 0 || z === 15 || x === 0 || x === 15 || y === 0 || y === 15 ? MULLION : GLASS) : 0;
};
function linkedPane(n, e, s, w) { const name = `pane:glass:${+n}${+e}${+s}${+w}`; if (!byName.has(name)) shaped(name, paneShape(n, e, s, w)); return name; }

for (const [name, a, b] of [["stripesRed", "#a8322f", "#e6dcc3"], ["stripesBlue", "#2f57a8", "#e6dcc3"], ["stripesTeal", "#2c8b8c", "#e6dcc3"], ["stripesAmber", "#d8912e", "#5a3420"], ["stripesGreen", "#2f7d4a", "#e6dcc3"]]) register(name, cube({ all: texture((x, y) => { const c = x % 8 < 4 ? a : b; return { p: { c: shade(c, ((x + y) % 2 ? 0.95 : 1.04) * (x % 4 === 3 ? 0.9 : 1)) }, h: (x + y) % 2 ? -0.25 : 0.25 }; }) }));
/** A hanging banner on the e, w, s or n side of its cell. Use part "top" above and "bottom" below for a long one, or "short" alone. */
export function banner(cloth = "clothRed", side = "s", part = "short", mark = "#e8c66a") {
  const name = `banner:${cloth}:${side}:${part}:${mark}`;
  if (!byName.has(name)) {
    const c = CLOTHS[cloth]; if (!c) throw new Error(`There is no cloth called "${cloth}"`);
    shaped(name, (x, y, z) => {
      const [a, d] = side === "e" ? [y, 15 - x] : side === "w" ? [15 - y, x] : side === "s" ? [15 - x, 15 - y] : [x, y];
      if (part !== "bottom" && z >= 14) return d < 2 && a > 0 && a < 15 ? { c: "#5c4327" } : 0;
      if (d !== 0 + (Math.sin(a * 0.9 + z * 0.25) > 0.35 ? 1 : 0) || a < 2 || a > 13) return 0;
      if (part !== "top" && z < 4 - Math.abs(a - 7.5) * 0.7 + 0 && Math.abs(a - 7.5) < 5) return 0;
      if (part !== "top" && z < 1) return 0;
      const mid = part === "short" ? 8.5 : part === "top" ? 5 : 12, m = Math.abs(a - 7.5) + Math.abs(z - mid);
      return { c: m < 3.2 && m > 1.4 ? mark : a === 2 || a === 13 ? shade(c, 0.78) : shade(c, 0.94 + ((a + z) % 2) * 0.1) };
    });
  }
  return name;
}

const carvedFace = (x, y) => { const eye = (y > 4 && y < 8) && ((x > 2 && x < 6 && y > 9 - x + 0) || (x > 9 && x < 13 && y > x - 6)), mouth = y > 9 && y < 13 && x > 2 && x < 13 && !(y === 10 && x % 4 === 1) && !(y === 12 && (x < 4 || x > 11 || x % 4 === 3)); return eye || mouth; };
const gourd = (face) => (x, y) => { if (face && carvedFace(x, y)) return { p: { c: "#c98a3a", glow: 2.2, glowColour: "#ffb04a", lamp: true }, h: -1 }; const rib = x % 5; return { p: { c: shade("#c96f22", rib === 0 ? 0.68 : rib === 2 ? 1.12 : 0.95 + hash(x, y, 1, 4) * 0.1) }, h: rib === 0 ? -1.4 : 0.6 }; };
const gourdTop = texture((x, y) => { const d = Math.hypot(x - 7.5, y - 7.5); return { p: { c: d < 1.8 ? "#5d6b30" : shade("#c96f22", 0.8 + (Math.floor(Math.atan2(y - 7.5, x - 7.5) * 2.4) % 2 ? 0.12 : 0)) }, h: d < 1.8 ? 2 : 0 }; });
register("pumpkin", cube({ side: texture(gourd(false)), top: gourdTop }));
register("jackLantern", { ...cube({ side: texture(gourd(true)), top: gourdTop }), light: { at: [0.5, 0.5, 0.5], radius: 0.4, power: 9, colour: "#ffa94e", group: 1 } });

register("clockFace", cube({ side: texture((x, y) => {
  const dx = x - 7.5, dy = y - 7.5, r = Math.hypot(dx, dy), a = Math.atan2(dy, dx), tick = Math.abs(Math.sin(a * 6)) < 0.32;
  if (r > 7.6) return { p: { c: "#3a2a1a" }, h: 0 }; if (r > 6.6) return { p: { c: "#d9a93c", metal: true, rough: 0.3 }, h: 1.6 };
  if ((Math.abs(dx) < 0.9 && dy < 0.6 && dy > -5) || (dx > -0.6 && dx < 4 && Math.abs(dy) < 0.9)) return { p: { c: "#241c14" }, h: 1 };
  return { p: { c: tick && r > 5 ? "#5a4327" : "#efe2c0", glow: tick && r > 5 ? 0 : 0.75, glowColour: "#ffd79a", group: 1 }, h: 0 };
}), top: texture(plate(WOODS.pine, 375)) }));
shaped("bell", (x, y, z) => { const r = Math.hypot(x - 7.5, y - 7.5); if (z > 12) return r < 1.2 ? IRON_DARK : 0; if (z < 2) return r < 1.4 ? IRON_LIT : 0; const wide = z < 4 ? 6.4 : z < 6 ? 5.4 : z < 11 ? 4.6 : 3.4; return r < wide && r > wide - 1.8 || (z > 10 && r < wide) ? { c: z < 4 ? "#ffdc85" : "#dba53a", metal: true, rough: 0.25 } : 0; });
for (const axis of ["X", "Y"]) shaped(`rail${axis}`, (x, y, z) => { const [a, b] = axis === "X" ? [x, y] : [y, x]; if (z === 0 && a % 4 < 2 && b > 1 && b < 14) return { c: a % 4 ? "#5c4327" : "#6b5030" }; if (z === 1 && (b === 4 || b === 11)) return { c: "#a3abb8", metal: true, rough: 0.3 }; return 0; });
export const minecart = (load = null) => { const name = `minecart:${load ?? "empty"}`; if (!byName.has(name)) shaped(name, (x, y, z) => { const dx = Math.abs(x - 7.5), dy = Math.abs(y - 7.5); if (z < 3) return dx > 4 && dx < 7 && dy > 2.6 && dy < 4 ? IRON_DARK : 0; if (z > 11 || dx > 7 || dy > 5) return load && z <= 13 && dx < 6 - (z - 11) * 1.5 && dy < 4 - (z - 11) ? { c: load, gloss: 0.25, rough: 0.2, glow: 0.35, group: 0 } : 0; return dx > 6 || dy > 4 || z < 4 ? { c: z > 10 ? "#8a92a0" : "#5a606d", metal: true, rough: 0.45 } : load && z < 12 ? { c: load, gloss: 0.25, rough: 0.2, glow: 0.35, group: 0 } : 0; }); return name; };
for (const side of ["e", "s"]) shaped(`signpost:${side}`, (x, y, z) => { const [a, d] = side === "e" ? [y, x] : [x, y]; if (Math.abs(a - 7.5) < 1 && (d === 7 || d === 8) && z < 8) return { c: "#5c4327" }; if (z >= 7 && z < 15 && a > 0 && a < 15 && (d === 8 || d === 9)) { const rim = z === 7 || z === 14 || a === 1 || a === 14; return { c: rim ? "#5c4327" : d === 9 && z % 2 === 0 && a > 3 && a < (z === 10 ? 10 : 12) ? "#5c4327" : "#a88453" }; } return 0; });
for (const [name, c] of [["lampionRed", "#c5392c"], ["lampionGold", "#e0a032"], ["lampionBlue", "#3f7fd0"]]) shaped(name, (x, y, z) => { const r = Math.hypot(x - 7.5, y - 7.5), h = z - 7.5; if (Math.abs(h) < 5 && r < 5.6 - Math.max(0, Math.abs(h) - 2.4) * 0.9) return { c: shade(c, 0.7), glow: 1.7 - Math.abs(h) * 0.14, glowColour: c, lamp: true }; if (z >= 12 && r < (z < 14 ? 2 : 0.8)) return { c: "#3a2a1a" }; if (z < 3 && r < 1) return { c: "#d9b45a" }; return 0; }, null, { light: { at: [0.5, 0.5, 0.47], radius: 0.34, power: 9, colour: c === "#3f7fd0" ? "#7fb0ff" : c === "#c5392c" ? "#ff8a5c" : "#ffc266", group: 1 } });
natural("cloud", 3, (v) => ({ faces: null, shape: (() => { const cells = new Uint16Array(4096); for (let z = 0; z < 16; z++) for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const edge = Math.min(x, y, z, 15 - x, 15 - y, 15 - z), n = smoothNoise3(x / 4, y / 4, z / 4, 500 + v); cells[x + 16 * (y + 16 * z)] = edge < 2 && n < 0.36 ? 0 : paint({ c: ["#c3d2e6", "#d3dfef", "#e4ecf7"][Math.min(2, Math.floor(n * 3))] }); } return cells; })() }));

/* ── Your own blocks ───────────────────────────────────────────────────── */

/** A shaped block of your own: solid(x, y, z) with 0-15 each way returns 0 for nothing, a paint, or true to use `faces` of another block. */
export function defineShape(name, solid, { like = null, light = null } = {}) { if (!byName.has(name)) { const id = shaped(name, solid, null, { light }); if (like) types[id].faces = facesOf(like); } return name; }
/** A full block of your own from textures: side, top, bottom (or all) are (x, y) => paint, or { p: paint, h: height } for relief; y runs down. */
export function defineBlock(name, faces, { light = null } = {}) { if (!byName.has(name)) register(name, { ...cube(Object.fromEntries(Object.entries(faces).map(([k, fn]) => [k, texture(fn)]))), light }); return name; }

/* ── What the world and the renderer ask for ───────────────────────────── */

/** The block for a name at a place: families pick one of their versions by position. */
export function blockId(name, x = 0, y = 0, z = 0) {
  if (name === null || name === "air") return 0;
  const at = name.lastIndexOf("@"); if (at > 0) return switched(blockId(name.slice(0, at), x, y, z), Number(name.slice(at + 1)));
  const direct = byName.get(name);
  if (direct !== undefined) return direct;
  const family = families.get(name);
  if (family) return family[Math.floor(hash(x, y, z, 17) * family.length)];
  throw new Error(`There is no block called "${name}"`);
}
/** The same block with its light on another switch. A block without a light of its own stays as it is. */
function switched(id, group) {
  const t = types[id], name = `${t.name}@${group}`, known = byName.get(name); if (known !== undefined) return known;
  let changed = !!t.light && t.light.group !== 0 && t.light.group !== group;
  const move = (ids) => { const out = Uint16Array.from(ids); for (let i = 0; i < out.length; i++) { const p = paints[out[i]]; if (!p || out[i] === 65535 || p.group === 0 || p.group === group) continue; const key = `${out[i]}@${group}`; if (!paintIndex.has(key)) { paintIndex.set(key, paints.length); paints.push({ ...p, group }); } out[i] = paintIndex.get(key); changed = true; } return out; };
  const done = new Map(), faces = t.faces?.map((f) => { if (!done.has(f)) done.set(f, { ids: move(f.ids), tilt: f.tilt }); return done.get(f); }) ?? null, shape = t.shape ? move(t.shape) : null;
  if (!changed) { byName.set(name, id); return id; }
  return register(name, { ...t, name, faces, shape, light: t.light && t.light.group !== 0 ? { ...t.light, group } : t.light });
}
export const typeOf = (id) => types[id];
/** Everything that can be placed by name (cut shapes come from stairs(), slab(), fence() and so on). */
export const blockNames = () => [...new Set([...families.keys(), ...[...byName.keys()].filter((n) => !n.includes("#") && !n.includes(":") && !n.includes("~") && !n.includes("@"))])];

/** All blocks and paints as flat arrays for the renderer. */
export function catalogue() {
  const n = types.length, kind = new Uint8Array(n), faceAt = new Int32Array(n * 6).fill(-1), shapeAt = new Int32Array(n).fill(-1), textures = [], shapes = [], seen = new Map();
  types.forEach((t, id) => {
    if (!t) return;
    kind[id] = t.water ? 3 : t.shape ? 2 : 1;
    t.faces?.forEach((f, k) => { if (!seen.has(f)) { seen.set(f, textures.length); textures.push(f); } faceAt[id * 6 + k] = seen.get(f); });
    if (t.shape) { shapeAt[id] = shapes.length; shapes.push(t.shape); }
  });
  const texIds = new Uint16Array(textures.length * 256), texTilt = new Float32Array(textures.length * 512), shapeCells = new Uint16Array(shapes.length * 4096);
  textures.forEach((t, i) => { texIds.set(t.ids, i * 256); texTilt.set(t.tilt, i * 512); });
  shapes.forEach((s, i) => shapeCells.set(s, i * 4096));
  const p = paints.length, colour = new Float32Array(p * 3), glow = new Float32Array(p * 3), look = new Float32Array(p * 3), group = new Uint8Array(p), lamp = new Uint8Array(p), clear = new Float32Array(p);
  paints.forEach((e, i) => { if (!e) return; colour.set(e.rgb, i * 3); glow.set(e.glow, i * 3); look.set([e.gloss, e.metal, e.rough], i * 3); group[i] = e.group; lamp[i] = e.lamp; clear[i] = e.clear; });
  return { kind, faceAt, shapeAt, texIds, texTilt, shapeCells, colour, glow, look, group, lamp, clear };
}
export const lightColour = hexToLinear;
