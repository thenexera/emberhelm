import test from "node:test";
import assert from "node:assert/strict";
import { leavesPage } from "../../src/web/lib/leaving.ts";

const here = { origin: "http://panel.test", pathname: "/admin/settings" };
const click = { button: 0, ctrlKey: false, metaKey: false, shiftKey: false };
const link = (pathname: string, more = {}) => ({ origin: here.origin, pathname, target: "", ...more });

test("a link to another page leaves this one", () => {
  assert.equal(leavesPage(link("/servers"), click, here), true);
  assert.equal(leavesPage(link("/admin/settings", { origin: "http://elsewhere.test" }), click, here), true);
});

test("another section of the same page does not", () => {
  assert.equal(leavesPage(link("/admin/settings"), click, here), false);
});

test("a link that opens in a new tab or downloads a file does not", () => {
  assert.equal(leavesPage(link("/servers", { target: "_blank" }), click, here), false);
  assert.equal(leavesPage(link("/backup.zip", { download: "backup.zip" }), click, here), false);
  for (const key of ["ctrlKey", "metaKey", "shiftKey"]) assert.equal(leavesPage(link("/servers"), { ...click, [key]: true }, here), false, key);
  assert.equal(leavesPage(link("/servers"), { ...click, button: 1 }, here), false);
});
