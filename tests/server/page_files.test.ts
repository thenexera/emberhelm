import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import zlib from "node:zlib";
import { SANDBOX, listen, loadPanelModule } from "../helpers/panel.ts";

const put = (file: string, text: string) => {
  const full = path.join(SANDBOX, file);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, text);
};
put("dist/index.html", "<!doctype html><title>Emberhelm</title>built panel");
put("dist/favicon.svg", "<svg/>");
for (const file of ["dist/server.cjs", "dist/server.cjs.map"]) put(file, "the server's own program");
put("dist/assets/castle-Ab12Cd34.webp", "picture");
const script = `console.log(${JSON.stringify("the same words over and over, ".repeat(300))});`;
put("dist/assets/index-Zz98Yy76.js", script);

const express = (await import("express")).default;
const { createBuiltPanel } = await loadPanelModule("src/server/http/frontend.ts");
const url = await listen(express().use(createBuiltPanel(SANDBOX)));
const get = async (route: string) => {
  const res = await fetch(url + route);
  return { status: res.status, cache: res.headers.get("cache-control") ?? "", text: await res.text() };
};

test("files whose name changes with their contents are kept by the browser for a year", async () => {
  const { status, cache } = await get("/assets/castle-Ab12Cd34.webp");
  assert.equal(status, 200);
  assert.match(cache, /max-age=31536000/);
  assert.match(cache, /immutable/);
});

test("the page itself is checked on every visit, so an update shows at once", async () => {
  for (const route of ["/", "/servers/abc"]) assert.match((await get(route)).cache, /max-age=0|no-cache/, route);
  assert.match((await get("/favicon.svg")).cache, /max-age=0|no-cache/);
});

/** What really travels: fetch would unpack it. */
const travels = (route: string, encoding?: string) => new Promise<{ headers: http.IncomingHttpHeaders; body: Buffer }>((resolve, reject) => {
  http.get(url + route, { headers: encoding ? { "Accept-Encoding": encoding } : {} }, (res) => {
    const parts: Buffer[] = [];
    res.on("data", (part) => parts.push(part)).on("end", () => resolve({ headers: res.headers, body: Buffer.concat(parts) }));
  }).on("error", reject);
});

test("scripts and styles travel packed to a browser that can unpack them", async () => {
  for (const visit of ["first", "second"]) {
    const { headers, body } = await travels("/assets/index-Zz98Yy76.js", "gzip, deflate, br");
    assert.equal(headers["content-encoding"], "gzip", visit);
    assert.match(headers["content-type"] ?? "", /javascript/);
    assert.match(headers["cache-control"] ?? "", /immutable/);
    assert.match(headers.vary ?? "", /accept-encoding/i, "a cache in between must not hand it to a browser that cannot unpack it");
    assert.ok(body.length < script.length / 4, `${body.length} of ${script.length} bytes`);
    assert.equal(zlib.gunzipSync(body).toString(), script);
  }
});

test("everybody else gets them as they are, and pictures are never packed twice", async () => {
  const plain = await travels("/assets/index-Zz98Yy76.js");
  assert.equal(plain.headers["content-encoding"], undefined);
  assert.match(plain.headers.vary ?? "", /accept-encoding/i, "a cache in between must not keep the large one for everybody");
  assert.equal(plain.body.toString(), script);
  assert.equal((await travels("/assets/castle-Ab12Cd34.webp", "gzip")).headers["content-encoding"], undefined);
});

test("a file from an older version is reported missing instead of answered with the page", async () => {
  const { status, text, cache } = await get("/assets/ServerView-0ld00000.js"); // fetch asks for a packed one
  assert.equal(status, 404);
  assert.doesNotMatch(text, /built panel/);
  assert.doesNotMatch(cache, /immutable/);
});

test("the server's own program, which the build puts next to the page, is not sent to anybody", async () => {
  for (const route of ["/server.cjs", "/server.cjs.map", "/server%2Ecjs", "/%73erver.cjs", "//server.cjs", "/SERVER.CJS", "/server.cjs?x=1", "/assets/../server.cjs", "/assets/%2e%2e/server.cjs", "/assets/..%2fserver.cjs"]) {
    const { body } = await travels(route);
    assert.doesNotMatch(body.toString(), /own program/, route);
  }
  assert.equal((await get("/favicon.svg")).text, "<svg/>", "what belongs to the page is still sent");
});
