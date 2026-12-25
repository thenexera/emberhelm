// Small scenes for screens with nothing in them yet. Always lit; one picture each.
import { stairs, slab, layer, fence, wall, beam, post, hash } from "../world.mjs";
import { sculpt } from "./software.mjs";

const tone = (hex, k) => "#" + [1, 3, 5].map((i) => Math.max(0, Math.min(255, Math.round(parseInt(hex.slice(i, i + 2), 16) * k))).toString(16).padStart(2, "0")).join("");
const grainy = (hex, x, y, z, by = 0.12, seed = 1) => tone(hex, 1 - by / 2 + hash(x, y, z, seed) * by);
const wood = (x, y, z, hex = "#8d6c42") => grainy(hex, Math.floor(x / 5), Math.floor(y / 3), Math.floor(z / 3), 0.22, 3);
const STEEL = { c: "#8b93a3", metal: true, rough: 0.35 }, IRON = { c: "#454b59", metal: true, rough: 0.45 }, BRASS = { c: "#dba53a", metal: true, rough: 0.24 };
const scene = (title, build, view = {}) => ({ title, seed: 5, build, view: { az: 45, el: 27, fov: 18, pad: 0.03, ...view }, look: { exposure: 1.6 } });
/** A little round patch of ground to stand on. */
const patch = (w, radius, options = {}) => w.island({ radius, hills: 0, depth: 3, ragged: 0.3, flat: [{ x: 0, y: 0, r: radius }], ores: 0, ...options });

export const plot = scene("An empty building plot, marked out and waiting", (w) => {
  const g = patch(w, 6.4, { seed: 9, depth: 4 });
  w.box(-3, -3, 0, 2, 2, 0, "dirt");
  for (const [x, y] of [[-4, -4], [3, -4], [-4, 3], [3, 3]]) w.set(x, y, 1, post("birchPlanks", 1.6));
  for (let i = -3; i <= 2; i++) { w.set(i, 3, 1, beam("clothAmber", "x", 12, 1)); w.set(3, i, 1, beam("clothAmber", "y", 12, 1)); w.set(i, -4, 1, beam("clothAmber", "x", 12, 1)); w.set(-4, i, 1, beam("clothAmber", "y", 12, 1)); }
  w.box(-3, -3, 1, -2, -3, 1, "hewn"); w.set(-3, -2, 1, "hewn"); w.set(-3, -3, 2, slab("hewn"));
  w.set(4, 5, g(4, 5) ?? 1, "signpost:s"); w.set(-5, 1, g(-5, 1) ?? 1, "crate"); w.set(-5, 2, g(-5, 2) ?? 1, "barrel"); w.lantern(-5, 1, 2);
  w.box(0, -2, 1, 1, -1, 1, "dirt"); w.set(1, 0, 1, slab("dirt")); w.set(0, -1, 2, slab("dirt"));
  sculpt(w, "plotspade", [1, 1, 2], (x, y, z) => { const dy = Math.abs(y - 7.5), dx = Math.abs(x - 7.5); return z < 8 ? (dx < 3.4 && dy < 1 ? STEEL : 0) : z < 26 ? (dx < 1 && dy < 1 ? "#9a7347" : 0) : z < 29 && dx < 3.4 && dy < 1 && (dx > 2 || z > 27 || z === 26) ? "#7a5a36" : 0; }, 2, -1, 1);
  w.lamppost(5, -2, g(5, -2) ?? 1, 1); w.scatter(g, ["grass", "grass", "flowerWhite", "flowerYellow"], 0.34); w.hangings(g, 0.25);
});

