// Photographs a build.
//
//   node render.mjs builds/sample.mjs cottage --out C:/…/shots --spp 48          a quick look (one PNG)
//   … --zoom 0.3,0.2,0.4    only the part from 30% across and 20% down, 40% of the frame wide: a close look
//   node render.mjs builds/sample.mjs cottage --out … --w 720 --h 540 --spp 320 --layers   the finished files
//
// A build file exports named builds: export const cottage = { seed: 3, build(w) { … }, view: { az, el, fov } }.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Worker, isMainThread, workerData, parentPort } from "node:worker_threads";
import { World } from "./world.mjs";
import { catalogue } from "./blocks.mjs";
import { channels, createTracer } from "./trace.mjs";

/* ── The night every picture is taken in ───────────────────────────────── */

export const NIGHT = {
  zenith: [0.075, 0.1, 0.165], horizon: [0.13, 0.16, 0.235], below: [0.17, 0.2, 0.275],
  // The moon stands above the viewer's left shoulder, so tops and left sides catch it.
  moon: { dir: [-0.3, 0.72, 0.82], colour: [0.7, 0.82, 1], power: 0.78, spread: 0.07 },
};

/* ── Camera ────────────────────────────────────────────────────────────── */

function aim({ az = 45, el = 27, fov = 20 }, aspect) {
  const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
  return { toEye: [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)], right: [Math.sin(a), -Math.cos(a), 0], up: [-Math.sin(e) * Math.cos(a), -Math.sin(e) * Math.sin(a), Math.cos(e)], tan: Math.tan((fov * Math.PI) / 360), aspect };
}
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** Stands back just far enough for the whole build to fill the frame, less `pad` (a share of the frame) on each side. */
function fit(baked, view, aspect) {
  const cam = aim(view, aspect), { nx, ny, nz, cells } = baked, pad = view.pad ?? 0.04, points = [];
  for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
    if (!cells[x + nx * (y + ny * z)]) continue;
    const open = x === 0 || y === 0 || z === 0 || x === nx - 1 || y === ny - 1 || z === nz - 1 || !cells[x + 1 + nx * (y + ny * z)] || !cells[x - 1 + nx * (y + ny * z)] || !cells[x + nx * (y + 1 + ny * z)] || !cells[x + nx * (y - 1 + ny * z)] || !cells[x + nx * (y + ny * (z + 1))];
    if (open) for (let c = 0; c < 8; c++) points.push([x + (c & 1), y + ((c >> 1) & 1), z + (c >> 2)]);
  }
  const target = view.target ? view.target.map((v, i) => v - baked.origin[i]) : [nx / 2, ny / 2, nz / 2];
  let far = view.distance ?? 60;
  if (!view.distance) for (let i = 0; i < 40; i++) {
    const eye = target.map((v, k) => v + cam.toEye[k] * far);
    let l = 9, r = -9, t = -9, b = 9;
    for (const p of points) { const d = [p[0] - eye[0], p[1] - eye[1], p[2] - eye[2]], z = -dot(d, cam.toEye), sx = dot(d, cam.right) / (z * cam.tan * aspect), sy = dot(d, cam.up) / (z * cam.tan); if (sx < l) l = sx; if (sx > r) r = sx; if (sy < b) b = sy; if (sy > t) t = sy; }
    const mx = ((l + r) / 2) * cam.tan * aspect * far, my = ((t + b) / 2) * cam.tan * far, size = Math.max((r - l) / 2, (t - b) / 2) / (1 - 2 * pad);
    for (let k = 0; k < 3; k++) target[k] += cam.right[k] * mx + cam.up[k] * my;
    far *= size;
    if (Math.abs(size - 1) < 1e-4 && Math.abs(mx) + Math.abs(my) < 1e-3) break;
  }
  const eye = target.map((v, k) => v + cam.toEye[k] * far);
  const focus = view.focus ? -dot(view.focus.map((v, i) => v - baked.origin[i] - eye[i]), cam.toEye) : far;
  return { eye, right: cam.right, up: cam.up, forward: cam.toEye.map((v) => -v), tan: cam.tan, aspect, lens: view.lens ?? 0, focus };
}

export function makeScene(def, aspect, window) {
  const world = new World(def.seed ?? 1);
  const extra = def.build(world) ?? {};
  const view = { ...def.view, ...extra.view }, baked = world.bake(), sky = { ...NIGHT, ...def.sky, moon: { ...NIGHT.moon, ...def.sky?.moon } };
  const camera = { ...fit(baked, view, aspect), window }, groups = Math.max(2, ...baked.lights.map((l) => l.group + 1));
  return { ...baked, ...catalogue(), world, sky, camera, groups, backdrop: def.backdrop ? def.backdrop({ sky, camera, origin: baked.origin, seed: def.seed ?? 1 }) : null, air: def.air ?? null };
}

