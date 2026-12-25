/** Every address that a page asks is one that the panel has, with the same method. */
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { loadPanelModule } from "../helpers/panel.ts";

const { api } = await loadPanelModule("src/server/http/api.ts");
const WEB = path.resolve(import.meta.dirname, "../../src/web");

/** What stands for a part of an address that is only known while the page runs. */
const EXAMPLES: Record<string, string> = { action: "start", path: "stop" };
const asked = fs.readdirSync(WEB, { recursive: true, encoding: "utf8" })
  .filter((file) => /\.tsx?$/.test(file))
  .flatMap((file) => [...fs.readFileSync(path.join(WEB, file), "utf8").matchAll(/axios\s*\.(get|post|put|delete)(?:<.*?>)?\(\s*[`"]\/api(\/[^`"?]*)/g)]
    .map(([, method, address]) => ({ file, method, address: address.replace(/\$\{([^}]*)\}/g, (_, name) => EXAMPLES[name] ?? "some-id") })));

const has = (router: any, method: string, address: string): boolean => router.stack.some((layer: any) => {
  if (layer.route) return layer.route.methods[method] && layer.regexp.test(address);
  if (!layer.handle.stack) return false;
  const found = layer.regexp.fast_slash ? [""] : layer.regexp.exec(address);
  return Boolean(found) && has(layer.handle, method, address.slice(found[0].length) || "/");
});

test("the pages ask for addresses that are there", () => {
  assert.ok(asked.length > 60, `only ${asked.length} were found in the pages`);
  const missing = asked.filter(({ method, address }) => !has(api, method, address)).map(({ file, method, address }) => `${method} ${address} in ${file}`);
  assert.deepEqual(missing, []);
});