export const strongbox = scene("An open, empty strongbox", (w) => {
  const g = patch(w, 2.7, { top: "mossCobble", under: "cobble", seed: 3, depth: 2 });
  sculpt(w, "strongbox", [2, 2, 3], (x, y, z) => {
    const sx = x - 1, sy = y - 6; if (sx < 0 || sx > 29) return 0;
    if (z < 17) { if (sy < 0 || sy > 22) return 0; const wallX = sx < 3 || sx > 26, wallY = sy < 3 || sy > 19; if (!(wallX || wallY || z < 3)) return 0; const strap = sx < 3 || sx > 26 || Math.abs(sx - 14.5) < 2 || z < 2 || z > 14; if (sy === 22 && Math.abs(sx - 14.5) < 3 && z > 7 && z < 15) return BRASS; return strap ? { c: "#5a606d", metal: true, rough: 0.4 } : wood(sx, sy, z, "#9a6a34"); }
    const lean = Math.round((z - 17) * 0.32), dy = y - (6 - lean); if (z < 38 && dy >= 0 && dy < 4) { const strap = sx < 3 || sx > 26 || Math.abs(sx - 14.5) < 2 || z > 35; return strap ? { c: "#5a606d", metal: true, rough: 0.4 } : wood(sx, z, dy, "#8d6030"); } return 0;
  }, -1, -1, 1);
  w.lantern(2, -1, g(2, -1) ?? 1); w.light(0, 0.2, 1.9, { power: 1.6, colour: "#ffc873", radius: 0.2 }); w.light(2.6, 2.4, 2.6, { power: 3.2, colour: "#ffd9a8", radius: 0.5 }); w.scatter(g, ["grass"], 0.3, { on: ["mossCobble"] }); w.hangings(g, 0.4);
});

export const clock = scene("A street clock on a small square", (w) => {
  const g = patch(w, 2.8, { top: "hewnPlate", under: "hewn", seed: 4, depth: 2 });
  w.set(0, 0, 1, "darkHewnPlate"); w.set(0, 0, 2, "lanternPost");
  sculpt(w, "streetclock", [2, 2, 2], (x, y, z) => {
    const dx = x - 15.5, dy = y - 15.5, dz = z - 14; if (Math.abs(dx) > 11 || Math.abs(dy) > 11) return 0; if (z >= 27) { const t = 11 - (z - 27) * 2; return Math.abs(dx) < t && Math.abs(dy) < t ? { c: "#2f7a6b", gloss: 0.1, rough: 0.5 } : 0; }
    if (z < 2) return Math.abs(dx) < 9 && Math.abs(dy) < 9 ? IRON : 0; if (z > 26) return 0; const face = Math.abs(dx) > 10 ? dy : Math.abs(dy) > 10 ? dx : null; if (face === null) return IRON;
    const r = Math.hypot(face, dz), a = Math.atan2(dz, face); if (r > 10.6) return z > 24 || z < 4 || Math.abs(face) > 9 ? BRASS : IRON; if (r > 9.2) return BRASS;
    if ((Math.abs(face) < 1 && dz > -1 && dz < 7.4) || (Math.abs(dz) < 1 && face < 5.6 && face > -1)) return "#1c1712"; const tick = Math.abs(Math.sin(a * 6)) < 0.24 && r > 7; return tick ? "#5a4327" : { c: "#efe2c0", glow: 1.0, glowColour: "#ffd392", group: 1 };
  }, -1, -1, 3);
  w.light(1.6, 0.2, 4, { power: 3.4, colour: "#ffd392" }); w.light(0.2, 1.6, 4, { power: 3.4, colour: "#ffd392" });
  for (let x = -1; x <= 0; x++) w.set(x, 2, g(x, 2) ?? 1, slab("oakPlanks")); w.set(2, -1, g(2, -1) ?? 1, "barrel"); w.set(2, -1, (g(2, -1) ?? 1) + 1, "flowerBlue"); w.hangings(g, 0.3);
}, { el: 22 });

