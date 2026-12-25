import test from "node:test";
import assert from "node:assert/strict";
import { formatDuration, formatGb, hostReadings, hostStatus, hostStrain, lampsLit, memoryFootprint, serverReadings, trendTop } from "../../src/web/lib/telemetry.ts";

const GB = 1024 ** 3;
const host = {
  cpuUsage: 12, cores: 30, ramUsage: 8, totalMemory: 58 * GB, freeMemory: 53 * GB,
  diskUsage: 5, diskTotal: 485 * GB, diskUsed: 21 * GB,
  uptime: 23 * 86400 + 20 * 3600 + 120, activeContainers: 11, totalContainers: 12,
};
const INVENTED = /DDOS|LATENCY|PACKETS|NODES 3\/3|US-EAST|EU-WEST|AP-SOUTH|FIRMWARE|BACKUP SYNCED|99\.9/;

test("the host readings are the host's own measurements", () => {
  assert.deepEqual(hostReadings(host), [
    { key: "cpu", label: "CPU", value: "12%", detail: "30 cores", share: 12 },
    { key: "memory", label: "Memory", value: "8%", detail: "5 of 58 GB in use", share: 8 },
    { key: "disk", label: "Disk", value: "5%", detail: "464 GB free", share: 5 },
    { key: "uptime", label: "Host uptime", value: "23d 20h", detail: "", share: null },
    { key: "containers", label: "Containers", value: "11 of 12 running", detail: "", share: null },
  ]);
});

test("the host readings change when the measurements change", () => {
  const busy = hostReadings({ ...host, cpuUsage: 97, diskUsage: 91 });
  assert.deepEqual([busy[0].value, busy[0].share], ["97%", 97]);
  assert.deepEqual([busy[2].value, busy[2].share], ["91%", 91]);
});

test("the host readings leave out what the host does not report", () => {
  const keys = (stats: any) => hostReadings(stats).map((r) => r.key);
  assert.deepEqual(keys({ ...host, activeContainers: 0, totalContainers: 0 }), ["cpu", "memory", "disk", "uptime"]);
  assert.deepEqual(keys({ cpuUsage: 3, ramUsage: 40 }), ["cpu", "memory"]);
  assert.deepEqual(hostReadings({ cpuUsage: 3, ramUsage: 40 }).map((r) => r.detail), ["", ""]);
});

test("the host readings claim nothing before there is a measurement", () => {
  assert.deepEqual(hostReadings(null), []);
  assert.doesNotMatch(JSON.stringify(hostReadings(host)), INVENTED);
});

test("the header badge is green only for a healthy host, and says what it measured", () => {
  assert.deepEqual(hostStatus(host, true), { level: "ok", label: "Host healthy", detail: "CPU 12%, memory 8%, disk 5%" });
});

test("the header badge warns when the disk or the memory is nearly full", () => {
  const disk = hostStatus({ ...host, diskUsage: 90 }, true);
  assert.deepEqual([disk.level, disk.label], ["warn", "Disk almost full"]);
  const memory = hostStatus({ ...host, ramUsage: 90 }, true);
  assert.deepEqual([memory.level, memory.label], ["warn", "Memory almost full"]);
  assert.equal(hostStatus({ ...host, diskUsage: 89, ramUsage: 89 }, true).label, "Host healthy");
});

test("the header badge calls the host busy when its processor stays busy, not for a moment's work", () => {
  const busy = { ...host, cpuUsage: 94 };
  const after = (...cpu: number[]) => hostStatus(busy, true, cpu);
  assert.equal(after(94).label, "Host healthy");
  assert.equal(after(20, 95, 94).label, "Host healthy");
  assert.deepEqual(after(91, 90, 94), { level: "warn", label: "Host busy", detail: "CPU 94%, memory 8%, disk 5%" });
  assert.equal(after(20, 91, 90, 94).label, "Host busy", "what was before that does not matter");
});

test("the header badge names what runs out before what is only busy", () => {
  const cpu = [99, 99, 99];
  assert.equal(hostStatus({ ...host, cpuUsage: 99, ramUsage: 95 }, true, cpu).label, "Memory almost full");
  assert.equal(hostStatus({ ...host, cpuUsage: 99, ramUsage: 95, diskUsage: 95 }, true, cpu).label, "Disk almost full");
});

