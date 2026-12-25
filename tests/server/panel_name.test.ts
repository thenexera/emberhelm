import test from "node:test";
import assert from "node:assert/strict";
import { MAKER, PRODUCT_NAME, displayPanelName } from "../../src/shared/brand.ts";
import fs from "node:fs";
import path from "node:path";
import express from "express";
import { SANDBOX, listen, loadPanelModule, owner, startPanel, write } from "../helpers/panel.ts";

const panel = await startPanel();
const shownName = async () => (await panel.request("GET", "/api/settings")).body.panelName;

test("the product is Emberhelm, made by Nexera", () => {
  assert.equal(PRODUCT_NAME, "Emberhelm");
  assert.equal(MAKER, "Nexera");
});

test("a panel that never chose a name shows the product name", async () => {
  write("settings.json", {});
  assert.equal(await shownName(), "Emberhelm");
});

test("a name the owner chose is kept", async () => {
  write("settings.json", { panelName: "Blockyard" });
  assert.equal(await shownName(), "Blockyard");
});

test("clearing the name in settings goes back to the product name", async () => {
  write("users.json", [owner]);
  write("settings.json", { panelName: "Blockyard" });
  const saved = await panel.request("PUT", "/api/system/settings", { as: owner, body: { panelName: "" } });
  assert.equal(saved.status, 200);
  assert.equal(await shownName(), "Emberhelm");
});

test("the page already carries the name when it arrives, and no file of the panel is changed for that", async () => {
  const files = ["index.html", "dist/index.html"].map((file) => path.join(SANDBOX, file));
  const page = "<!doctype html>\n<title>Emberhelm</title>\n<p>the page</p>\n";
  fs.mkdirSync(path.join(SANDBOX, "dist"), { recursive: true });
  for (const file of files) fs.writeFileSync(file, page);
  const { createBuiltPanel } = await loadPanelModule("src/server/http/frontend.ts");
  const site = await listen(express().use(createBuiltPanel(SANDBOX)));
  write("users.json", [owner]);
  write("settings.json", {});
  assert.equal(await (await fetch(site)).text(), page);

  const saved = await panel.request("PUT", "/api/system/settings", { as: owner, body: { panelName: "Tom & <i>Jerry</i> $& $1" } });
  assert.equal(saved.status, 200);
  for (const route of ["/", "/index.html", "/servers/abc"]) {
    assert.equal(await (await fetch(site + route)).text(), page.replace("Emberhelm", () => "Tom &amp; &lt;i>Jerry&lt;/i> $&amp; $1"), route);
  }
  for (const file of files) assert.equal(fs.readFileSync(file, "utf8"), page, "git would see an own change in it, and the next build would lose the name");
});

test("a name is shown without stray spaces, and blank counts as unset", () => {
  assert.equal(displayPanelName("  Blockyard  "), "Blockyard");
  assert.equal(displayPanelName("   "), "Emberhelm");
  assert.equal(displayPanelName(undefined), "Emberhelm");
  assert.equal(displayPanelName(null), "Emberhelm");
});

test("the accent colour defaults to lantern and keeps one already chosen", async () => {
  write("settings.json", {});
  assert.equal((await panel.request("GET", "/api/settings")).body.theme, "lantern");
  write("settings.json", { theme: "lapis" });
  assert.equal((await panel.request("GET", "/api/settings")).body.theme, "lapis");
});