export const campfire = scene("A campfire with nobody round it", (w) => {
  const g = patch(w, 4.6, { seed: 6, depth: 2 });
  w.disc(0, 0, 0, 1.6, "gravel"); w.set(0, 0, 1, "campfire"); for (const [x, y] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) w.set(x, y, 1, slab("cobble"));
  w.box(-1, 3, 1, 1, 3, 1, "oakLogX"); w.box(3, -1, 1, 3, 1, 1, "oakLogY"); w.set(-3, 1, 1, "oakLog");
  sculpt(w, "tent", [3, 3, 2], (x, y, z) => { const c = Math.abs(x - 23.5), h = 28 - c * 1.22; if (y < 3 || y > 44 || z > h || z < h - 3.2) return z < 28 && c < 1.4 && (y === 44 || y === 3) ? "#6b4a2d" : 0; return grainy(Math.floor(y / 7) % 2 ? "#c9b992" : "#b5563f", x, y, z, 0.08); }, -4, -5, 1);
  w.light(-2.2, -3.4, 1.7, { power: 1.4 }); w.set(3, 3, g(3, 3) ?? 1, "crate"); 
  w.scatter(g, ["grass", "grass", "flowerRed"], 0.35); w.hangings(g, 0.3);
});

export const crate = scene("An open, empty crate", (w) => {
  const g = patch(w, 2.8, { top: "path", under: "dirt", seed: 8, depth: 2 });
  sculpt(w, "opencrate", [2, 2, 2], (x, y, z) => {
    if (x < 1 || y < 1 || x > 30 || y > 30 || z > 23) return 0; const wx = x < 4 || x > 27, wy = y < 4 || y > 27; if (!wx && !wy) return z < 3 ? wood(x, y, z) : z < 7 && hash(x, y, 1, 4) > 0.35 && z < 4 + hash(x, y, 2, 4) * 3 ? ["#d8ae42", "#c1952f"][(x + y) % 2] : 0;
    const a = wx && (x < 2 || x > 29) ? y : x, corner = (x < 4 || x > 27) && (y < 4 || y > 27), rail = z < 4 || z > 19; if (corner || rail) return grainy("#6b4a2d", a >> 2, z >> 1, 0, 0.16); if (x === 30 || y === 30 || x === 1 || y === 1) return 0; return z % 6 === 5 ? "#4d3820" : wood(a, 0, z, "#a47c4a");
  }, -1, -1, 1);
  sculpt(w, "cratelid", [1, 2, 2], (x, y, z) => { const lean = Math.floor(z * 0.42), d = 13 - lean - x; return d >= 0 && d < 3 && y > 1 && y < 30 && z < 28 ? (y < 5 || y > 26 || Math.abs(z - 14) < 2 ? "#6b4a2d" : y % 6 === 0 ? "#4d3820" : wood(z, y, 0, "#a47c4a")) : 0; }, 1, -1, 1);
  w.lantern(-2, 1, g(-2, 1) ?? 1); w.light(2.4, 2.6, 2.8, { power: 3, colour: "#ffd9a8", radius: 0.5 }); w.scatter(g, ["grass", "dryGrass"], 0.3, { on: ["path"] }); w.hangings(g, 0.3);
});

export const signpost = scene("A signpost where several paths meet", (w) => {
  const g = patch(w, 3.4, { seed: 11, depth: 2 }); w.path(g, [[-4, 0], [4, 0]], "gravel"); w.path(g, [[0, -4], [0, 4]], "gravel"); w.disc(0, 0, 0, 1.5, "gravel"); w.set(0, 0, 1, slab("mossCobble"));
  sculpt(w, "fingerpost", [3, 3, 4], (x, y, z) => {
    const dx = x - 23.5, dy = y - 23.5; if (Math.abs(dx) < 2 && Math.abs(dy) < 2 && z < 60) return grainy("#6b4a2d", x, y, z >> 2, 0.2); if (z >= 60 && z < 63 && Math.abs(dx) < 3 && Math.abs(dy) < 3) return "#4d3820";
    const board = (along, across, low, dir) => { const a = along * dir, h = z - low; if (Math.abs(across) > 1.6 || h < 0 || h > 8) return 0; const tip = 21 - Math.abs(h - 4) * 1.1; return a > -7 && a < tip ? (h < 1 || h > 7 ? "#6b4a2d" : Math.abs(across) > 1 && h > 2 && h < 6 && a > 1 && a < 14 && h % 2 ? "#5c4327" : grainy("#c09a62", a >> 1, h, 0, 0.16)) : 0; };
    return board(dy, dx - 3, 46, 1) || board(dx, dy - 3, 35, 1) || board(dy, dx - 3, 24, -1) || 0;
  }, -1, -1, 1);
  w.lantern(2, -2, g(2, -2) ?? 1); w.lantern(-2, 2, g(-2, 2) ?? 1); w.light(2.4, 2.4, 3.6, { power: 4, colour: "#ffd9a8", radius: 0.5 }); w.scatter(g, ["grass", "grass", "flowerBlue"], 0.35); w.hangings(g, 0.3);
}, { el: 24 });