/* ── Workers: each builds the same scene and takes rows until none are left ─ */

if (!isMainThread && workerData?.photo) {
  const { file, name, width, height, spp, shared, counter, row0, row1, salt } = workerData;
  const def = (await import(pathToFileURL(file).href))[name], scene = makeScene(def, workerData.aspect, workerData.window), rows = createTracer({ ...scene, groups: workerData.groups });
  const out = new Float32Array(shared), next = new Int32Array(counter);
  for (;;) { const y = Atomics.add(next, 0, 4); if (y >= row1) break; rows(out, width, height, y, Math.min(row1, y + 4), spp, row0, salt); }
  parentPort.postMessage("done");
}

async function photograph({ file, name, width, height, spp, threads, window, salt = 1 }) {
  const def = (await import(pathToFileURL(file).href))[name];
  if (!def) throw new Error(`${file} has no build called "${name}"`);
  const aspect = width / height, scene = makeScene(def, aspect, window), groups = scene.groups, shared = new SharedArrayBuffer(width * height * channels(groups) * 4), counter = new SharedArrayBuffer(4);
  await Promise.all(Array.from({ length: threads }, () => new Promise((resolve, reject) => {
    const w = new Worker(fileURLToPath(import.meta.url), { workerData: { photo: true, file, name, width, height, aspect, window, spp, shared, counter, row0: 0, row1: height, salt, groups } });
    w.on("message", resolve); w.on("error", reject);
  })));
  return { data: new Float32Array(shared), groups, scene, def };
}

/* ── Cleaning up and developing ────────────────────────────────────────── */

/** Smooths leftover speckle in the light only (never the textures), without crossing edges. */
function clean(data, groups, width, height, spp) {
  const n = channels(groups), count = width * height, guide = groups * 6, passes = spp >= 1500 ? 2 : spp >= 200 ? 3 : 4, tight = Math.min(1.4, 9 / Math.sqrt(spp));
  const lights = [];
  for (let g = 0; g < groups; g++) {
    let from = new Float32Array(count * 3), to = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) from[i * 3 + c] = data[i * n + g * 6 + c] / Math.max(0.03, data[i * n + guide + c]);
    for (let pass = 0; pass < passes; pass++) {
      const step = 1 << pass, K = [0.0625, 0.25, 0.375, 0.25, 0.0625], slack = tight / (1 + pass * 0.7);
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
        const i = y * width + x, at = i * n + guide;
        if (data[at + 7] < 0.02) continue;
        const nx = data[at + 3], ny = data[at + 4], nz = data[at + 5], d = data[at + 6], lum = 0.3 * from[i * 3] + 0.59 * from[i * 3 + 1] + 0.11 * from[i * 3 + 2];
        let r = 0, gg = 0, b = 0, w = 0;
        for (let j = -2; j <= 2; j++) { const yy = y + j * step; if (yy < 0 || yy >= height) continue; for (let k = -2; k <= 2; k++) {
          const xx = x + k * step; if (xx < 0 || xx >= width) continue;
          const q = yy * width + xx, qa = q * n + guide; if (data[qa + 7] < 0.02) continue;
          const same = nx * data[qa + 3] + ny * data[qa + 4] + nz * data[qa + 5]; if (same < 0.6 && q !== i) continue;
          const l2 = 0.3 * from[q * 3] + 0.59 * from[q * 3 + 1] + 0.11 * from[q * 3 + 2], dl = (l2 - lum) / (slack * (lum + 0.05)), dz = (data[qa + 6] - d) / (0.22 * step + 0.05);
          const ww = K[j + 2] * K[k + 2] * (q === i ? 1 : same ** 24 * Math.exp(-dl * dl - dz * dz)); // a dot on an edge faces two ways at once, so it may not match even itself
          r += from[q * 3] * ww; gg += from[q * 3 + 1] * ww; b += from[q * 3 + 2] * ww; w += ww;
        } }
        if (w > 0) { to[i * 3] = r / w; to[i * 3 + 1] = gg / w; to[i * 3 + 2] = b / w; } else { to[i * 3] = from[i * 3]; to[i * 3 + 1] = from[i * 3 + 1]; to[i * 3 + 2] = from[i * 3 + 2]; }
      }
      [from, to] = [to, from];
    }
    for (let i = 0; i < count; i++) for (let c = 0; c < 3; c++) from[i * 3 + c] = from[i * 3 + c] * Math.max(0.03, data[i * n + guide + c]) * (data[i * n + guide + 7] < 0.02 ? 0 : 1) + data[i * n + g * 6 + 3 + c];
    lights.push(from);
  }
  return lights;
}

