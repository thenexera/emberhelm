// Renders the panel's pictures into src/web/assets.
//
//   node make.mjs                      everything (about an hour)
//   node make.mjs islands              one folder of them: islands, arrival, textures, spots, software, things or files
//   node make.mjs tea-house,windmill   only these
//   … --draft                          quick and grainy, to see the whole set
//
// Islands become two files: <name>.webp by moonlight, and <name>.light.webp with only the light of its lanterns.
// The two views behind the sign-in and sign-up pages become five, because their lanterns come on in four groups.
// The view behind every other page is one picture with its lights on (textures/vista), as is the cloud under an island (textures/sea).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const island = (file, names) => names.split(" ").map((name) => ({ folder: "islands", file, name }));
const small = (folder, file, names) => names.split(" ").map((name) => ({ folder, file, name }));
const view = (file) => ["wide", "phone"].map((build) => ({ folder: "arrival", file, name: `${file}-${build}`, build }));
export const PICTURES = [
  ...island("example", "tea-house"), ...island("hearth", "windmill castle oasis frost-cabin harbour autumn-manor"), ...island("wilds", "treehouse mushroom-village jungle-temple swamp-hut stone-circle ember-forge"),
  ...island("towns", "market arena longhouse lighthouse balloon monastery"), ...island("frontier", "mine-camp watermill terraces ice-palace shipwreck rose-chapel"), ...island("gates", "portal-arch drawbridge crossroads cable-car viaduct beacons"),
  ...island("workshops", "gearworks crystal-mine airship glasshouse colossus drill-rig"), ...island("instruments", "observatory library clock-tower radio-mast vault orrery"),
  ...view("village"), ...view("castle"), ...small("textures", "castle", "vista sea"),
  ...small("spots", "spots", "plot strongbox clock campfire crate signpost workbench key bell ledger gate broken-bridge"),
  ...small("spots", "crafts", "easel prism contraption"), ...small("spots", "homes", "home rack"),
  ...small("software", "software", "vanilla paper purpur folia spigot fabric quilt forge neoforge bungeecord velocity nodejs python"),
  ...small("things", "things", "overworld nether end machine"),
  ...small("files", "files", "chest jar box book cog painting stone"),
];
const SIZE = {
  islands: ["--w", "720", "--h", "540", "--spp", "160", "--quality", "82", "--layers"],
  wide: ["--w", "1920", "--h", "1200", "--spp", "128", "--quality", "76", "--layers", "--as", "avif"], phone: ["--w", "960", "--h", "720", "--spp", "192", "--quality", "76", "--layers", "--as", "avif"],
  vista: ["--w", "2400", "--h", "1500", "--spp", "48", "--quality", "76", "--one", "--as", "avif"], sea: ["--w", "1600", "--h", "540", "--spp", "64", "--quality", "72", "--one", "--as", "avif"],
  spots: ["--w", "480", "--h", "360", "--spp", "192", "--quality", "84", "--one"],
  software: ["--w", "320", "--h", "320", "--spp", "256", "--quality", "86", "--one"], things: ["--w", "448", "--h", "448", "--spp", "256", "--quality", "86", "--one"],
  files: ["--w", "160", "--h", "160", "--spp", "320", "--quality", "86", "--one"],
};

// Small objects are cut to size afterwards, so a dart and a cube fill the same space in a list.
const FRAME = { software: 192, things: 256, files: 96 }; // twice as large as they are ever shown, for dense screens
const FIT = `
import sys
from PIL import Image
path, frame = sys.argv[1], int(sys.argv[2])
im = Image.open(path).convert("RGBA")
im = im.crop(im.getchannel("A").point(lambda v: 255 if v > 24 else 0).getbbox())
k = frame * 0.94 / max(im.size)
im = im.resize((max(1, round(im.size[0] * k)), max(1, round(im.size[1] * k))), Image.LANCZOS)
out = Image.new("RGBA", (frame, frame), (0, 0, 0, 0))
out.paste(im, ((frame - im.size[0]) // 2, (frame - im.size[1]) // 2))
out.save(path, quality=88, method=6)
`;

const args = process.argv.slice(2), flag = (name, other) => { const i = args.indexOf(`--${name}`); return i < 0 ? other : args[i + 1]; }, draft = args.includes("--draft");
const wanted = args[0] && !args[0].startsWith("--") ? args[0].split(",") : null, out = path.resolve(flag("out", path.join(here, "../../src/web/assets"))), atOnce = Number(flag("at-once", 2)), threads = String(flag("threads", Math.max(2, Math.floor((os.availableParallelism() - 2) / atOnce))));
const waiting = PICTURES.filter((p) => !wanted || wanted.includes(p.folder) || wanted.includes(p.name)), started = Date.now(); let failed = 0;

async function make({ folder, file, name, build = name.replaceAll("-", "") }) {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "picture-")), size = (SIZE[folder] ?? SIZE[build]).map((v, i, all) => (draft && all[i - 1] === "--spp" ? "16" : v));
  const code = await new Promise((resolve) => spawn(process.execPath, [path.join(here, "render.mjs"), path.join(here, "builds", `${file}.mjs`), build, "--out", work, "--threads", threads, "--nopng", ...size], { stdio: ["ignore", "ignore", "inherit"] }).on("close", resolve));
  const files = fs.readdirSync(work); if (code !== 0 || files.length === 0) { failed++; console.error(`${name} failed`); return; }
  if (FRAME[folder]) for (const f of files) execFileSync("python", ["-c", FIT, path.join(work, f), String(FRAME[folder])]);
  fs.mkdirSync(path.join(out, folder), { recursive: true }); let kb = 0;
  for (const f of files) { kb += fs.statSync(path.join(work, f)).size / 1024; fs.copyFileSync(path.join(work, f), path.join(out, folder, f.replace(build, name))); }
  fs.rmSync(work, { recursive: true, force: true }); console.log(`${folder}/${name}  ${Math.round(kb)} KB  ${Math.round((Date.now() - started) / 1000)}s`);
}
await Promise.all(Array.from({ length: atOnce }, async () => { while (waiting.length) await make(waiting.shift()); }));
if (failed) process.exitCode = 1;