export const workbench = scene("A clear workbench with tools hung up", (w) => {
  const g = patch(w, 3.2, { top: "oakPlanks", under: "darkHewn", seed: 12, depth: 2 });
  w.box(-2, -3, 1, 1, -3, 3, "darkHewn"); w.box(-2, -3, 4, 1, -3, 4, slab("darkHewn"));
  sculpt(w, "bench", [4, 2, 2], (x, y, z) => { if (z >= 13 && z < 17) return x > 0 && x < 63 && y > 2 && y < 30 ? wood(x, y, 0, "#b08550") : 0; if (z < 13) { const leg = (x < 6 || x > 57) && (y < 8 || y > 24); if (leg && x > 0 && x < 63 && y > 2 && y < 30) return "#6b4a2d"; return z > 3 && z < 6 && x > 2 && x < 61 && y > 5 && y < 27 ? wood(x, y, 1, "#8a663d") : 0; }
    if (z < 25 && Math.hypot(x - 13, z - 23) > 0 && x > 6 && x < 22 && y > 8 && y < 18) { if (z < 20 && x > 9 && x < 19) return IRON; if (z >= 20 && z < 25 && (x < 11 || x > 17)) return STEEL; if (z === 22) return STEEL; return 0; }
    if (z < 19 && y > 18 && y < 21 && x > 30 && x < 48) return "#9a7347"; if (z < 21 && y > 15 && y < 24 && x > 47 && x < 53) return STEEL; return 0; }, -2, -2, 1);
  sculpt(w, "toolwall", [4, 1, 2], (x, y, z) => { if (y > 1) return 0; const saw = x > 6 && x < 26 && z > 12 && z < 20 - (x - 6) * 0.18; if (saw) return z < 14 && x % 2 ? 0 : STEEL; if (x >= 2 && x <= 6 && z > 11 && z < 21 && !(x > 3 && x < 6 && z > 13 && z < 19)) return "#9a6b3c"; const r = Math.hypot(x - 41, z - 16), t = Math.atan2(z - 16, x - 41); if (r < (Math.cos(t * 8) > 0 ? 8.4 : 6.6) && r > 2.4) return { c: "#c98a4a", metal: true, rough: 0.35 }; if (Math.abs(x - 56) < 1.2 && z > 6 && z < 26) return "#9a6b3c"; if (Math.abs(x - 56) < 4 && z >= 24 && z < 29) return STEEL; return 0; }, -2, -2, 2);
  w.set(-2, 1, g(-2, 1) ?? 1, "crate"); w.lantern(-2, 1, (g(-2, 1) ?? 1) + 1); w.light(1.5, 1.2, 4.6, { power: 5 }); w.set(2, 0, g(2, 0) ?? 1, "barrel"); w.hangings(g, 0.25);
});

