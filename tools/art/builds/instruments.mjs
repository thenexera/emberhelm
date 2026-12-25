// Instruments: six places that watch, count, send or remember something.
//   observatory · library · clocktower · radiomast · vault · orrery
//
// Each has one thing sculpted by hand from small cubes (a telescope, a spiral stair, clock faces and
// gears, a lattice mast, glass and cabinets, an orrery). The tools for that come first.
import { stairs, slab, slope, layer, sheet, post, beam, fence, wall, banner, defineShape, defineBlock, hash, smoothNoise, smoothNoise3 } from "../world.mjs";

/* ── Directions as they appear in the picture ──────────────────────────── */

const H = Math.SQRT1_2;
/** s blocks to the picture's right and t blocks toward the viewer, as [x, y]. */
const spot = (s, t) => [Math.round((t + s) * H), Math.round((t - s) * H)];

/* ── Ground that stretches across the picture ──────────────────────────── */

/**
 * Like the kit's island, but laid across the frame: `wide` is the half width as the viewer sees it and `deep` the half
 * depth toward the viewer. `lift(x, y)` raises the ground; `flat` keeps circles {x, y, r, z} or boxes {x0, y0, x1, y1, z} level.
 */
function isle(w, { wide = 12, deep = 9, round = 2.2, depth = 6, ragged = 0.35, hills = 0.5, top = "turf", under = "dirt", core = "rock", flat = [], lift = null, seed = w.seed, ores = 0.015, soil = 1 } = {}) {
  const reach = Math.ceil(Math.max(wide, deep) * 1.25) + 1, side = 2 * reach + 3, id = (x, y) => (y + reach + 1) * side + x + reach + 1;
  const level = (x, y) => flat.find((f) => (f.r !== undefined ? Math.hypot(x - f.x, y - f.y) <= f.r + 0.5 : x >= f.x0 && x <= f.x1 && y >= f.y0 && y <= f.y1));
  let land = new Float32Array(side * side);
  for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
    const s = (x - y) * H, t = (x + y) * H, far = (Math.abs(s / wide) ** round + Math.abs(t / deep) ** round) ** (1 / round);
    const solid = 1 - far + (smoothNoise(x / 3.4 + 40, y / 3.4 + 40, seed) - 0.5) * ragged + (smoothNoise(x / 1.9 + 90, y / 1.9, seed + 3) - 0.5) * ragged * 0.25;
    land[id(x, y)] = level(x, y) ? Math.max(solid, 0.12) : solid;
  }
  for (let pass = 0; pass < 3; pass++) {
    const next = land.slice();
    for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
      let sides = 0, corners = 0;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (land[id(x + a, y + b)] > 0.02) sides++;
      for (const [a, b] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) if (land[id(x + a, y + b)] > 0.02) corners++;
      const here = land[id(x, y)];
      if (here > 0.02 && (sides <= 1 || (sides === 2 && corners <= 1))) next[id(x, y)] = 0; else if (here <= 0.02 && (sides >= 3 || (sides === 2 && corners >= 3))) next[id(x, y)] = 0.05;
    }
    land = next;
  }
  const heights = new Map();
  for (let y = -reach; y <= reach; y++) for (let x = -reach; x <= reach; x++) {
    const solid = land[id(x, y)]; if (solid <= 0.02) continue;
    let up = Math.round((lift ? lift(x, y) : 0) + (smoothNoise(x / 4.6 + 10, y / 4.6 + 70, seed + 9) - 0.42) * hills * 2.4 * Math.min(1, solid * 3));
    if (solid > 0.14) up = Math.max(0, up);
    const f = level(x, y); if (f) up = f.z ?? 0;
    const down = Math.max(2, Math.round((0.22 + 0.78 * Math.min(1, solid * 1.7)) * depth * (0.62 + smoothNoise(x / 2.3, y / 2.3 + 20, seed + 17) * 0.7)));
    for (let z = -down; z <= up; z++) {
      const below = up - z;
      w.set(x, y, z, below === 0 ? top : below <= soil + (hash(x, y, 1, seed) < 0.35 ? 1 : 0) ? under : hash(x, y, z, seed + 5) < ores ? ["goldOre", "copperOre", "crystalOre"][Math.floor(hash(x, y, z, seed + 6) * 3)] : core);
    }
    heights.set(`${x},${y}`, up + 1);
  }
  const ground = (x, y) => heights.get(`${Math.round(x)},${Math.round(y)}`) ?? null;
  ground.cells = () => [...heights.entries()].map(([k, z]) => { const [x, y] = k.split(",").map(Number); return { x, y, z }; });
  return ground;
}

/* ── Sculpting: big smooth things cut into whatever cells they pass through ─ */

const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], times = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (v) => times(v, 1 / Math.hypot(...v));
/** Two directions at right angles to n, the first as level as it can be. */
const facing = (n) => { const u = Math.abs(n[2]) > 0.98 ? [1, 0, 0] : unit(cross([0, 0, 1], n)); return [u, unit(cross(n, u))]; };
/** One steady random number for each small cube. */
const grit = (x, y, z, seed = 0) => hash(Math.floor(x * 16), Math.floor(y * 16), Math.floor(z * 16), seed);
const TAU = Math.PI * 2;

/*
 * A part is { lo, hi, near(x, y, z), hit(x, y, z), ink(x, y, z) } in blocks: its bounds, a distance used only to skip
 * cells it cannot reach, whether a point is inside, and what it is painted with there.
 */
const ball = (c, r, ink) => ({ lo: c.map((v) => v - r), hi: c.map((v) => v + r), near: (x, y, z) => Math.hypot(x - c[0], y - c[1], z - c[2]) - r, hit: (x, y, z) => (x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2 <= r * r, ink: (x, y, z) => ink((x - c[0]) / r, (y - c[1]) / r, (z - c[2]) / r, x, y, z) });
/** A round bar from a to b; r may be a number or change along it (0 to 1). ink(share along, blocks along, distance from the axis, x, y, z). */
function rod(a, b, r, ink, { hollow = 0 } = {}) {
  const d = sub(b, a), len = Math.hypot(...d), u = times(d, 1 / len), rad = typeof r === "function" ? r : () => r;
  let most = 0; for (let i = 0; i <= 40; i++) most = Math.max(most, rad(i / 40));
  const along = (x, y, z) => { const p = [x - a[0], y - a[1], z - a[2]], k = dot(p, u); return [k, Math.sqrt(Math.max(0, dot(p, p) - k * k))]; };
  return {
    lo: a.map((v, i) => Math.min(v, b[i]) - most), hi: a.map((v, i) => Math.max(v, b[i]) + most),
    near: (x, y, z) => { const [k, rho] = along(x, y, z), out = Math.max(0, -k, k - len); return Math.hypot(out, Math.max(0, rho - most)); },
    hit: (x, y, z) => { const [k, rho] = along(x, y, z); if (k < 0 || k > len) return false; const R = rad(k / len); return rho <= R && (!hollow || rho >= R - hollow); },
    ink: (x, y, z) => { const [k, rho] = along(x, y, z); return ink(k / len, k, rho, x, y, z); },
  };
}
/** A ring round c in the plane at right angles to n: R its radius, `broad` half its width, `thick` half its thickness. ink(angle, share across, share through, x, y, z). */
function hoop(c, n, R, broad, thick, ink, { from = 0, to = TAU } = {}) {
  n = unit(n); const [u, v] = facing(n), all = to - from >= TAU;
  const local = (x, y, z) => { const p = [x - c[0], y - c[1], z - c[2]], h = dot(p, n), a = dot(p, u), b = dot(p, v); return [h, Math.hypot(a, b), a, b]; };
  const reach = [0, 1, 2].map((i) => (R + broad) * Math.sqrt(Math.max(0, 1 - n[i] * n[i])) + thick * Math.abs(n[i]) + 0.05);
  return {
    lo: c.map((q, i) => q - reach[i]), hi: c.map((q, i) => q + reach[i]),
    near: (x, y, z) => { const [h, rho] = local(x, y, z); return Math.hypot(Math.max(0, Math.abs(h) - thick), Math.max(0, Math.abs(rho - R) - broad)); },
    hit: (x, y, z) => { const [h, rho, a, b] = local(x, y, z); if (Math.abs(h) > thick || Math.abs(rho - R) > broad) return false; if (all) return true; const g = (Math.atan2(b, a) + TAU * 2 - from) % TAU; return g <= to - from; },
    ink: (x, y, z) => { const [h, rho, a, b] = local(x, y, z); return ink((Math.atan2(b, a) + TAU) % TAU, (rho - R) / broad, h / thick, x, y, z); },
    on: (g, r = R) => add(c, add(times(u, Math.cos(g) * r), times(v, Math.sin(g) * r))),
  };
}
/** A box between two corners. */
const block = (lo, hi, ink) => ({ lo, hi, hit: (x, y, z) => x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1] && z >= lo[2] && z <= hi[2], ink });
/** A box turned any way: c its middle, axes [[direction, half size] × 3]. ink(a, b, d as shares -1 to 1, x, y, z). */
function board(c, axes, ink) {
  const ax = axes.map(([d, h]) => [unit(d), h]), share = (x, y, z) => { const p = [x - c[0], y - c[1], z - c[2]]; return ax.map(([d, h]) => dot(p, d) / h); };
  const reach = [0, 1, 2].map((i) => ax.reduce((m, [d, h]) => m + Math.abs(d[i]) * h, 0));
  return { lo: c.map((v, i) => v - reach[i]), hi: c.map((v, i) => v + reach[i]), near: (x, y, z) => { const q = share(x, y, z); return Math.hypot(...q.map((v, i) => Math.max(0, Math.abs(v) - 1) * ax[i][1])); }, hit: (x, y, z) => share(x, y, z).every((v) => Math.abs(v) <= 1), ink: (x, y, z) => ink(...share(x, y, z), x, y, z) };
}
/** Something turned on a lathe, standing upright at (cx, cy): outline(z) gives its radius, or [inner, outer]. ink(angle, radius, z, x, y). */
function turned(cx, cy, z0, z1, outline, ink) {
  let most = 0; for (let i = 0; i <= 80; i++) { const r = outline(z0 + ((z1 - z0) * i) / 80); most = Math.max(most, Array.isArray(r) ? r[1] : r); }
  return { lo: [cx - most, cy - most, z0], hi: [cx + most, cy + most, z1], near: (x, y) => Math.hypot(x - cx, y - cy) - most, hit: (x, y, z) => { if (z < z0 || z > z1) return false; const d = Math.hypot(x - cx, y - cy), r = outline(z); return Array.isArray(r) ? d >= r[0] && d <= r[1] : d <= r; }, ink: (x, y, z) => ink((Math.atan2(y - cy, x - cx) + TAU) % TAU, Math.hypot(x - cx, y - cy), z, x, y) };
}
/** The same part cut from bigger cubes: `n` to a block instead of 16. Curved stone looks chiselled this way, not combed. */
const chunky = (part, n = 4) => ({ ...part, lo: part.lo.map((v, i) => (i < 2 ? v - 1 / n : v)), hi: part.hi.map((v, i) => (i < 2 ? v + 1 / n : v)), near: part.near && ((x, y, z) => part.near(x, y, z) - 1 / n), hit: (x, y, z) => part.hit((Math.floor(x * n) + 0.5) / n, (Math.floor(y * n) + 0.5) / n, z) });
/** The point of a (nearly level) ring that lies in compass direction `degrees`: 45 is toward the viewer, -45 the picture's right, 135 its left. */
const bearing = (ring, c, degrees) => { let best = null, off = 9; for (let i = 0; i < 720; i++) { const p = ring.on((i / 720) * TAU), d = Math.abs(((Math.atan2(p[1] - c[1], p[0] - c[0]) - (degrees * Math.PI) / 180 + TAU * 1.5) % TAU) - Math.PI); if (d < off) { off = d; best = p; } } return best; };
/** Anything else: bounds, a test and an ink. */
const form = (lo, hi, hit, ink, near) => ({ lo, hi, hit, ink, near });
/** A gear with its axle along x, y or z. */
function cog(c, axis, R, teeth, thick, inks, { turn = 0, spokes = 5, hub = 0.22 } = {}) {
  const i0 = "xyz".indexOf(axis), i1 = axis === "x" ? 1 : 0, i2 = axis === "z" ? 1 : 2, at = (...p) => { const a = p[i1] - c[i1], b = p[i2] - c[i2]; return [p[i0] - c[i0], Math.hypot(a, b), Math.atan2(b, a) + turn]; }, tall = (TAU * R) / teeth / 2.6;
  const reach = R + tall, half = thick / 2, span = [0, 1, 2].map((i) => (i === i0 ? half : reach));
  return {
    lo: c.map((v, i) => v - span[i]), hi: c.map((v, i) => v + span[i]),
    hit: (x, y, z) => { const [d, r, a] = at(x, y, z); if (Math.abs(d) > half) return false; const bite = Math.abs((((a * teeth) / TAU) % 1 + 1) % 1 - 0.5), lean = (r - R) / tall; if (r > R - tall * 0.6 && bite < 0.25 + Math.max(0, lean) * 0.08) return false; if (r > R + tall * 0.6) return false; if (r > R * (hub + 0.14) && r < R * 0.7) { const s = Math.abs((((a * spokes) / TAU) % 1 + 1) % 1 - 0.5) * (TAU / spokes) * r; return s < Math.max(0.07, R * 0.075); } return true; },
    ink: (x, y, z) => { const [d, r] = at(x, y, z); const k = r < R * hub ? 4 : r < R * (hub + 0.14) ? 1 : r > R * 0.7 && r < R * 0.76 ? 1 : 2 + (grit(x, y, z, 3) < 0.3 ? 1 : 0); return inks[Math.min(inks.length - 1, k)]; },
  };
}

/** Cuts all parts into the world. Earlier parts win where two meet. Cells that already hold a block are left alone. `lamps`: lights that belong to a cell of the sculpture. */
function carve(w, name, parts, lamps = []) {
  const cells = new Map();
  for (const p of parts) for (let z = Math.floor(p.lo[2]); z < p.hi[2]; z++) for (let y = Math.floor(p.lo[1]); y < p.hi[1]; y++) for (let x = Math.floor(p.lo[0]); x < p.hi[0]; x++) {
    if (p.near && p.near(x + 0.5, y + 0.5, z + 0.5) > 0.87) continue;
    const k = `${x},${y},${z}`; let c = cells.get(k); if (!c) { if (w.has(x, y, z)) continue; cells.set(k, (c = { x, y, z, list: [] })); } c.list.push(p);
  }
  const which = new Uint8Array(4096), made = new Array(4096);
  for (const [k, c] of cells) {
    let any = false;
    for (let i = 0, e = 0; e < 16; e++) for (let b = 0; b < 16; b++) for (let a = 0; a < 16; a++, i++) {
      const x = c.x + (a + 0.5) / 16, y = c.y + (b + 0.5) / 16, z = c.z + (e + 0.5) / 16; let n = 0;
      for (let j = 0; j < c.list.length; j++) { const q = c.list[j], lo = q.lo, hi = q.hi; if (x >= lo[0] && x <= hi[0] && y >= lo[1] && y <= hi[1] && z >= lo[2] && z <= hi[2] && q.hit(x, y, z)) { n = j + 1; any = true; break; } }
      which[i] = n;
    }
    if (!any) continue;
    for (let i = 0, e = 0; e < 16; e++) for (let b = 0; b < 16; b++) for (let a = 0; a < 16; a++, i++) {
      made[i] = 0; if (!which[i]) continue;
      const inside = a > 0 && a < 15 && b > 0 && b < 15 && e > 0 && e < 15 && which[i - 1] && which[i + 1] && which[i - 16] && which[i + 16] && which[i - 256] && which[i + 256];
      if (!inside) made[i] = c.list[which[i] - 1].ink(c.x + (a + 0.5) / 16, c.y + (b + 0.5) / 16, c.z + (e + 0.5) / 16);
    }
    const lamp = lamps.find((l) => Math.floor(l.x) === c.x && Math.floor(l.y) === c.y && Math.floor(l.z) === c.z), id = `instruments:${name}:${k}`, copy = made.slice();
    defineShape(id, (a, b, e) => copy[a + 16 * (b + 16 * e)], { light: lamp ? { at: [lamp.x - c.x, lamp.y - c.y, lamp.z - c.z], radius: lamp.radius ?? 0.17, power: lamp.power ?? 8, colour: lamp.colour ?? "#ffb557", group: 1 } : null });
    w.set(c.x, c.y, c.z, id);
  }
}

/* ── What things are made of ───────────────────────────────────────────── */

const metals = (list, rough = 0.32) => list.map((c) => ({ c, metal: true, rough }));
const satin = (list, gloss = 0.3, rough = 0.3) => list.map((c) => ({ c, gloss, rough }));
const BRASS = metals(["#7a4a14", "#bd842a", "#d09836", "#e0ac4a", "#ffdf92"]);
const COPPER = metals(["#5e2c1a", "#a3543a", "#b66242", "#c87350", "#efad8a"], 0.34);
const STEEL = metals(["#2f3541", "#566070", "#8791a1", "#aeb7c4", "#d4dae3"], 0.36);
const DARKIRON = metals(["#14161c", "#22262f", "#323845", "#454c5b", "#5d6576"], 0.42);
const PALESTONE = ["#6c7382", "#838b9a", "#949cab", "#a4acba", "#b8bfcb"], DARKSTONE = ["#1e222b", "#2f3541", "#3a4150", "#464e5f", "#566073"], WARMSTONE = ["#6f6251", "#8c7d69", "#9e8f79", "#afa089", "#c2b49d"];
const tone = (set, x, y, z, seed = 0) => { const g = grit(x, y, z, seed); return set[g < 0.18 ? 1 : g < 0.78 ? 2 : 3]; };

const WOOD = ["#4b3723", "#75522f", "#8c653c", "#a27c4a", "#c09c68"], wood = (x, y, z) => tone(WOOD, x, y, z, 12);
/** The usual ink for a metal bar: brighter collars at its ends, a dark seam behind each. */
const barInk = (set, ends = 0.12) => (k, along, rho, x, y, z) => (along < ends ? set[3] : along < ends + 0.07 ? set[0] : tone(set, x, y, z));
const flat = (paint) => () => paint;

