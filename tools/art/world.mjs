// A place to build in: put blocks down by name, use the helpers for ground, trees and roofs, and the
// renderer photographs the result. z is up; the viewer looks from the +x +y corner.
import { blockId, typeOf, linkedShape, stairs, slab, wall, rng, hash, smoothNoise, smoothNoise3, lightColour } from "./blocks.mjs";

const KEY = 1024, HALF = 512;
const pack = (x, y, z) => x + HALF + (y + HALF) * KEY + (z + HALF) * KEY * KEY;
const unpack = (k) => [(k % KEY) - HALF, (Math.floor(k / KEY) % KEY) - HALF, Math.floor(k / (KEY * KEY)) - HALF];
const pick = (what, x, y, z) => (typeof what === "function" ? what(x, y, z) : what);

export class World {
  constructor(seed = 1) { this.seed = seed; this.random = rng(seed); this.cells = new Map(); this.lights = []; this.groups = new Map(); this.now = null; }

  /* Single blocks. A block name can also be a function (x, y, z) => name, and null means "take it away". */
  set(x, y, z, name) { x = Math.round(x); y = Math.round(y); z = Math.round(z); const n = pick(name, x, y, z); if (n === undefined) return this; if (n === null) this.cells.delete(pack(x, y, z)); else { const k = pack(x, y, z); this.cells.set(k, n); if (this.now) this.groups.set(k, this.now); else this.groups.delete(k); } return this; }
  get(x, y, z) { return this.cells.get(pack(Math.round(x), Math.round(y), Math.round(z))) ?? null; }
  has(x, y, z) { return this.cells.has(pack(Math.round(x), Math.round(y), Math.round(z))); }
  /** Only where nothing stands yet. */
  add(x, y, z, name) { return this.has(x, y, z) ? this : this.set(x, y, z, name); }
  /** The first free height above the highest block in a column, or null where there is no block at all. */
  ground(x, y) { for (let z = 80; z > -60; z--) if (this.has(x, y, z)) return z + 1; return null; }

