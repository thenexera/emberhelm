// Follows light through a block-built scene the way film renderers do: every dot of the picture is the
// average of many paths that bounce around until they find the moon, the sky or a lantern.
//
// Light is kept apart by group (0 = moon, sky and embers; 1 and up = lanterns), so the same picture can
// be shown dark, lit, or anywhere between.

/** How many numbers are kept for each dot: light and glow for every group, then guides for cleaning up. */
export const channels = (groups) => groups * 6 + 8; // light rgb, glow rgb per group; albedo 3, normal 3, depth, cover

export function createTracer(scene) {
  const { nx, ny, nz, cells, kind, faceAt, shapeAt, texIds, texTilt, shapeCells, colour, glow, look, group, lamp, clear, lights, camera, sky, groups, backdrop, air } = scene;
  const nxy = nx * ny, lightCount = lights.length, skip = emptiness(cells, nx, ny, nz);
  const lx = new Float64Array(lightCount), ly = new Float64Array(lightCount), lz = new Float64Array(lightCount), lr = new Float64Array(lightCount), lrgb = new Float64Array(lightCount * 3), lpow = new Float64Array(lightCount), lgroup = new Int32Array(lightCount), lcell = new Int32Array(lightCount);
  lights.forEach((l, i) => { lx[i] = l.x; ly[i] = l.y; lz[i] = l.z; lr[i] = l.radius; lrgb.set(l.rgb, i * 3); lpow[i] = 0.3 * l.rgb[0] + 0.6 * l.rgb[1] + 0.1 * l.rgb[2]; lgroup[i] = Math.min(groups - 1, l.group); lcell[i] = l.cell ? l.cell[0] + nx * (l.cell[1] + ny * l.cell[2]) : -1; });
  const weight = new Float64Array(lightCount);
  const moon = sky.moon, moonDir = unit(moon.dir), moonRgb = moon.colour.map((c) => c * moon.power), moonSpread = moon.spread ?? 0.05;
  const moonU = unit([moonDir[1], -moonDir[0], 0]), moonV = [moonDir[1] * moonU[2] - moonDir[2] * moonU[1], moonDir[2] * moonU[0] - moonDir[0] * moonU[2], moonDir[0] * moonU[1] - moonDir[1] * moonU[0]];
  const H = new Float64Array(16); // what the last ray hit: 0 distance, 1-3 normal, 4-6 bent normal
  const HI = new Int32Array(4); //  0 paint, 1 what (0 nothing, 1 block, 2 water top or side), 2 cell
  const seed = new Uint32Array(1);
  const random = () => { let s = seed[0]; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; seed[0] = s; return (s >>> 0) * 2.3283064365386963e-10; };

  /**
   * Walks a ray through the grid. mode 0: find the first surface; 1: the same, already under water; 3: the same, already inside glass.
   * mode 2: only ask how much light gets through as far as tMax (returns 0 to 1); `ignore` is the lantern's own cell.
   */
  function cast(ox, oy, oz, dx, dy, dz, tMax, mode, ignore) {
    const ix = dx !== 0 ? 1 / dx : 1e18, iy = dy !== 0 ? 1 / dy : 1e18, iz = dz !== 0 ? 1 / dz : 1e18;
    let near = 0, far = tMax, axis = -1, a, b, t;
    a = -ox * ix; b = (nx - ox) * ix; if (a > b) { t = a; a = b; b = t; } if (a > near) { near = a; axis = 0; } if (b < far) far = b;
    a = -oy * iy; b = (ny - oy) * iy; if (a > b) { t = a; a = b; b = t; } if (a > near) { near = a; axis = 1; } if (b < far) far = b;
    a = -oz * iz; b = (nz - oz) * iz; if (a > b) { t = a; a = b; b = t; } if (a > near) { near = a; axis = 2; } if (b < far) far = b;
    if (near >= far) return mode === 2 ? 1 : 0;
    let x = Math.floor(ox + dx * near), y = Math.floor(oy + dy * near), z = Math.floor(oz + dz * near);
    if (x < 0) x = 0; else if (x >= nx) x = nx - 1;
    if (y < 0) y = 0; else if (y >= ny) y = ny - 1;
    if (z < 0) z = 0; else if (z >= nz) z = nz - 1;
    const sx = dx >= 0 ? 1 : -1, sy = dy >= 0 ? 1 : -1, sz = dz >= 0 ? 1 : -1;
    let tx = ((dx >= 0 ? x + 1 : x) - ox) * ix, ty = ((dy >= 0 ? y + 1 : y) - oy) * iy, tz = ((dz >= 0 ? z + 1 : z) - oz) * iz;
    if (dx === 0) tx = 1e18; if (dy === 0) ty = 1e18; if (dz === 0) tz = 1e18;
    const ddx = Math.abs(ix), ddy = Math.abs(iy), ddz = Math.abs(iz);
    let at = near, cell = x + nx * (y + ny * z), through = 1, wet = mode === 1, inGlass = mode === 3;
    for (;;) {
      const id = cells[cell];
      if (id === 0) {
        wet = false;
        const r = skip[cell] - 1;
        if (r > 1) { // nothing within r blocks either way: jump straight to the edge of that space
          const ex = dx > 0 ? (x + r + 1 - ox) * ix : dx < 0 ? (x - r - ox) * ix : 1e18, ey = dy > 0 ? (y + r + 1 - oy) * iy : dy < 0 ? (y - r - oy) * iy : 1e18, ez = dz > 0 ? (z + r + 1 - oz) * iz : dz < 0 ? (z - r - oz) * iz : 1e18;
          axis = ex < ey ? (ex < ez ? 0 : 2) : ey < ez ? 1 : 2; at = axis === 0 ? ex : axis === 1 ? ey : ez;
          if (at >= far) break;
          const x0 = x, y0 = y, z0 = z;
          if (axis === 0) x += sx * (r + 1); else { x = Math.floor(ox + dx * at); if (x < x0 - r) x = x0 - r; else if (x > x0 + r) x = x0 + r; }
          if (axis === 1) y += sy * (r + 1); else { y = Math.floor(oy + dy * at); if (y < y0 - r) y = y0 - r; else if (y > y0 + r) y = y0 + r; }
          if (axis === 2) z += sz * (r + 1); else { z = Math.floor(oz + dz * at); if (z < z0 - r) z = z0 - r; else if (z > z0 + r) z = z0 + r; }
          if (x < 0 || x >= nx || y < 0 || y >= ny || z < 0 || z >= nz) break;
          cell = x + nx * (y + ny * z);
          if (dx !== 0) tx = ((dx > 0 ? x + 1 : x) - ox) * ix; if (dy !== 0) ty = ((dy > 0 ? y + 1 : y) - oy) * iy; if (dz !== 0) tz = ((dz > 0 ? z + 1 : z) - oz) * iz;
          continue;
        }
      } else {
        const k = kind[id];
        if (k === 1) {
          if (mode === 2) { if (cell !== ignore) return 0; return through; }
          H[0] = at; HI[1] = 1; HI[2] = cell;
          const px = (ox + dx * at - x) * 16, py = (oy + dy * at - y) * 16, pz = (oz + dz * at - z) * 16;
          surface(id, 65535, axis === -1 ? 2 : axis, sx, sy, sz, clamp15(px), clamp15(py), clamp15(pz));
          return 1;
        }
        if (k === 2) {
          if (mode === 2 && cell === ignore) return through;
          const base = shapeAt[id] * 4096;
          let mx = clamp15((ox + dx * at - x) * 16), my = clamp15((oy + dy * at - y) * 16), mz = clamp15((oz + dz * at - z) * 16);
          let ux = dx === 0 ? 1e18 : (x + (dx >= 0 ? mx + 1 : mx) / 16 - ox) * ix, uy = dy === 0 ? 1e18 : (y + (dy >= 0 ? my + 1 : my) / 16 - oy) * iy, uz = dz === 0 ? 1e18 : (z + (dz >= 0 ? mz + 1 : mz) / 16 - oz) * iz;
          let mt = at, ma = axis;
          for (;;) {
            const c = shapeCells[base + mx + 16 * (my + 16 * mz)];
            if (c !== 0 && c !== 65535 && clear[c] > 0) {
              if (!inGlass) {
                inGlass = true;
                if (mode === 2) through *= clear[c];
                else { H[0] = mt; HI[1] = 3; HI[2] = cell; surface(id, c, ma === -1 ? 2 : ma, sx, sy, sz, mx, my, mz); return 1; }
              }
            } else if (c !== 0) {
              if (mode === 2) return 0;
              H[0] = mt; HI[1] = 1; HI[2] = cell;
              surface(id, c, ma === -1 ? 2 : ma, sx, sy, sz, mx, my, mz);
              return 1;
            } else inGlass = false;
            if (ux < uy) { if (ux < uz) { mt = ux; ux += ddx / 16; mx += sx; ma = 0; if (mx < 0 || mx > 15) break; } else { mt = uz; uz += ddz / 16; mz += sz; ma = 2; if (mz < 0 || mz > 15) break; } }
            else if (uy < uz) { mt = uy; uy += ddy / 16; my += sy; ma = 1; if (my < 0 || my > 15) break; }
            else { mt = uz; uz += ddz / 16; mz += sz; ma = 2; if (mz < 0 || mz > 15) break; }
          }
        } else if (k === 3) {
          if (mode === 2) through *= 0.82;
          else if (!wet) {
            // the surface of still water sits a little below the top of its block
            const open = z + 1 >= nz || kind[cells[cell + nxy]] !== 3, top = open ? 0.875 : 1, h = oz + dz * at - z;
            if (h <= top + 1e-9) { H[0] = at; HI[1] = 2; HI[2] = cell; H[1] = axis === 0 ? -sx : 0; H[2] = axis === 1 ? -sy : 0; H[3] = axis === 2 || axis === -1 ? -sz : 0; return 1; }
            if (dz < 0) { const ts = (z + top - oz) * iz; if (ts < tx && ts < ty && ts < tz && ts < far) { H[0] = ts; HI[1] = 2; HI[2] = cell; H[1] = 0; H[2] = 0; H[3] = 1; return 1; } }
          }
        }
      }
      if (tx < ty) { if (tx < tz) { at = tx; tx += ddx; x += sx; axis = 0; if (at >= far || x < 0 || x >= nx) break; cell += sx; } else { at = tz; tz += ddz; z += sz; axis = 2; if (at >= far || z < 0 || z >= nz) break; cell += sz * nxy; } }
      else if (ty < tz) { at = ty; ty += ddy; y += sy; axis = 1; if (at >= far || y < 0 || y >= ny) break; cell += sy * nx; }
      else { at = tz; tz += ddz; z += sz; axis = 2; if (at >= far || z < 0 || z >= nz) break; cell += sz * nxy; }
    }
    return mode === 2 ? through : 0;
  }

  /** Looks up what a face is painted with, and which way that small square leans. */
  function surface(id, own, axis, sx, sy, sz, mx, my, mz) {
    let nxx = 0, nyy = 0, nzz = 0, face, u, v;
    if (axis === 0) { nxx = -sx; face = sx > 0 ? 1 : 0; u = my; v = 15 - mz; }
    else if (axis === 1) { nyy = -sy; face = sy > 0 ? 3 : 2; u = mx; v = 15 - mz; }
    else { nzz = -sz; face = sz > 0 ? 5 : 4; u = mx; v = my; }
    H[1] = nxx; H[2] = nyy; H[3] = nzz;
    if (own !== 65535) { HI[0] = own; H[4] = nxx; H[5] = nyy; H[6] = nzz; return; }
    const at = faceAt[id * 6 + face] * 256 + v * 16 + u;
    HI[0] = texIds[at];
    const a = texTilt[at * 2] * 0.2, b = texTilt[at * 2 + 1] * 0.2;
    let bx = nxx, by = nyy, bz = nzz;
    if (axis === 0) { by += a; bz -= b; } else if (axis === 1) { bx += a; bz -= b; } else { bx += a; by += b; }
    const n = 1 / Math.sqrt(bx * bx + by * by + bz * bz);
    H[4] = bx * n; H[5] = by * n; H[6] = bz * n;
  }

  const S = new Float64Array(3);
  function skyColour(dx, dy, dz) {
    if (dz >= 0) { const t = Math.pow(dz, 0.55); for (let c = 0; c < 3; c++) S[c] = sky.horizon[c] + (sky.zenith[c] - sky.horizon[c]) * t; }
    else { const t = Math.min(1, -dz * 2.2); for (let c = 0; c < 3; c++) S[c] = sky.horizon[c] + (sky.below[c] - sky.horizon[c]) * t; }
    const m = dx * moonDir[0] + dy * moonDir[1] + dz * moonDir[2];
    if (m > 0) { const halo = Math.pow(m, 14) * 0.35 + Math.pow(m, 90) * 1.2; for (let c = 0; c < 3; c++) S[c] += moonRgb[c] * halo * 0.18; }
  }

  const { eye, right, up, forward, tan, aspect, lens = 0, focus = 10, window: [wx, wy, wk] = [0, 0, 1] } = camera;
  const D = new Float64Array(3);

  /** How much light survives the haze over a distance: `thin` everywhere, thicker below `level` (it fades upward over `rise` blocks). */
  function clearness(z, dz, dist) {
    const from = Math.max(0, dist - (air.start ?? 0)), { thin = 0, thick = 0, level = 0, rise = 6 } = air, low = level - (scene.origin?.[2] ?? 0);
    let sum = thin * from;
    if (thick > 0) { const steps = 12, step = dist / steps; for (let i = 0; i < steps; i++) { const h = z + dz * step * (i + 0.5) - low; sum += thick * step * (h <= 0 ? 1 : Math.exp(-h / rise)); } }
    return Math.exp(-sum);
  }

  /** A direction leaving a surface, more often straight out than along it. */
  function scatter(ax, ay, az, r1, r2) {
    const phi = 6.283185307179586 * r1, r = Math.sqrt(r2), h = Math.sqrt(1 - r2), sign = az >= 0 ? 1 : -1, p = -1 / (sign + az), q = ax * ay * p;
    const x = r * Math.cos(phi), y = r * Math.sin(phi);
    D[0] = x * (1 + sign * ax * ax * p) + y * q + ax * h; D[1] = x * sign * q + y * (sign + ay * ay * p) + ay * h; D[2] = -x * sign * ax - y * ay + az * h;
  }

  /** Adds up `spp` light paths for each dot of rows y0 to y1. `out` has channels(groups) numbers per dot, starting at row `first`. */
  return function rows(out, width, height, y0, y1, spp, first = 0, salt = 1, depthMax = 5) {
    const n = channels(groups), L = new Float64Array(groups * 3), G = new Float64Array(groups * 3), guide = groups * 6;
    for (let py = y0; py < y1; py++) for (let px = 0; px < width; px++) {
      seed[0] = (Math.imul(px + 1, 73856093) ^ Math.imul(py + 1, 19349663) ^ Math.imul(salt, 83492791)) >>> 0 || 1; random(); random(); random();
      const o1 = random(), o2 = random(), o3 = random(), o4 = random(), base = ((py - first) * width + px) * n;
      let ar = 0, ag = 0, ab = 0, nX = 0, nY = 0, nZ = 0, dep = 0, cover = 0;
      G.fill(0); const sumL = L; sumL.fill(0);
      for (let i = 0; i < spp; i++) {
        const jx = frac(o3 + i * 0.6180339887498949), jy = frac(o4 + i * 0.7548776662466927);
        const u = ((wx + (px + jx) / width * wk) * 2 - 1) * tan * aspect, v = (1 - (wy + (py + jy) / height * wk) * 2) * tan;
        let dx = forward[0] + right[0] * u + up[0] * v, dy = forward[1] + right[1] * u + up[1] * v, dz = forward[2] + right[2] * u + up[2] * v;
        let ox = eye[0], oy = eye[1], oz = eye[2], m;
        if (lens > 0) { // a little lens blur away from the point in focus
          const a = random() * 6.283185307, r = Math.sqrt(random()) * lens, e = r * Math.cos(a), f = r * Math.sin(a);
          const qx = right[0] * e + up[0] * f, qy = right[1] * e + up[1] * f, qz = right[2] * e + up[2] * f;
          dx = dx * focus - qx; dy = dy * focus - qy; dz = dz * focus - qz; ox += qx; oy += qy; oz += qz;
        }
        m = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= m; dy *= m; dz *= m;
        let tr = 1, tg = 1, tb = 1, seen = true, wet = 0, panes = 0, hazed = !air;
        for (let depth = 0, water = 0; depth < depthMax; depth++) {
          if (!cast(ox, oy, oz, dx, dy, dz, 1e9, wet, -1)) {
            if (depth === 0 && water === 0) { if (backdrop) { cover++; const c = backdrop(dx, dy, dz); G[0] += c[0]; G[1] += c[1]; G[2] += c[2]; } break; }
            skyColour(dx, dy, dz); sumL[0] += tr * S[0]; sumL[1] += tg * S[1]; sumL[2] += tb * S[2];
            break;
          }
          const dist = H[0], hx = ox + dx * dist, hy = oy + dy * dist, hz = oz + dz * dist;
          if (!hazed) { hazed = true; const thru = clearness(oz, dz, dist), fill = 1 - thru; G[0] += air.colour[0] * fill; G[1] += air.colour[1] * fill; G[2] += air.colour[2] * fill; tr = tg = tb = thru; }
          if (wet === 1) { const murk = 1 - Math.exp(-0.45 * dist); sumL[0] += tr * 0.012 * murk; sumL[1] += tg * 0.05 * murk; sumL[2] += tb * 0.085 * murk; tr *= Math.exp(-0.85 * dist); tg *= Math.exp(-0.26 * dist); tb *= Math.exp(-0.17 * dist); }
          if (HI[1] === 2) { // water: part mirrors, part lets the light through
            let ax = H[1], ay = H[2], az = H[3];
            if (az > 0.5) { const w1 = Math.sin(hx * 3.1 + hy * 1.7) + Math.sin(hy * 4.3 - hx * 2.2 + 1.3), w2 = Math.sin(hy * 3.7 + hx * 1.1 + 2) + Math.sin(hx * 4.9 - hy * 1.9); ax += w1 * 0.022; ay += w2 * 0.022; const q = 1 / Math.sqrt(ax * ax + ay * ay + az * az); ax *= q; ay *= q; az *= q; }
            const cos = Math.min(1, Math.abs(dx * ax + dy * ay + dz * az)), mirror = 0.03 + 0.97 * Math.pow(1 - cos, 5);
            if (depth === 0 && water === 0) { ar += 1; ag += 1; ab += 1; nX += ax; nY += ay; nZ += az; dep += dist; cover++; }
            if (random() < mirror * 0.9 + 0.05) { const k = 2 * (dx * ax + dy * ay + dz * az); dx -= k * ax; dy -= k * ay; dz -= k * az; const w = mirror / (mirror * 0.9 + 0.05); tr *= w; tg *= w; tb *= w; ox = hx + H[1] * 1e-4; oy = hy + H[2] * 1e-4; oz = hz + H[3] * 1e-4; wet = 0; }
            else { const w = (1 - mirror) / (0.95 - mirror * 0.9); tr *= w * 0.72; tg *= w * 0.93; tb *= w; ox = hx - H[1] * 1e-4; oy = hy - H[2] * 1e-4; oz = hz - H[3] * 1e-4; dz = dz * 1.35 - 0.05; m = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= m; dy *= m; dz *= m; wet = 1; }
            seen = true; water++;
            if (water < 4) depth--;
            continue;
          }
          if (HI[1] === 3) {
            const gx = H[1], gy = H[2], gz = H[3], cos = Math.min(1, Math.abs(dx * gx + dy * gy + dz * gz)), mirror = 0.05 + 0.95 * Math.pow(1 - cos, 5), odds = Math.min(0.9, mirror * 1.5 + 0.03), p = HI[0] * 3;
            if (random() < odds) { if (depth === 0 && water === 0) { ar += 1; ag += 1; ab += 1; nX += gx; nY += gy; nZ += gz; dep += dist; cover++; } water++; const k = 2 * (dx * gx + dy * gy + dz * gz), w = mirror / odds; dx -= k * gx; dy -= k * gy; dz -= k * gz; tr *= w; tg *= w; tb *= w; ox = hx + gx * 2e-4; oy = hy + gy * 2e-4; oz = hz + gz * 2e-4; wet = 0; }
            else { const w = (1 - mirror) / (1 - odds) * clear[HI[0]]; tr *= w * (0.7 + 0.3 * colour[p]); tg *= w * (0.7 + 0.3 * colour[p + 1]); tb *= w * (0.7 + 0.3 * colour[p + 2]); ox = hx - gx * 2e-4; oy = hy - gy * 2e-4; oz = hz - gz * 2e-4; wet = 3; }
            seen = true; panes++;
            if (panes < 12) depth--;
            continue;
          }
          wet = 0;
          const p = HI[0], p3 = p * 3, r = colour[p3], g = colour[p3 + 1], b = colour[p3 + 2], gloss = look[p3], bare = look[p3 + 1], rough = look[p3 + 2];
          const gx = H[1], gy = H[2], gz = H[3]; let ax = H[4], ay = H[5], az = H[6];
          if (ax * dx + ay * dy + az * dz > -0.02) { ax = gx; ay = gy; az = gz; }
          if (depth === 0 && water === 0) { ar += r; ag += g; ab += b; nX += ax; nY += ay; nZ += az; dep += dist; cover++; }
          if (glow[p3] + glow[p3 + 1] + glow[p3 + 2] > 0 && (seen || !lamp[p])) {
            const k = Math.min(groups - 1, group[p]) * 3, into = depth === 0 && water === 0 ? G : sumL, cap = depth === 0 ? 1e9 : 6;
            into[k] += Math.min(cap, tr * glow[p3]); into[k + 1] += Math.min(cap, tg * glow[p3 + 1]); into[k + 2] += Math.min(cap, tb * glow[p3 + 2]);
          }
          if (lamp[p]) break;
          ox = hx + gx * 2e-4; oy = hy + gy * 2e-4; oz = hz + gz * 2e-4;

          // Shine: bare metal always mirrors; a glossy skin does so mostly at a low angle.
          const facing = Math.max(0, -(dx * ax + dy * ay + dz * az)), skin = gloss > 0 ? gloss * 0.12 + (1 - gloss * 0.12) * Math.pow(1 - facing, 5) * gloss : 0;
          if (bare > 0 || (skin > 0 && random() < skin)) {
            const k = 2 * (dx * ax + dy * ay + dz * az); let rx = dx - k * ax, ry = dy - k * ay, rz = dz - k * az;
            if (rough > 0) { scatter(ax, ay, az, random(), random()); const f = rough * rough * 1.4; rx += D[0] * f; ry += D[1] * f; rz += D[2] * f; }
            if (rx * gx + ry * gy + rz * gz < 0.01) { const s = rx * gx + ry * gy + rz * gz - 0.02; rx -= s * gx; ry -= s * gy; rz -= s * gz; }
            m = 1 / Math.sqrt(rx * rx + ry * ry + rz * rz); dx = rx * m; dy = ry * m; dz = rz * m;
            if (bare > 0) { tr *= r; tg *= g; tb *= b; }
            seen = true;
            if (bare > 0 && rough > 0.25) direct(ox, oy, oz, ax, ay, az, gx, gy, gz, tr * 0.5, tg * 0.5, tb * 0.5, sumL); // rough metal also catches lamps directly
            continue;
          }

          tr *= r; tg *= g; tb *= b;
          direct(ox, oy, oz, ax, ay, az, gx, gy, gz, tr, tg, tb, sumL);
          if (depth > 1) { const keep = Math.max(tr, tg, tb) * 1.6; if (keep < 1) { if (random() > keep) break; const k = 1 / keep; tr *= k; tg *= k; tb *= k; } }
          if (depth === 0) scatter(ax, ay, az, frac(o1 + i * 0.7548776662466927), frac(o2 + i * 0.5698402909980532)); else scatter(ax, ay, az, random(), random());
          dx = D[0]; dy = D[1]; dz = D[2];
          if (dx * gx + dy * gy + dz * gz < 0.005) { const s = dx * gx + dy * gy + dz * gz - 0.01; dx -= s * gx; dy -= s * gy; dz -= s * gz; m = 1 / Math.sqrt(dx * dx + dy * dy + dz * dz); dx *= m; dy *= m; dz *= m; }
          seen = false;
        }
      }
      const k = 1 / spp;
      for (let g = 0; g < groups; g++) for (let c = 0; c < 3; c++) { out[base + g * 6 + c] = sumL[g * 3 + c] * k; out[base + g * 6 + 3 + c] = G[g * 3 + c] * k; }
      const o = base + guide, q = cover ? 1 / cover : 0;
      out[o] = ar * k; out[o + 1] = ag * k; out[o + 2] = ab * k; out[o + 3] = nX * q; out[o + 4] = nY * q; out[o + 5] = nZ * q; out[o + 6] = dep * q; out[o + 7] = cover * k;
    }
  };

  /** Light straight from the moon and from one lantern, chosen by how much it matters here. */
  function direct(ox, oy, oz, ax, ay, az, gx, gy, gz, tr, tg, tb, into) {
    const j1 = random() * 6.283185307, j2 = Math.sqrt(random()) * moonSpread;
    const mx = moonDir[0] + moonU[0] * j2 * Math.cos(j1) + moonV[0] * j2 * Math.sin(j1), my = moonDir[1] + moonU[1] * j2 * Math.cos(j1) + moonV[1] * j2 * Math.sin(j1), mz = moonDir[2] + moonU[2] * j2 * Math.cos(j1) + moonV[2] * j2 * Math.sin(j1);
    const cos = mx * ax + my * ay + mz * az;
    if (cos > 0 && mx * gx + my * gy + mz * gz > 0) { const pass = cast(ox, oy, oz, mx, my, mz, 1e9, 2, -1) * cos; if (pass > 0) { into[0] += tr * moonRgb[0] * pass; into[1] += tg * moonRgb[1] * pass; into[2] += tb * moonRgb[2] * pass; } }
    if (!lightCount) return;
    let total = 0;
    for (let i = 0; i < lightCount; i++) {
      const x = lx[i] - ox, y = ly[i] - oy, z = lz[i] - oz, d2 = x * x + y * y + z * z;
      let w = 0;
      if (d2 < 900 && x * gx + y * gy + z * gz > -lr[i]) w = (lpow[i] / (d2 + 0.2)) * (0.15 + Math.max(0, x * ax + y * ay + z * az) / Math.sqrt(d2 + 1e-6));
      weight[i] = w; total += w;
    }
    if (total < 1e-7) return;
    let want = random() * total, i = 0;
    while (i < lightCount - 1 && (want -= weight[i]) > 0) i++;
    const s1 = random() * 2 - 1, s2 = random() * 6.283185307, s3 = Math.sqrt(1 - s1 * s1) * lr[i];
    const x = lx[i] + s3 * Math.cos(s2) - ox, y = ly[i] + s3 * Math.sin(s2) - oy, z = lz[i] + s1 * lr[i] - oz, d2 = x * x + y * y + z * z, d = Math.sqrt(d2), n = 1 / d, c = (x * ax + y * ay + z * az) * n;
    if (c <= 0 || x * gx + y * gy + z * gz <= 0) return;
    const pass = cast(ox, oy, oz, x * n, y * n, z * n, d, 2, lcell[i]);
    if (pass <= 0) return;
    const e = Math.min(14, (c * pass * total) / (weight[i] * (d2 + 0.12))), k = lgroup[i] * 3;
    into[k] += tr * lrgb[i * 3] * e; into[k + 1] += tg * lrgb[i * 3 + 1] * e; into[k + 2] += tb * lrgb[i * 3 + 2] * e;
  }
}