/* ── Growing things ────────────────────────────────────────────────────── */

/** A tree with a leaning trunk and a crown of several clumps, at s to the right and t toward the viewer. Returns the middle of its crown. */
function grow(w, g, s, t, { log = "oakLog", leaf = "leaf", tall = 5, crown = 2.5, squash = 0.74, lean = [0, 0], clumps = 3, seed = 0, rise = 0 } = {}) {
  const [x, y] = spot(s, t), z = g(x, y); if (z === null) return null;
  let px = x, py = y;
  for (let i = 0; i < tall; i++) { const nx = Math.round(x + lean[0] * (i / tall) ** 1.5), ny = Math.round(y + lean[1] * (i / tall) ** 1.5); if (nx !== px || ny !== py) w.set(px, py, z + i, log); px = nx; py = ny; w.set(px, py, z + i, log); }
  w.ball(px, py, z + tall, crown, leaf, { flat: squash, rough: 0.5, add: true });
  for (let i = 0; i < clumps; i++) { const a = ((i + hash(x, y, i, 71 + seed) * 0.7) / clumps) * TAU, r = crown * (0.55 + hash(x, y, i, 72 + seed) * 0.35); w.ball(px + Math.cos(a) * r, py + Math.sin(a) * r, z + tall - 1 + Math.round(hash(x, y, i, 74 + seed) * (1.7 + rise)), crown * (0.55 + hash(x, y, i, 73 + seed) * 0.22), leaf, { flat: squash, rough: 0.45, add: true }); }
  return [px, py, z + tall];
}
/** Tufts of grass in colours of your own: three kinds, picked by place. */
function tufts(id, colours, tall = 11) {
  for (let v = 0; v < 3; v++) defineShape(`instruments:tuft:${id}:${v}`, (x, y, z) => { if ((x !== y && x !== 15 - y) || x < 1 || x > 14) return 0; const h = tall * (0.35 + hash(x, y, 1, 400 + v) * 0.75); return z < h ? colours[Math.min(colours.length - 1, Math.floor((z / tall) * colours.length + hash(x, y, z, 400 + v) * 0.6))] : 0; });
  return (x, y, z) => `instruments:tuft:${id}:${Math.floor(hash(x, y, z, 19) * 3)}`;
}
/** What hangs from the rim: trailing leaves in your own colours that thin out toward their ends. */
function trailing(w, g, chance, id, colours, { long = 4, seed = w.seed + 70 } = {}) {
  for (const side of ["w", "n"]) for (const end of [0, 1]) defineShape(`instruments:trail:${id}:${side}:${end}`, (x, y, z) => { const [a, d] = side === "w" ? [y, x] : [x, y]; if (d > 1) return 0; const need = 0.66 + (end ? (15 - z) * 0.03 : 0) + (d ? 0.12 : 0); return smoothNoise(a / 2.5, z / 3, 430) + hash(a, z, 1, 5) * 0.4 > need ? colours[Math.floor(hash(a, z, 2, 5) * colours.length)] : 0; });
  for (const { x, y, z } of g.cells()) {
    if (hash(x, y, 5, seed) >= chance) continue;
    for (const [a, b, side, k] of [[1, 0, "w", 6], [0, 1, "n", 7]]) if (!w.has(x + a, y + b, z - 1)) { const n = 1 + Math.floor(hash(x, y, k, seed) * long); for (let i = 0; i < n && w.has(x, y, z - 1 - i); i++) w.add(x + a, y + b, z - 1 - i, `instruments:trail:${id}:${side}:${i === n - 1 ? 1 : 0}`); }
  }
}
/** A brass telescope on three wooden legs, standing on (x, y, z) and looking along compass `degrees`, `up` degrees above level. */
function spyglass(parts, [x, y, z], degrees, up = 42, size = 1) {
  const a = (degrees * Math.PI) / 180, e = (up * Math.PI) / 180, head = [x, y, z + 1.35 * size], d = [Math.cos(a) * Math.cos(e), Math.sin(a) * Math.cos(e), Math.sin(e)];
  parts.push(rod(add(head, times(d, -0.75 * size)), add(head, times(d, 1.05 * size)), (k) => (k > 0.93 ? 0.24 : k > 0.55 ? 0.2 : k > 0.5 ? 0.22 : k > 0.08 ? 0.15 : 0.18) * size, (k, l, r, X, Y, Z) => (k > 0.985 && r < 0.17 * size ? { c: "#8fd0ff", gloss: 0.5, rough: 0.05 } : (k > 0.9 && k < 0.95) || (k > 0.5 && k < 0.55) ? BRASS[4] : tone(BRASS, X, Y, Z))));
  parts.push(ball(head, 0.17 * size, (p, q, r, X, Y, Z) => tone(DARKIRON, X, Y, Z)));
  for (let i = 0; i < 3; i++) { const b = a + 0.5 + (i * TAU) / 3; parts.push(rod([x + Math.cos(b) * 0.55 * size, y + Math.sin(b) * 0.55 * size, z], head, 0.075 * size, (k, l, r, X, Y, Z) => tone(["#4b3723", "#6b4b2c", "#855f38", "#a27e4f"], X, Y, Z))); }
}

/** Hangs a lantern under the lowest leaves above (x, y). */
function hangLamp(w, x, y, name = "lanternHanging") { for (let z = 1; z < 24; z++) if (/leaf|blossom/i.test(w.get(x, y, z) ?? "")) { if (!w.has(x, y, z - 1)) w.set(x, y, z - 1, name); return; } }
/** Hangs a lantern from the edge of a crown nearest the viewer, `s` blocks to the right, so no leaves hide it. */
function hangFront(w, s, name = "lanternHanging") { for (let t = 12; t > -12; t -= 0.5) { const [x, y] = spot(s, t); for (let z = 3; z < 24; z++) if (/leaf|blossom/i.test(w.get(x, y, z) ?? "")) { if (!w.has(x, y, z - 1)) w.set(x, y, z - 1, name); return; } } }
/** A slim dark tree, drawn to a point. */
function cypress(w, g, s, t, tall, { leaf = "pineLeaf", log = "pineLog", broad = 1.45 } = {}) {
  const [x, y] = spot(s, t), z = g(x, y); if (z === null) return;
  w.set(x, y, z, log); for (let i = 1; i <= tall; i++) { const k = i / tall, r = k < 0.25 ? broad * (0.65 + k * 1.4) : broad * (1 - ((k - 0.25) / 0.75) ** 1.8); for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) if (Math.hypot(a, b) <= Math.max(0, r)) w.add(x + a, y + b, z + i, leaf); }
}
/** A full block whose top is drawn from one picture that runs on across its neighbours: draw(x, y) in blocks gives a paint, or { p, h }. */
const pictured = (name, side, draw) => (x, y) => defineBlock(`instruments:${name}:${x},${y}`, { side, top: (a, b) => draw(x + (a + 0.5) / 16, y + (b + 0.5) / 16) });
/** How far a point is from a line between two others, on the flat. */
const offLine = (x, y, [ax, ay], [bx, by]) => { const dx = bx - ax, dy = by - ay, k = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy))); return Math.hypot(x - ax - dx * k, y - ay - dy * k); };

/** A bench of three slats on iron ends, standing at (x, y, z) and facing compass `degrees`. */
function bench(parts, [x, y, z], degrees, long = 2) {
  const a = (degrees * Math.PI) / 180, f = [Math.cos(a), Math.sin(a), 0], l = [-Math.sin(a), Math.cos(a), 0], u = [0, 0, 1], at = (k, h, e = 0) => [x + f[0] * k + l[0] * e, y + f[1] * k + l[1] * e, z + h], slat = (p, q, r, X, Y, Z) => wood(X, Y, Z), iron = (p, q, r, X, Y, Z) => tone(DARKIRON, X, Y, Z);
  for (const k of [-0.24, 0, 0.24]) parts.push(board(at(k, 0.47), [[l, long / 2], [f, 0.1], [u, 0.05]], slat));
  for (const h of [0.74, 0.96]) parts.push(board(at(-0.4, h), [[l, long / 2], [f, 0.05], [u, 0.085]], slat));
  for (const e of [-1, 1]) parts.push(board(at(0, 0.21, e * (long / 2 - 0.2)), [[l, 0.06], [f, 0.34], [u, 0.21]], iron), board(at(-0.42, 0.55, e * (long / 2 - 0.2)), [[l, 0.06], [f, 0.06], [u, 0.52]], iron));
}
/** Round fruit on the outside of a crown, on the two sides the viewer sees. */
function fruit(w, leaf, chance, colours) {
  for (const side of ["w", "n"]) for (let v = 0; v < 3; v++) defineShape(`instruments:fruit:${leaf}:${side}:${v}`, (x, y, z) => { const c = [4 + v * 4, 5 + ((v * 5) % 8)], [d, a] = side === "w" ? [x, y] : [y, x], r = Math.hypot(d - 1.8, a + 0.5 - c[0], z + 0.5 - c[1]); return r > 2.9 ? 0 : colours[z + 0.5 - c[1] > 1.2 ? 2 : z + 0.5 - c[1] < -1 ? 0 : 1]; });
  for (let x = -20; x <= 20; x++) for (let y = -20; y <= 20; y++) for (let z = 3; z < 16; z++) if (w.get(x, y, z) === leaf) for (const [a, b, side] of [[1, 0, "w"], [0, 1, "n"]]) if (!w.has(x + a, y + b, z) && hash(x + a, y + b, z, 87) < chance) w.set(x + a, y + b, z, `instruments:fruit:${leaf}:${side}:${Math.floor(hash(x, y, z, 88) * 3)}`);
}
/** A pigeon on the ground at (x, y, z), facing compass `degrees`. */
function pigeon(parts, [x, y, z], degrees, [dark, coat, pale] = ["#4b5463", "#7d8899", "#a4aebd"]) {
  const a = (degrees * Math.PI) / 180, f = [Math.cos(a), Math.sin(a)], q = (X, Y, Z) => [(X - x) * f[0] + (Y - y) * f[1], (Y - y) * f[0] - (X - x) * f[1], Z - z];
  parts.push(form([x - 0.5, y - 0.5, z], [x + 0.5, y + 0.5, z + 0.72], (X, Y, Z) => { const [k, e, h] = q(X, Y, Z); return (k / 0.27) ** 2 + (e / 0.16) ** 2 + ((h - 0.29) / 0.16) ** 2 < 1 || Math.hypot(k - 0.23, e, h - 0.54) < 0.11 || (Math.hypot(k - 0.19 - (h - 0.4) * 0.2, e) < 0.085 && h > 0.32 && h < 0.52) || (k < -0.16 && k > -0.44 && Math.abs(e) < 0.085 && Math.abs(h - 0.27) < 0.045) || (k > 0.3 && k < 0.41 && Math.abs(e) < 0.035 && Math.abs(h - 0.52) < 0.035) || (Math.abs(k) < 0.04 && Math.abs(Math.abs(e) - 0.08) < 0.035 && h < 0.2); }, (X, Y, Z) => { const [k, e, h] = q(X, Y, Z); return h < 0.13 || k > 0.32 ? "#c9684a" : h > 0.38 && h < 0.48 && k > 0.1 ? "#3f7f74" : k < -0.24 ? dark : Math.abs(e) > 0.1 && k < 0.05 && Math.abs(k + 0.1) < 0.05 ? dark : h > 0.36 && h < 0.4 ? pale : coat; }));
}
/** A small storm lantern standing at (x, y, z): gentler than the kit's, for places where snow throws the light back. */
function stormLamp(parts, lamps, [x, y, z], power = 2.4) {
  parts.push(turned(x, y, z, z + 0.7, (h) => (h < z + 0.1 ? 0.18 : h < z + 0.44 ? 0.14 : h < z + 0.52 ? 0.19 : h < z + 0.6 ? 0.1 : 0.04), (a, r, h) => (h > z + 0.1 && h < z + 0.44 ? { c: "#8a6232", glow: 4.6, glowColour: "#ffb55a", lamp: true } : DARKIRON[3]))); lamps.push({ x, y, z: z + 0.27, power, radius: 0.1, colour: "#ffb866" });
}
/** Smoke that leaves (x, y, z) and leans with the wind: puffs that swell and then thin out, cut from eighth-block cubes. */
function plume(parts, [x, y, z], colours, lean = [0.7, -0.7]) {
  [[0, 0.3, 0.25, 0], [0.08, 0.68, 0.34, 0.08], [0.45, 1.12, 0.45, 0], [0.62, 1.78, 0.44, 0.14], [1.2, 2.16, 0.6, 0], [1.62, 2.92, 0.42, 0.1], [2.45, 3.12, 0.34, 0]].forEach(([k, up, r, off], i) => {
    const c = [x + lean[0] * k + off, y + lean[1] * k + off, z + up], q = (v) => Math.floor(v * 8);
    parts.push(form(c.map((v) => v - r - 0.15), c.map((v) => v + r + 0.15), (X, Y, Z) => Math.hypot((q(X) + 0.5) / 8 - c[0], (q(Y) + 0.5) / 8 - c[1], (q(Z) + 0.5) / 8 - c[2]) < r + (smoothNoise3(q(X) / 2.5, q(Y) / 2.5, q(Z) / 2.5, 81 + i) - 0.5) * 0.34, (X, Y, Z) => colours[Math.floor(hash(q(X) >> 1, q(Y) >> 1, q(Z) >> 1, 82) * colours.length)]));
  });
}
/** Faint moonlight indoors. It stays when the lamps are off, so a dark room still shows its shapes. */
const moonlit = (w, places, power = 1) => { for (const [x, y, z] of places) w.light(x, y, z, { power, colour: "#9db8f0", radius: 0.4, group: 0 }); };
/** Where a point stands round an upright axis: [distance, compass degrees from -180 to 180]. */
const roundAbout = (O, x, y) => [Math.hypot(x - O[0], y - O[1]), (Math.atan2(y - O[1], x - O[0]) * 180) / Math.PI];

/* ═════════════════════════════════════════════════════════════════════════
   6. The orrery
   ═════════════════════════════════════════════════════════════════════════ */

