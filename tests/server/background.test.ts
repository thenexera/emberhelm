import test from "node:test";
import assert from "node:assert/strict";
import { backgroundOf } from "../../src/web/lib/background.ts";
import { owner, startPanel, write } from "../helpers/panel.ts";

test("a panel that never chose a background shows the sea of cloud", () => {
  for (const nothing of ["", undefined, null]) assert.deepEqual(backgroundOf(nothing), { view: "", picture: "" });
});

test("a picture the owner brought stays, also one of the photographs offered before", () => {
  const photograph = "https://images.unsplash.com/photo-1506703719100-a0f3a48c0f86?q=80&w=1600&auto=format&fit=crop";
  for (const picture of [photograph, "https://example.com/wallpaper.jpg", "data:image/png;base64,AAAA"]) {
    assert.deepEqual(backgroundOf(picture), { view: "", picture });
  }
});

test("one of the panel's own views is not taken for a picture", () => {
  assert.deepEqual(backgroundOf("view:castle"), { view: "castle", picture: "" });
  assert.deepEqual(backgroundOf("view:village"), { view: "village", picture: "" });
});

test("a view this version does not have falls back to the sea of cloud", () => {
  assert.deepEqual(backgroundOf("view:atlantis"), { view: "", picture: "" });
});

test("a chosen view is saved for everyone", async () => {
  const panel = await startPanel();
  write("users.json", [owner]);
  write("settings.json", {});
  assert.equal((await panel.request("PUT", "/api/system/settings", { as: owner, body: { panelBackgroundImage: "view:castle" } })).status, 200);
  assert.equal((await panel.request("GET", "/api/settings")).body.panelBackgroundImage, "view:castle");
});