/** For every cell, how many steps (diagonals count as one) to the nearest block: 0 in a block, at most 60. */
function emptiness(cells, nx, ny, nz) {
  const d = new Uint8Array(cells.length), nxy = nx * ny, at = (x, y, z) => (x < 0 || y < 0 || z < 0 || x >= nx || y >= ny || z >= nz ? 60 : d[x + nx * y + nxy * z]);
  for (let i = 0; i < d.length; i++) d[i] = cells[i] ? 0 : 60;
  const before = []; for (let c = -1; c <= 0; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) if (c < 0 || b < 0 || (b === 0 && a < 0)) before.push([a, b, c]);
  for (let z = 0, i = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++, i++) if (d[i]) { let m = d[i]; for (const [a, b, c] of before) { const v = at(x + a, y + b, z + c) + 1; if (v < m) m = v; } d[i] = m; }
  for (let z = nz - 1, i = d.length - 1; z >= 0; z--) for (let y = ny - 1; y >= 0; y--) for (let x = nx - 1; x >= 0; x--, i--) if (d[i]) { let m = d[i]; for (const [a, b, c] of before) { const v = at(x - a, y - b, z - c) + 1; if (v < m) m = v; } d[i] = m; }
  return d;
}

const unit = (v) => { const n = Math.hypot(...v); return v.map((c) => c / n); };
const frac = (v) => v - Math.floor(v);
const clamp15 = (v) => (v < 0 ? 0 : v > 15 ? 15 : v | 0);