test("the header badge says so when the panel stops answering", () => {
  const down = hostStatus(host, false);
  assert.deepEqual([down.level, down.label], ["down", "Panel not responding"]);
});

test("the header badge does not claim health before the first reading", () => {
  const waiting = hostStatus(null, true);
  assert.deepEqual([waiting.level, waiting.label], ["unknown", "Checking host"]);
});

const now = Date.parse("2026-12-24T12:00:00Z");
const running = { id: "a", name: "a", status: "online", createdAt: "", startedAt: "2026-12-21T08:00:00Z", cpu: 200 };

test("a running server shows its measured CPU load and its real uptime", () => {
  assert.deepEqual(
    serverReadings(running, { cpu: 150.4, limitCpu: 200, history: [] }, now),
    { load: 150, loadBar: 75, uptime: "3d 4h" }
  );
});

test("a server without a measurement shows no load instead of an invented one", () => {
  const first = serverReadings(running, undefined, now);
  assert.deepEqual(first, { load: null, loadBar: 0, uptime: "3d 4h" });
  assert.deepEqual(serverReadings(running, undefined, now), first);
});

test("a stopped server shows neither load nor uptime", () => {
  assert.deepEqual(
    serverReadings({ ...running, status: "offline", startedAt: null }, { cpu: 50, limitCpu: 200, history: [] }, now),
    { load: null, loadBar: 0, uptime: "—" }
  );
});

test("load above the limit fills the bar without overflowing it", () => {
  assert.equal(serverReadings(running, { cpu: 260, limitCpu: 200, history: [] }, now).loadBar, 100);
});

test("durations read as days, hours and minutes", () => {
  assert.deepEqual(
    [host.uptime, 5 * 3600 + 24 * 60, 125, 20].map(formatDuration),
    ["23d 20h", "5h 24m", "2m", "<1m"]
  );
});

test("disk sizes held in GB are labelled in the right unit", () => {
  assert.deepEqual(
    [5, 2.5, 3 / 1024, 0, null].map(formatGb),
    ["5.00 GB", "2.50 GB", "3.00 MB", "0.00 MB", "—"]
  );
});

test("the wizard's host footprint is a share of this host's real memory", () => {
  assert.equal(memoryFootprint(2, 58 * GB), 3);
  assert.equal(memoryFootprint(29, 58 * GB), 50);
  assert.equal(memoryFootprint(8, 16 * GB), 50);
});

test("a server larger than the host shows more than 100%, not a comfortable figure", () => {
  assert.equal(memoryFootprint(64, 58 * GB), 110);
});

test("the footprint is unknown until the host's memory is known", () => {
  assert.equal(memoryFootprint(2, undefined), null);
  assert.equal(memoryFootprint(2, 0), null);
});

test("a chart's top is the limit, or a half or a quarter of it while the readings stay below that", () => {
  assert.equal(trendTop([10, 40], 200), 50);
  assert.equal(trendTop([10, 90], 200), 100);
  assert.equal(trendTop([10, 101], 200), 200);
  assert.equal(trendTop([260], 200), 260); // nothing runs off the top
  assert.equal(trendTop([], 200), 50);
  assert.ok(trendTop([], 0) > 0);
});

test("a reading lights whole lamps: at least one when it is not zero, never more than there are", () => {
  assert.deepEqual([0, 0.4, 25, 50, 80].map((value) => lampsLit(value, 50, 6)), [0, 1, 3, 6, 6]);
});

test("a machine near its limits says which one, and says nothing below 90 %", () => {
  const host = { cpuUsage: 12, ramUsage: 41 };
  assert.equal(hostStrain(host), "");
  assert.equal(hostStrain({ ...host, cpuUsage: 89 }), "");
  assert.equal(hostStrain({ ...host, cpuUsage: 94 }), "The machine is busy: CPU 94%");
  assert.equal(hostStrain({ ...host, ramUsage: 90 }), "The machine is busy: memory 90%");
  assert.equal(hostStrain({ cpuUsage: 100, ramUsage: 97 }), "The machine is busy: CPU 100%, memory 97%");
  assert.equal(hostStrain(null), "");
});