export const key = scene("A brass key and padlock", (w) => {
  patch(w, 2.5, { top: "darkHewnPlate", under: "darkHewn", seed: 2, depth: 2 });
  sculpt(w, "padlock", [2, 2, 3], (x, y, z) => { const dx = x - 15.5, dy = y - 13; if (z < 20) { if (Math.abs(dx) > 12 || Math.abs(dy) > 6.5 || (Math.abs(dx) > 11 && Math.abs(dy) > 5.5)) return 0; if (dy > 5.4) { const hole = Math.hypot(dx, z - 12) < 2.6 || (Math.abs(dx) < 1.2 && z > 4 && z < 12); if (hole) return "#17120b"; } return z < 2 || z > 17 || Math.abs(dx) > 10 ? { c: "#b57f26", metal: true, rough: 0.3 } : BRASS; } const r = Math.hypot(dx, z < 28 ? 0 : z - 28), arch = z < 28 ? Math.abs(Math.abs(dx) - 7.5) < 2 : r > 5.5 && r < 9.5; return arch && Math.abs(dy) < 2.2 && z < 40 ? { c: "#aab2c0", metal: true, rough: 0.22 } : 0; }, -1, -1, 1);
  sculpt(w, "bigkey", [1, 3, 1], (x, y, z) => { const ring = Math.hypot(x - 7.5, y - 38), shaft = Math.abs(x - 7.5) < 1.3 && y > 6 && y < 33; if (z > 2) return 0; if (ring < 7.6 && ring > 3.8) return BRASS; if (shaft) return BRASS; if (x > 7 && x < 14 && ((y > 6 && y < 10) || (y > 12 && y < 15))) return BRASS; return 0; }, 1, 0, 1);
  w.light(2.6, 2.2, 3.6, { power: 8, colour: "#ffcf8a", radius: 0.4 }); w.lantern(-1, 1, 1);
});

export const bell = scene("A quiet bell under its little roof", (w) => {
  const g = patch(w, 2.9, { seed: 14, depth: 2 }); w.box(-1, -1, 0, 1, 1, 0, "darkHewnPlate");
  for (const [x, y] of [[1, -1], [-1, 1]]) w.box(x, y, 1, x, y, 4, post("pineLog", 3));
  w.box(-1, 0, 4, 1, 0, 4, beam("pineLogX", "x", 8, 3)); w.box(-1, -1, 4, 1, -1, 4, beam("pineLogX", "x", 8, 3)); w.box(-1, 1, 4, 1, 1, 4, beam("pineLogX", "x", 8, 3)); w.gableRoof(-1, -1, 1, 1, 5, { material: "tealTiles", over: 0 });
  sculpt(w, "bigbell", [1, 1, 2], (x, y, z) => { const r = Math.hypot(x - 7.5, y - 7.5), h = z; if (h > 26) return r < 1.6 ? IRON : 0; if (h < 6) return r < 2 ? IRON : 0; const wide = h < 8 ? 7.6 : h < 11 ? 6.6 : h < 20 ? 5.6 : h < 24 ? 4.8 : 3; return r < wide ? h < 8 || h === 20 ? { c: "#ffdc85", metal: true, rough: 0.2 } : BRASS : 0; }, 0, 0, 2);
  w.light(2.6, 2.6, 2.6, { power: 5, colour: "#ffd9a8", radius: 0.4 }); w.lantern(-2, -1, g(-2, -1) ?? 1); w.scatter(g, ["grass", "grass", "flowerPink"], 0.45); w.hangings(g, 0.3);
}, { el: 18 });

export const ledger = scene("An open ledger with a candle beside it", (w) => {
  patch(w, 2.7, { top: "warmHewnPlate", under: "warmHewn", seed: 15, depth: 2 });
  sculpt(w, "ledger", [3, 3, 3], (x, y, z) => {
    const dx = x - 23.5, dy = y - 23.5; if (z < 3) return Math.abs(dx) < 11 && Math.abs(dy) < 11 ? "#5c4327" : 0; if (z < 22) return Math.abs(dx) < 4 && Math.abs(dy) < 4 ? grainy("#7a5a36", x, y, z >> 2, 0.18) : 0;
    const top = 25 + (12 - dy) * 0.28; if (Math.abs(dx) < 17 && Math.abs(dy) < 13 && z >= top - 3 && z < top) return "#6b4a2d"; const page = Math.abs(dx) < 15.5 && Math.abs(dy) < 11, puff = Math.abs(dx) < 1 ? 0.6 : 3.4 - Math.abs(dx) * 0.1; if (page && z >= top && z < top + puff) { const line = z >= top + puff - 1 && Math.floor(dy + 40) % 3 === 0 && Math.abs(dx) > 3 && Math.abs(dx) < 13 && dy < 4; return line ? "#9c8a68" : "#f1e7cd"; } return Math.abs(dx) < 16.6 && Math.abs(dy) < 12 && z >= top && z < top + 1 ? "#8a3a2c" : 0; }, -1, -1, 1);
  sculpt(w, "candle", [1, 1, 2], (x, y, z) => { const r = Math.hypot(x - 7.5, y - 7.5); if (z < 2) return r < 6 ? BRASS : 0; if (z < 15) return r < 2.8 ? "#efe3c6" : 0; return r < 1.8 - Math.max(0, z - 18) * 0.35 && z < 22 ? { c: "#ffd27a", glow: 8, glowColour: "#ffc163", lamp: true } : 0; }, 2, 0, 1);
  w.light(2.5, 0.5, 2.5, { power: 9, radius: 0.12 }); w.set(-1, 2, 1, slab("oakPlanks"));
});