export const orrery = {
  title: "Brass orrery in a violet garden",
  seed: 44,
  build(w) {
    const g = isle(w, { wide: 12.8, deep: 9.4, top: "violetTurf", core: "deep", hills: 0.7, depth: 6, ragged: 0.4, flat: [{ x: 0, y: 0, r: 7.4 }] });
    const C = [0.5, 0.5], sun = [C[0], C[1], 8.7], parts = [];

    // Round plinth: three low steps, a dial inlaid in the top one with a lit mark for every hour
    const joint = (a, r, n) => Math.abs((((a * n) / TAU) % 1) - 0.5) * (TAU / n) * r, INK = ["#141a2c", "#1d2640", "#26314f", "#303d60", "#3d4c74"];
    const riser = (n, top) => (a, r, z, x, y) => (z > top - 0.13 ? (joint(a, r, n) < 0.04 ? PALESTONE[1] : tone(PALESTONE.slice(1), x, y, z, 5)) : joint(a, r, n) < 0.05 ? PALESTONE[0] : tone(PALESTONE, x, y, z, 5));
    parts.push(chunky(turned(C[0], C[1], 2, 2.5, () => 5.3, (a, r, z, x, y) => {
      if (z < 2.4 || r > 5.05) return z > 2.4 ? tone(PALESTONE.slice(1), x, y, z, 5) : tone(PALESTONE, x, y, z, 5);
      if (r > 4.78 && r < 4.88) return BRASS[3];
      if (r > 4.0 && r < 4.08) return BRASS[2];
      if (r >= 4.08 && r <= 4.78) { const q = Math.abs((((a * 48) / TAU) % 1) - 0.5) * (TAU / 48) * r, k = Math.round((a * 48) / TAU - 0.5); if (k % 4 === 0 && Math.hypot(q, r - 4.43) < 0.15) return { c: "#e8c070", glow: 2.6, glowColour: "#ffd490" }; return q < 0.04 && r > 4.5 && k % 4 ? BRASS[3] : tone(INK, x, y, z, 6); }
      const spread = ((a * 8) / TAU + 0.5) % 1 - 0.5, arm = Math.abs(spread) * 2, reach = 3.7 - arm * 4.6, half = ((a * 8) / TAU) % 1; if (r < Math.max(1.6, reach)) return half < 0.5 ? BRASS[3] : BRASS[1];
      const minor = Math.abs(((a * 8) / TAU) % 1 - 0.5) * 2; if (r < 2.7 - minor * 5) return half < 0.5 ? PALESTONE[4] : PALESTONE[1];
      if (hash(Math.floor(x * 16), Math.floor(y * 16), 0, 77) < 0.006) return { c: "#cfdcf5", glow: 1, glowColour: "#bcd2ff" };
      return tone(INK, x, y, z, 6);
    })));
    parts.push(chunky(turned(C[0], C[1], 1.5, 2, () => 6.1, riser(28, 2)))); parts.push(chunky(turned(C[0], C[1], 1, 1.5, () => 6.9, riser(32, 1.5))));

    // Pedestal and the gears that drive it all
    const brass = (k, a, r, x, y, z) => tone(BRASS, x, y, z);
    parts.push(turned(C[0], C[1], 2.5, 3.6, (z) => (z < 2.75 ? 1.5 : z < 3.3 ? 1.15 : 1.35), (a, r, z, x, y) => (z > 3.42 || (z > 2.72 && z < 2.8) ? BRASS[3] : z < 2.75 ? tone(PALESTONE, x, y, z, 7) : ((a * 12) / TAU) % 1 < 0.2 ? PALESTONE[0] : tone(PALESTONE, x, y, z, 7))));
    parts.push(cog([C[0], C[1], 3.78], "z", 1.75, 26, 0.24, BRASS, { spokes: 6 }));
    for (const [deg, R, teeth, set] of [[-38, 0.62, 9, COPPER], [118, 0.86, 12, STEEL]]) { const a = (deg * Math.PI) / 180, far = 1.75 + R + 0.04, x = C[0] + Math.cos(a) * far, y = C[1] + Math.sin(a) * far; parts.push(cog([x, y, 3.78], "z", R, teeth, 0.26, set, { spokes: 4, turn: 0.2 }), rod([x, y, 2.5], [x, y, 4.35], 0.09, (k, l, r, X, Y, Z) => tone(DARKIRON, X, Y, Z)), turned(x, y, 2.5, 2.72, () => 0.32, (p, r, z, X, Y) => tone(BRASS, X, Y, z)), ball([x, y, 4.4], 0.15, () => BRASS[4])); }
    parts.push(rod([C[0], C[1], 3.6], [C[0], C[1], 14.9], (k) => (k < 0.075 ? 0.36 : k < 0.095 ? 0.46 : k > 0.985 ? 0.1 : 0.16), brass), ball([C[0], C[1], 15.15], 0.34, (a, b, c, x, y, z) => tone(BRASS, x, y, z)));

    // The sun: an amber ball of glowing grains. Unlit, it is still a brass-coloured globe
    const grain = (x, y, z) => smoothNoise3(x * 2.4 + 9, y * 2.4, z * 2.4, 21);
    const fire = [{ c: "#9a5a1e", glow: 1.7, glowColour: "#ff8426" }, { c: "#b8752a", glow: 2.7, glowColour: "#ffa440" }, { c: "#cf9440", glow: 4.2, glowColour: "#ffc062" }];
    parts.push(ball(sun, 1.7, (a, b, c, x, y, z) => { const n = grain(x, y, z), edge = Math.abs(smoothNoise3(x * 1.7, y * 1.7 + 5, z * 1.7, 40) - 0.5); return edge < 0.022 ? { c: "#6d3d12", glow: 0.8, glowColour: "#ff7a1e" } : fire[Math.min(2, Math.floor(Math.max(0, n - 0.22) * 5.2))]; }));

    // Orbits: brass hoops, each tilted its own way, each carrying a world
    const track = (a, across, through) => (Math.abs(across) > 0.55 ? BRASS[3] : Math.abs((((a * 60) / TAU) % 1) - 0.5) > 0.42 ? BRASS[0] : BRASS[2]);
    const ring1 = hoop(sun, [0.16, -0.1, 1], 2.8, 0.1, 0.07, track), ring2 = hoop(sun, [-0.24, 0.12, 1], 4.05, 0.12, 0.08, track), ring3 = hoop(sun, [0.1, 0.3, 1], 5.3, 0.14, 0.09, track);
    const frame = hoop(sun, [Math.cos(0.42), Math.sin(0.42), 0], 6.05, 0.22, 0.18, (a, across, through) => (Math.abs(through) > 0.6 || Math.abs(across) > 0.72 ? BRASS[3] : Math.abs((((a * 72) / TAU) % 1) - 0.5) > 0.4 ? BRASS[0] : BRASS[2]));
    const world = (at, r, colours, seed, stripes = 0) => ball(at, r, (a, b, c, x, y, z) => { const n = stripes ? 0.5 + 0.5 * Math.sin(c * stripes + smoothNoise3(x * 2, y * 2, z * 2, seed) * 2) : smoothNoise3(x * 2.2, y * 2.2, z * 2.2, seed) * 1.5 - 0.25; return { c: colours[Math.max(0, Math.min(colours.length - 1, Math.floor(n * colours.length)))], gloss: 0.35, rough: 0.25 }; });
    const giant = bearing(ring3, sun, 101), worlds = [[bearing(ring1, sun, 82), 0.48], [bearing(ring2, sun, -8), 0.8], [bearing(ring2, sun, -168), 0.6], [bearing(ring3, sun, -76), 0.86], [giant, 1.02]];
    for (let i = 0; i < 12; i++) { const z = 1 - (2 * (i + 0.5)) / 12, a = i * 2.39996 + 0.3, r = Math.sqrt(1 - z * z), at = [sun[0] + Math.cos(a) * r * 3.25, sun[1] + Math.sin(a) * r * 3.25, sun[2] + z * 3.25]; if (worlds.every(([c, q]) => Math.hypot(...sub(at, c)) > q + 0.3)) w.light(...at, { power: 4.6, colour: "#ffb45a", radius: 0.35 }); }
    parts.push(world(bearing(ring1, sun, 82), 0.48, ["#8d4227", "#b9643f", "#e09a63"], 3), world(bearing(ring2, sun, -8), 0.8, ["#1f6d66", "#2f9a90", "#7fd6c4", "#d6f2e6"], 4), world(bearing(ring2, sun, -168), 0.6, ["#8a3558", "#c25f88", "#eeb0c8"], 7), world(bearing(ring3, sun, -76), 0.86, ["#2a4fa0", "#4a80d6", "#9cc2f2", "#eaf3fc"], 6));
    parts.push(world(giant, 1.02, ["#a05a28", "#d59a4e", "#f0cf92", "#c07a3a"], 5, 9), hoop(giant, [0.35, 0.4, 1], 1.6, 0.27, 0.05, (a, r) => (Math.abs(r) < 0.2 ? "#6d5236" : r > 0 ? "#ecd0a0" : "#cfa268")), ring1, ring2, ring3, frame);
    // Two braces hold the big ring upright
    for (const k of [-1, 1]) { const d = [-Math.sin(0.42) * k, Math.cos(0.42) * k], foot = [C[0] + d[0] * 3.3, C[1] + d[1] * 3.3, 2.5], hold = [sun[0] + d[0] * 4.35, sun[1] + d[1] * 4.35, sun[2] - 4.2]; parts.push(rod(foot, hold, 0.14, brass), ball(foot, 0.34, (a, b, c, x, y, z) => tone(BRASS, x, y, z)), ball(hold, 0.3, () => BRASS[3])); }

    // Someone was here a moment ago: a small telescope and a chart table
    const stand = (s, t) => { const [x, y] = spot(s, t); return [x + 0.5, y + 0.5, g(x, y) ?? 1]; }, scope = stand(-6.6, 5.4), table = stand(6.4, 5.6);
    spyglass(parts, scope, 100, 40, 1.35);
    parts.push(turned(table[0], table[1], table[2], table[2] + 0.95, (z) => (z > table[2] + 0.82 ? 0.72 : z > table[2] + 0.12 ? 0.12 : 0.4), (a, r, z, x, y) => (z > table[2] + 0.9 && Math.abs(x - table[0]) < 0.5 && Math.abs(y - table[1]) < 0.4 ? (hash(Math.floor(x * 16), Math.floor(y * 16), 1, 3) < 0.1 ? "#ffe9b0" : "#26407a") : tone(["#4b3723", "#6b4b2c", "#855f38", "#a27e4f"], x, y, z))));
    carve(w, "orrery", parts);

    // The garden
    const violet = { log: "cherryLog", leaf: "violetLeaf" };
    grow(w, g, -10, -0.6, { ...violet, tall: 5, crown: 2.5, squash: 0.9, lean: [-1, 1], clumps: 4, rise: 1.6, seed: 7 }); grow(w, g, 10.2, -1.6, { ...violet, tall: 6, crown: 2.7, squash: 0.92, lean: [1, -1], clumps: 5, rise: 1.3, seed: 3 });
    grow(w, g, -6.8, -6.6, { ...violet, tall: 7, crown: 2.5 }); grow(w, g, 6.8, -6.8, { ...violet, tall: 5, crown: 2.4, seed: 5 });
     { const [x, y] = spot(-9.4, 1.4); hangLamp(w, x, y); const [a, b] = spot(9.6, 0.6); hangLamp(w, a, b); }
    for (const [s, t] of [[-3, 8], [3.6, 8]]) { const [x, y] = spot(s, t), z = g(x, y); if (z !== null) w.lamppost(x, y, z, 1); }
    for (const [s, t] of [[-9.6, 3.2], [9.4, 3.4], [-11.4, 1.2], [11.2, 1.4]]) for (const [a, b] of [[0, 0], [1, 0], [0, 1]]) { const [x, y] = spot(s, t), z = g(x + a, y + b); if (z !== null && hash(x + a, y + b, 3, 9) < 0.7) w.add(x + a, y + b, z, "crystals"); }
    const tuft = tufts("violet", ["#3f2f66", "#5a4590", "#7c63b8", "#a78fdc"]);
    w.scatter(g, [tuft, tuft, tuft, "flowerPink", "flowerWhite", "flowerBlue"], 0.42); trailing(w, g, 0.34, "wisteria", ["#5b3f94", "#7a5bbb", "#9d81d6", "#c9b2f0", "#4a3a72"]);
  },
};

/* ═════════════════════════════════════════════════════════════════════════
   1. The observatory
   ═════════════════════════════════════════════════════════════════════════ */