function blurred(src, width, height, radius) {
  let a = src;
  for (let pass = 0; pass < 3; pass++) for (const across of [true, false]) {
    const out = new Float32Array(a.length), lines = across ? height : width, len = across ? width : height, step = across ? 3 : width * 3, jump = across ? width * 3 : 3, size = 2 * radius + 1;
    for (let l = 0; l < lines; l++) for (let c = 0; c < 3; c++) {
      const start = l * jump + c; let sum = 0;
      for (let i = 0; i <= radius && i < len; i++) sum += a[start + i * step];
      for (let i = 0; i < len; i++) { out[start + i * step] = sum / size; if (i + radius + 1 < len) sum += a[start + (i + radius + 1) * step]; if (i - radius >= 0) sum -= a[start + (i - radius) * step]; }
    }
    a = out;
  }
  return a;
}

/** Film response: deep but open shadows, highlights that roll off to warm white instead of clipping. */
const film = (v) => { const x = Math.max(0, v); return (x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14); };
const srgb = (v) => { const x = v <= 0 ? 0 : v >= 1 ? 1 : v; return 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055); };
function develop(r, g, b, { exposure = 1.45, richness = 0.9 } = {}) {
  const grey = 0.27 * r + 0.62 * g + 0.11 * b, k = exposure * 0.6;
  return [r, g, b].map((v) => srgb(film(Math.max(0, grey + (v - grey) * richness) * k)));
}

function encodePng(w, h, rgba) {
  const table = encodePng.table ??= Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (buf) => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type, "latin1"), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", zlib.deflateSync(raw, { level: 6 })), chunk("IEND", Buffer.alloc(0))]);
}
const PILLOW = `
import sys, io
from PIL import Image
file, quality, opaque, lossless = sys.argv[1], int(sys.argv[2]), sys.argv[3] == "1", sys.argv[4] == "1"
im = Image.open(io.BytesIO(sys.stdin.buffer.read()))
if opaque: im = im.convert("RGB")
if file.endswith(".avif"): im.save(file, quality=quality, speed=4, subsampling="4:4:4")
elif lossless: im.save(file, quality=quality, lossless=True, method=6)
else: im.save(file, quality=quality, method=6, alpha_quality=95)
`;
/** Saves .png, .webp or .avif by the file's ending, and returns the size in KB. */
export function save(file, w, h, rgba, { quality = 86, opaque = false, lossless = false } = {}) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const png = encodePng(w, h, rgba);
  if (file.endsWith(".png")) fs.writeFileSync(file, png);
  else execFileSync("python", ["-c", PILLOW, file, String(quality), opaque ? "1" : "0", lossless ? "1" : "0"], { input: png });
  return Math.round(fs.statSync(file).size / 102.4) / 10;
}

/** Turns collected light into pictures: `base` (moonlight only, see-through round the edges) and one layer to add per lantern group. */
export function finish({ data, groups, def }, width, height, spp) {
  const n = channels(groups), count = width * height, lights = clean(data, groups, width, height, spp), look = def.look ?? {}, glowStrength = look.bloom ?? 1;
  const cover = new Float32Array(count); for (let i = 0; i < count; i++) cover[i] = data[i * n + groups * 6 + 7];
  const scale = width / 720, halo = lights.map((l) => {
    const hot = new Float32Array(count * 3); for (let i = 0; i < count * 3; i++) hot[i] = Math.min(12, Math.max(0, l[i] - 0.9));
    const near = blurred(hot, width, height, Math.max(1, Math.round(3 * scale))), mid = blurred(hot, width, height, Math.max(1, Math.round(9 * scale))), wide = blurred(hot, width, height, Math.max(2, Math.round(26 * scale)));
    for (let i = 0; i < count * 3; i++) hot[i] = (near[i] * 0.1 + mid[i] * 0.16 + wide[i] * 0.22) * glowStrength;
    return hot;
  });
  const base = Buffer.alloc(count * 4), layers = Array.from({ length: groups - 1 }, () => Buffer.alloc(count * 4)), running = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = cover[i], inv = a > 0.003 ? 1 / a : 0; let r = (lights[0][i * 3] + halo[0][i * 3] * a) * inv, g = (lights[0][i * 3 + 1] + halo[0][i * 3 + 1] * a) * inv, b = (lights[0][i * 3 + 2] + halo[0][i * 3 + 2] * a) * inv;
    const was = develop(r, g, b, look); let before = was;
    base[i * 4] = Math.round(was[0]); base[i * 4 + 1] = Math.round(was[1]); base[i * 4 + 2] = Math.round(was[2]); base[i * 4 + 3] = Math.round(a * 255);
    let hr = 0, hg = 0, hb = 0, out = [0, 0, 0];
    for (let k = 1; k < groups; k++) {
      r += lights[k][i * 3] * inv + halo[k][i * 3]; g += lights[k][i * 3 + 1] * inv + halo[k][i * 3 + 1]; b += lights[k][i * 3 + 2] * inv + halo[k][i * 3 + 2];
      hr += halo[k][i * 3]; hg += halo[k][i * 3 + 1]; hb += halo[k][i * 3 + 2];
      const now = develop(r, g, b, look), air = develop(hr * 0.8, hg * 0.8, hb * 0.8, look), buf = layers[k - 1];
      for (let c = 0; c < 3; c++) buf[i * 4 + c] = Math.max(0, Math.min(255, Math.round((now[c] - before[c]) * a + (air[c] - out[c]) * (1 - a) - 0.6)));
      buf[i * 4 + 3] = 255; before = now; out = air;
    }
  }
  return { base, layers };
}

