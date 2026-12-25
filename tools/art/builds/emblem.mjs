import { slab } from "../world.mjs";
import { hash } from "../blocks.mjs";

/** The panel's mark as a building: a helm of hewn stone as tall as a house, with a fire burning behind its visor. */
export const emblem = {
  seed: 23,
  view: { az: 45, el: 25, fov: 18, pad: 0.03 },
  build(w) {
    const R = 6, TOP = 13, g = w.island({ radius: 11.5, wide: 1.1, deep: 1.1, hills: 0.7, depth: 8, ragged: 0.5, flat: [{ x: 0, y: 0, r: 10 }] });
    // Four walls and a lid, one block thick and hollow
    w.box(-R, -R, 1, R, R, TOP, "hewn", { hollow: true }); w.box(-R + 1, -R + 1, 1, R - 1, R - 1, TOP - 1, null);
    // The visor goes round the corner that faces us, and is open down to the chin
    const eye = (k) => k > -R + 1, slot = (k) => k > R - 3;
    for (let k = -R; k <= R; k++) for (let z = 1; z <= 9; z++) {
      const open = (z >= 6 && z <= 8 && eye(k)) || (z < 6 && slot(k)); if (!open) continue;
      w.set(R, k, z, null); w.set(k, R, z, null);
    }
    // Its rim, of darker stone
    const rim = (k, z) => { w.set(R, k, z, "darkHewn"); w.set(k, R, z, "darkHewn"); };
    for (let k = -R + 1; k <= R; k++) { rim(k, 9); if (!slot(k)) rim(k, 5); }
    for (let z = 5; z <= 9; z++) rim(-R + 1, z); for (let z = 1; z <= 5; z++) rim(R - 3, z);
    // The fire inside: lamps two steps back, so the edge of the visor stands before them
    w.box(-R + 2, -R + 2, 5, R - 2, R - 2, 9, "lampBlock"); w.box(-1, -1, 1, 1, 1, 4, "darkHewn");
    w.box(R - 4, R - 4, 1, R - 2, R - 2, 4, "lampBlock");
    w.light(R + 0.4, R + 0.4, 7, { power: 26 }); w.light(R + 0.6, 0, 7, { power: 16 }); w.light(0, R + 0.6, 7, { power: 16 }); w.light(R + 1.5, R + 1.5, 2, { power: 9 });
    // The lid: a raised edge and a sunken middle
    for (let k = -R; k <= R; k++) for (const [x, y] of [[k, -R], [k, R], [-R, k], [R, k]]) { w.set(x, y, TOP, "hewnPlate"); w.set(x, y, TOP + 1, "hewnPlate"); }
    w.box(-R + 1, -R + 1, TOP, R - 1, R - 1, TOP, "darkHewn");
    const opening = (x, y, z) => Math.max(x, y) === R && ((z >= 5 && z <= 9 && Math.min(x, y) > -R) || (z < 5 && Math.min(x, y) > R - 4));
    // Weather: moss creeps up from the ground and down from the top
    for (let k = -R; k <= R; k++) for (let z = 1; z <= TOP; z++) for (const [x, y] of [[R, k], [k, R], [-R, k], [k, -R]]) if (!opening(x, y, z) && hash(x * 3 + y, z, k, 5) < (z < 4 ? 0.34 : z > 11 ? 0.2 : 0.05)) w.set(x, y, z, "hewnMossy");
    // The way in, between two lamps
    w.path(g, [[7, 7], [9, 9]], "gravel", { wide: 2 }); w.set(7, 6, 1, slab("darkHewn")); w.set(6, 7, 1, slab("darkHewn")); w.set(7, 7, 1, slab("darkHewn"));
    for (const [x, y] of [[9, 6], [6, 9]]) if (g(x, y) !== null) w.lamppost(x, y, g(x, y), 1);
    for (const [x, y, kind, tall] of [[-9, 5, "autumn", 5], [5, -9, "autumn", 6], [10, -5, "pine", 7], [-5, 10, "pine", 6], [-10, 0, "pine", 9], [0, -10, "pine", 8]]) if (g(x, y) !== null) w.tree(x, y, g(x, y), { kind, tall });
    w.scatter(g, ["grass", "grass", "grass", "flowerRed", "flowerYellow"], 0.26); w.hangings(g, 0.4);
  },
};