export const observatory = {
  title: "Observatory under the stars",
  seed: 31,
  build(w) {
    const g = isle(w, { wide: 14.4, deep: 9.4, top: "moss", hills: 0.6, depth: 6, ragged: 0.4, flat: [{ x: 0, y: 0, r: 8.2 }, { x: 10, y: -5, r: 2.2 }] });
    const O = [-2.2, -2.2], parts = [], lamps = [], deg = Math.PI / 180, polar = (a, r) => [O[0] + Math.cos(a) * r, O[1] + Math.sin(a) * r];

    // The terrace: midnight stone, a great star before the door, and constellations whose stars are lit
    const NIGHT = ["#141d29", "#1b2735", "#223142", "#2b3d50", "#385065"], SILVER = { c: "#b9c8d8", gloss: 0.3, rough: 0.2 }, STAR = { c: "#e6eef8", glow: 2.6, glowColour: "#cfe2ff" };
    const figures = [[[-6.3, 0.6], [-5.3, 1.9], [-4.1, 1.5], [-3.3, 3.1], [-4.4, 4.5], [-5.6, 3.5], [-5.3, 1.9]], [[3.0, 2.5], [4.3, 1.4], [5.5, 2.3], [6.4, 0.9]], [[5.5, 2.3], [5.2, 4.2], [3.7, 5.2]]];
    const inlay = (X, Y) => {
      const dx = X - 0.5, dy = Y - 0.5, r = Math.hypot(dx, dy), s = (dx - dy) * H, t = (dx + dy) * H, q = t - 5.1, a = Math.atan2(dy, dx);
      const seam = X - Math.floor(X) < 0.063 || Y - Math.floor(Y) < 0.063, base = { p: seam ? NIGHT[0] : { c: NIGHT[1 + Math.floor(hash(Math.floor(X), Math.floor(Y), 3, 8) * 2.99)], gloss: 0.12, rough: 0.35 }, h: seam ? -1 : 0 };
      const u = Math.abs(s), v = Math.abs(q), m = Math.abs(s + q) * H, n = Math.abs(s - q) * H;
      if (u / 0.5 + v / 2.35 < 1) return { p: s * q > 0 ? COPPER[3] : PALESTONE[4], h: 0.6 }; if (v / 0.5 + u / 2.35 < 1) return { p: s * q > 0 ? PALESTONE[4] : COPPER[3], h: 0.6 };
      if (m / 0.36 + n / 1.45 < 1 || n / 0.36 + m / 1.45 < 1) return { p: PALESTONE[2], h: 0.3 };
      const ringed = Math.hypot(s, q); if (Math.abs(ringed - 1.75) < 0.045) return { p: SILVER, h: 0.4 };
      if (Math.abs(r - 7.02) < 0.05 || Math.abs(r - 7.42) < 0.05) return { p: SILVER, h: 0.4 }; if (r > 7.07 && r < 7.37 && Math.abs((((a * 60) / TAU) % 1 + 1) % 1 - 0.5) < 0.1) return { p: SILVER, h: 0.4 };
      for (const f of figures) for (let i = 0; i < f.length; i++) { const e = Math.abs(s - f[i][0]), o = Math.abs(t - f[i][1]), big = i % 2 ? 0.3 : 0.4; if (e ** 0.6 + o ** 0.6 < big ** 0.6) return { p: STAR, h: 0.6 }; }
      for (const f of figures) for (let i = 1; i < f.length; i++) if (offLine(s, t, f[i - 1], f[i]) < 0.04) return { p: SILVER, h: 0.3 };
      if (hash(Math.floor(X * 16), Math.floor(Y * 16), 0, 77) < 0.0035) return { p: { ...STAR, glow: 1.2 }, h: 0 };
      return base;
    };
    const floor = pictured("observatory:floor", (x, y) => (y === 0 || x === 0 ? NIGHT[4] : y === 15 || x === 15 ? NIGHT[0] : y === 8 ? NIGHT[1] : NIGHT[2 + (hash(x, y, 1, 4) < 0.3 ? 1 : 0)]), inlay);
    for (let x = -9; x <= 9; x++) for (let y = -9; y <= 9; y++) { const d = Math.hypot(x, y); if (d <= 7.6) w.set(x, y, 1, floor(x, y)); else if (d <= 8.5 && g(x, y) !== null) w.set(x, y, 1, slab("hewn")); }

    // A round hall: ten bays between pilasters, nine tall windows and a door
    const R = 4.9, z0 = 2, z1 = 6, bays = 10, slot = TAU / bays, off = 27 * deg, front = 45 * deg;
    const turnOf = (a) => (((a - off) / slot) % bays + bays) % bays, bay = (a) => ((turnOf(a) % 1) - 0.5) * slot * R, isDoor = (a) => Math.floor(turnOf(a)) === 0;
    const pane = { c: "#4a3a28", glow: 1.3, glowColour: "#ffb452" }, lead = "#241c14";
    const open = (a, z) => { const u = Math.abs(bay(a)), top = isDoor(a) ? 4.3 : 4.7, half = isDoor(a) ? 0.78 : 0.6; return u < half && z > (isDoor(a) ? 2 : 2.95) && (z < top || Math.hypot(u, z - top) < half); };
    const hewn = (x, y, z) => { const a = Math.atan2(y - O[1], x - O[0]), row = Math.floor(z * 2), k = (((a * R) / 0.95 + (row % 2) * 0.5) % 1 + 1) % 1; return z * 2 - row < 0.13 || k < 0.07 ? PALESTONE[0] : tone(PALESTONE, x, y, z, row); };
    parts.push(turned(O[0], O[1], z0, z1, () => R - 0.34, (a, r, z, x, y) => {
      const u = bay(a); if (!open(a, z)) return tone(WARMSTONE, x, y, z);
      if (!isDoor(a)) return Math.abs(u) < 0.05 || Math.abs((z % 0.8) - 0.4) < 0.045 ? lead : pane;
      if (z > 4.22) return Math.abs(u) < 0.05 || z < 4.32 || Math.abs(Math.hypot(u, z - 4.3) - 0.42) < 0.05 ? lead : pane;
      return Math.abs(u) < 0.035 ? "#2a1a10" : Math.abs(Math.abs(u) - 0.16) < 0.05 && Math.abs(z - 3.1) < 0.06 ? BRASS[4] : Math.abs(((Math.abs(u) * 5) % 1) - 0.5) > 0.42 ? "#3a2415" : tone(["#4a2f1c", "#5d3c24", "#714a2d", "#855a38"], x, y, z);
    }));
    parts.push(chunky(form([O[0] - R - 0.35, O[1] - R - 0.35, z0], [O[0] + R + 0.35, O[1] + R + 0.35, z1], (x, y, z) => { const d = Math.hypot(x - O[0], y - O[1]), a = Math.atan2(y - O[1], x - O[0]); if (d < R - 0.45 || d > R + 0.32) return false; if (d > R) return (Math.abs(Math.abs(bay(a)) - slot * R * 0.5) < (z < 2.45 || z > 5.4 ? 0.4 : 0.28) || z < 2.35) && !(isDoor(a) && open(a, z)); return !open(a, z); }, hewn, (x, y) => Math.abs(Math.hypot(x - O[0], y - O[1]) - R) - 0.3), 5));
    // Cornice on small brackets, with a railed walk round the foot of the dome
    parts.push(form([O[0] - 6.1, O[1] - 6.1, 5.55], [O[0] + 6.1, O[1] + 6.1, 6], (x, y, z) => { const d = Math.hypot(x - O[0], y - O[1]), a = Math.atan2(y - O[1], x - O[0]); return d > R - 0.1 && d < R + 0.35 + (z - 5.55) * 1.2 && Math.abs((((a * 40) / TAU) % 1 + 1) % 1 - 0.5) < 0.24; }, (x, y, z) => tone(PALESTONE.slice(1), x, y, z, 2), (x, y) => Math.abs(Math.hypot(x - O[0], y - O[1]) - R - 0.4) - 0.6));
    parts.push(chunky(turned(O[0], O[1], z1, z1 + 0.42, (z) => (z < z1 + 0.14 ? 5.8 : 6.05), (a, r, z, x, y) => (r < 4.8 ? (Math.abs(((x * 2.5) % 1) + (x < 0 ? 1 : 0) - 0.5) > 0.44 ? "#3a2415" : tone(["#4a2f1c", "#5d3c24", "#6b472b", "#7a5232"], x, y, z)) : z > z1 + 0.3 ? PALESTONE[4] : tone(PALESTONE.slice(1), x, y, z, 9))), 5));
    const rail = (z, r = 0.045) => parts.push(turned(O[0], O[1], z - r, z + r, () => [5.86 - r, 5.86 + r], () => BRASS[3]));
    rail(7.12); rail(6.78, 0.03); for (let i = 0; i < 36; i++) { const [x, y] = polar(i * 10 * deg, 5.86); if (x + y > O[0] + O[1] - 3) parts.push(rod([x, y, 6.42], [x, y, 7.12], i % 3 ? 0.035 : 0.065, () => BRASS[2])); }
    // Portico: two slim columns and a little copper hood, a lantern under it
    for (const e of [-1, 1]) { const [x, y] = polar(front + e * 15.5 * deg, R + 1.2); parts.push(turned(x, y, 2, 4.72, (z) => (z < 2.2 || z > 4.52 ? 0.33 : z < 2.32 || z > 4.42 ? 0.26 : 0.2), (a, r, z, X, Y) => (z < 2.2 || z > 4.52 ? PALESTONE[4] : Math.floor((a * 10) / TAU) % 2 ? PALESTONE[3] : PALESTONE[1]))); }
    parts.push(form([O[0] + 2, O[1] + 2, 4.72], [O[0] + 7, O[1] + 7, 5.6], (x, y, z) => { const d = Math.hypot(x - O[0], y - O[1]), a = Math.atan2(y - O[1], x - O[0]) - front, u = a * (R + 1); return d > R - 0.1 && d < R + 1.62 && Math.abs(u) < 2.15 && z < 4.95 + 0.62 * Math.cos((u / 2.15) * 1.5); }, (x, y, z) => { const d = Math.hypot(x - O[0], y - O[1]); return z < 4.92 ? PALESTONE[3] : d > R + 1.5 ? tone(COPPER, x, y, z) : { c: ["#2f7a6b", "#3d8f7d", "#52a592"][Math.floor(grit(x, y, z, 4) * 3)], gloss: 0.15, rough: 0.4 }; }));
    const lit = [...polar(front, R + 0.95), 4.36]; parts.push(block([lit[0] - 0.17, lit[1] - 0.17, 4.12], [lit[0] + 0.17, lit[1] + 0.17, 4.56], () => ({ c: "#8a6232", glow: 5, glowColour: "#ffbb60", lamp: true })), rod([lit[0], lit[1], 4.5], [lit[0], lit[1], 4.75], 0.05, () => DARKIRON[2])); lamps.push({ x: lit[0], y: lit[1], z: lit[2], power: 13, radius: 0.15 });

    // Dome of green copper, its shutters rolled aside
    const D = [O[0], O[1], z1 + 0.62], Rd = 5.15, look = 0.1, dir = [Math.cos(look), Math.sin(look), 0], side = [-Math.sin(look), Math.cos(look), 0];
    const GREEN = ["#1f5a4f", "#2f7a6b", "#3d8f7d", "#52a592", "#7cc6b4"], slit = 1.4;
    const inSlit = (p, half) => Math.abs(dot(p, side)) < half && dot(p, dir) > -1.4 && p[2] > 0.55;
    parts.push(form([D[0] - 5.7, D[1] - 5.7, D[2] - 0.2], [D[0] + 5.7, D[1] + 5.7, D[2] + 5.7], (x, y, z) => {
      const p = [x - D[0], y - D[1], z - D[2]], d = Math.hypot(...p); if (d < Rd - 0.3 || d > Rd + 0.5) return false;
      if (inSlit(p, slit)) return false; if (d <= Rd) return true; if (inSlit(p, slit + 0.26)) return true;
      if (d < Rd + 0.32 && d > Rd + 0.12 && inSlit(p, slit + 1.55) && p[2] > 0.8 && dot(p, dir) > -1) return true; // rolled-back shutters
      return d < Rd + 0.1 && (p[2] < 0.35 || Math.abs((((Math.atan2(p[1], p[0]) - look) * 18) / TAU % 1 + 1) % 1 - 0.5) * (TAU / 18) * Math.hypot(p[0], p[1]) < 0.08);
    }, (x, y, z) => {
      const p = [x - D[0], y - D[1], z - D[2]], d = Math.hypot(...p); if (d < Rd - 0.12) return tone(["#5a3a20", "#7a5230", "#94683f", "#ab7d50"], x, y, z);
      if (inSlit(p, slit + 0.27) || p[2] < 0.35) return tone(COPPER, x, y, z); const shutter = d > Rd + 0.13, band = Math.asin(Math.min(1, p[2] / d)) / 0.24; if (!shutter && band % 1 < 0.07) return GREEN[0];
      const n = smoothNoise3(x * 1.2, y * 1.2, z * 0.7, 8) * 0.75 + grit(x, y, z, 4) * 0.25 + (shutter ? 0.16 : 0); return { c: GREEN[Math.min(4, Math.floor(n * 5))], gloss: 0.18, rough: 0.35 };
    }, (x, y, z) => Math.abs(Math.hypot(x - D[0], y - D[1], z - D[2]) - Rd - 0.1) - 0.4));

    // The telescope: a stepped brass barrel on an iron fork, with a finder on its back
    const eye = unit([Math.cos(look), Math.sin(look), 1.02]), from = add(D, [0, 0, 0.9]), up = unit(cross(eye, side)).map((v, i, u) => (u[2] < 0 ? -v : v)), at = (k, lift = 0) => add(add(from, times(eye, k)), times(up, lift));
    parts.push(rod(at(-1.2), at(9.7), (k) => (k > 0.985 ? 1.12 : k > 0.86 ? 1.03 : k > 0.845 ? 1.12 : k > 0.6 ? 0.86 : k > 0.58 ? 0.96 : k > 0.34 ? 0.72 : k > 0.32 ? 0.84 : 0.58), (k, along, rho, x, y, z) => { if (k > 0.985 && rho < 0.92) return { c: "#8cc6ea", gloss: 0.6, rough: 0.04, glow: 0.55, glowColour: "#9fdcff" }; if (k > 0.97 || (k > 0.845 && k < 0.87) || (k > 0.58 && k < 0.61) || (k > 0.32 && k < 0.35)) return BRASS[4]; if (k > 0.87) return tone(BRASS.slice(1), x, y, z); return along % 0.5 < 0.05 ? BRASS[1] : tone(BRASS, x, y, z); }));
    parts.push(rod(at(4.9, 1.24), at(7.9, 1.24), (k) => (k > 0.86 ? 0.27 : k < 0.1 ? 0.15 : 0.19), (k, l, r, x, y, z) => (k > 0.95 && r < 0.18 ? "#8cc6ea" : k > 0.84 && k < 0.9 ? BRASS[4] : tone(BRASS, x, y, z)))); for (const k of [5.6, 7.1]) parts.push(rod(at(k, 0.7), at(k, 1.24), 0.09, () => BRASS[1]));
    for (const e of [-1, 1]) parts.push(board(add(add(D, times(side, e * 1.12)), [0, 0, 0.5]), [[dir, 0.5], [side, 0.14], [[0, 0, 1], 1.5]], (a, b, c, x, y, z) => tone(DARKIRON, x, y, z)), ball(add(from, times(side, e * 1.12)), 0.4, (a, b, c, x, y, z) => tone(COPPER, x, y, z)));
    carve(w, "observatory", parts, lamps);
    w.light(D[0] + 0.4, D[1] + 2.4, D[2] + 2.6, { power: 9, colour: "#ffa850" }); w.light(D[0] + 2.4, D[1] - 1.9, D[2] + 2.0, { power: 9, colour: "#ffa850" });
    for (let i = 1; i < bays; i++) { const a = off + (i + 0.5) * slot, [x, y] = polar(a, 6.7); if (x + y > -4) w.light(x, y, 3.4, { power: 2 }); }

    // A night garden: clipped hedges, slim trees, beds of blue and moonflowers
    for (const { x, y, z } of g.cells()) { const d = Math.hypot(x, y), s = (x - y) * H, t = (x + y) * H; if (d > 8.5 && d < 9.6 && Math.abs(s) > 5.6 && t < 6.2 && !w.has(x, y, z) && w.get(x, y, z - 1) === "moss") w.set(x, y, z, "leaf"); }
    for (const [s, t, tall] of [[-9.4, -4.6, 8], [-11.6, -2, 7], [-12.2, 0.8, 6], [9.6, -4.8, 8], [12, -2, 7], [12.4, 0.8, 5]]) cypress(w, g, s, t, tall);
    defineShape("instruments:moonflower", (x, y, z) => { for (const [a, b, h] of [[4, 5, 9], [10, 4, 7], [8, 11, 11], [12, 9, 6], [3, 12, 6]]) { if (x === a && y === b && z < h) return "#3f6a4a"; const d = Math.abs(x - a) + Math.abs(y - b) + Math.abs(z - h); if (d === 0) return { c: "#fff0c4", glow: 0.7, group: 0 }; if (d <= 2 && z >= h && Math.max(Math.abs(x - a), Math.abs(y - b)) < 2) return { c: "#a9c0ee", glow: 0.16, glowColour: "#8fb2ff", group: 0 }; } return 0; });
    for (const [s, t] of [[-5, 6.8], [5.2, 6.7]]) { const [x, y] = spot(s, t); w.lamppost(x, y, g(x, y) ?? 1, 1); }
    for (const { x, y, z } of g.cells()) { const d = Math.hypot(x, y), s = (x - y) * H; if (d > 8.5 && d < 9.7 && Math.abs(s) > 1.6 && !w.has(x, y, z) && w.get(x, y, z - 1) === "moss" && hash(x, y, 2, 8) < 0.8) w.set(x, y, z, hash(x, y, 3, 8) < 0.45 ? "flowerBlue" : hash(x, y, 4, 8) < 0.5 ? "instruments:moonflower" : "flowerWhite"); }
    { const [a, b] = spot(10.8, 3.4), z = g(a, b) ?? 1, seat = []; bench(seat, [a + 0.5, b + 0.5, z], 90, 2.6); carve(w, "observatory:seats", seat); if (g(a + 2, b) !== null) w.lantern(a + 2, b, g(a + 2, b)); }
    { // A rug on the lawn, a small telescope beside it and a lantern: somebody is out watching
      const lawn = [], [x, y] = spot(-7.6, 5), z = g(x, y) ?? 1, [a, b] = spot(-9.8, 3.6); for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) if (g(x + i, y + j) !== null) w.set(x + i, y + j, g(x + i, y + j), layer("stripesRed", 1));
      spyglass(lawn, [a + 0.5, b + 0.5, g(a, b) ?? 1], 150, 38, 1.25); carve(w, "observatory:lawn", lawn); w.lantern(x + 1, y + 2, g(x + 1, y + 2) ?? z);
      for (const [s, t] of [[-0.7, 9], [0.2, 10.2], [-0.4, 11.2]]) { const [c, d] = spot(s, t), h = g(c, d); if (h !== null && !w.has(c, d, h)) w.set(c, d, h, layer("hewnPlate", 2)); }
    }
    w.scatter(g, ["grass", "grass", "grass", "flowerBlue"], 0.3); trailing(w, g, 0.34, "moss", ["#1f4a38", "#2c6048", "#3f7a58", "#63a07a"]);
  },
};

/* ═════════════════════════════════════════════════════════════════════════
   2. The library
   ═════════════════════════════════════════════════════════════════════════ */

