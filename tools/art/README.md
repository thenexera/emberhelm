# The panel's pictures

Every picture in the panel is made here, from code. Nothing is drawn by hand or taken from elsewhere, so any of
them can be changed and made again.

You need Node 22 or newer, and Python 3 with Pillow (`pip install pillow`), which writes the finished files.

| Command (run in this folder) | What it makes, in `src/web/assets` |
| --- | --- |
| `node make.mjs` | All rendered pictures. Takes about an hour. |
| `node make.mjs islands` | One folder of them: `islands`, `arrival` (signing in), `textures` (the view behind every page and the cloud under the islands), `spots` (empty pages), `software`, `things` (worlds and computers) or `files`. |
| `node make.mjs lighthouse,castle` | Only the pictures you name. |
| `node make.mjs islands --draft` | The same, quick and grainy. |
| `node render.mjs builds/emblem.mjs emblem --out some/folder --one --w 1440 --h 1200 --spp 40` | The logo as a building, for the title picture of the project's README. It is no part of the panel. |
| `node textures.mjs` | The stone of the frame and the slabs, and the glint on glass. |

## How a picture is made

`builds/` holds small block worlds, one function each. `world.mjs` is what a build is made with (hills, trees, water,
lamps), `blocks.mjs` is the list of blocks and their textures, and `render.mjs` photographs a world by following
light rays through it (`trace.mjs`). The two sign-in scenes, `village.mjs` and `castle.mjs`, also make their own sky and
clouds. The view behind every page is the castle's night, seen from far away.

An island is saved twice: by moonlight, and with only the light of its lanterns. The panel adds the second picture on
top of the first while the server runs. That is why its lanterns can go out.

## Adding an island

1. Write a build in one of the files in `builds/`. `example.mjs` is a good one to start from.
2. Look at it: `node render.mjs builds/example.mjs teahouse --out C:/some/folder --off`
3. Add its name to `PICTURES` in `make.mjs` and to `ISLANDS` in `src/shared/islands.ts`, under the kind of server it suits.
4. Make it (`node make.mjs its-name`), then run `npm test`: the `pictures` tests check that nothing is missing or too heavy.