/** One see-through picture with every light on. Its glow reaches past its edges, so those pixels become partly see-through. */
export function together({ base, layers }) {
  const out = Buffer.alloc(base.length);
  for (let i = 0; i < base.length; i += 4) {
    const a = base[i + 3] / 255, full = [0, 1, 2].map((c) => Math.min(255, base[i + c] * a + layers.reduce((sum, l) => sum + l[i + c], 0))), cover = Math.max(a, Math.max(...full) / 255);
    if (cover > 0) for (let c = 0; c < 3; c++) out[i + c] = Math.min(255, Math.round(full[c] / cover)); out[i + 3] = Math.round(cover * 255);
  }
  return out;
}

/** Base and layers over a plain night sky, for looking at. */
export function preview({ base, layers }, width, height, lit = true) {
  const out = Buffer.alloc(base.length);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = (y * width + x) * 4, t = y / height, sky = [22 - 10 * t, 32 - 15 * t, 58 - 28 * t], a = base[i + 3] / 255;
    for (let c = 0; c < 3; c++) { let v = base[i + c] * a + sky[c] * (1 - a); if (lit) for (const l of layers) v += l[i + c]; out[i + c] = Math.min(255, v); }
    out[i + 3] = 255;
  }
  return out;
}

if (isMainThread && process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [file, names, ...rest] = process.argv.slice(2), opt = {};
  for (let i = 0; i < rest.length; i++) if (rest[i].startsWith("--")) opt[rest[i].slice(2)] = rest[i + 1] && !rest[i + 1].startsWith("--") ? rest[++i] : true;
  try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch {}
  const width = Number(opt.w ?? 480), height = Number(opt.h ?? 360), spp = Number(opt.spp ?? 48), threads = Number(opt.threads ?? 3), out = String(opt.out ?? ".");
  const full = path.resolve(file), all = names === "all" ? Object.entries(await import(pathToFileURL(full).href)).filter(([, d]) => typeof d?.build === "function").map(([n]) => n) : names.split(",");
  for (const name of all) {
    const started = Date.now(), shot = await photograph({ file: full, name, width, height, spp, threads, window: opt.zoom ? opt.zoom.split(",").map(Number) : undefined }), done = finish(shot, width, height, spp), sizes = [];
    const kind = opt.as ?? "webp", quality = Number(opt.quality ?? 86);
    if (opt.layers) { sizes.push(`base ${save(path.join(out, `${name}.${kind}`), width, height, done.base, { quality, opaque: !!shot.def.backdrop })} KB`); done.layers.forEach((l, i) => sizes.push(`light ${save(path.join(out, `${name}.light${done.layers.length > 1 ? i + 1 : ""}.${kind}`), width, height, l, { quality: quality - 4, opaque: true })} KB`)); }
    if (opt.one) sizes.push(`one ${save(path.join(out, `${name}.${kind}`), width, height, together(done), { quality, opaque: !!shot.def.backdrop })} KB`);
    if (!opt.nopng) { save(path.join(out, `${name}.png`), width, height, preview(done, width, height)); if (opt.off) save(path.join(out, `${name}-off.png`), width, height, preview(done, width, height, false)); }
    let [l, r, t, b] = [width, 0, height, 0]; const n = channels(shot.groups); for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (shot.data[(y * width + x) * n + shot.groups * 6 + 7] > 0.5) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; }
    const notes = shot.scene.world.faults(); if (!opt.zoom) notes.unshift(`fills ${Math.round(((r - l + 1) / width) * 100)}% of the width and ${Math.round(((b - t + 1) / height) * 100)}% of the height`);
    console.log(`${name}: ${((Date.now() - started) / 1000).toFixed(1)}s, ${shot.scene.nx}x${shot.scene.ny}x${shot.scene.nz}, ${shot.scene.lights.length} lights${sizes.length ? ", " + sizes.join(", ") : ""}\n  ${notes.join("\n  ")}`);
  }
}