export const library = {
  title: "Library tower, sliced open",
  seed: 23,
  build(w) {
    const g = isle(w, { wide: 14, deep: 9.2, top: "autumnTurf", hills: 0.7, depth: 6, ragged: 0.4, flat: [{ x: -2, y: -2, r: 7.4 }, { x: 2, y: 2, r: 3 }] });
    const O = [-1.5, -1.5], R = 5.7, D = Math.PI / 180, parts = [], lamps = [], at = (deg, r, z) => [O[0] + Math.cos(deg * D) * r, O[1] + Math.sin(deg * D) * r, z];
    const levels = [1.6, 4.4, 7.0, 9.6], eave = 10.7, peak = 5.2, brim = 6.5, well = R - 2.25;
    const cut = [-29, 72], gone = (d, from = cut[0], to = cut[1]) => d > from && d < to, OAK = ["#5c4327", "#7b5c37", "#927045", "#a88453", "#c4a06a"], oak = (x, y, z) => tone(OAK, x, y, z, 2);
    const around = (z0, z1, r0, r1, hit, ink) => form([O[0] - r1, O[1] - r1, z0], [O[0] + r1, O[1] + r1, z1], (x, y, z) => { const [r, d] = roundAbout(O, x, y); return r >= r0 && r <= r1 && hit(r, d, z); }, (x, y, z) => { const [r, d] = roundAbout(O, x, y); return ink(r, d, z, x, y); }, (x, y) => { const r = Math.hypot(x - O[0], y - O[1]); return Math.max(r0 - r, r - r1); });

    // Foot of the tower: two round steps and a boarded floor with a rug
    parts.push(around(1.5, 1.6, 0, R - 0.45, () => true, (r, d, z, x, y) => { if (r < 2.7) return r > 2.55 || (r > 2.1 && r < 2.2) ? "#d9b45a" : r > 2.2 ? (Math.floor(d / 9) % 2 ? "#7a2430" : "#a53a3f") : r > 1.6 ? "#7a2430" : "#94323a"; const row = Math.floor((x + 40) * 3); return ((x + 40) * 3) % 1 < 0.17 || ((y + 40 + row * 0.37) * 0.8) % 1 < 0.05 ? OAK[0] : tone(OAK, x, y, z, row); }));
    const base = (n, top) => (r, d, z, x, y) => (Math.abs((((d + 360) * n) / 360) % 1 - 0.5) > 0.47 ? WARMSTONE[0] : z > top - 0.1 ? tone(WARMSTONE.slice(1), x, y, z, 5) : tone(WARMSTONE, x, y, z, 5));
    parts.push(chunky(around(1, 1.5, 0, R + 0.45, () => true, base(30, 1.5)))); parts.push(chunky(around(1, 1.25, R + 0.3, R + 1.15, () => true, base(34, 1.25))));

    // The wall: brick, with stone bands, stone edges where it is sliced, and lit windows on the side still whole
    const windows = [[92, 0], [92, 1], [92, 2], [92, 3], [123, 1], [123, 2], [123, 3]], opening = (d, z) => windows.some(([c, l]) => { const u = Math.abs((d - c) * D * R), h = z - levels[l] - 0.62; return u < 0.42 && h > 0 && (h < 0.95 || Math.hypot(u, h - 0.95) < 0.42); });
    const framed = (d, z) => windows.some(([c, l]) => { const u = Math.abs((d - c) * D * R), h = z - levels[l] - 0.62; return u < 0.6 && h > -0.16 && (h < 0.95 || Math.hypot(u, h - 0.95) < 0.6); });
    parts.push(around(1.5, 11.5, R - 0.36, R - 0.28, (r, d, z) => !gone(d) && opening(d, z), (r, d, z) => (Math.abs(((z * 2.6) % 1) - 0.5) > 0.42 || Math.abs((((d - 92 + 360) % 31) * D * R)) < 0.045 ? "#2a1f16" : { c: "#4a3a28", glow: 1.35, glowColour: "#ffb050" })));
    parts.push(chunky(around(1.5, 11, R - 0.5, R, (r, d, z) => !gone(d) && !opening(d, z), (r, d, z, x, y) => {
      if (r < R - 0.36) return tone(["#3a2a1c", "#4b3826", "#5a4430", "#6a5139"], x, y, z); const edge = Math.min(Math.abs(d - cut[0]), Math.abs(d - cut[1]));
      if (edge < 1.6 || (edge < (Math.floor(z * 2) % 2 ? 9 : 6) && d > 0) || (d < 0 && edge < 7) || framed(d, z)) return (z * 2) % 1 < 0.12 ? WARMSTONE[0] : tone(WARMSTONE.slice(1), x, y, z, 7);
      const row = Math.floor(z * 4), k = ((((d + 360) * D * R) / 0.5 + (row % 2) * 0.5) % 1 + 1) % 1; return (z * 4) % 1 < 0.2 || k < 0.12 ? "#5f4a42" : tone(["#7a3729", "#8a3f30", "#9a4a38", "#a85643"], x, y, z, row + Math.floor(((d + 360) * D * R) / 0.5));
    }), 8));
    for (const l of levels.slice(1)) parts.push(around(l - 0.16, l + 0.06, R - 0.02, R + 0.14, (r, d) => !gone(d), (r, d, z, x, y) => tone(WARMSTONE.slice(1), x, y, z, 6)));
    parts.push(around(1.5, 7.6, R - 0.05, R + 0.17, (r, d, z) => !gone(d, cut[0], cut[1] + 5) && d > 0 && !opening(d, z) && smoothNoise(d / 5.5, z * 1.6, 61) + grit(d, z, r, 3) * 0.24 > 0.5 + z * 0.055 + (r > R + 0.08 ? 0.1 : 0), (r, d, z) => ["#7a2f1c", "#a8451f", "#c96a2a", "#e0923c", "#6b6a2c"][Math.floor(hash(Math.floor(d * 1.3), Math.floor(z * 8), 1, 8) * 5)]));

    // Four floors of books round a well: shelves, galleries, brass rails, a lamp on every third upright
    const BOOKS = ["#a5352c", "#c9573c", "#2c6d86", "#3f96ad", "#357a52", "#d0a340", "#eadcb4", "#6a4590", "#8f5a33", "#e08a45", "#2f4f8a", "#b9a27a"];
    levels.forEach((l, n) => {
      const tall = n === 0 ? 2.45 : n === 3 ? 2.1 : 2.2, front = R - 1.02, rows = Math.floor(tall / 0.52), pitch = tall / rows;
      const place = (d, z) => { const arc = (d + 180) * D * front, h = (z - l) % pitch, row = Math.floor((z - l) / pitch), upright = Math.abs((((d + 180) / 15) % 1) - 0.5) > 0.465; let i = Math.floor(arc / 0.135); if (hash(i, row, n, 31) < 0.4) i -= 1; return { h, row, upright, i }; };
      parts.push(around(l, l + tall + 0.08, front, R - 0.5, (r, d, z) => {
        if (gone(d, cut[0] - 5, cut[1] + 5)) return false; if (opening(d, z)) return false; const q = place(d, z); if (z > l + tall - 0.02 || q.upright) return true; if (q.h < 0.075) return r > front + 0.03;
        const high = pitch * (0.62 + hash(q.i, q.row, n, 5) * 0.26), missing = hash(q.i, q.row, n, 6) < 0.07; return r > R - 0.58 || (!missing && q.h < high && r > front + 0.07 + hash(q.i, q.row, n, 7) * 0.08);
      }, (r, d, z, x, y) => {
        const q = place(d, z); if (z > l + tall - 0.02 || q.upright || q.h < 0.075) return r < front + 0.05 && q.upright ? OAK[2 + (grit(x, y, z) < 0.3 ? 1 : 0)] : oak(x, y, z); if (r > R - 0.6) return "#2a1d12";
        const set = Math.floor(hash(Math.floor(q.i / 5), q.row, n, 8) * BOOKS.length), c = BOOKS[(set + (hash(q.i, q.row, n, 9) < 0.45 ? Math.floor(hash(q.i, q.row, n, 10) * BOOKS.length) : 0)) % BOOKS.length], up = q.h - 0.075;
        return hash(q.i, q.row, n, 11) < 0.5 && ((up > 0.05 && up < 0.11) || (up > 0.2 && up < 0.26)) ? "#e8c66a" : c;
      }));
      if (n > 0) {
        parts.push(around(l - 0.26, l, well - 0.1, R - 0.45, (r, d, z) => !gone(d) && (r > well + 0.02 || z > l - 0.2), (r, d, z, x, y) => (r < well + 0.06 || Math.min(Math.abs(d - cut[0]), Math.abs(d - cut[1])) < 1.6 ? OAK[4] : z < l - 0.05 ? tone(["#3a2a1c", "#4b3826", "#5a4430", "#6a5139"], x, y, z) : Math.abs((((d + 360) * D * r) / 0.4) % 1 - 0.5) > 0.44 ? OAK[0] : oak(x, y, z))));
        const rail = (h, half) => parts.push(around(l + h - half, l + h + half, well - half, well + half, (r, d) => !gone(d), () => BRASS[3])); rail(0.68, 0.04);
        for (let d = cut[1] + 6; d <= 360 + cut[0] - 5; d += 12.2) parts.push(rod(at(d, well, l), at(d, well, l + 0.7), 0.032, () => BRASS[1]));
        for (const d of [cut[0] - 0.6, cut[1] + 0.6]) { parts.push(rod(at(d, well, l + 0.68), at(d, R - 1.1, l + 0.68), 0.04, () => BRASS[3])); for (const r of [well, (well + R - 1.1) / 2, R - 1.1]) parts.push(rod(at(d, r, l), at(d, r, l + 0.7), 0.045, () => BRASS[2])); }
      }
      for (const d of [135, 165, 195, 225, 255, 285, 315]) { const p = at(d + 7.5, front - 0.16, l + tall - 0.42); parts.push(ball(p, 0.13, () => ({ c: "#a07a48", glow: 5.5, glowColour: "#ffc878", lamp: true })), rod([p[0], p[1], p[2] - 0.12], at(d + 7.5, front + 0.05, l + tall - 0.6), 0.04, () => BRASS[2])); lamps.push({ x: p[0], y: p[1], z: p[2], power: n === 0 ? 3.4 : 2.7, radius: 0.12, colour: "#ffbe6e" }); }
    });

    // Ladders leaning on the shelves
    for (const [n, d] of [[0, 277.5], [0, 197], [1, 247.5], [2, 277.5], [2, 197], [3, 247.5]]) {
      const l = levels[n], front = R - 1.02, foot = at(d, front - (n ? 0.78 : 1), l), head = at(d, front - 0.06, l + (n === 0 ? 2.3 : 1.95)), across = [-Math.sin(d * D) * 0.24, Math.cos(d * D) * 0.24, 0], pale = (k, a, r, x, y, z) => tone(["#a07a48", "#d2ae74", "#e2c48e", "#efd8a8"], x, y, z);
      for (const e of [-1, 1]) parts.push(rod(add(foot, times(across, e)), add(head, times(across, e)), 0.05, pale)); for (let i = 1; i < 8; i++) { const c = add(foot, times(sub(head, foot), i / 8)); parts.push(rod(sub(c, across), add(c, across), 0.038, pale)); }
    }

    // The spiral stair up the middle, one turn to a floor, with a small bridge to each gallery
    const arrive = 300, tread = 16, broad = 1.25;
    const climb = (x, y, z) => { const [r, d] = roundAbout(O, x, y), k = (((d - arrive) / 360) % 1 + 1) % 1, i = Math.floor(k * tread); for (let n = 0; n < 3; n++) { const lo = levels[n], gap = levels[n + 1] - lo, top = lo + ((i + 1) / tread) * gap; if (z > top - 0.12 && z <= top) return 1; if (r > broad - 0.1 && z > top + 0.6 && z <= top + 0.7) return 2; if (r > broad - 0.09 && z > top && z < top + 0.62 && Math.abs(((k * tread) % 1) - 0.5) < 0.14) return 3; } return 0; };
    parts.push(rod([O[0], O[1], 1.6], [O[0], O[1], 11.7], 0.14, (k, l, r, x, y, z) => (l % 1.3 < 0.1 ? BRASS[3] : tone(["#15171d", "#1d2028", "#272b35", "#323743"], x, y, z))));
    parts.push(form([O[0] - broad, O[1] - broad, 1.6], [O[0] + broad, O[1] + broad, 10.4], (x, y, z) => Math.hypot(x - O[0], y - O[1]) < broad && climb(x, y, z) > 0, (x, y, z) => { const c = climb(x, y, z), r = Math.hypot(x - O[0], y - O[1]); return c === 1 ? (r > broad - 0.1 ? "#4a4f5c" : tone(["#15171d", "#1d2028", "#272b35", "#323743"], x, y, z, 5)) : c === 2 ? BRASS[4] : "#23262f"; }));
    for (const l of levels.slice(1)) { const d = [Math.cos(arrive * D), Math.sin(arrive * D), 0], e = [-d[1], d[0], 0], c = add([O[0], O[1], l - 0.09], times(d, (well + broad) / 2)); parts.push(board(c, [[d, (well - broad) / 2 + 0.1], [e, 0.42], [[0, 0, 1], 0.09]], (p, q, r, x, y, z) => oak(x, y, z))); for (const k of [-0.4, 0.4]) parts.push(rod(add(add(c, times(d, (broad - well) / 2)), add(times(e, k), [0, 0, 0.78])), add(add(c, times(d, (well - broad) / 2)), add(times(e, k), [0, 0, 0.78])), 0.04, () => BRASS[3])); }
    parts.push(ball([O[0], O[1], 11.95], 0.32, () => ({ c: "#a07a48", glow: 3.4, glowColour: "#ffb862", lamp: true }))); for (let i = 0; i < 4; i++) w.light(...at(45 + i * 90, 0.8, 11.9), { power: 2.6, colour: "#ffbe6e", radius: 0.2 });

    // Reading desks with green-shaded lamps, stools, a globe
    const desk = (deg, r, turn) => {
      const c = at(deg, r, 1.6), a = turn * D, f = [Math.cos(a), Math.sin(a), 0], l = [-f[1], f[0], 0], u = [0, 0, 1], q = (k, e, h) => [c[0] + f[0] * k + l[0] * e, c[1] + f[1] * k + l[1] * e, c[2] + h];
      parts.push(board(q(0, 0, 0.72), [[l, 0.85], [f, 0.42], [u, 0.055]], (p, i, o, x, y, z) => (Math.abs(p) < 0.62 && Math.abs(i) < 0.72 && z > 1.6 + 0.76 ? "#2f5a44" : tone(["#3a2415", "#4a2f1c", "#5d3c24", "#714a2d"], x, y, z))));
      for (const e of [-1, 1]) parts.push(board(q(0, e * 0.72, 0.34), [[l, 0.06], [f, 0.34], [u, 0.34]], (p, i, o, x, y, z) => tone(["#3a2415", "#4a2f1c", "#5d3c24", "#714a2d"], x, y, z)));
      const lamp = q(-0.12, 0.42, 1.16); parts.push(rod(q(-0.12, 0.42, 0.77), lamp, 0.035, () => BRASS[3]), board(lamp, [[l, 0.2], [f, 0.12], [u, 0.075]], () => ({ c: "#2f8a5a", glow: 1.5, glowColour: "#58e098" }))); w.light(...q(0.06, 0.4, 1.02), { power: 1.3, colour: "#ffd890", radius: 0.06 });
      parts.push(board(q(0.05, -0.12, 0.79), [[l, 0.24], [f, 0.17], [u, 0.03]], (p) => (Math.abs(p) < 0.1 ? "#b8ab8c" : "#f3ead2")), board(q(-0.1, -0.58, 0.88), [[l, 0.15], [f, 0.2], [u, 0.1]], (p, i, o) => (o > 0.3 ? "#a5352c" : o > -0.35 ? "#2c6d86" : "#d0a340")));
      parts.push(turned(...q(0.72, -0.05, 0).slice(0, 2), 1.6, 2.1, (z) => (z > 2.0 ? 0.24 : 0.07), (p, r2, z, x, y) => (z > 2.0 ? "#7a2430" : wood(x, y, z))));
    };
    desk(4, R - 1.75, 200); desk(46, R - 1.5, 235);
    const globe = at(-22, R - 1.5, 2.65); parts.push(ball(globe, 0.36, (p, q, r, x, y, z) => ({ c: smoothNoise3(x * 3, y * 3, z * 3, 15) > 0.52 ? "#7f9a55" : "#2f6f96", gloss: 0.4, rough: 0.2 })), hoop(globe, [0.9, 0.3, 0.2], 0.42, 0.04, 0.03, () => BRASS[3]), rod([globe[0], globe[1], 1.6], [globe[0], globe[1], 2.3], 0.05, () => BRASS[2]), turned(globe[0], globe[1], 1.6, 1.7, () => 0.26, (p, r, z, x, y) => wood(x, y, z)));

    // The roof: green tiles over rafters, sliced a little less than the wall
    const TILE = ["#17301f", "#28503a", "#33674a", "#428058", "#6bab7c"], over = (r) => eave + (1 - r / brim) * peak, slice = [-17, 60];
    parts.push(around(eave - 0.4, eave + peak + 0.3, 0, brim + 0.08, (r, d, z) => { if (gone(d, ...slice)) return false; const h = z - over(r), row = ((brim - r) / 0.42) % 1; if (h > -0.34 && h < 0.02 + (1 - row) * 0.09) return true; return h > -0.62 && h <= -0.34 && r > 0.3 && Math.abs((((d + 360) / 20) % 1) - 0.5) * 20 * D * r < 0.09; }, (r, d, z, x, y) => {
      const h = z - over(r), edge = Math.min(Math.abs(d - slice[0]), Math.abs(d - slice[1])) * D * r; if (h < -0.33) return tone(["#3a2a1c", "#4b3826", "#5a4430", "#6a5139"], x, y, z); if (edge < 0.12) return OAK[4]; if (h < -0.12) return Math.abs(((r * 2.6) % 1) - 0.5) > 0.44 ? OAK[0] : oak(x, y, z); if (r > brim - 0.1) return COPPER[2];
      const row = Math.floor((brim - r) / 0.42), k = ((brim - r) / 0.42) % 1, n = Math.max(6, Math.round((TAU * (brim - row * 0.42)) / 0.46)), c = ((((d + 360) / 360) * n + (row % 2) * 0.5) % 1 + 1) % 1; return k < 0.1 || c < 0.1 ? TILE[0] : { c: TILE[1 + Math.floor(hash(row, Math.floor(((d + 360) / 360) * n + (row % 2) * 0.5), 1, 4) * 2.6) + (k > 0.8 ? 1 : 0)], gloss: 0.12, rough: 0.4 };
    }));
    parts.push(turned(O[0], O[1], eave + peak - 0.1, eave + peak + 1.5, (z) => { const h = z - eave - peak; return h < 0.12 ? 0.34 : h < 0.5 ? Math.sqrt(Math.max(0, 0.055 - (h - 0.32) ** 2)) + 0.05 : 0.09 * (1.5 - h) + 0.02; }, (a, r, z, x, y) => tone(BRASS, x, y, z)));
    carve(w, "library", parts, lamps);
    w.light(...at(20, 3.2, 3.6), { power: 5, colour: "#ffb866" }); moonlit(w, [at(22, 2.2, 3.4), at(22, 2.4, 6.2), at(22, 2.4, 8.9), at(22, 2, 11.4)], 3.4);

    // The garden in autumn
    grow(w, g, -11, -0.8, { leaf: "autumnLeaf", tall: 6, crown: 2.8, squash: 0.95, lean: [-1, 1], clumps: 5, rise: 1.4 }); grow(w, g, -7.2, -7, { log: "birchLog", leaf: "goldLeaf", tall: 7, crown: 2.5 });
    grow(w, g, 11, -1.4, { log: "birchLog", leaf: "goldLeaf", tall: 6, crown: 2.7, squash: 0.95, lean: [1, -1], clumps: 5, rise: 1.4, seed: 4 }); grow(w, g, 7.4, -7.2, { leaf: "autumnLeaf", tall: 6, crown: 2.6, seed: 2 });
    w.path(g, [[4, 3], [8, 7]], "path", { wide: 2 });
    for (const [s, t] of [[-2.6, 7.2], [5.4, 5.2]]) { const [x, y] = spot(s, t), z = g(x, y); if (z !== null) w.lamppost(x, y, z, 1); }
    { // A handcart of books on its way in, a bench under the gold tree, a pile someone left
      const out = [], [cx, cy] = spot(-5.4, 6), cz = g(cx, cy) ?? 1, spine = (i, k) => BOOKS[Math.floor(hash(i, k, 5, 21) * BOOKS.length)];
      out.push(block([cx - 0.9, cy - 0.45, cz + 0.5], [cx + 0.9, cy + 0.55, cz + 0.62], wood)); for (const e of [[-0.9, -0.45, 0.9, -0.36], [-0.9, 0.46, 0.9, 0.55], [-0.9, -0.45, -0.81, 0.55], [0.81, -0.45, 0.9, 0.55]]) out.push(block([cx + e[0], cy + e[1], cz + 0.62], [cx + e[2], cy + e[3], cz + 0.92], wood));
      out.push(form([cx - 0.8, cy - 0.36, cz + 0.62], [cx + 0.8, cy + 0.46, cz + 1.35], (x, y, z) => z - cz - 0.62 < 0.35 + hash(Math.floor((x - cx) * 7), y > cy + 0.05 ? 1 : 0, 2, 22) * 0.38, (x, y, z) => ((z - cz) % 0.24 < 0.05 ? "#e8c66a" : spine(Math.floor((x - cx) * 7), y > cy + 0.05 ? 1 : 0))));
      for (const e of [-0.52, 0.62]) out.push(cog([cx + 0.1, cy + e, cz + 0.46], "y", 0.44, 40, 0.1, [WOOD[0], WOOD[0], WOOD[2], WOOD[3], BRASS[3]].map((q) => (typeof q === "string" ? { c: q } : q)), { spokes: 8, hub: 0.18 })); out.push(rod([cx - 0.8, cy - 0.3, cz + 0.58], [cx - 1.9, cy - 0.3, cz + 0.95], 0.055, (k, l, r, x, y, z) => wood(x, y, z)), rod([cx - 0.8, cy + 0.4, cz + 0.58], [cx - 1.9, cy + 0.4, cz + 0.95], 0.055, (k, l, r, x, y, z) => wood(x, y, z)));
      const [bx, by] = spot(8.4, 1.8); bench(out, [bx + 0.5, by + 0.5, g(bx, by) ?? 1], 80, 2.2);
      const [px, py] = spot(3.4, 7.2), pz = g(px, py) ?? 1; // a few books left on the grass: spines to the left, pages to the right
      [["#8f3b2c", 0.4, 0.29, 0, 0], ["#2c6d86", 0.36, 0.27, 0.05, -0.03], ["#d0a340", 0.38, 0.26, -0.04, 0.04]].forEach(([c, a, b, dx, dy], i) => { const lo = [px + 0.5 + dx - a, py + 0.5 + dy - b, pz + i * 0.19], hi = [px + 0.5 + dx + a, py + 0.5 + dy + b, pz + i * 0.19 + 0.19]; out.push(block(lo, hi, (x, y, z) => (x > hi[0] - 0.07 && z > lo[2] + 0.05 && z < hi[2] - 0.05 ? "#efe4c8" : y > hi[1] - 0.07 && Math.abs(Math.abs(x - px - 0.5 - dx) - a * 0.6) < 0.04 ? "#f0d890" : c))); });
      const ox = px + 0.52, oy = py + 0.5, oz = pz + 0.57; out.push(form([ox - 0.42, oy - 0.28, oz], [ox + 0.42, oy + 0.28, oz + 0.2], (x, y, z) => z - oz < 0.05 || (Math.abs(x - ox) < 0.38 && Math.abs(y - oy) < 0.25 && z - oz < 0.06 + 0.12 * Math.sin(Math.min(1, Math.abs(x - ox) / 0.2) * 1.5) * (1 - Math.abs(x - ox) * 1.2)), (x, y, z) => (z - oz < 0.05 ? "#6a2f3c" : Math.abs(x - ox) < 0.03 ? "#b8ab8c" : Math.floor(y * 16) % 3 === 0 && Math.abs(Math.abs(x - ox) - 0.2) < 0.13 ? "#a99c80" : "#f5ecd6")));
      carve(w, "library:garden", out);
    }
    { const [x, y] = spot(10, 0.4); hangLamp(w, x, y); }
    defineShape("instruments:leaves", (x, y, z) => (z === 0 && hash(x >> 1, y >> 1, 0, 91) < 0.13 ? ["#a8451f", "#c96a2a", "#e0a23c", "#8a3a1c"][Math.floor(hash(x >> 1, y >> 1, 1, 92) * 4)] : 0));
    const tuft = tufts("autumn", ["#6d5522", "#8f7230", "#b3933f", "#d6b85a"]);
    w.scatter(g, [tuft, tuft, "instruments:leaves", "instruments:leaves", "flowerYellow"], 0.55); trailing(w, g, 0.34, "autumn", ["#7a2f1c", "#a8451f", "#c96a2a", "#8a7a2c", "#d99a3a"]);
  },
};

/* ═════════════════════════════════════════════════════════════════════════
   3. The clock tower
   ═════════════════════════════════════════════════════════════════════════ */