export const gate = scene("A closed iron gate between two lit pillars", (w) => {
  const g = patch(w, 4.8, { seed: 16 }); w.path(g, [[0, -5], [0, 5]], "gravel", { wide: 1 }); w.path(g, [[-1, -5], [-1, 5]], "gravel"); w.path(g, [[1, -5], [1, 5]], "gravel");
  for (const x of [-3, 3]) { w.box(x, 0, 1, x, 0, 3, "hewn"); w.set(x, 0, 4, "hewnCarved"); w.lantern(x, 0, 5); }
  sculpt(w, "irongate", [5, 1, 3], (x, y, z) => { const dy = Math.abs(y - 7.5); if (x < 1 || x > 78 || z < 1) return 0; const c = Math.abs(x - 39.5), top = 44 - c * 0.28; if (z > top) return 0; if (dy < 1 && (z > top - 3 || (z > 20 && z < 23) || z < 4)) return IRON; if (dy < 1 && (x % 6 === 2 || c < 1)) return z > top - 5 ? BRASS : IRON; return dy < 2 && c < 5 && z > 16 && z < 28 ? BRASS : 0; }, -2, 0, 1);
  for (const x of [-4, 4]) if (g(x, 0) !== null) w.box(x, 0, 1, x, 0, 2, wall("hewn")); w.scatter(g, ["grass", "grass", "flowerBlue"], 0.4); w.hangings(g, 0.3);
});

export const brokenbridge = scene("A bridge that ends in the air", (w) => {
  const a = w.island({ radius: 4.2, hills: 0, depth: 5, ragged: 0.3, x: -5, y: 0, seed: 3, flat: [{ x: 0, y: 0, r: 4 }], ores: 0 }), b = w.island({ radius: 2.9, hills: 0, depth: 4, ragged: 0.3, x: 8, y: 0, z: 0, seed: 8, flat: [{ x: 0, y: 0, r: 3 }], ores: 0 });
  for (let x = -2; x <= 2; x++) for (let y = -1; y <= 1; y++) if (x < 1 || (x === 1 && y !== 0) || (x === 2 && y === 1)) w.set(x, y, 1, slab("oakPlanks")); for (let x = 5; x <= 6; x++) for (let y = -1; y <= 1; y++) if (x > 5 || y !== 1) w.set(x, y, 1, slab("oakPlanks"));
  for (const x of [-2, 0]) for (const y of [-1, 1]) w.set(x, y, 1, fence("pinePlanks")); for (const y of [-1, 1]) w.set(6, y, 1, fence("pinePlanks"));
  w.lamppost(-4, 2, a(-4, 2) ?? 1, 2); w.lamppost(8, 1, b(8, 1) ?? 1, 1); w.set(-5, -2, a(-5, -2) ?? 1, "signpost:e"); w.tree(-7, -1, a(-7, -1) ?? 1, { kind: "oak", tall: 4 });
  w.scatter(a, ["grass", "grass", "flowerRed"], 0.35); w.scatter(b, ["grass", "grass"], 0.35); w.hangings(a, 0.35); w.hangings(b, 0.35);
});
