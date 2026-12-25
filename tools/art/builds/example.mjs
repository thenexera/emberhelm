import { stairs, slab, slope, layer, sheet, post, beam, fence, wall, pane, banner, defineShape } from "../world.mjs";

/** A tea house by a pond: raised floor, timber frame, two tiers of roof with turned-up corners. */
export const teahouse = {
  seed: 14,
  build(w) {
    const g = w.island({ radius: 9.5, wide: 1.18, deep: 0.95, hills: 0.8, depth: 6, ragged: 0.45, flat: [{ x: -4, y: -2, r: 5.4 }, { x: 5, y: 3, r: 3 }] });
    const pond = w.pond(g, 5.5, 2.5, 3.6, { depth: 2, floor: "gravel" });

    // Stone plinth with a boarded deck set into it
    const [x0, y0, x1, y1] = [-8, -6, 0, 1];
    w.box(x0, y0, 1, x1, y1, 1, "darkHewn");
    w.box(x0 + 1, y0 + 1, 1, x1 - 1, y1 - 1, 1, "cherryPlanks");
    w.box(-4, y1 + 1, 1, -3, y1 + 1, 1, stairs("darkHewn", "n"));
    // Posts at the deck's edge carry the lower roof
    for (const x of [x0, -5, -2, x1]) for (const y of [y0, y1]) w.box(x, y, 2, x, y, 5, post("cherryLog", 3));
    for (const y of [-3]) for (const x of [x0, x1]) w.box(x, y, 2, x, y, 5, post("cherryLog", 3));
    for (let x = x0; x <= x1; x++) if (![-4, -3].includes(x)) w.add(x, y1, 2, fence("cherryPlanks"));
    for (let y = y0; y <= y1; y++) w.add(x1, y, 2, fence("cherryPlanks"));
    // The room inside: plaster panels between dark timbers, lit paper windows
    w.box(-7, -5, 2, -1, 0, 5, "clayWhite", { hollow: true }); w.box(-6, -4, 2, -2, -1, 5, null);
    for (const x of [-7, -5, -2, -1]) w.box(x, 0, 2, x, 0, 5, "pineLog");
    for (const y of [-5, -3, 0]) w.box(-1, y, 2, -1, y, 5, "pineLog");
    w.box(-4, 0, 2, -3, 0, 3, "window"); w.set(-6, 0, 3, "window"); w.set(-1, -1, 3, "window"); w.set(-1, -2, 3, "window"); w.set(-1, -4, 3, "window");
    w.light(-3, 1.6, 4, { power: 7 }); w.light(0.6, -1.5, 4, { power: 7 });

    // Lower roof: a skirt all round, corners turned up
    const skirt = (ax, ay, bx, by, z, m) => {
      for (let x = ax; x <= bx; x++) { w.set(x, ay, z, stairs(m, "s")); w.set(x, by, z, stairs(m, "n")); }
      for (let y = ay; y <= by; y++) { w.set(ax, y, z, stairs(m, "e")); w.set(bx, y, z, stairs(m, "w")); }
      for (const [x, y, h] of [[ax, ay, "se"], [bx, ay, "sw"], [ax, by, "ne"], [bx, by, "nw"]]) { w.set(x, y, z, m); w.set(x, y, z + 1, slab(m)); }
    };
    skirt(x0 - 1, y0 - 1, x1 + 1, y1 + 1, 6, "slateTiles"); skirt(x0, y0, x1, y1, 7, "slateTiles"); w.box(x0 + 1, y0 + 1, 7, x1 - 1, y1 - 1, 7, "slateTiles");
    // Upper room and roof
    w.box(-6, -4, 8, -2, -1, 9, "clayWhite"); for (const [x, y] of [[-6, -4], [-2, -4], [-6, -1], [-2, -1]]) w.box(x, y, 8, x, y, 9, "pineLog");
    w.set(-4, -1, 8, "window"); w.set(-2, -2, 8, "window"); w.set(-2, -3, 8, "window"); w.light(-0.6, -2, 9.6, { power: 3 }); w.light(-3.5, 0.6, 9.6, { power: 3 });
    skirt(-7, -5, -1, 0, 10, "slateTiles"); skirt(-6, -4, -2, -1, 11, "slateTiles"); w.box(-5, -3, 11, -3, -2, 11, "slateTiles");
    for (let x = -5; x <= -3; x++) { w.set(x, -3, 12, stairs("slateTiles", "s")); w.set(x, -2, 12, stairs("slateTiles", "n")); } w.set(-4, -3, 13, slab("gold")); w.set(-4, -2, 13, slab("gold"));

    // Paper lanterns under the eaves
    for (const [x, y] of [[-6, 2], [-1, 2], [1, -1], [1, -5]]) w.set(x, y, 5, "lampionRed");
    // A red bridge over the pond, and what grows round it
    const red = "clothRed"; for (let i = 0; i < 7; i++) { const x = 2 + i, z = [1, 1, 2, 2, 2, 1, 1][i], up = [0, 1, 0, 0, 0, -1, 0][i]; w.set(x, 2, z, up > 0 ? stairs("cherryPlanks", "e") : up < 0 ? stairs("cherryPlanks", "w") : slab("cherryPlanks")); w.set(x, 3, z, up > 0 ? stairs("cherryPlanks", "e") : up < 0 ? stairs("cherryPlanks", "w") : slab("cherryPlanks")); if (i % 2 === 0) w.set(x, 4, z, post(red, 2)); w.add(x, 4, z, beam(red, "x", 13, 1)); }
    w.path(g, [[-4, 3], [-4, 5], [1, 5]], "gravel"); w.path(g, [[1, 3], [1, 5]], "gravel");
    for (const [x, y, z] of pond) if ((x * 7 + y * 3) % 5 === 0 && !w.has(x, y, z + 1)) w.set(x, y, z + 1, "lily");
    w.tree(8, -4, g(8, -4) ?? 1, { kind: "blossom", tall: 5 }); w.tree(-9, 5, g(-9, 5) ?? 1, { kind: "blossom", tall: 4 });
    w.lamppost(-2, 5, g(-2, 5) ?? 1, 1); w.lamppost(3, 6, g(3, 6) ?? 1, 1);
    for (const [x, y] of [[4, -3], [5, -5], [-10, 1]]) if (g(x, y) !== null) { w.set(x, y, g(x, y), "mossCobble"); w.set(x, y, g(x, y) + 1, slab("mossCobble")); }
    w.scatter(g, ["grass", "grass", "grass", "flowerPink", "flowerWhite"], 0.32); w.hangings(g, 0.35);
  },
};