export const clocktower = {
  title: "Clock tower on the square",
  seed: 12,
  build(w) {
    const g = isle(w, { wide: 14.4, deep: 9.2, top: "turf", hills: 0.5, depth: 6, ragged: 0.35, flat: [{ x: -2, y: -2, r: 7.5 }, { x: 3, y: 3, r: 5.6 }, { x: 0, y: -11, r: 4 }, { x: -3, y: 8, r: 2.4 }] });
    const [a, b] = [-7, -1], mid = -3.5, parts = [], lamps = [], P = [3.5, 3.5];

    // The square: rings of small stones round the sundial, twelve brass marks for the hours
    const SETT = ["#4a4440", "#6b625a", "#7f756a", "#93887a", "#aa9e8d"], CLAY = ["#7d3a2a", "#94493a", "#a9574a"];
    const paving = (X, Y) => {
      const r = Math.hypot(X - P[0], Y - P[1]), an = (Math.atan2(Y - P[1], X - P[0]) + TAU) % TAU, row = Math.floor(r / 0.5), n = Math.max(6, Math.round((TAU * (row + 0.5) * 0.5) / 0.62)), k = ((an * n) / TAU + (row % 2) * 0.5) % 1, id = Math.floor(((an * n) / TAU + (row % 2) * 0.5) % n);
      const hour = Math.abs((((an * 12) / TAU) % 1) - 0.5) * (TAU / 12) * r; if (r > 3.05 && r < 3.95 && hour < 0.16) return { p: BRASS[3], h: 0.6 };
      if ((r / 0.5) % 1 < 0.13 || k * ((TAU * r) / n) < 0.07) return { p: SETT[0], h: -1.6 };
      const t = hash(row, id, 1, 14), band = (r > 2.5 && r < 3) || (r > 4 && r < 4.5); return { p: band ? CLAY[Math.floor(t * 3)] : SETT[1 + Math.floor(t * 3.99)], h: 0.3 + t * 0.6 };
    };
    const sett = pictured("clocktower:square", (x, y) => SETT[1 + Math.floor(hash(x, y, 1, 3) * 3)], paving);
    for (let x = -4; x <= 10; x++) for (let y = -4; y <= 10; y++) { const d = Math.hypot(x + 0.5 - P[0], y + 0.5 - P[1]); if (d < 5.7 && g(x, y) !== null) w.set(x, y, 0, sett(x, y)); }

    // Tower: plinth, shaft with a door to the left and the works on show to the right
    w.box(a - 1, a - 1, 1, b + 1, b + 1, 1, "warmHewn"); w.box(a, a, 2, b, b, 11, "clayCream", { hollow: true });
    for (const [x, y] of [[a, a], [a, b], [b, a], [b, b]]) w.box(x, y, 2, x, y, 11, "warmHewn");
    w.box(a + 1, a + 1, 2, b - 1, b - 1, 5, null); w.box(a + 1, a + 1, 2, a + 1, b - 1, 5, "pinePlanks"); w.box(a + 1, a + 1, 2, b - 1, a + 1, 5, "pinePlanks"); w.box(a + 1, a + 1, 1, b, b - 1, 1, "oakPlanks");
    w.box(b, a + 1, 2, b, b - 1, 5, null); w.set(b, a + 1, 5, stairs("warmHewn", "n", { top: true })); w.set(b, b - 1, 5, stairs("warmHewn", "s", { top: true }));
    w.box(-5, b, 2, -3, b, 5, "warmHewn"); w.set(-4, b, 5, "warmHewnCarved"); w.set(-4, b, 2, "door:s"); w.set(-4, b, 3, "door:s"); w.set(-4, b, 4, "window"); w.set(-4, b + 2, 1, stairs("warmHewn", "n"));
    for (const x of [-6, -2]) { w.box(x, b, 3, x, b, 4, "window"); w.set(x, b + 1, 5, stairs("redTiles", "n")); }
    w.box(a - 1, a - 1, 6, b + 1, b + 1, 6, (x, y) => (x === a - 1 || x === b + 1 || y === a - 1 || y === b + 1 ? slab("warmHewn") : "warmHewn"));
    // Flower boxes under the windows, stone balls on the corners of the ledge
    for (const x of [-5.5, -1.5]) { parts.push(block([x - 0.5, 0.02, 2.55], [x + 0.5, 0.42, 2.95], (X, Y, Z) => wood(X, Y, Z))); parts.push(form([x - 0.5, 0, 2.95], [x + 0.5, 0.5, 3.5], (X, Y, Z) => grit(X * 0.5, Y * 0.5, 0, 6) * 0.55 > Z - 2.95, (X, Y, Z) => (Z > 3.1 && grit(X * 0.5, Y * 0.5, Z * 0.5, 7) < 0.6 ? ["#c23a34", "#e2574a", "#f3b0a0"][Math.floor(grit(X * 0.5, Y * 0.5, 1, 8) * 3)] : "#3f7a3a"))); }
    for (const [x, y] of [[0.5, 0.5]]) parts.push(turned(x, y, 6.5, 7.7, (z) => (z < 6.75 ? 0.34 : z < 6.9 ? 0.2 : z < 7.45 ? Math.sqrt(Math.max(0.001, 0.09 - (z - 7.18) ** 2)) : 0.07), (q, r, z, X, Y) => (z > 6.9 ? tone(BRASS, X, Y, z) : tone(WARMSTONE, X, Y, z))));

    // The works: a train of brass wheels, a pendulum caught mid-swing
    const X = -0.6, axle = (y, z, from = -4.6) => parts.push(rod([from, y, z], [X + 0.3, y, z], 0.1, (k, l, r, x1, y1, z1) => tone(STEEL, x1, y1, z1)), ball([X + 0.3, y, z], 0.15, () => BRASS[4]));
    const mesh = (from, R1, R2, deg) => [from[0] + Math.cos((deg * Math.PI) / 180) * (R1 + R2 + 0.03), from[1] + Math.sin((deg * Math.PI) / 180) * (R1 + R2 + 0.03)];
    const big = [-4.2, 3.7], g1 = mesh(big, 1.55, 0.78, -14), g2 = mesh(g1, 0.78, 0.5, 100);
    for (const [c, R, teeth, set, dx, turn] of [[big, 1.55, 24, BRASS, 0, 0], [g1, 0.78, 12, COPPER, 0, 0.15], [g2, 0.5, 8, STEEL, 0, 0.3], [[-2.6, 4.3], 1.35, 20, COPPER, -1.2, 0.1], [[-5.6, 3.0], 1.1, 16, STEEL, -1.2, 0]]) { parts.push(cog([X + dx, c[0], c[1]], "x", R, teeth, 0.26, set, { turn, spokes: R > 1 ? 6 : 4 })); axle(c[0], c[1]); }
    const hang = [-0.2, -2.9, 5.95], bob = [-0.2, -2.35, 2.6]; parts.push(rod(hang, bob, 0.05, () => STEEL[3]), rod([-0.32, bob[1], bob[2]], [-0.08, bob[1], bob[2]], 0.4, (k, l, r) => (r > 0.3 ? BRASS[4] : BRASS[2])));
    w.light(-3.2, -3.5, 5.2, { power: 9 }); w.light(0.9, -4.4, 5.3, { power: 4, radius: 0.15 }); w.light(1.6, -3, 2.6, { power: 3.4 });

    // Two big faces: ten past ten
    const dial = (axis) => {
      const cz = 8.78, R = 2.12, local = (x, y, z) => (axis === "y" ? [x - mid, z - cz, y] : [-(y - mid), z - cz, x]);
      const lo = axis === "y" ? [mid - 2.6, 0, cz - 2.6] : [0, mid - 2.6, cz - 2.6], hi = axis === "y" ? [mid + 2.6, 0.45, cz + 2.6] : [0.45, mid + 2.6, cz + 2.6];
      const hand = (u, v, an, long, broad) => { const f = u * Math.sin(an) + v * Math.cos(an), l = u * Math.cos(an) - v * Math.sin(an); return f > -0.4 && f < long && Math.abs(l) < broad * (f < long * 0.72 ? 1 : ((long - f) / (long * 0.28)) * 1.5); };
      return form(lo, hi, (x, y, z) => { const [u, v, d] = local(x, y, z), r = Math.hypot(u, v); if (r > R + 0.3) return d < 0.14 && Math.hypot(Math.abs(u) - 1.98, Math.abs(v) - 1.98) < 0.24; if (r > R) return d < (r > R + 0.2 ? 0.24 : 0.42); if (d < 0.14) return true; return (d < 0.24 && hand(u, v, -0.96, 1.18, 0.15)) || (d < 0.3 && hand(u, v, 1.05, 1.72, 0.105)) || (d < 0.38 && r < 0.2); }, (x, y, z) => {
        const [u, v, d] = local(x, y, z), r = Math.hypot(u, v); if (r > R) return r > R + 0.2 && r < R + 0.32 ? BRASS[2] : BRASS[3]; if (d >= 0.14) return r < 0.2 ? BRASS[4] : "#17130f";
        const an = (Math.atan2(u, v) + TAU) % TAU, h = Math.abs((((an * 12) / TAU + 0.5) % 1) - 0.5) * (TAU / 12) * r, m = Math.abs((((an * 60) / TAU + 0.5) % 1) - 0.5) * (TAU / 60) * r, quarter = Math.round((an * 12) / TAU) % 3 === 0;
        if ((r > (quarter ? 1.4 : 1.55) && r < 1.88 && h < (quarter ? 0.1 : 0.065)) || (r > 1.95 && r < 2.06 && m < 0.035) || Math.abs(r - 1.93) < 0.02 || Math.abs(r - 0.85) < 0.025) return "#2a2018";
        return { c: "#e8d8b0", glow: r < 0.85 ? 0.62 : 0.8 - (r - 0.85) * 0.12, glowColour: "#ffd08a" };
      });
    };
    parts.push(dial("y"), dial("x"));

    // Red roof with a little lit dormer each side, and a gilded vane
    w.spire(a, a, b, b, 12, { material: "redTiles", over: 1 });
    w.set(-4, 0, 12, "window"); w.set(-5, 0, 12, stairs("redTiles", "e")); w.set(-3, 0, 12, stairs("redTiles", "w")); w.set(-4, 0, 13, slab("redTiles")); w.set(0, -4, 12, "window"); w.set(0, -5, 12, stairs("redTiles", "s")); w.set(0, -3, 12, stairs("redTiles", "n")); w.set(0, -4, 13, slab("redTiles"));
    parts.push(turned(mid, mid, 15.5, 17.9, (z) => (z < 15.7 ? 0.36 : z < 16.2 ? Math.sqrt(Math.max(0.004, 0.075 - (z - 15.95) ** 2)) : z < 17.8 ? 0.055 : 0.02), (q, r, z, x, y) => tone(BRASS, x, y, z)));
    parts.push(board([mid + 0.25, mid - 0.25, 17], [[[1, -1, 0], 0.95], [[1, 1, 0], 0.05], [[0, 0, 1], 0.055]], () => BRASS[3]), cog([mid, mid, 17], "y", 0.3, 8, 0.12, BRASS, { spokes: 4 }), board([mid - 0.5, mid + 0.5, 17], [[[1, -1, 0], 0.2], [[1, 1, 0], 0.05], [[0, 0, 1], 0.2]], () => BRASS[2]), form([mid + 0.6, mid - 1.4, 16.7], [mid + 1.4, mid - 0.6, 17.3], (x, y, z) => { const f = ((x - mid) - (y - mid)) * H; return f > 1.1 && f < 1.55 && Math.abs((x - mid) + (y - mid)) < 0.1 && Math.abs(z - 17) < (1.55 - f) * 0.62; }, () => BRASS[3]));

    // Sundial, benches
    parts.push(turned(P[0], P[1], 1, 1.25, () => 1.2, (q, r, z, x, y) => (z > 1.17 && r > 1.1 ? WARMSTONE[4] : tone(WARMSTONE.slice(1), x, y, z, 4))), turned(P[0], P[1], 1.3, 2.25, (z) => (z < 1.5 ? 0.5 : z < 2.08 ? 0.3 : 0.44), (q, r, z, x, y) => (Math.floor((q * 12) / TAU) % 2 && z > 1.5 && z < 2.08 ? WARMSTONE[1] : tone(WARMSTONE.slice(1), x, y, z, 4))));
    parts.push(turned(P[0], P[1], 2.25, 2.42, (z) => (z < 2.33 ? 0.98 : 0.92), (q, r, z) => (r > 0.86 ? BRASS[4] : Math.abs((((q * 24) / TAU) % 1) - 0.5) < 0.12 && r > 0.55 ? "#3a2c1a" : z > 2.38 ? BRASS[2] : BRASS[1])));
    parts.push(form([P[0] - 0.75, P[1] - 0.1, 2.4], [P[0] + 0.8, P[1] + 0.1, 3.6], (x, y, z) => { const f = P[0] + 0.72 - x, up = z - 2.4; return f > 0 && f < 1.4 && Math.abs(y - P[1]) < 0.065 && up < f * 0.78; }, (x, y, z) => ((P[0] + 0.72 - x) * 0.78 - z + 2.4 < 0.1 ? BRASS[4] : tone(BRASS.slice(1), x, y, z))));
    bench(parts, [5.7, -0.7, 1], 90, 2.6); bench(parts, [-0.7, 5.6, 1], 0, 2.6);
    pigeon(parts, [5.9, 5.3, 1], 200); pigeon(parts, [5.1, 6.1, 1], 260, ["#8d94a2", "#d5dae2", "#f2f5f9"]); pigeon(parts, [6.7, 3.0, 1], 120); pigeon(parts, [1.4, 6.2, 1], -30);
    { // A clock seller's stall: striped awning, three clocks on the counter, more on the wall behind
      const [cx, cy, cz] = [-3, 8.3, 1], stripe = 2.8 / 7, roof = (x) => cz + 3.3 - (x - cx + 0.95) * 0.3, DARKWOOD = ["#3a2415", "#4a2f1c", "#5d3c24", "#714a2d"];
      const face = (x, y, z, r, an) => rod([x, y, z], [x + 0.2, y, z], r, (k, l, q, X, Y, Z) => { if (q > r - 0.07 || k < 0.7) return BRASS[3]; const a = Math.atan2(-(Y - y), Z - z), on = (t, long) => q < r * long && Math.abs(Math.sin(a - t)) * q < 0.036 && Math.cos(a - t) > 0; return q < 0.04 || on(an, 0.72) || on(an + 2, 0.52) ? "#2a2018" : { c: "#f3e8cc", glow: 0.55, glowColour: "#ffd690" }; });
      for (const [x, y, h] of [[-0.78, -1.22, 3.2], [-0.78, 1.22, 3.2], [0.84, -1.22, 2.75], [0.84, 1.22, 2.75]]) parts.push(rod([cx + x, cy + y, cz], [cx + x, cy + y, cz + h], 0.075, (k, l, r, x1, y1, z1) => wood(x1, y1, z1)));
      parts.push(form([cx - 0.95, cy - 1.4, cz + 2], [cx + 1.05, cy + 1.4, cz + 3.4], (x, y, z) => { const h = z - roof(x); return (h > -0.1 && h < 0) || (x > cx + 0.95 && h <= -0.1 && h > -0.22 - 0.13 * Math.abs(Math.sin(((y - cy + 1.4) / stripe) * Math.PI))); }, (x, y) => (Math.floor((y - cy + 1.4) / stripe) % 2 ? "#f0e4c8" : "#b8392c")));
      parts.push(block([cx + 0.12, cy - 1.12, cz], [cx + 0.78, cy + 1.12, cz + 0.95], (x, y, z) => (Math.abs(((z * 3) % 1) - 0.5) > 0.42 ? WOOD[0] : wood(x, y, z))), block([cx, cy - 1.2, cz + 0.95], [cx + 0.95, cy + 1.2, cz + 1.05], () => WOOD[4]), block([cx - 0.84, cy - 1.15, cz + 0.8], [cx - 0.72, cy + 1.15, cz + 3], (x, y, z) => (Math.abs(((y * 2.5 + 40) % 1) - 0.5) > 0.44 ? DARKWOOD[0] : tone(DARKWOOD, x, y, z))));
      for (const [y, r, an] of [[-0.72, 0.27, 1], [0.02, 0.33, 4], [0.75, 0.25, 2.4]]) parts.push(face(cx - 0.72, cy + y, cz + 1.7, r, an));
      for (const [y, r, an] of [[-0.78, 0.29, 5.3], [-0.03, 0.38, 0.6], [0.74, 0.27, 3]]) parts.push(face(cx + 0.46, cy + y, cz + 1.12 + r, r, an), block([cx + 0.4, cy + y - r * 0.8, cz + 1.05], [cx + 0.74, cy + y + r * 0.8, cz + 1.16], () => WOOD[0]));
      const hangs = [cx + 0.2, cy + 0.38, cz + 2.45]; parts.push(block(hangs.map((v, i) => v - [0.11, 0.11, 0.15][i]), hangs.map((v, i) => v + [0.11, 0.11, 0.15][i]), () => ({ c: "#8a6232", glow: 6, glowColour: "#ffbb60", lamp: true })), rod(hangs, [hangs[0], hangs[1], cz + 2.95], 0.03, () => DARKIRON[3])); lamps.push({ x: hangs[0], y: hangs[1], z: hangs[2], power: 6, radius: 0.12 });
    }
    carve(w, "clocktower", parts, lamps);
    w.light(1.9, mid, 9, { power: 6, colour: "#ffd08a" }); w.light(mid, 1.9, 9, { power: 5, colour: "#ffd08a" }); w.light(-3.5, 1.4, 4.4, { power: 3.4 });

    // The clockmaker's workshop, low against the tower
    w.box(-4, -14, 1, 2, -9, 1, "warmHewn"); w.box(-4, -14, 2, 2, -9, 4, "clayCream", { hollow: true }); for (const [x, y] of [[2, -14], [2, -9], [-4, -9]]) w.box(x, y, 2, x, y, 4, "oakLog"); w.box(2, -13, 4, 2, -10, 4, "oakLogY");
    w.set(2, -13, 3, "window"); w.set(2, -12, 3, "window"); w.set(2, -10, 2, "door:e"); w.set(2, -10, 3, "door:e"); w.set(3, -10, 1, stairs("warmHewn", "w")); w.gableRoof(-4, -14, 2, -9, 5, { material: "redTiles", ridge: "y", gable: "clayCream" }); w.box(-2, -12, 6, -2, -12, 9, "brick"); w.set(-2, -12, 10, slab("warmHewn"));
    w.light(4.2, -12, 3.6, { power: 5 }); w.set(3, -13, 1, "barrel"); w.set(3, -12, 1, "crate");

    // Green round it all
    grow(w, g, -11.6, -0.4, { tall: 5, crown: 2.8, squash: 0.95, lean: [-1, 0], clumps: 5, rise: 1.4 }); grow(w, g, -8.6, -6, { tall: 7, crown: 2.5, squash: 0.95, clumps: 4, rise: 1.2, seed: 2 }); grow(w, g, 12.2, 0.4, { tall: 5, crown: 2.7, squash: 0.95, lean: [0, -1], clumps: 5, rise: 1.4, seed: 5 });
    for (const [s, t] of [[-5.6, 6.2], [6.6, 4.8]]) { const [x, y] = spot(s, t), z = g(x, y); if (z !== null) w.lamppost(x, y, z, 2); }
    hangFront(w, -11);
    fruit(w, "leaf", 0.1, ["#8e1f1c", "#c8322a", "#ec6a52"]); for (const [x, y] of [[1, 0], [1, -1], [-1, 1], [-2, 1], [-6, 1], [-7, 1]]) w.add(x, y, 1, "leaf");
    w.scatter(g, ["grass", "grass", "flowerRed", "flowerWhite", "grass"], 0.42); trailing(w, g, 0.34, "ivy", ["#2f5a27", "#3d6e30", "#558a3c", "#6f9f4c"]);
  },
};

