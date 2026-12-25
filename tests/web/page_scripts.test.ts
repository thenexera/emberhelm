import test from "node:test";
import assert from "node:assert/strict";
import { createElement, lazy, Suspense, type ComponentType } from "react";
import { renderToString } from "react-dom/server";
import { page } from "../../src/web/lib/page.tsx";
import { updatedSince } from "../../src/web/lib/updated.ts";

const Nodes = ({ name = "none" }: { name?: string }) => createElement("h1", null, `Nodes of ${name}`);
const script = async () => ({ default: Nodes });
const drawn = (What: ComponentType<{ name?: string }>) => renderToString(createElement(Suspense, { fallback: "waiting" }, createElement(What, { name: "alex" })));

test("a page whose script is here already is drawn at once, without a waiting screen", async () => {
  const Page = page(script);
  await Page.get();
  assert.match(drawn(Page), /Nodes of/);
  const Usual = lazy(script);
  await script();
  assert.match(drawn(Usual as unknown as ComponentType), /waiting/, "React's own lazy shows one even then, which is why page() exists");
});

test("a page whose script is not here yet waits for it", () => {
  assert.match(drawn(page(script)), /waiting/);
});

const answer = (status: number, text: string) => async () => new Response(text, { status });
const MINE = "/assets/index-Ab12Cd34.js";

test("a tab that was open during an update knows that it is out of date", async () => {
  assert.equal(await updatedSince(MINE, answer(200, `<script src="/assets/index-Zz98Yy76.js"></script>`)), true);
});

test("a tab that is up to date, or cannot tell, is never started afresh", async () => {
  assert.equal(await updatedSince(MINE, answer(200, `<script src="${MINE}"></script>`)), false);
  assert.equal(await updatedSince(MINE, answer(503, "The panel interface has not been built yet.")), false, "in the middle of an update");
  assert.equal(await updatedSince(MINE, answer(502, "<h1>Bad gateway</h1>")), false, "restarting");
  assert.equal(await updatedSince(MINE, () => Promise.reject(new TypeError("Failed to fetch"))), false, "no connection");
});
