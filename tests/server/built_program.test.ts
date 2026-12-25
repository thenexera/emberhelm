// The build puts the panel's own program beside the pages. PM2 has to notice when that cannot start.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { build } from "vite";
import { PROJECT_ROOT } from "../helpers/panel.ts";

test("the built program is started as what it is, not imported like the source", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "emberhelm-build-")), dist = path.join(root, "dist");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.symlinkSync(path.join(PROJECT_ROOT, "node_modules"), path.join(root, "node_modules"), "junction");
  fs.writeFileSync(path.join(root, "index.html"), "<!doctype html><title>small</title>");
  await build({ configFile: path.join(PROJECT_ROOT, "vite.config.ts"), root, build: { outDir: dist }, logLevel: "silent" });
  // PM2 imports a program, and hides why it ends, when the nearest package.json says that it is a module.
  assert.equal(JSON.parse(fs.readFileSync(path.join(dist, "package.json"), "utf8")).type, "commonjs");
});