/* ═════════════════════════════════════════════════════════════════════════
   4. The radio mast
   ═════════════════════════════════════════════════════════════════════════ */

export const radiomast = {
  title: "Relay station on a snowy ridge",
  seed: 9,
  build(w) {
    // A bare ridge: stone under snow, stepped on the side that faces us
    const SNOW = ["#b9c9da", "#cfdce9", "#dfe8f1", "#edf3f9", "#fafcff"], SCREE = ["#434955", "#555c69", "#666e7c", "#767f8e", "#8a93a2"];
    const rocky = (x, y, v) => SCREE[Math.max(0, Math.min(4, Math.floor((smoothNoise(x / 4 + v * 7, y / 2.2, 300 + v) * 0.72 + hash(x, y, v, 301) * 0.28) * 5.4)))];
    for (let v = 0; v < 4; v++) defineBlock(`instruments:snowrock:${v}`, { side: (x, y) => { const deep = 3 + Math.floor(hash(x >> 1, v, 5, 60) * 4) + (hash(x, v, 9, 60) < 0.3 ? 1 : 0); return y < deep ? { p: SNOW[y === deep - 1 ? 0 : 2 + Math.floor(hash(x, y, v, 61) * 2.4)], h: 1.2 } : { p: rocky(x, y, v), h: hash(x, y, v, 62) - 0.5 }; }, top: (x, y) => ({ p: SNOW[1 + Math.floor((smoothNoise(x / 5, y / 5, 63 + v, 0) * 0.6 + hash(x, y, v, 64) * 0.4) * 3.9)], h: smoothNoise(x / 5, y / 5, 63 + v, 0) }) });
    const powder = (x, y) => ({ p: SNOW[1 + Math.floor((smoothNoise(x / 5, y / 5, 71) * 0.6 + hash(x, y, 1, 72) * 0.4) * 3.9)], h: smoothNoise(x / 5, y / 5, 71) }); defineBlock("instruments:drift", { side: powder, top: powder });
    const snowrock = (x, y, z) => `instruments:snowrock:${Math.floor(hash(x, y, z, 65) * 4)}`;
    const HEATH = [["#3f4738", "#4d5641", "#5e664a", "#737450", "#8c8258"], ["#4d3b2a", "#6e4d31", "#885c3a", "#9f6f42", "#b98d54"], ["#51302a", "#6f4030", "#86503a", "#9a6244", "#ba865c"]]; // moss, bracken, bearberry
    HEATH.forEach((set, kind) => { for (let v = 0; v < 2; v++) defineBlock(`instruments:heath:${kind}:${v}`, { side: (x, y) => { const deep = 3 + Math.floor(hash(x >> 1, v, 5, 66) * 3); return y < deep ? { p: set[1 + Math.floor(hash(x, y, v, 67) * 3)], h: 1 } : { p: rocky(x, y, v), h: hash(x, y, v, 62) - 0.5 }; }, top: (x, y) => { const q = smoothNoise(x / 3, y / 3, 68 + v + kind * 3) * 0.6 + hash(x, y, v, 69) * 0.4; return { p: set[Math.min(4, Math.floor(q * 5.4))], h: q * 2 }; } }); });
    const heath = (x, y, z) => { const n = smoothNoise(x / 2.4, y / 2.4, 79); return `instruments:heath:${n > 0.63 ? 2 : n > 0.47 ? 1 : 0}:${Math.floor(hash(x, y, z, 65) * 2)}`; };
    const crest = (x, y) => { const s = (x - y) * H, t = (x + y) * H; return 5.2 * Math.exp(-(((t + 5) / 4.2) ** 2) - ((s + 1.5) / 10.5) ** 2) - 0.2; };
    const cover = (x, y, z) => (z >= 2 || smoothNoise(x / 2.7, y / 2.7, 77) > 0.47 ? snowrock(x, y, z) : smoothNoise(x / 2, y / 2, 78) > 0.45 ? heath(x, y, z) : "rock");
    const M = [-3.5, -3.5], g = isle(w, { wide: 15.6, deep: 8.8, top: cover, under: "rock", core: "rock", hills: 0.9, depth: 6, ragged: 0.45, lift: crest, soil: 1, flat: [{ x0: -3, y0: 4, x1: 3, y1: 4, z: 0 }, ...[[3, 0], [2, 1], [1, 1], [0, 2], [-1, 3]].map(([y, z]) => ({ x0: -3, y0: y, x1: -2, y1: y, z })), { x: -4, y: -4, r: 2.3, z: 3 }, { x0: 1, y0: -3, x1: 7, y1: 3, z: 0 }, { x: -4, y: 7, r: 2.8, z: 0 }, { x: 4, y: -8, r: 1.6, z: 1 }] });
    const parts = [], lamps = [], base = 4;

    // The mast: four legs, a lace of braces, bands of red and white, two platforms, lamps
    const RED = satin(["#6e1a16", "#a02a22", "#b5342b", "#c5402f", "#e06a58"], 0.25), WHITE = satin(["#8a92a0", "#c6ccd6", "#d5dae2", "#e2e6ec", "#f6f8fb"], 0.25), tall = 10.6;
    const legAt = (k) => 1.35 * (1 - k) ** 1.15 + 0.3, corner = (k, i) => { const r = legAt(k), [a, b] = [[1, 1], [-1, 1], [-1, -1], [1, -1]][i]; return [M[0] + a * r, M[1] + b * r, base + k * tall]; }, stripe = (x, y, z) => tone(Math.floor((z - base) / 1.77) % 2 ? WHITE : RED, x, y, z);
    const paint = (k, d, r, x, y, z) => stripe(x, y, z), levels = 9;
    for (let l = 0; l < levels; l++) for (let i = 0; i < 4; i++) { const j = (i + 1) % 4, k0 = l / levels, k1 = (l + 1) / levels; parts.push(rod(corner(k0, i), corner(k1, i), 0.13, paint)); for (const [p0, p1] of [[corner(k0, i), corner(k1, j)], [corner(k0, j), corner(k1, i)], [corner(k1, i), corner(k1, j)]]) parts.push(rod(p0, p1, 0.062, paint)); }
    for (let i = 0; i < 4; i++) { const c = corner(0, i); parts.push(block([c[0] - 0.42, c[1] - 0.42, 4], [c[0] + 0.42, c[1] + 0.42, 4.35], (x, y, z) => tone(PALESTONE, x, y, z))); }
    for (const [k, r] of [[4 / 9, 1.35], [7 / 9, 0.95]]) { const z = base + k * tall; parts.push(block([M[0] - r, M[1] - r, z - 0.07], [M[0] + r, M[1] + r, z + 0.05], (x, y, z1) => tone(STEEL, x, y, z1))); for (const h of [0.62, 0.34]) for (const [p0, p1] of [[[-r, r], [r, r]], [[r, r], [r, -r]]]) parts.push(rod([M[0] + p0[0], M[1] + p0[1], z + h], [M[0] + p1[0], M[1] + p1[1], z + h], 0.045, () => STEEL[3])); for (const [a, b] of [[-r, r], [0, r], [r, r], [r, 0], [r, -r]]) parts.push(rod([M[0] + a, M[1] + b, z], [M[0] + a, M[1] + b, z + 0.64], 0.05, () => STEEL[3])); }
    const beacon = (x, y, z, size, power) => { parts.push(turned(x, y, z, z + size * 2, (q) => ((q - z) / (size * 2) > 0.8 ? size * 0.6 : size), (q, r, h) => (h < z + 0.07 || h > z + size * 1.7 ? DARKIRON[3] : { c: "#8a3a2a", glow: 3.4, glowColour: "#ff2814", lamp: true }))); lamps.push({ x, y, z: z + size, power, radius: size * 0.8, colour: "#ff4028" }); };
    const top = base + tall; parts.push(block([M[0] - 0.45, M[1] - 0.45, top], [M[0] + 0.45, M[1] + 0.45, top + 0.12], () => STEEL[2])); beacon(M[0], M[1], top + 0.12, 0.34, 13);
    for (const [dx, dy] of [[-0.36, 0.36], [0.36, -0.36]]) parts.push(rod([M[0] + dx, M[1] + dy, top], [M[0] + dx, M[1] + dy, top + 1.7], 0.035, () => STEEL[4]));
    for (const [k, r] of [[4 / 9, 1.35], [7 / 9, 0.95]]) { const z = base + k * tall + 0.05; beacon(M[0] + r - 0.2, M[1] - r + 0.2, z + 0.62, 0.2, 5); beacon(M[0] - r + 0.2, M[1] + r - 0.2, z + 0.62, 0.2, 5); }
    // Two drum aerials on the side of the mast
    for (const [z, dir, r] of [[10.2, [0.2, 1, 0], 0.62], [8.0, [1, 0.25, 0], 0.55]]) { const n = unit(dir), c = add([M[0], M[1], z], times(n, 1.15)); parts.push(rod(c, add(c, times(n, 0.42)), r, (k, d, q, x, y, zz) => (k > 0.86 ? (q > r - 0.1 ? "#6d7685" : "#dfe5ec") : tone(WHITE, x, y, zz))), rod([M[0], M[1], z], c, 0.09, () => STEEL[2])); }

    // The great dish, open to the sky on our left
    const F = [4.5, -7.5, 5.2], n = unit([-0.12, 0.8, 0.66]), deep = 0.12, Rd = 2.75, [du, dv] = facing(n);
    const inDish = (x, y, z) => { const q = [x - F[0], y - F[1], z - F[2]], h = dot(q, n); return [h, Math.sqrt(Math.max(0, dot(q, q) - h * h)), Math.atan2(dot(q, dv), dot(q, du))]; };
    parts.push(form(F.map((v) => v - 3.1), F.map((v) => v + 3.1), (x, y, z) => { const [h, r] = inDish(x, y, z), bowl = r * r * deep; return r < Rd && h > bowl - 0.2 - (r > Rd - 0.14 ? 0.08 : 0) && h < bowl + (r > Rd - 0.14 ? 0.08 : 0); }, (x, y, z) => { const [h, r, a] = inDish(x, y, z), inside = h > r * r * deep - 0.09; if (r > Rd - 0.14) return "#eef2f7"; if (!inside) return tone(["#4d5563", "#626c7b", "#737e8e", "#8591a2"], x, y, z); const seam = Math.abs((((a * 12) / TAU + 1) % 1) - 0.5) * (TAU / 12) * r > (Math.PI / 12) * r - 0.045 || Math.abs((r % 0.9) - 0.45) < 0.03; return seam ? "#94a0b2" : { c: ["#c3ccd8", "#d2dae4", "#e2e8ef"][Math.min(2, Math.floor((r / Rd) * 2.2 + grit(x, y, z, 5) * 0.8))], gloss: 0.15, rough: 0.4 }; }, (x, y, z) => { const q = inDish(x, y, z); return Math.abs(q[0] - q[1] * q[1] * deep) - 0.6; }));
    const focus = add(F, times(n, 2.15)); for (const q of [0.5, 2.6, 4.7]) parts.push(rod(add(add(F, times(n, 0.72)), add(times(du, Math.cos(q) * 2.35), times(dv, Math.sin(q) * 2.35))), focus, 0.05, () => STEEL[3]));
    parts.push(rod(add(focus, times(n, -0.38)), add(focus, times(n, 0.2)), 0.2, (k) => (k < 0.2 ? BRASS[3] : "#dfe5ec")), ball(add(focus, times(n, 0.3)), 0.13, () => ({ c: "#8a3a2a", glow: 5, glowColour: "#ff4a30" })));
    parts.push(rod(sub(F, times(n, 0.9)), sub(F, times(n, 0.1)), 0.55, (k, d, r, x, y, z) => tone(STEEL, x, y, z)), rod([F[0], F[1], 2.4], [F[0], F[1], 4.6], (k) => 0.5 - k * 0.12, (k, d, r, x, y, z) => (d % 0.7 < 0.07 ? STEEL[0] : tone(STEEL, x, y, z))), block([F[0] - 0.95, F[1] - 0.95, 2], [F[0] + 0.95, F[1] + 0.95, 2.4], (x, y, z) => tone(PALESTONE, x, y, z)));

    // Guy wires to concrete feet
    for (const [x, y, k] of [[-9, 10, 0.76], [-1, 8, 0.76], [8, -4, 0.76]]) { const z = g(x, y); if (z === null) continue; const foot = [x + 0.5, y + 0.5, z + 0.3]; parts.push(block([x + 0.1, y + 0.1, z], [x + 0.9, y + 0.9, z + 0.32], (a, b, c) => (c > z + 0.24 ? SNOW[3] : tone(PALESTONE, a, b, c))), rod(foot, [M[0], M[1], base + k * tall], 0.042, () => "#a3adbc")); }

    // The hut: stone foot, dark boards, a deep cap of snow with icicles, a smoking chimney
    const X0 = 2, X1 = 6, Y0 = -2, Y1 = 1, ridgeY = -0.5 + 0.5, eaveZ = 3.55, pitch = 0.78;
    w.box(X0, Y0, 1, X1, Y1, 1, "cobble"); w.box(X0, Y0, 2, X1, Y1, 3, "pinePlanks"); for (const [x, y] of [[X0, Y1], [X1, Y1], [X1, Y0]]) w.box(x, y, 1, x, y, 3, "pineLog");
    w.set(X1, -1, 2, "window"); w.set(X1, 0, 2, "window"); w.set(5, Y1, 2, "window"); w.set(3, Y1, 1, "door:s"); w.set(3, Y1, 2, "door:s"); w.set(4, Y1, 2, "window");
    const roofAt = (y) => eaveZ + (2.75 - Math.abs(y - 0)) * pitch, drift = (x, y) => 0.2 + smoothNoise(x * 0.9, y * 0.9, 41) * 0.22, midY = 0;
    parts.push(form([X0 - 0.7, -2.75, 3], [X1 + 1.7, 2.75, 6.6], (x, y, z) => { const e = Math.abs(y - midY), top = roofAt(y), snowy = e < 2.62 - smoothNoise(x * 1.7, y > 0 ? 3 : 8, 42) * 0.3 && x > X0 - 0.55 && x < X1 + 1.55; if (z > top - 0.24 && z < top) return true; if (snowy && z >= top && z < top + drift(x, y)) return true; return z >= 4 && z <= top - 0.24 && ((x > X1 + 0.75 && x < X1 + 1) || (x > X0 && x < X0 + 0.25)) && e < 2.1; }, (x, y, z) => { const top = roofAt(y); if (z >= top) return tone(SNOW.slice(1), x, y, z, 3); if (z > top - 0.24) return tone(["#2f2117", "#4a3424", "#5b422e", "#6c5039"], x, y, z); return Math.abs(((z * 4) % 1) - 0.5) > 0.42 ? "#2a1d13" : tone(["#3d2b1e", "#4a3525", "#5b432f", "#6c513a"], x, y, z); }));
    for (let i = 0; i < 20; i++) { const x = X0 - 0.4 + i * 0.29, long = 0.15 + hash(i, 1, 1, 8) * 0.5; parts.push(rod([x, 2.62, 3.5], [x, 2.62, 3.5 - long], (k) => 0.055 * (1 - k * 0.8), () => ({ c: "#d6ebfa", gloss: 0.5, rough: 0.08 }))); }
    w.box(3, -2, 4, 3, -2, 6, "cobble"); const flue = [3.5, -1.5, 7]; parts.push(block([3, -2, 7], [4, -1, 7.14], (x, y, z) => (Math.hypot(x - flue[0], y - flue[1]) < 0.3 ? "#1a1412" : SNOW[2]))); plume(parts, flue, ["#98a3b4", "#a3adbd", "#aeb8c7"]);
    w.light(8.1, 0, 2.8, { power: 6.5 }); w.light(4.6, 3.2, 2.7, { power: 5.5 });
    // A boardwalk from the door up to the mast: planks on the level, steps where the ridge climbs
    for (const [x, y] of [[3, 2], [3, 3], [3, 4], [2, 4], [1, 4], [0, 4], [-1, 4], [-2, 4], [-3, 4]]) w.set(x, y, 1, layer("oakPlanks", 2));
    for (const x of [-3, -2]) for (let y = 3; y >= -1; y--) { const z = g(x, y), next = y > -1 ? g(x, y - 1) : z; w.set(x, y, z, next > z ? stairs("oakPlanks", "n") : layer("oakPlanks", 2)); }
    for (const [x, y] of [[-0.5, 1.5], [-6.5, 4.5]]) { const z = g(Math.floor(x), Math.floor(y)); if (z !== null) stormLamp(parts, lamps, [x, y, z], 3); }
    // Outside: a lamp by the door, firewood, skis in the snow
    const lamp = [2.55, 2.2, 2.62]; parts.push(block([lamp[0] - 0.13, lamp[1] - 0.13, lamp[2] - 0.16], [lamp[0] + 0.13, lamp[1] + 0.13, lamp[2] + 0.16], () => ({ c: "#8a6232", glow: 6, glowColour: "#ffbb60", lamp: true })), rod([lamp[0], lamp[1], lamp[2] + 0.16], [lamp[0], 2.0, lamp[2] + 0.3], 0.04, () => DARKIRON[3])); lamps.push({ x: lamp[0], y: lamp[1], z: lamp[2], power: 7, radius: 0.12 });
    for (let r = 0; r < 4; r++) for (let i = 0; i < 6 - (r % 2); i++) parts.push(rod([7.08, -1.6 + i * 0.27 + (r % 2) * 0.13, 1.14 + r * 0.24], [7.75, -1.6 + i * 0.27 + (r % 2) * 0.13, 1.14 + r * 0.24], 0.13, (k, d, q, x, y, z) => (k > 0.94 ? (q > 0.1 ? "#4b3723" : "#c9a066") : tone(["#3a2a1a", "#4b3723", "#5d452c", "#6f5436"], x, y, z))));
    for (const e of [0, 0.3]) parts.push(rod([6.35 + e, 2.6, 1], [6.25 + e, 2.12, 3.1], 0.075, () => (e ? "#d8912e" : "#c5392c")));

    // Two sun panels tilted to the south, and a windsock out on the shoulder
    for (const [cx, cy] of [[-5.5, 7], [-2.6, 7]]) {
      const c = [cx, cy, (g(Math.floor(cx), Math.floor(cy)) ?? 1) + 1.05], nn = unit([0, 0.62, 0.78]), l = [1, 0, 0], v = unit(cross(nn, l));
      parts.push(board(c, [[l, 1.3], [v, 0.88], [nn, 0.06]], (a, b, d, x, y, z) => { if (d < 0) return STEEL[1]; if (Math.abs(a) > 0.955 || Math.abs(b) > 0.93) return "#c9d2dd"; const p = ((a + 1) * 3) % 1, q = ((b + 1) * 2) % 1; return p < 0.07 || q < 0.09 ? "#8fa3c4" : { c: grit(x, y, z) < 0.3 ? "#1d3a72" : "#17305f", gloss: 0.7, rough: 0.08 }; }));
      for (const e of [-0.9, 0.9]) parts.push(rod([cx + e, cy - 0.45, c[2] - 1.05], [cx + e, cy - 0.45, c[2] + 0.25], 0.06, () => STEEL[2]), rod([cx + e, cy + 0.55, c[2] - 1.05], [cx + e, cy + 0.55, c[2] - 0.4], 0.06, () => STEEL[2]));
    }
    const [sx, sy] = spot(9.8, 4.4), sz = g(sx, sy) ?? 1, pole = [sx + 0.5, sy + 0.5]; parts.push(rod([...pole, sz], [...pole, sz + 3.9], 0.07, () => STEEL[3]), rod([pole[0], pole[1], sz + 3.65], [pole[0] + 1.5, pole[1] - 1.5, sz + 3.25], (k) => 0.42 - k * 0.2, (k) => (Math.floor(k * 5) % 2 ? "#e9edf2" : "#e0662a"), { hollow: 0.09 }));
    carve(w, "radiomast", parts, lamps);

    for (const [s, t, h] of [[-13.4, -1.4, 6], [-9.8, -5.2, 7], [13.6, 0.2, 6], [10.6, -5.8, 5], [-12, 2.8, 4]]) { const [x, y] = spot(s, t), z = g(x, y); if (z !== null && !w.has(x, y, z)) { w.tree(x, y, z, { kind: "pine", tall: h }); for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (let c = 2; c <= h + 1; c++) if (w.get(x + a, y + b, z + c) === "pineLeaf" && !w.has(x + a, y + b, z + c + 1) && hash(x + a, y + b, c, 54) < 0.72) w.set(x + a, y + b, z + c + 1, layer("instruments:drift", 2 + Math.floor(hash(x + a, y + b, c, 55) * 3))); } }
    const tuft = tufts("alpine", ["#5b6b55", "#7f8c66", "#a7a878", "#cfc79a"], 8);
    const berry = tufts("berry", ["#5a2c26", "#8f3a2c", "#b84a34", "#e58a60"], 6), ground = [0, 1, 2].flatMap((kind) => [0, 1].map((v) => `instruments:heath:${kind}:${v}`));
    w.scatter(g, [tuft, tuft, berry, "flowerWhite"], 0.36, { on: ground });
    // Icicles along the rim
    for (const side of ["w", "n"]) for (let v = 0; v < 2; v++) defineShape(`instruments:icicle:${side}:${v}`, (x, y, z) => { const [a, d] = side === "w" ? [y, x] : [x, y]; if (d > 1) return 0; const i = Math.floor(a / 3), long = 3 + hash(i, v, 2, 51) * 9, off = Math.abs(a - i * 3 - 1), drop = 11 - z; return drop >= 0 && drop < long * (off ? 0.45 : 1) - d * 3 ? { c: ["#a9cbe6", "#c4def1", "#e2f1fb"][Math.floor(hash(a, z, v, 52) * 3)], gloss: 0.5, rough: 0.08 } : 0; });
    for (const { x, y, z } of g.cells()) if (/snowrock/.test(w.get(x, y, z - 1) ?? "") && hash(x, y, 4, 53) < 0.5) for (const [a, b, side] of [[1, 0, "w"], [0, 1, "n"]]) if (!w.has(x + a, y + b, z - 1)) w.add(x + a, y + b, z - 1, `instruments:icicle:${side}:${Math.floor(hash(x, y, 6, 53) * 2)}`);
  },
};