  /* Shapes. All ends are included. */
  box(x0, y0, z0, x1, y1, z1, name, { hollow = false } = {}) {
    const [ax, bx] = [Math.min(x0, x1), Math.max(x0, x1)], [ay, by] = [Math.min(y0, y1), Math.max(y0, y1)], [az, bz] = [Math.min(z0, z1), Math.max(z0, z1)];
    for (let z = az; z <= bz; z++) for (let y = ay; y <= by; y++) for (let x = ax; x <= bx; x++) if (!hollow || x === ax || x === bx || y === ay || y === by) this.set(x, y, z, name);
    return this;
  }
  /** A flat round slab of blocks. `ring` leaves only the outer edge. */
  disc(cx, cy, z, r, name, { ring = false } = {}) {
    for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) { const d = Math.hypot(x - cx, y - cy); if (d <= r && (!ring || d > r - 1)) this.set(x, y, z, name); }
    return this;
  }
  cylinder(cx, cy, z0, z1, r, name, options) { for (let z = z0; z <= z1; z++) this.disc(cx, cy, z, r, name, options); return this; }
  /** A ball, squashed by `flat` (0.5 = half as tall) and roughened by `rough` (0-1). */
  ball(cx, cy, cz, r, name, { flat = 1, rough = 0, add = false } = {}) {
    const n = Math.ceil(r + 1);
    for (let z = -n; z <= n; z++) for (let y = -n; y <= n; y++) for (let x = -n; x <= n; x++) {
      const d = Math.hypot(x, y, z / flat) / r + (rough ? (smoothNoise3((cx + x) / 2.2, (cy + y) / 2.2, (cz + z) / 2.2, this.seed) - 0.5) * rough : 0);
      if (d <= 1) (add ? this.add(cx + x, cy + y, cz + z, name) : this.set(cx + x, cy + y, cz + z, name));
    }
    return this;
  }
  /** Blocks along a straight line. */
  line(x0, y0, z0, x1, y1, z1, name) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), Math.abs(z1 - z0), 1); for (let i = 0; i <= n; i++) this.set(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, z0 + ((z1 - z0) * i) / n, name); return this; }

  /* Light. lantern() needs something to stand on, or `hang` something above it. */
  lantern(x, y, z, { hang = false, group } = {}) { this.set(x, y, z, hang ? "lanternHanging" : "lantern"); if (group) this.groups.set(pack(Math.round(x), Math.round(y), Math.round(z)), group); return this; }
  /** Everything lit that is placed inside `build` goes on switch `n` (1 and up), so it can be turned on after the rest. */
  group(n, build) { const was = this.now; this.now = n; build(); this.now = was; return this; }
  /** A lantern on a post, `tall` blocks up. */
  lamppost(x, y, z, tall = 2, options) { for (let i = 0; i < tall; i++) this.set(x, y, z + i, "lanternPost"); return this.lantern(x, y, z + tall, options); }
  /** Light with nothing to see: behind windows, under a roof. Positions may be fractions; (x + 0.5) is the middle of a block. */
  light(x, y, z, { power = 2, colour = "#ffb55c", radius = 0.3, group = this.now ?? 1 } = {}) { this.lights.push({ x, y, z, power, colour, radius, group }); return this; }

  /**
   * A floating island centred on (0, 0) whose grass is around z = 0. Returns ground(x, y): the first
   * free height there, or null off the edge.
   *   radius     about how many blocks from the middle to the edge
   *   wide/deep  stretch it along x or y (1 = round)
   *   hills      how much the surface rises and falls (0 = flat, 1 = a step or two, 3 = hilly)
   *   depth      how far the rock hangs down underneath
   *   ragged     how uneven the outline is, 0-1
   *   top, under, core   the cover, the layer below it, and the rock
   *   flat       [{ x, y, r }] places kept level at z = 0 for building on
   */
  island({ radius = 8, wide = 1, deep = 1, hills = 1, depth = 9, ragged = 0.55, top = "turf", under = "dirt", core = "rock", flat = [], seed = this.seed, x: ox = 0, y: oy = 0, z: oz = 0, ores = 0.02 } = {}) {
    const heights = new Map(), reach = Math.ceil(radius * Math.max(wide, deep) * 1.35), side = 2 * reach + 3, at = (x, y) => (y + reach + 1) * side + x + reach + 1;
    let land = new Float32Array(side * side);
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      const solid = 1 - Math.hypot(x / (radius * wide), y / (radius * deep)) + (smoothNoise(x / 3.4 + 40, y / 3.4 + 40, seed) - 0.5) * ragged + (smoothNoise(x / 1.9 + 90, y / 1.9, seed + 3) - 0.5) * ragged * 0.2;
      land[at(x, y)] = flat.some((f) => Math.hypot(x - f.x, y - f.y) <= f.r + 0.5) ? Math.max(solid, 0.12) : solid;
    }
    // Wear the coast down: single-block teeth go, single-block bites fill in.
    for (let pass = 0; pass < 3; pass++) {
      const next = land.slice();
      for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
        let sides = 0, corners = 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (land[at(x + a, y + b)] > 0.02) sides++; for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) if (land[at(x + a, y + b)] > 0.02) corners++;
        const here = land[at(x, y)]; if (here > 0.02 && (sides <= 1 || (sides === 2 && corners <= 1))) next[at(x, y)] = 0; else if (here <= 0.02 && (sides >= 3 || (sides === 2 && corners >= 3))) next[at(x, y)] = 0.05;
      }
      land = next;
    }
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      const solid = land[at(x, y)]; if (solid <= 0.02) continue;
      let up = Math.round((smoothNoise(x / 4.6 + 10, y / 4.6 + 70, seed + 9) - 0.42) * hills * 2.4 * Math.min(1, solid * 3));
      for (const f of flat) { const d = Math.hypot(x - f.x, y - f.y); if (d <= f.r) up = f.z ?? 0; else if (d < f.r + 1.5) up = Math.round((up + (f.z ?? 0)) / 2); }
      const down = Math.max(2, Math.round((0.2 + 0.8 * Math.min(1, solid * 1.5) ** 1.1) * depth * (0.62 + smoothNoise(x / 2.3, y / 2.3 + 20, seed + 17) * 0.7)));
      for (let z = -down; z <= up; z++) {
        const below = up - z;
        const kind = below === 0 ? top : below <= 1 + (hash(x, y, 1, seed) < 0.35 ? 1 : 0) ? under : hash(x, y, z, seed + 5) < ores ? ["goldOre", "copperOre", "crystalOre"][Math.floor(hash(x, y, z, seed + 6) * 3)] : core;
        this.set(ox + x, oy + y, oz + z, kind);
      }
      heights.set(pack(ox + x, oy + y, 0), oz + up + 1);
    }
    this.edge = (x, y) => [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([a, b]) => !heights.has(pack(x + a, y + b, 0)));
    const ground = (x, y) => heights.get(pack(Math.round(x), Math.round(y), 0)) ?? null;
    ground.cells = () => [...heights.entries()].map(([k, z]) => { const [x, y] = unpack(k); return { x, y, z }; });
    return ground;
  }

  /** Scatters small plants on open cover: what is a list like ["grass", "grass", "flowerRed"]; chance 0-1. */
  scatter(ground, what, chance = 0.25, { on = ["turf", "moss", "autumnTurf", "violetTurf", "snow"], seed = this.seed + 50 } = {}) {
    for (const { x, y, z } of ground.cells()) { if (hash(x, y, 1, seed) >= chance || this.has(x, y, z) || !on.includes(this.get(x, y, z - 1))) continue; this.set(x, y, z, what[Math.floor(hash(x, y, 2, seed) * what.length)]); }
    return this;
  }
  /** Vines and roots hanging from the island's rim. */
  hangings(ground, chance = 0.25, seed = this.seed + 70) {
    for (const { x, y, z } of ground.cells()) {
      if (hash(x, y, 5, seed) >= chance) continue;
      if (!this.has(x + 1, y, z - 1)) for (let i = 0, n = 1 + Math.floor(hash(x, y, 6, seed) * 4); i < n && this.has(x, y, z - 1 - i); i++) this.add(x + 1, y, z - 1 - i, "vine:w");
      if (!this.has(x, y + 1, z - 1)) for (let i = 0, n = 1 + Math.floor(hash(x, y, 7, seed) * 4); i < n && this.has(x, y, z - 1 - i); i++) this.add(x, y + 1, z - 1 - i, "vine:n");
    }
    return this;
  }

  /** Swaps the cover for `material` along straight legs between points, e.g. path(g, [[0, 2], [0, 6], [4, 8]]). `wide` 1 or 2. */
  path(ground, points, material = "path", { wide = 1 } = {}) {
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i], n = Math.max(Math.abs(bx - ax), Math.abs(by - ay), 1);
      for (let k = 0; k <= n; k++) for (let a = 0; a < wide; a++) for (let b = 0; b < wide; b++) { const x = Math.round(ax + ((bx - ax) * k) / n) + a, y = Math.round(ay + ((by - ay) * k) / n) + b, z = ground(x, y); if (z !== null) { this.set(x, y, z - 1, material); if (/^(grass|flower|dryGrass)/.test(this.get(x, y, z) ?? "")) this.set(x, y, z, null); } }
    }
    return this;
  }
  /** Digs a pond that never leaks over the rim. Returns the cells it filled as [x, y, z]. Call it before scatter(). */
  pond(ground, cx, cy, r, { depth = 2, floor = "sand", rim = null, seed = this.seed + 31 } = {}) {
    const inside = (x, y) => ground(x, y) !== null && Math.hypot(x - cx, y - cy) + (smoothNoise(x / 2, y / 2, seed) - 0.5) * 1.6 <= r && [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].every(([a, b]) => ground(x + a, y + b) !== null);
    const cells = []; let level = Infinity;
    for (let y = Math.floor(cy - r - 1); y <= cy + r + 1; y++) for (let x = Math.floor(cx - r - 1); x <= cx + r + 1; x++) if (inside(x, y)) cells.push([x, y]);
    for (const [x, y] of cells) for (const [a, b] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) level = Math.min(level, ground(x + a, y + b) - 1);
    for (const [x, y] of cells) {
      for (let z = level + 1; z < ground(x, y) + 2; z++) this.set(x, y, z, null);
      const deep = Math.max(1, Math.min(depth, Math.ceil(r - Math.hypot(x - cx, y - cy)) + 1));
      for (let k = 0; k < deep; k++) if (this.has(x, y, level - k - 1) || k === 0) this.set(x, y, level - k, "water");
      this.set(x, y, level - deep, floor);
    }
    if (rim) for (const [x, y] of cells) for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const z = ground(x + a, y + b); if (z !== null && this.get(x + a, y + b, z - 1) !== "water" && !cells.some(([p, q]) => p === x + a && q === y + b)) this.set(x + a, y + b, z - 1, rim); }
    return cells.map(([x, y]) => [x, y, level]);
  }
  /** Water pouring straight down from (x, y, top) to `bottom`. */
  falls(x, y, top, bottom) { for (let z = top; z >= bottom; z--) this.set(x, y, z, "waterfall"); return this; }
  /**
   * An arched bridge along x (or y) from a to b, `wide` blocks across starting at c, its ends resting at height z.
   * `rise` is how far the middle climbs; `rail` a fence or wall name, or null.
   */
  bridge({ along = "x", a, b, c = 0, wide = 3, z = 1, rise = 2, material = "hewn", rail = wall("hewn"), lamps = false } = {}) {
    const put = (i, j, h, name) => (along === "x" ? this.set(i, j, h, name) : this.set(j, i, h, name)), [up, down] = along === "x" ? ["e", "w"] : ["s", "n"], n = b - a;
    const height = (i) => z + Math.round(Math.sin(Math.max(0, Math.min(1, (i - a) / n)) * Math.PI) * rise);
    for (let i = a; i <= b; i++) {
      const h = height(i), before = height(i - 1), after = height(i + 1);
      for (let j = c; j < c + wide; j++) {
        put(i, j, h - 1, material);
        if (after > h) put(i, j, h, stairs(material, up)); else if (before > h) put(i, j, h, stairs(material, down));
        const under = h - 2; if (i > a && i < b) { if (before < h) put(i, j, under, stairs(material, down, { top: true })); else if (after < h) put(i, j, under, stairs(material, up, { top: true })); }
      }
      const step = after > h || before > h ? 1 : 0;
      if (rail) for (const j of [c, c + wide - 1]) { put(i, j, h + step, rail); if (step) put(i, j, h, material); }
      if (lamps && (i === a || i === b || i === Math.round((a + b) / 2))) for (const j of [c, c + wide - 1]) { const [x, y] = along === "x" ? [i, j] : [j, i]; this.lantern(x, y, h + step + 1); }
    }
    return this;
  }

  /** kind: oak, pine, birch, blossom, autumn, gold, violet, frost. */
  tree(x, y, z, { kind = "oak", tall } = {}) {
    const r = this.random, KIND = { oak: ["oakLog", "leaf"], pine: ["pineLog", "pineLeaf"], birch: ["birchLog", "birchLeaf"], blossom: ["cherryLog", "blossom"], autumn: ["oakLog", "autumnLeaf"], gold: ["birchLog", "goldLeaf"], violet: ["cherryLog", "violetLeaf"], frost: ["pineLog", "frostLeaf"] };
    const [log, leaf] = KIND[kind];
    if (kind === "pine" || kind === "frost") {
      const h = tall ?? 6 + Math.floor(r() * 3);
      for (let i = 0; i < h - 1; i++) this.set(x, y, z + i, log);
      for (let i = h; i >= 2; i--) { const from = h - i, wide = from === 0 ? 0 : from === 1 ? 1 : (from % 2 === 0 ? 1.5 : 2.3) + (from > 4 ? 0.8 : 0); for (let b = -3; b <= 3; b++) for (let a = -3; a <= 3; a++) if (Math.hypot(a, b) <= wide && (a || b || i >= h - 1)) this.add(x + a, y + b, z + i, leaf); }
      return this;
    }
    const h = tall ?? 4 + Math.floor(r() * 2);
    for (let i = 0; i < h; i++) this.set(x, y, z + i, log);
    const wide = kind === "blossom" ? 2.9 : 2.5;
    this.ball(x, y, z + h, wide, leaf, { flat: kind === "birch" ? 1.05 : 0.75, rough: 0.5, add: true });
    if (kind !== "birch") { this.ball(x + (r() < 0.5 ? 1 : -1), y + (r() < 0.5 ? 1 : -1), z + h - 1, wide * 0.72, leaf, { flat: 0.7, rough: 0.5, add: true }); }
    return this;
  }

  /**
   * A pitched roof over the rectangle x0..x1, y0..y1 whose walls end just below z. `ridge` is the way
   * the top runs: "x" or "y". Gable ends are filled with `gable`. `over` blocks of eaves stick out.
   */
  gableRoof(x0, y0, x1, y1, z, { material = "pinePlanks", ridge = "x", gable = "oakPlanks", over = 1 } = {}) {
    const along = ridge === "x", a0 = (along ? y0 : x0) - over, a1 = (along ? y1 : x1) + over, b0 = (along ? x0 : y0) - over, b1 = (along ? x1 : y1) + over;
    const put = (a, b, h, name) => (along ? this.set(b, a, h, name) : this.set(a, b, h, name)), [rise, fall] = along ? ["s", "n"] : ["e", "w"];
    for (let i = 0; a0 + i <= a1 - i; i++) {
      const lo = a0 + i, hi = a1 - i, h = z - (over ? 1 : 0) + i;
      for (let b = b0; b <= b1; b++) {
        if (lo === hi) { put(lo, b, h, slab(material)); put(lo, b, h - 1, material); continue; }
        put(lo, b, h, stairs(material, rise)); put(hi, b, h, stairs(material, fall));
        if ((b === b0 + over || b === b1 - over) && gable) for (let a = lo + 1; a < hi; a++) put(a, b, h, gable);
      }
    }
    return this;
  }
  /** A pointed roof on a square base; `steep` 2 makes a spire. */
  spire(x0, y0, x1, y1, z, { material = "pinePlanks", over = 1, steep = 1, cap = null } = {}) {
    let ax = x0 - over, ay = y0 - over, bx = x1 + over, by = y1 + over, h = z - (over ? 1 : 0);
    while (ax <= bx && ay <= by) {
      for (let s = 0; s < steep; s++, h++) {
        const last = s === steep - 1;
        for (let x = ax; x <= bx; x++) for (let y = ay; y <= by; y++) {
          const w = x === ax, e = x === bx, n = y === ay, so = y === by; if (!(w || e || n || so)) continue;
          if (ax === bx && ay === by) { this.set(x, y, h, last ? slab(material) : material); continue; }
          this.set(x, y, h, last ? stairs(material, `${n ? "s" : so ? "n" : ""}${w ? "e" : e ? "w" : ""}`) : material);
        }
      }
      ax++; ay++; bx--; by--;
    }
    if (cap) this.set((x0 + x1) / 2, (y0 + y1) / 2, h, cap);
    return this;
  }
  /** A square-edged battlement along the top of a wall loop. */
  battlement(x0, y0, x1, y1, z, material = "hewn") {
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) if (x === x0 || x === x1 || y === y0 || y === y1) if ((x + y) % 2 === 0) this.set(x, y, z, material);
    return this;
  }

  /** Things worth fixing: blocks that hang in the air on their own, plants with nothing under them, lights walled in. */
  faults() {
    const seen = new Set(), pieces = [], notes = [], near = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1], [1, 1, 0], [1, -1, 0], [-1, 1, 0], [-1, -1, 0], [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 0, -1], [-1, 0, -1], [0, 1, -1], [0, -1, -1]];
    for (const k of this.cells.keys()) {
      if (seen.has(k)) continue; const stack = [k], piece = []; seen.add(k);
      while (stack.length) { const c = stack.pop(), [x, y, z] = unpack(c); piece.push([x, y, z]); for (const [a, b, d] of near) { const n = pack(x + a, y + b, z + d); if (this.cells.has(n) && !seen.has(n)) { seen.add(n); stack.push(n); } } }
      pieces.push(piece);
    }
    pieces.sort((a, b) => b.length - a.length);
    const crumbs = pieces.slice(1).filter((p) => p.length < 12); if (crumbs.length) notes.push(`${crumbs.length} small pieces touch nothing, e.g. ${crumbs.slice(0, 4).map((p) => `${this.get(...p[0])} at ${p[0].join(",")}`).join("; ")}`);
    const loose = []; for (const [k, name] of this.cells) if (/^(grass|dryGrass|flower|wheat|reeds|lantern$|lanternPost|campfire|chest|crate|barrel|torch|mushroom(Red|Glow)|crystals|anvil|signpost|pumpkin|jackLantern)/.test(name)) { const [x, y, z] = unpack(k); if (!this.has(x, y, z - 1)) loose.push(`${name} at ${x},${y},${z}`); }
    if (loose.length) notes.push(`${loose.length} things stand on nothing, e.g. ${loose.slice(0, 4).join("; ")}`);
    const buried = this.lights.filter((l) => { const n = this.get(Math.floor(l.x), Math.floor(l.y), Math.floor(l.z)); if (!n) return false; const t = typeOf(blockId(/^(fence|wall|pane):/.test(n) ? "grass" : n)); return !t.shape && !t.water; }); if (buried.length) notes.push(`${buried.length} lights sit inside solid blocks, e.g. ${buried.slice(0, 3).map((l) => `${l.x},${l.y},${l.z}`).join("; ")}`);
    return notes;
  }
  /** Everything as flat arrays for the renderer. */
  bake() {
    let lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    const list = [...this.cells.entries()].map(([k, name]) => { const p = unpack(k); for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p[i]); hi[i] = Math.max(hi[i], p[i]); } return [p, name]; });
    const [nx, ny, nz] = [0, 1, 2].map((i) => hi[i] - lo[i] + 1), cells = new Uint16Array(nx * ny * nz), lights = [];
    const joins = (kind, x, y, z) => { const n = this.get(x, y, z); if (!n) return false; if (n.startsWith(kind + ":")) return true; const t = typeOf(blockId(n.includes(":") && /^(fence|wall|pane):/.test(n) ? "rock" : n, x, y, z)); return !t.shape && !t.water && !/^(fence|wall|pane):/.test(n); };
    for (const [[x, y, z], name] of list) {
      const link = /^(fence|wall|pane):(.+)$/.exec(name);
      const real = link ? linkedShape(link[1], link[2], joins(link[1], x, y - 1, z), joins(link[1], x + 1, y, z), joins(link[1], x, y + 1, z), joins(link[1], x - 1, y, z)) : name;
      const group = this.groups.get(pack(x, y, z)), id = blockId(group ? `${real}@${group}` : real, x, y, z), light = typeOf(id).light;
      cells[x - lo[0] + nx * (y - lo[1] + ny * (z - lo[2]))] = id;
      if (light) lights.push({ x: x + light.at[0], y: y + light.at[1], z: z + light.at[2], radius: light.radius, power: light.power, colour: light.colour, group: light.group, cell: [x - lo[0], y - lo[1], z - lo[2]] });
    }
    for (const l of this.lights) lights.push({ ...l, cell: null });
    return {
      nx, ny, nz, cells, origin: lo,
      lights: lights.map((l) => ({ x: l.x - lo[0], y: l.y - lo[1], z: l.z - lo[2], radius: l.radius, rgb: lightColour(l.colour).map((c) => c * l.power), group: l.group, cell: l.cell })),
    };
  }
}
export { stairs, slab, slope, layer, sheet, post, beam, fence, wall, pane, banner, minecart, defineShape, defineBlock, rng, hash, smoothNoise, smoothNoise3 } from "./blocks.mjs";
