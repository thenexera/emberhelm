// A background or logo the owner uploads is saved as a "data:" address. Sent inside /api/settings it would travel
// with every page anybody opens; it has to be a file of its own that browsers fetch once and keep.
import test from "node:test";
import assert from "node:assert/strict";
import { owner, readJson, startPanel, write } from "../helpers/panel.ts";

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(64, 7)]);
const uploaded = (bytes: Buffer, type: string) => `data:${type};base64,${bytes.toString("base64")}`;

const panel = await startPanel();
write("users.json", [owner]);
const settings = async () => (await panel.request("GET", "/api/settings")).body;

for (const [kind, name] of [["background", "panelBackgroundImage"], ["logo", "panelLogo"]] as const) {
  test(`an uploaded ${kind} is a file of its own, for signed-out visitors too`, async () => {
    write("settings.json", { [name]: uploaded(PNG, "image/png") });
    const address = (await settings())[name];
    assert.doesNotMatch(address, /^data:/);

    const picture = await panel.request("GET", address);
    assert.equal(picture.status, 200);
    assert.deepEqual(picture.raw, PNG);
    assert.equal(picture.headers.get("content-type"), "image/png");
    assert.match(picture.headers.get("cache-control") ?? "", /max-age=31536000, immutable/);
  });

  test(`another ${kind} gets another address, so nobody keeps seeing the old one`, async () => {
    write("settings.json", { [name]: uploaded(PNG, "image/png") });
    const before = (await settings())[name];
    const saved = await panel.request("PUT", "/api/system/settings", { as: owner, body: { [name]: uploaded(JPEG, "image/jpeg") } });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const after = (await settings())[name];
    assert.notEqual(after, before);
    assert.deepEqual((await panel.request("GET", after)).raw, JPEG);
  });

  test(`saving the address of the ${kind} back does not lose the picture`, async () => {
    write("settings.json", { [name]: uploaded(PNG, "image/png") });
    await panel.request("PUT", "/api/system/settings", { as: owner, body: { [name]: (await settings())[name] } });
    assert.equal(readJson("settings.json")[name], uploaded(PNG, "image/png"));
  });

  test(`taking the ${kind} away works`, async () => {
    write("settings.json", { [name]: uploaded(PNG, "image/png") });
    await panel.request("PUT", "/api/system/settings", { as: owner, body: { [name]: "" } });
    assert.equal((await settings())[name], "");
    assert.equal((await panel.request("GET", `/api/settings/picture/${kind}`)).status, 404);
  });
}

test("a picture from another website and one of the panel's own views stay what they are", async () => {
  for (const kept of ["https://example.com/hills.jpg", "view:castle"]) {
    write("settings.json", { panelBackgroundImage: kept });
    assert.equal((await settings()).panelBackgroundImage, kept);
  }
});

test("only pictures are served: never a page or a drawing that could run a script here", async () => {
  for (const type of ["text/html", "image/svg+xml"]) {
    write("settings.json", { panelLogo: uploaded(Buffer.from("<svg onload=alert(1)>"), type) });
    assert.equal((await panel.request("GET", "/api/settings/picture/logo")).status, 404);
  }
});

test("what is no picture is refused, and nothing else of the same request is saved", async () => {
  for (const name of ["panelLogo", "panelBackgroundImage"]) {
    for (const wrong of ["javascript:alert(1)", "data:text/html,<script>alert(1)</script>", "hills.jpg", {}, 7, null]) {
      write("settings.json", { panelName: "Before" });
      const answer = await panel.request("PUT", "/api/system/settings", { as: owner, body: { [name]: wrong, panelName: "After" } });
      assert.equal(answer.status, 400, `${name}: ${JSON.stringify(wrong)}`);
      assert.deepEqual(readJson("settings.json"), { panelName: "Before" });
    }
    for (const right of ["", "/uploads/hills.jpg", "https://example.com/hills.jpg", "view:castle", uploaded(PNG, "image/png")]) {
      const answer = await panel.request("PUT", "/api/system/settings", { as: owner, body: { [name]: right } });
      assert.equal(answer.status, 200, JSON.stringify(answer.body));
    }
  }
});