/* ═════════════════════════════════════════════════════════════════════════
   5. The vault
   ═════════════════════════════════════════════════════════════════════════ */

export const vault = {
  title: "The quiet vault",
  seed: 17,
  build(w) {
    const parts = [], lamps = [], axis = -1.5, R = 5.5, foot = 1.6, x0 = -9.4, x1 = 4.2, bay = (x1 - x0) / 5, TEAL = "#5ff0e0";
    const JET = ["#191d26", "#252a35", "#313847", "#3f4859", "#58647a"], jet = (x, y, z) => tone(JET, x, y, z, 3), RIB = ["#222836", "#384254", "#4a566c", "#5c6a83", "#8493ae"], rib = (x, y, z) => tone(RIB, x, y, z, 3);
    // Raked gravel: straight furrows that part round the rocks
    const rocks = [[8.9, -4.6, 1.5, 3.4], [9.3, 1.6, 0.95, 1], [6.6, 5.2, 0.8, 1], [-9.6, 6.4, 1.2, 3]], GRAVEL = ["#4c5361", "#626a79", "#7a8393", "#8f98a8", "#a7b0be"];
    const raked = (X, Y) => { let near = 99; for (const [a, b, r] of rocks) near = Math.min(near, Math.hypot(X - a, Y - b) - r); const wave = near < 1.5 ? near * 2.9 : (Y + Math.sin(X * 0.55) * 0.35) * 2.9, k = ((wave % 1) + 1) % 1, g = hash(Math.floor(X * 16), Math.floor(Y * 16), 0, 6); return { p: GRAVEL[k < 0.25 ? 0 : k < 0.45 ? 1 : k < 0.75 ? 2 + (g < 0.3 ? 1 : 0) : g < 0.4 ? 4 : 3], h: k < 0.25 ? -1.4 : k > 0.5 ? 0.8 : 0 }; };
    const bed = pictured("vault:gravel", (x, y) => GRAVEL[Math.floor(hash(x, y, 1, 2) * 3)], raked), mossy = (x, y) => smoothNoise(x / 2.8, y / 2.8, 33) > 0.6;
    const g = isle(w, { wide: 13.2, deep: 9.6, top: (x, y) => (mossy(x, y) ? "moss" : bed(x, y)), under: "deep", core: "basalt", hills: 0, depth: 6, ragged: 0.4, flat: [{ x: -3, y: -2, r: 8 }, { x: -2, y: 5, r: 5.6 }, { x: 6, y: 1, r: 4.6 }] });

    // A still black pool along the long side: a mirror in a dark stone frame
    const still = { c: "#a9bccc", metal: true, rough: 0.012 }, pool = pictured("vault:pool", () => JET[1], () => still);
    for (let x = -7; x <= 4; x++) for (let y = 5; y <= 9; y++) if (g(x, y) !== null) { const rim = x === -7 || x === 4 || y === 5 || y === 9 || g(x, y + 1) === null || g(x + 1, y) === null || g(x - 1, y) === null; w.set(x, y, 0, rim ? "darkHewnPlate" : pool(x, y)); }
    // Floor of polished stone on a low plinth
    const polish = (X, Y) => { if (Math.abs(Math.abs(Y - axis) - 1) < 0.07 && X > x0 + 1) return { c: "#1f6a66", glow: 3.4, glowColour: TEAL }; const seam = ((X % 2) + 2) % 2 < 0.07 || ((Y % 2) + 2) % 2 < 0.07; return seam ? JET[0] : { c: "#5d6b78", metal: true, rough: 0.05 }; };
    const hall = pictured("vault:floor", (x, y) => (y < 2 ? JET[4] : y === 15 ? JET[0] : JET[2 + (hash(x, y, 1, 9) < 0.3 ? 1 : 0)]), polish);
    for (let x = -10; x <= 5; x++) for (let y = -8; y <= 4; y++) if (g(x, y) !== null) w.set(x, y, 1, x > -10 && x < 5 && y > -8 && y < 4 ? hall(x, y) : slab("darkHewnPlate"));

    // Stone ribs, a spine along the top, thin steel bars, and glass between
    const arch = (x, y, z) => Math.hypot(y - axis, z - foot);
    for (let i = 0; i <= 5; i++) { const x = x0 + i * bay; if (i < 5) parts.push(form([x + 0.36, axis - R, 2], [x + 0.44, axis + R, foot + R], (X, Y, Z) => { const r = arch(X, Y, Z); return r < R - 0.12 && r > R - 0.24; }, () => ({ c: "#2f8a86", glow: 3.2, glowColour: "#58f2e4" }), (X, Y, Z) => Math.abs(arch(X, Y, Z) - R) - 0.3)); parts.push(form([x - 0.36, axis - R - 0.35, 1.5], [x + 0.36, axis + R + 0.35, foot + R + 0.35], (X, Y, Z) => { const r = arch(X, Y, Z); return Z >= 2 && ((r < R + 0.32 && r > R - 0.3) || (Z < 2.9 && Math.abs(Math.abs(Y - axis) - R) < 0.42)); }, (X, Y, Z) => (Math.abs(X - x) > 0.28 && arch(X, Y, Z) > R + 0.2 ? RIB[4] : Math.abs(((Math.atan2(Z - foot, Y - axis) * 9) / Math.PI) % 1 - 0.5) > 0.46 ? RIB[0] : rib(X, Y, Z)), (X, Y, Z) => Math.abs(arch(X, Y, Z) - R) - 0.5)); }
    parts.push(block([x0 - 0.5, axis - 0.8, foot + R - 0.05], [x1 + 0.5, axis + 0.8, foot + R + 0.5], (x, y, z) => (z > foot + R + 0.42 && Math.abs(y - axis) > 0.68 ? RIB[4] : (((x + 20) * 1.1) % 1) < 0.08 ? RIB[0] : rib(x, y, z))));
    for (const deg of [24, 46, 134, 156]) { const a = (deg * Math.PI) / 180; parts.push(rod([x0, axis + Math.cos(a) * R, foot + Math.sin(a) * R], [x1, axis + Math.cos(a) * R, foot + Math.sin(a) * R], 0.075, () => STEEL[1])); }
    const GLASS = { c: "#bfe2ee", clear: 0.95 };
    parts.push(form([x0, axis - R - 0.1, 2], [x1, axis + R + 0.1, foot + R + 0.1], (x, y, z) => Math.abs(arch(x, y, z) - R + 0.04) < 0.06, () => GLASS, (x, y, z) => Math.abs(arch(x, y, z) - R)));
    // The end that faces the garden: a fan of glass with a door in it, edged with light; the far end is solid
    parts.push(form([x1 + 0.12, axis - R, 2], [x1 + 0.25, axis + R, foot + R], (x, y, z) => { const r = arch(x, y, z); return r > R - 0.43 && r < R - 0.3; }, () => ({ c: "#2f8a86", glow: 2.8, glowColour: "#58f2e4" }), (x, y, z) => Math.abs(arch(x, y, z) - R + 0.36) - 0.1));
    parts.push(form([x1 - 0.12, axis - R, 2], [x1 + 0.12, axis + R, foot + R], (x, y, z) => { const r = arch(x, y, z), a = Math.atan2(z - foot, y - axis); if (r > R - 0.2) return false; const u = Math.abs(y - axis), door = u < 1.15 && z < 4.5; if (door) return false; if ((u < 1.32 && z < 4.68) || Math.abs(r - 3.6) < 0.06 || (r > 2.9 && Math.abs((((a * 7) / Math.PI) % 1) - 0.5) * (Math.PI / 7) * r > (Math.PI / 14) * r - 0.05)) return true; return Math.abs(x - x1) < 0.045; }, (x, y, z) => { const r = arch(x, y, z), a = Math.atan2(z - foot, y - axis), u = Math.abs(y - axis); return (u < 1.32 && z < 4.68) || Math.abs(r - 3.6) < 0.06 || (r > 2.9 && Math.abs((((a * 7) / Math.PI) % 1) - 0.5) * (Math.PI / 7) * r > (Math.PI / 14) * r - 0.05) ? STEEL[1] : GLASS; }));
    parts.push(form([x0 - 0.2, axis - R, 2], [x0 + 0.2, axis + R, foot + R], (x, y, z) => arch(x, y, z) < R, jet));

    // Two long rows of cabinets, every one alive with small lights
    const cabinet = (cx, cy, n) => {
      const hx = 0.56, hy = 0.62, top = 5.35 + (n % 3 === 0 ? 0.3 : 0), lo = [cx - hx, cy - hy, 2], hi = [cx + hx, cy + hy, top];
      parts.push(block(lo, hi, (x, y, z) => {
        const front = y > hi[1] - 0.07 || y < lo[1] + 0.07, u = Math.floor((front ? x - lo[0] : y - lo[1]) * 16), v = Math.floor((z - 2) * 16), wide = Math.round((front ? hx : hy) * 32), end = u < 1 || u >= wide - 1 || v < 2 || z > top - 0.12;
        if (z > top - 0.07) return u % 4 === 1 && v ? JET[0] : JET[3]; if (end) return JET[4]; if (u === 2) return { c: "#1f6a66", glow: 1.5, glowColour: TEAL }; const unit = Math.floor(v / 5), row = v % 5; if (row === 0) return "#0b0d12";
        const kind = hash(unit, n, front ? 1 : 2, 40), amber = { c: "#8a5a22", glow: 7.5, glowColour: "#ffa23a" }, teal = { c: "#1f6a66", glow: 5, glowColour: "#4ff0dc" }, dim = { c: "#1a4a4c", glow: 1.1, glowColour: "#3fc8c0" };
        if (kind < 0.45 && (row === 2 || row === 3) && u > 3 && u < wide - 3 && (u - 4) % 3 < 2) { const q = hash(Math.floor((u - 4) / 3), unit, n, 41); return q < 0.4 ? teal : q < 0.6 ? amber : q < 0.8 ? dim : JET[1]; }
        if (kind >= 0.45 && kind < 0.7 && (row === 2 || row === 3) && u > 4 && u < 5 + hash(unit, n, 3, 42) * (wide - 8)) return dim; if (kind >= 0.7 && kind < 0.85 && (row === 2 || row === 3) && (u === wide - 4 || u === wide - 5)) return hash(unit, n, 1, 43) < 0.55 ? amber : teal;
        return row === 4 ? JET[2] : JET[1];
      }));
    };
    let n = 0; for (const [cy, from, to] of [[axis - 2.55, x0 + 1.3, x1 - 1.2], [axis + 2.35, x0 + 1.3, x1 - 1.2]]) for (let x = from; x <= to; x += 1.22) cabinet(x, cy, n++);
    carve(w, "vault", parts, lamps);
    for (let i = 0; i < 5; i++) { w.light(x0 + (i + 0.5) * bay, axis, 6.2, { power: 7, colour: "#7ff2e6", radius: 0.3 }); w.light(x0 + (i + 0.5) * bay, axis + 4.3, 3.6, { power: 2.4, colour: "#6ff0e4", radius: 0.2 }); }
    for (const x of [-6, -1.5, 2.4]) w.light(x, axis + 4.0, 3, { power: 1.6, colour: TEAL }); w.light(x1 + 1.4, axis, 3.6, { power: 8, colour: TEAL });

    moonlit(w, [[x0 + 2, axis, 5.4], [-2.6, axis, 5.4], [x1 - 1.6, axis, 4.6], [-5, axis + 4.4, 4], [1, axis + 4.4, 4]], 8);
    // The garden: black rock in clumps, pale trees, stones to step on, two amber lamps by the door
    for (const [a, b, r, tall] of rocks) for (let x = -3; x <= 3; x++) for (let y = -3; y <= 3; y++) { const X = Math.round(a - 0.5) + x, Y = Math.round(b - 0.5) + y, d = Math.hypot(X + 0.5 - a, Y + 0.5 - b), z = g(X, Y); if (d < r && z !== null) { const h = Math.max(1, Math.round(tall * (1.15 - d / (r + 0.7)) + hash(X, Y, 3, 5) * (tall > 1 ? 1.2 : 0))); w.box(X, Y, z, X, Y, z + h - 1, "basalt"); } }
    const pale = { log: "birchLog", leaf: "frostLeaf", squash: 0.62 };
    grow(w, g, -11, -2.4, { ...pale, tall: 7, crown: 2.8, lean: [0, 1], clumps: 4 }); grow(w, g, 10.4, -3.4, { ...pale, tall: 8, crown: 3, lean: [1, 0], clumps: 4, seed: 2 }); grow(w, g, 6.6, -8, { ...pale, tall: 8, crown: 2.4 });
    for (const [x, y] of [[6, -2], [7, -2], [9, -1], [10, -2]]) { const z = g(x, y); if (z !== null) w.add(x, y, z, layer("darkHewnPlate", 3)); }
    for (const y of [-5, 2]) { const z = g(6, y); if (z !== null) w.lantern(6, y, z); }
    const tuft = tufts("silver", ["#33514c", "#4f7a70", "#7fa89c", "#b9d6cc"], 9);
    w.scatter(g, [tuft, tuft, "flowerWhite"], 0.4, { on: ["moss"] }); trailing(w, g, 0.24, "pale", ["#3f5f5c", "#5f8580", "#8db5ae"]);
  },
};
