import test from "node:test";
import assert from "node:assert/strict";
import { copyText } from "../../src/web/lib/copyText.ts";

/** As much of a page as copying needs. `clipboard` and `selection` say which of the two ways the browser allows. */
function page({ clipboard, selection }: { clipboard: "works" | "refused" | "missing"; selection: boolean }) {
  const seen = { copied: [] as string[], onPage: [] as any[], focused: "the button" };
  const button = { focus: () => { seen.focused = "the button"; } };
  const document = {
    activeElement: button,
    body: { append: (el: any) => { seen.onPage.push(el); } },
    createElement: () => {
      const box: any = { value: "", style: {}, select: () => { seen.focused = "the box"; }, remove: () => { seen.onPage.splice(seen.onPage.indexOf(box), 1); } };
      return box;
    },
    execCommand: (what: string) => {
      if (what === "copy" && selection) seen.copied.push(seen.onPage[0].value);
      return selection;
    },
  };
  const write = async (text: string) => { if (clipboard === "refused") throw new Error("NotAllowedError"); seen.copied.push(text); };
  return { seen, page: { navigator: clipboard === "missing" ? {} : { clipboard: { writeText: write } }, document } as any };
}

test("the browser's own clipboard is used where there is one", async () => {
  const { seen, page: p } = page({ clipboard: "works", selection: true });
  assert.equal(await copyText("play.example.com", p), true);
  assert.deepEqual(seen.copied, ["play.example.com"]);
});

test("a panel opened over plain http, where browsers offer no clipboard, still copies", async () => {
  const { seen, page: p } = page({ clipboard: "missing", selection: true });
  assert.equal(await copyText("play.example.com", p), true);
  assert.deepEqual(seen.copied, ["play.example.com"]);
});

test("a clipboard the browser refuses is not the end of it", async () => {
  const { seen, page: p } = page({ clipboard: "refused", selection: true });
  assert.equal(await copyText("play.example.com", p), true);
  assert.deepEqual(seen.copied, ["play.example.com"]);
});

test("says so when nothing could be copied", async () => {
  const { seen, page: p } = page({ clipboard: "missing", selection: false });
  assert.equal(await copyText("play.example.com", p), false);
  assert.deepEqual(seen.copied, []);
});

test("copying by selection leaves nothing on the page and gives the focus back", async () => {
  const { seen, page: p } = page({ clipboard: "missing", selection: true });
  await copyText("play.example.com", p);
  assert.deepEqual(seen.onPage, []);
  assert.equal(seen.focused, "the button");
});
