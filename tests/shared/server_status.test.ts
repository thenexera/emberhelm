import test from "node:test";
import assert from "node:assert/strict";
import { addressLimit, emptyListNote, isRunning, serversLine, shownStatus, statusLabel, statusTone } from "../../src/shared/serverStatus.ts";

test("each state a server can be in gets a plain label and a tone", () => {
  const shown = (status: any, suspended = false) => [statusLabel(status, suspended), statusTone(status, suspended)];
  assert.deepEqual(shown("online"), ["Online", "ok"]);
  assert.deepEqual(shown("offline"), ["Offline", "off"]);
  assert.deepEqual(shown("starting"), ["Starting", "busy"]);
  assert.deepEqual(shown("stopping"), ["Stopping", "busy"]);
  assert.deepEqual(shown("restarting"), ["Restarting", "busy"]);
  assert.deepEqual(shown("installing"), ["Installing", "busy"]);
  assert.deepEqual(shown("error"), ["Error", "bad"]);
  assert.deepEqual(shown("crashed"), ["Crashed", "bad"]);
});

test("a suspended server says so whatever else it reports", () => {
  assert.deepEqual([statusLabel("online", true), statusTone("online", true)], ["Suspended", "warn"]);
});

test("a state the panel does not know is shown as written, without claiming it runs", () => {
  assert.deepEqual([statusLabel("migrating"), statusTone("migrating")], ["Migrating", "off"]);
  assert.deepEqual([statusLabel(undefined), statusTone(undefined)], ["Offline", "off"]);
  assert.deepEqual([statusLabel("ONLINE"), statusTone("ONLINE")], ["Online", "ok"]);
});

test("only an online server that is not suspended counts as running", () => {
  assert.equal(isRunning("online"), true);
  assert.equal(isRunning("online", true), false);
  assert.equal(isRunning("starting"), false);
  assert.equal(isRunning(undefined), false);
});

test("server software is written the way its makers write it", async () => {
  const { softwareLabel } = await import("../../src/shared/serverStatus.ts");
  assert.equal(softwareLabel("PAPER", "1.21.10"), "Paper 1.21.10");
  assert.equal(softwareLabel("NEOFORGE", "21.1"), "NeoForge 21.1");
  assert.equal(softwareLabel("bungeecord"), "BungeeCord");
  assert.equal(softwareLabel("VELOCITY", "latest"), "Velocity", "no version was chosen, so none is named");
  assert.equal(softwareLabel("NODEJS", "22"), "Node.js 22");
  assert.equal(softwareLabel("PYTHON3"), "Python");
  assert.equal(softwareLabel("somethingnew", "2"), "Somethingnew 2");
  assert.equal(softwareLabel(undefined, "1.20"), "1.20");
  assert.equal(softwareLabel(undefined, undefined), "");
});

test("a server's address is its own name when it has one, otherwise this panel's host", async () => {
  const { serverAddress } = await import("../../src/shared/serverStatus.ts");
  assert.equal(serverAddress({ ipAlias: "play.example.net", port: 25565 }, "panel.local"), "play.example.net:25565");
  assert.equal(serverAddress({ port: 25570 }, "panel.local"), "panel.local:25570");
  assert.equal(serverAddress({}, "panel.local"), "");
});

test("an address that already names its port is not given the port twice", async () => {
  const { serverAddress } = await import("../../src/shared/serverStatus.ts");
  assert.equal(serverAddress({ ipAlias: "play.example.net:25565", port: 25565 }, "panel.local"), "play.example.net:25565");
  assert.equal(serverAddress({ ipAlias: "play.example.net:19132", port: 25565 }, "panel.local"), "play.example.net:19132");
  assert.equal(serverAddress({ ipAlias: "  play.example.net  ", port: 25565 }, "panel.local"), "play.example.net:25565");
});

// An empty list means "no servers" only once the panel has really been told so.
test("the overview does not claim there are no servers before it knows", () => {
  assert.equal(serversLine([], "loading"), "Loading your servers.");
  assert.equal(serversLine([], "ready"), "Nothing is set up here yet.");
  assert.equal(serversLine([], "error"), "");
});

test("the overview counts the servers that are up, also when the last refresh failed", () => {
  const up = { status: "online" }, down = { status: "offline" }, held = { status: "online", suspended: true };
  assert.equal(serversLine([up], "ready"), "Your server is running.");
  assert.equal(serversLine([down], "ready"), "Your server is not running.");
  assert.equal(serversLine([up, up], "ready"), "All 2 servers are running.");
  assert.equal(serversLine([down, held], "ready"), "None of your 2 servers are running.");
  assert.equal(serversLine([up, down, held], "error"), "1 of 3 servers is running.");
});

test("the menu does not say \"none yet\" before it knows", () => {
  assert.equal(emptyListNote("loading"), "Loading.");
  assert.equal(emptyListNote("error"), "Could not be loaded.");
  assert.equal(emptyListNote("ready"), "None yet.");
});

test("an address that friends cannot use says how far it reaches", () => {
  const computer = "Works on this computer only";
  const home = "Works in your home network only";
  for (const address of ["localhost:25565", "LOCALHOST", "127.0.0.1:25565", "127.8.8.8", "[::1]:25565", "panel.localhost"]) {
    assert.equal(addressLimit(address), computer, address);
  }
  for (const address of ["10.0.0.4:25565", "172.16.0.1", "172.31.255.1:25577", "192.168.1.20:25565", "169.254.7.7", "mill.local:25565", "[fe80::1]:25565", "[fd12::7]:25565", "raspberrypi:25565"]) {
    assert.equal(addressLimit(address), home, address);
  }
  for (const address of ["play.example.com", "play.example.com:25565", "203.0.113.7:25565", "172.15.0.1", "172.32.0.1", "192.169.1.1", "100.10.0.1", "10.example.com", "local.example.com", "[2001:db8::7]:25565", ""]) {
    assert.equal(addressLimit(address), "", address);
  }
});

test("a server that runs says Starting until players can join it", () => {
  assert.equal(shownStatus({ status: "online", ready: false }), "starting");
  assert.equal(shownStatus({ status: "online", ready: true }), "online");
  assert.equal(shownStatus({ status: "online" }), "online", "nobody can tell, so nothing is claimed");
  assert.equal(shownStatus({ status: "offline", ready: false }), "offline");
  assert.equal(shownStatus({}), undefined);
});
