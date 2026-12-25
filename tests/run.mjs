// Runs every test from a throwaway folder, because the panel writes to <cwd>/.data.
// Usage: npm test            all tests
//        npm test -- world   only files whose path contains "world"
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const here = import.meta.dirname;
const filters = process.argv.slice(2);
const files = fs.readdirSync(here, { recursive: true })
  .filter((f) => /\.test\.tsx?$/.test(f) && (!filters.length || filters.some((x) => f.includes(x))))
  .map((f) => path.join(here, f));
if (!files.length) {
  console.error("No matching tests.");
  process.exit(1);
}

const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), "emberhelm-run-"));
// A test that waits for ever fails after two minutes instead of holding up the rest.
const { status } = spawnSync(
  process.execPath,
  ["--import", import.meta.resolve("tsx"), "--test", "--test-force-exit", "--test-timeout=120000", ...files],
  // As the panel runs. The pages also need tsconfig.json, which tsx would not find from the throwaway folder.
  { cwd: sandbox, stdio: "inherit", env: { ...process.env, NODE_ENV: "production", TSX_TSCONFIG_PATH: path.join(here, "../tsconfig.json") } }
);
fs.rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
process.exit(status ?? 1);
