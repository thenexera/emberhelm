/** The console follows the end of the log until somebody scrolls up to read, and then the text stands still. */
import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import { MemoryRouter } from "react-router-dom";
import { Server } from "socket.io";
import { answers, asked, button, dispatch, draw, Ev, nodes, openAt, page, type, until, wait } from "../../helpers/page.ts";

let log = "";
let startedAt = "2026-01-01T00:00:00Z";
let alsoLive = ""; // what the live connection brings just after a copy of the log that holds it already
await answers(async ({ url }) => {
  if (url.endsWith("/logs")) {
    if (alsoLive) { const text = alsoLive; alsoLive = ""; setTimeout(() => live.emit("log", text), 60); }
    return { logs: log };
  }
  if (url.endsWith("/stats")) return { status: "online", startedAt, cpu: 1, ram: 1 };
  if (url.endsWith("/diagnostics")) return { issues: [] };
});
const { default: ServerConsole } = await page("components/server/ServerConsole.tsx");
const { AuthContext } = await page("context/AuthContext.tsx");

const web = http.createServer();
const live = new Server(web);
await new Promise<void>((resolve) => web.listen(0, "127.0.0.1", resolve));
openAt(`http://127.0.0.1:${(web.address() as any).port}/servers/one`);
test.after(() => live.close());
/** Until the page has asked for the log once more and has dealt with the answer. */
const nextCopy = async () => {
  const before = asked.filter(({ url }) => url.endsWith("/logs")).length;
  await until("the log is asked for again", () => asked.filter(({ url }) => url.endsWith("/logs")).length > before);
  await wait(500);
};

const lines = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => `[12:00:00 INFO]: line ${from + i}\n`).join("");
const box = () => nodes("[aria-label='Server log']")[0];
const shows = (line: number) => nodes(".log-line").some((row) => row.textContent.endsWith(`line ${line}`));
/** What the browser does when the log is longer than its box, and when it is scrolled. */
const scroll = async (to: { top: number; height?: number }) => {
  Object.assign(box(), { clientHeight: 400, scrollHeight: to.height ?? box().scrollHeight, scrollTop: to.top });
  dispatch(box(), new Ev("scroll", { bubbles: false }));
  await new Promise((done) => setTimeout(done, 20));
};
let leave = async () => {};
test.afterEach(() => leave());
const open = async (token: string | null = null) => void ({ leave } = await draw(
  <AuthContext.Provider value={{ user: { id: "o", username: "boss", role: "owner" }, token, loading: false } as any}>
    <MemoryRouter><ServerConsole serverId="one" server={{ id: "one", type: "PAPER", status: "online" }} /></MemoryRouter>
  </AuthContext.Provider>));

test("the console goes on following the end when more lines arrive than it can scroll past", async () => {
  log = lines(0, 100);
  await open();
  await until("the log is there", () => shows(99));
  await scroll({ top: 1600, height: 2000 });
  await scroll({ top: 1600, height: 2600 }); // thirty more lines have come before the page heard of its own scrolling
  assert.ok(!button("Latest output"), "nobody has scrolled up");

  await scroll({ top: 2200 }); // the page's own next scrolling
  await scroll({ top: 2190 }); // the first step of a wheel that is turned up, only a few pixels from the end
  assert.ok(button("Latest output"), "somebody wants to read further up");
  await scroll({ top: 2200 });
  assert.ok(!button("Latest output"), "back at the end");
  await scroll({ top: 1400, height: 1800 }); // the log got shorter, and with it the furthest place one can scroll to
  assert.ok(!button("Latest output"), "still at the end");
});

test("the lines somebody reads stay where they are while new ones arrive", async () => {
  log = lines(0, 400);
  await open();
  await until("the log is there", () => shows(399));
  await scroll({ top: 7600, height: 8000 });
  await scroll({ top: 3000 });
  log = lines(0, 1200);
  await until("the new lines are there", () => shows(1199));
  assert.ok(shows(0), "the text runs away under the eyes of whoever reads it");

  await scroll({ top: 23_600, height: 24_000 });
  log = lines(0, 1201);
  await until("the next line is there", () => shows(1200));
  assert.ok(!shows(0), "at the end only the newest lines are kept");
});

test("whoever reads for a very long time keeps the same line in front of them when the oldest ones go", async () => {
  log = lines(0, 100);
  await open();
  await until("the log is there", () => shows(99));
  await scroll({ top: 1600, height: 2000 });
  await scroll({ top: 1000 });
  log = lines(0, 5000);
  await until("the new lines are there", () => shows(4999), 8000);
  const row = nodes(".log-line").find((line) => line.textContent.endsWith("line 2500"));
  log = lines(0, 5100);
  await until("a hundred more are there", () => shows(5099), 8000);
  assert.ok(!shows(0), "there is an end to what is kept");
  assert.match(row.textContent, /line 2500$/, "the browser holds the row in its place, so it has to stay the same line");
});

test("what somebody has found does not vanish when the next line arrives", async () => {
  log = lines(0, 100);
  await open();
  await until("the log is there", () => shows(99));
  await scroll({ top: 1600, height: 2000 });
  await scroll({ top: 1000 });
  log = lines(0, 1200);
  await until("the new lines are there", () => shows(1199));
  type(nodes("[aria-label='Find in the log']")[0], "line 70");
  await until("only what was looked for is shown", () => shows(70) && !shows(71));
  await scroll({ top: 0, height: 400 }); // so few lines that there is nothing left to scroll
  log = lines(0, 1201);
  await nextCopy();
  assert.ok(shows(70), "the line that was found is gone");
});

test("the console is not emptied when the page hears that the server has started anew", async () => {
  log = lines(0, 150);
  await open();
  await until("the log is there", () => shows(149));
  log = lines(60, 160); // the panel hands out the last hundred lines
  startedAt = "2026-01-01T00:05:00Z";
  const before = asked.filter(({ url }) => url.endsWith("/stats")).length;
  await until("the start time is asked for again", () => asked.filter(({ url }) => url.endsWith("/stats")).length > before);
  await nextCopy();
  assert.ok(shows(159) && shows(0), "the first lines of the start are gone");
});

test("a line that comes by both roads is shown once, whichever is quicker", async () => {
  log = lines(0, 10);
  await open("somebody");
  await until("the log is there", () => shows(9));
  await until("the live connection is there", () => live.engine.clientsCount === 1);
  log = lines(0, 11);
  alsoLive = lines(10, 11);
  await until("the next line is there", () => shows(10));
  await wait(500);
  assert.equal(nodes(".log-line").filter((row) => row.textContent.endsWith("line 10")).length, 1);

  log = lines(0, 9); // a copy that is older than what is shown
  await nextCopy();
  assert.ok(shows(10) && shows(0));
});
