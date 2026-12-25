import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, type StdioPipe, type StdioNull } from "node:child_process";
import { PROJECT_ROOT, posixShell } from "../helpers/panel.ts";

/**
 * uninstall.sh deletes for real, so it only ever runs here with every
 * destructive command replaced by a stub that writes down what it was asked to
 * do. The launcher refuses to start the script unless each stub is in effect.
 * Only processes are ended for real: this file starts a few of its own for that. The deleted folder is moved aside,
 * and what lies outside of it (the command, the web address) is looked for on a machine that is a scratch folder.
 */
const DESTRUCTIVE = ["rm", "sudo", "docker", "pm2", "pkill", "pgrep", "lsof", "fuser", "xargs", "systemctl", "getent"];
/** What a stub answers to what the script only asks. */
const ANSWERS: Record<string, string> = {
  docker: `[ -z "$SILENT_DOCKER" ] || exit 1
case "$1 $2 $3" in
  "ps -aq ") sed 's/|.*//' "$CONTAINERS" ;;
  "ps -aq --filter") case "$4" in network=*) printf '%s\\n' $IN_NETWORK ;; *) grep -F "|\${4##*=}|" "$CONTAINERS" | sed 's/|.*//' ;; esac | while read -r id; do grep -qx "docker rm .*$id" "$CALLS" || echo "$id"; done ;;
  "network ls -q") case "$5" in name=*) [ -z "\${IN_NETWORK+there}" ] || echo network-of-proxies ;; *) echo "network-of-\${5##*=}" ;; esac ;;
  "inspect "*) grep "^\${*: -1}|" "$CONTAINERS" | sed 's/[^|]*|//; y/|/\\n/' ;;
esac`,
  pm2: `[ "$1" != jlist ] || cat "$PROGRAMS"`,
  rm: `[ -z "$STUBBORN" ] || exit 1
for f in "$@"; do case "$f" in "$BASE/"*) [ ! -e "$f" ] || mv "$f" "$f.deleted" ;; esac; done`,
  sudo: `"$@"`,
  getent: `[ "$1 $2" = "passwd sam" ] && [ -n "$HOME_OF_SAM" ] && echo "sam:x:1000:1000::$HOME_OF_SAM:/bin/bash"`,
};
const bash = posixShell("bash");
const skip = bash ? false : "needs bash";
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "emberhelm-uninstall-")));
after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const stubs = path.join(base, "stubs");
fs.mkdirSync(stubs);
for (const name of DESTRUCTIVE) {
  fs.writeFileSync(path.join(stubs, name), [
    "#!/bin/bash",
    'case "${0##*/} $*" in "rm -f /tmp/emberhelm-uninstall."*) exec /bin/rm "$@";; esac', // the script's own log files
    // The PM2 of another test that runs at the same time, or of whoever runs the tests, is none of this one's business.
    'home="${PM2_HOME:-$HOME/.pm2}"; [ "${0##*/}" != pm2 ] || [ "$home" = "$HOME/.pm2" ] || [ "$home" = "$HOME_OF_SAM/.pm2" ] || exit 0',
    'printf "%s %s\\n" "${0##*/}" "$*" >> "$CALLS"',
    ANSWERS[name] ?? "",
    "",
  ].join("\n"), { mode: 0o755 });
}
const LAUNCHER = `
unix() { cygpath -u "$1" 2>/dev/null || printf '%s' "$1"; }
stubs="$(unix "$STUBS")"; script="$(unix "$SCRIPT")"
unset BASH_ENV ENV
export BASE="$(unix "$BASE")" CALLS="$(unix "$CALLS")" CONTAINERS="$(unix "$CONTAINERS")" PROGRAMS="$(unix "$PROGRAMS")" HOME="$(unix "$FAKE_HOME")" PATH="$stubs:$PATH"
for c in ${DESTRUCTIVE.join(" ")}; do
  [ "$(command -v "$c")" = "$stubs/$c" ] || { echo "refusing: $c is not stubbed"; exit 99; }
done
(sleep 15 > /dev/null 2>&1 &) # stands in the same folder, like the other end of "bash uninstall.sh | tee uninstall.log"
exec bash "$script" "$@"
`;

let count = 0;
const scratch = (name: string) => {
  const dir = path.join(base, `${++count}`, name);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
};
const put = (file: string, content: string) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
};
function makePanel(dir: string) {
  put(path.join(dir, "package.json"), '{\n  "name": "emberhelm",\n  "private": true\n}\n');
  put(path.join(dir, "src/server/index.ts"), "");
  put(path.join(dir, "dist/server.cjs"), 'setInterval(() => {}, 1000); console.log("runs");');
  put(path.join(dir, "ecosystem.config.cjs"), "module.exports = { apps: [{ env: {\n        PORT: 6767,\n} }] };\n");
  put(path.join(dir, ".data/servers.json"), JSON.stringify([{ id: "one" }, { id: "two" }], null, 2));
  fs.mkdirSync(path.join(dir, "src/server"), { recursive: true });
  fs.copyFileSync(path.join(PROJECT_ROOT, "uninstall.sh"), path.join(dir, "uninstall.sh"));
  return dir;
}

type Program = { name: string; pm_cwd: string; pm_exec_path: string; args?: string[] };
const program = (name: string, pm_cwd: string, file: string, ...args: string[]): Program => ({ name, pm_cwd, pm_exec_path: file, args });

/** `containers`: "id|name|folder of its docker-compose.yml|its Compose project|image|a folder it has|…". `programs`: what PM2 runs, if it runs. `machine`: what lies outside the panel. */
async function uninstall(opts: { cwd: string; script?: string; args?: string[]; home?: string; env?: object; containers?: string[]; programs?: Program[]; machine?: string }) {
  const calls = path.join(base, `calls-${++count}`), containers = `${calls}-docker`, programs = `${calls}-pm2`;
  fs.writeFileSync(calls, "");
  fs.writeFileSync(containers, (opts.containers ?? []).map((line) => `${line}\n`).join(""));
  fs.writeFileSync(programs, JSON.stringify((opts.programs ?? []).map((pm2_env, i) => ({ name: pm2_env.name, pm_id: i + 1, pm2_env }))));
  const script = opts.script || looseScript(), source = fs.readFileSync(script, "utf8");
  assert.match(source, /^MACHINE=""$/m, "the script would look at this machine's own programs");
  fs.writeFileSync(script, source.replace(/^MACHINE=""$/m, () => `MACHINE="${opts.machine ?? scratch("machine")}"`));
  const child = spawn(bash!, ["-c", LAUNCHER, "launcher", ...(opts.args || [])], {
    cwd: opts.cwd,
    detached: process.platform !== "win32", // no controlling terminal, as under cron or CI
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      ...process.env, NON_INTERACTIVE: "", SUDO_USER: "", PM2_HOME: "", ...opts.env, BASE: base, STUBS: stubs, CALLS: calls, CONTAINERS: containers,
      PROGRAMS: programs, SCRIPT: script, FAKE_HOME: opts.home || scratch("home"),
    },
  });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  const code = await new Promise((resolve) => child.on("close", resolve));
  assert.notEqual(code, 99, output);
  const actions = fs.readFileSync(calls, "utf8").split("\n").filter(Boolean);
  const deleted = actions.filter((a) => /^(sudo )?rm -rf /.test(a)).map((a) => path.basename(a));
  /** What it says it left, in the words of the script. */
  const said = output.replace(/\x1b\[[0-9;]*m/g, "");
  return { code, output, said, actions: actions.filter((a) => !a.startsWith("getent ")), deleted };
}
/** A copy of the script that is not inside any panel. */
function looseScript() {
  const file = path.join(scratch("downloads"), "uninstall.sh");
  fs.copyFileSync(path.join(PROJECT_ROOT, "uninstall.sh"), file);
  return file;
}

const needsProc = { skip: process.platform !== "linux" && "needs /proc" };
type Ends = { after: (end: () => void) => void };
/** A program that only runs. Its first word is what the list of processes shows, or, with `real`, a program with its words. */
async function start(t: Ends, cwd: string, title: string | string[], { env = {}, stdin = "ignore" as StdioPipe | StdioNull } = {}) {
  const [file, ...words] = Array.isArray(title) ? title
    : [process.execPath, "-e", 'process.title = process.argv[1]; setInterval(() => {}, 1000); console.log("runs")', title];
  const child = spawn(file, words, { cwd, detached: true, env: { PATH: process.env.PATH, ...env }, stdio: [stdin, "pipe", "ignore"] });
  t.after(() => void child.kill("SIGKILL"));
  await new Promise((resolve) => child.stdout!.once("data", resolve));
  return { pid: child.pid!, ended: () => child.exitCode !== null || child.signalCode !== null };
}
/** The PM2 of a home folder with its saved list, running or not. */
async function pm2Of(t: Ends, home: string, saved: Program[], runs: boolean) {
  const folder = path.join(home, ".pm2"), list = path.join(folder, "dump.pm2");
  for (const file of [list, `${list}.bak`]) {
    put(file, JSON.stringify(saved, null, 2));
    fs.chmodSync(file, 0o600);
  }
  const daemon = runs ? (await start(t, home, `PM2 v7.1.4: God Daemon (${folder})`)).pid : 4_000_000;
  put(path.join(folder, "pm2.pid"), String(daemon));
  const names = (file: string) => JSON.parse(fs.readFileSync(file, "utf8")).map((p: Program) => p.name);
  return { list, names: () => [names(list), names(`${list}.bak`)] };
}
const pm2Calls = (run: { actions: string[] }) => run.actions.filter((a) => a.startsWith("pm2 "));

test("uninstaller", { skip, concurrency: 4 }, async (t) => {
  const all = [
    t.test("without a terminal it does nothing unless --force is given", async () => {
      const panel = makePanel(scratch("panel-a"));
      const run = await uninstall({ cwd: panel, script: path.join(panel, "uninstall.sh") });
      assert.deepEqual(run.actions, [], "it started uninstalling without asking");
      assert.notEqual(run.code, 0);
      assert.match(run.output, /--force/);
    }),

    t.test("--force removes the panel", async () => {
      const panel = makePanel(scratch("panel-b"));
      const run = await uninstall({ cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"] });
      assert.equal(run.code, 0, run.output);
      assert.deepEqual(run.deleted, ["panel-b"]);
    }),

    t.test("it ends the panel and its servers, and nothing else that has its place in the folder", needsProc, async (t) => {
      const panel = makePanel(scratch("the panel-e")), friend = makePanel(scratch("friend")), elsewhere = scratch("elsewhere");
      const world = (name: string, of = panel) => {
        const dir = path.join(of, ".data/servers", name);
        fs.mkdirSync(dir, { recursive: true });
        return dir;
      };
      const node = process.execPath, main = path.join(panel, "dist/server.cjs");
      const own = await Promise.all([
        start(t, panel, [node, "dist/server.cjs"]),
        start(t, elsewhere, [node, main]),
        start(t, elsewhere, `node ${main}`), // as PM2 shows it
        start(t, elsewhere, `node ${main}`.slice(0, -9), { env: { pm_exec_path: main } }), // and as it shows a long path
        start(t, world("one"), "java -jar server.jar", { env: { EMBERHELM_SERVER: "one 123" }, stdin: "pipe" }),
      ]);
      const others = {
        pm2: await start(t, panel, "PM2 v7.1.4: God Daemon (/root/.pm2)", { env: { pm_exec_path: main } }), // even if the panel started it, it looks after other people's programs too
        tmux: await start(t, panel, "tmux: server"), // with all sessions of whoever first typed tmux there
        tmuxAtAWorld: await start(t, world("one"), "tmux: server"),
        dockerd: await start(t, panel, "dockerd"),
        reader: await start(t, panel, ["tail", "-f", "dist/server.cjs"]),
        otherReader: await start(t, elsewhere, ["tail", "-f", main]),
        tunnel: await start(t, elsewhere, "playit-agent of somebody else"),
        friend: await start(t, friend, [node, "dist/server.cjs"]),
        serverOfAFriend: await start(t, world("one", friend), "java -jar server.jar", { env: { EMBERHELM_SERVER: "one 456" }, stdin: "pipe" }),
      };
      const run = await uninstall({ cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"] });
      assert.equal(run.code, 0, run.output);
      assert.doesNotMatch(run.output, /Killed/, "it ended a part of itself");
      await new Promise((resolve) => setTimeout(resolve, 100));
      assert.deepEqual(own.map((p) => p.ended()), own.map(() => true));
      assert.deepEqual(Object.entries(others).filter(([, p]) => p.ended()).map(([name]) => name), [], "these belong to somebody else");
      const said = [...run.said.matchAll(/\(process (\d+)\)/g)].map((m) => Number(m[1])).sort();
      assert.deepEqual(said, [others.tmux, others.tmuxAtAWorld, others.dockerd, others.reader].map((p) => p.pid).sort(), `it does not say what it left, or names parts of itself:\n${run.said}`);
      assert.deepEqual(run.actions.filter((a) => /^(pkill|lsof|fuser|xargs) /.test(a)), [], "these end whatever has a name or a port, whoever it belongs to");
    }),

    t.test("with a damaged list of servers it leaves a program that may not be one, and says so", needsProc, async (t) => {
      const panel = makePanel(scratch("panel-damaged")), dir = path.join(panel, ".data/servers/two");
      fs.mkdirSync(dir, { recursive: true });
      put(path.join(panel, ".data/servers.json"), '[{"id": "on');
      const [game, unknown] = await Promise.all([
        start(t, dir, "java -jar server.jar", { env: { EMBERHELM_SERVER: "two 123" }, stdin: "pipe" }),
        start(t, dir, "java -jar other.jar", { stdin: "pipe" }),
      ]);
      const run = await uninstall({ cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"] });
      assert.deepEqual([game.ended(), unknown.ended(), run.deleted], [true, false, ["panel-damaged"]]);
      assert.match(run.said, new RegExp(`java -jar other\\.jar.*process ${unknown.pid}\\b`));
    }),

    t.test("with PM2 running it takes out the panel's own programs, and the saved list keeps everybody else's", needsProc, async (t) => {
      const panel = makePanel(scratch("panel-f")), home = scratch("home");
      const programs = [
        program("emberhelm", panel, `${panel}/dist/server.cjs`),
        program("emberhelm-dev", panel, "/usr/bin/npm", "run", "dev"),
        program("emberhelm_playit_global", panel, `${panel}/.data/playit/playit-agent`),
        program("music-bot", "/home/sam/music-bot", "/home/sam/music-bot/index.js"),
        program("emberhelm-of-a-friend", `${panel}-of-a-friend`, `${panel}-of-a-friend/dist/server.cjs`),
        program("started-while-standing-there", panel, "/srv/shop/shop.js"),
      ];
      const pm2 = await pm2Of(t, home, [...programs, program("saved-but-not-running", "/srv/shop", "/srv/shop/night.js")], true);
      const run = await uninstall({ cwd: panel, home, script: path.join(panel, "uninstall.sh"), args: ["--force"], programs });
      assert.equal(run.code, 0, run.output);
      assert.deepEqual(pm2Calls(run), ["pm2 jlist", "pm2 delete 1", "pm2 delete 2", "pm2 delete 3"]);
      const rest = ["music-bot", "emberhelm-of-a-friend", "started-while-standing-there", "saved-but-not-running"];
      assert.deepEqual(pm2.names(), [rest, rest], "PM2 would start the panel again after a restart of the machine, or no longer start the others");
      assert.match(run.said, /started-while-standing-there/, "it does not say what it left");
    }),

    t.test("with PM2 switched off it does not start it, and other people's programs still start after a restart of the machine", needsProc, async (t) => {
      const panel = makePanel(scratch("panel off")), home = scratch("home"), sam = scratch("home-of-sam");
      const shop = { ...program("shop", "/srv/shop", "/srv/shop/shop.js"), env: { KEY: "kept" } };
      const main = program("emberhelm", panel, `${panel}/dist/server.cjs`);
      const [mine, theirs] = await Promise.all([pm2Of(t, home, [shop, main], false), pm2Of(t, sam, [main, shop], false)]);
      const run = await uninstall({ cwd: panel, home, script: path.join(panel, "uninstall.sh"), args: ["--force"], env: { SUDO_USER: "sam", HOME_OF_SAM: sam } });
      assert.deepEqual(pm2Calls(run), [], "any question to PM2 starts it");
      assert.deepEqual([mine.names(), theirs.names()], [[["shop"], ["shop"]], [["shop"], ["shop"]]]);
      assert.deepEqual(JSON.parse(fs.readFileSync(mine.list, "utf8")), [shop]);
      assert.equal(fs.statSync(mine.list).mode & 0o777, 0o600, "the list holds passwords of programs");
    }),

    t.test("a saved list that is damaged stays as it is", needsProc, async (t) => {
      const panel = makePanel(scratch("panel-g")), home = scratch("home");
      const pm2 = await pm2Of(t, home, [program("shop", "/srv/shop", "/srv/shop/shop.js"), program("emberhelm", panel, `${panel}/dist/server.cjs`)], false);
      fs.writeFileSync(pm2.list, `[{"name": "shop"}, {"pm_cwd": "${panel}`);
      const run = await uninstall({ cwd: panel, home, script: path.join(panel, "uninstall.sh"), args: ["--force"] });
      assert.equal(fs.readFileSync(pm2.list, "utf8"), `[{"name": "shop"}, {"pm_cwd": "${panel}`);
      assert.deepEqual(JSON.parse(fs.readFileSync(`${pm2.list}.bak`, "utf8")).map((p: Program) => p.name), ["shop"], "PM2 falls back to this one");
      assert.ok(run.said.includes(pm2.list), run.said);
    }),

    t.test("it removes the panel's own containers, and leaves those of others", async () => {
      const panel = makePanel(scratch("panel-h"));
      const run = await uninstall({
        cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"],
        containers: [
          `ours1|/emberhelm-server-one|||image1|${panel}/.data/servers/one`,
          `ours2|/emberhelm|${panel}|panel-h|image2|/var/run/docker.sock|${panel}/.data`,
          "shop|/mc-shop||||/srv/mc-shop",
          `friend|/emberhelm-server-two|||image1|${panel}-of-a-friend/.data/servers/two`,
          "moved|/emberhelm-server-one||||/somewhere/else/.data/servers/one",
          `backup|/backup-of-everything||||${panel}/.data|/srv`,
          "nothing|/no-folders||||",
        ],
      });
      assert.deepEqual(run.actions.filter((a) => /^docker (rm|stop|kill|image|network rm|compose|volume)/.test(a)),
        ["docker rm -f -v ours1", "docker rm -f -v ours2", "docker image rm image2", "docker network rm network-of-panel-h"]);
      assert.match(run.said, /backup-of-everything/, "it does not say what it left");
    }),

    ...[["nobody else uses it", "ours", ["docker network rm network-of-proxies"]], ["another copy has a server in it", "ours theirs", []]].map(([when, IN_NETWORK, removed]) => t.test(`the network between proxies and their servers ${removed!.length > 0 ? "goes" : "stays"} when ${when}`, async () => {
      const panel = makePanel(scratch("panel-n"));
      const run = await uninstall({
        cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"], env: { IN_NETWORK },
        containers: [`ours|/emberhelm-server-one|||image|${panel}/.data/servers/one`, `theirs|/emberhelm-server-two|||image|/srv/other/.data/servers/two`],
      });
      assert.deepEqual(run.actions.filter((a) => a.startsWith("docker network rm")), removed);
    })),

    t.test("Compose calls two copies in folders of the same name by one name, so what the other one runs stays", async () => {
      const panel = makePanel(scratch("emberhelm")), other = scratch("emberhelm");
      put(path.join(panel, "docker-compose.yml"), "services: {}\n");
      const run = await uninstall({
        cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"],
        containers: [`theirs|/emberhelm|${other}|emberhelm|image|${other}/.data`, `ours|/emberhelm-dev|${panel}|emberhelm|image|${panel}/.data`],
      });
      assert.deepEqual(run.actions.filter((a) => /^docker (rm|network rm|compose)/.test(a)), ["docker rm -f -v ours"]);
    }),

    t.test("a Docker that does not answer is not passed over in silence", async () => {
      const panel = makePanel(scratch("panel-i"));
      const run = await uninstall({ cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"], env: { SILENT_DOCKER: "1" } });
      assert.match(run.said, /Docker does not answer/);
    }),

    t.test("it never deletes the current folder when no panel is found", async () => {
      const cwd = scratch("my-documents");
      put(path.join(cwd, "thesis.txt"), "years of work");
      const run = await uninstall({ cwd, script: looseScript(), args: ["--force"] });
      assert.deepEqual(run.actions, []);
      assert.notEqual(run.code, 0);
    }),

    t.test("it does not mistake another PM2 project for the panel", async () => {
      const cwd = scratch("other-project");
      put(path.join(cwd, "ecosystem.config.cjs"), "");
      put(path.join(cwd, "src/server/index.ts"), "");
      put(path.join(cwd, "package.json"), '{ "name": "my-shop" }');
      const run = await uninstall({ cwd, script: looseScript(), args: ["--force"] });
      assert.deepEqual(run.actions, []);
      assert.notEqual(run.code, 0);
    }),

    t.test("run from another folder, it removes its own panel and not that folder", async () => {
      const panel = makePanel(scratch("panel-c"));
      const cwd = scratch("elsewhere");
      const run = await uninstall({ cwd, script: path.join(panel, "uninstall.sh"), args: ["--force"] });
      assert.deepEqual(run.deleted, ["panel-c"]);
    }),

    t.test("it refuses when the panel was unpacked straight into the home folder", async () => {
      const home = makePanel(scratch("home-with-panel"));
      const run = await uninstall({ cwd: home, home, script: path.join(home, "uninstall.sh"), args: ["--force"] });
      assert.deepEqual(run.actions, []);
      assert.notEqual(run.code, 0);
    }),

    t.test("the folder is named first, and another copy of the panel stays", async () => {
      const home = scratch("home");
      const panel = makePanel(scratch("panel-d"));
      makePanel(path.join(home, "emberhelm"));
      const run = await uninstall({ cwd: home, home, script: path.join(panel, "uninstall.sh"), args: ["--force"] });
      assert.deepEqual(run.deleted, ["panel-d"]);
      assert.match(run.output.slice(0, run.output.indexOf("Stopping the panel")), /panel-d/);
    }),

    t.test("which of several copies is meant, it does not guess", async () => {
      const home = scratch("home"), cwd = scratch("downloads");
      makePanel(path.join(home, "emberhelm"));
      makePanel(path.join(cwd, "emberhelm"));
      const run = await uninstall({ cwd, home, script: looseScript(), args: ["--force"] });
      assert.deepEqual([run.actions, run.code], [[], 1]);
      assert.match(run.said, /several copies/);
      for (const place of [home, cwd]) assert.ok(run.said.includes(path.join(place, "emberhelm")), run.said);
    }),

    t.test("worlds on another disk are not passed off as deleted", needsProc, async () => {
      const panel = makePanel(scratch("panel-k")), disk = scratch("disk"), link = path.join(scratch("links"), "panel");
      put(path.join(disk, "servers.json"), "[]");
      fs.rmSync(path.join(panel, ".data"), { recursive: true });
      fs.symlinkSync(disk, path.join(panel, ".data"));
      fs.symlinkSync(panel, link);
      fs.mkdirSync(path.join(disk, "servers/one"), { recursive: true });
      const containers = [`far|/emberhelm-server-one||||${disk}/servers/one`, `shop|/mc-shop||||${disk}/shop`];
      const run = await uninstall({ cwd: link, script: path.join(link, "uninstall.sh"), args: ["--force"], containers });
      assert.deepEqual([run.deleted, run.actions.filter((a) => a.startsWith("docker rm"))], [["panel-k"], ["docker rm -f -v far"]]);
      assert.ok(fs.existsSync(path.join(disk, "servers.json")));
      assert.ok(run.said.includes(disk), `it does not say that the worlds are still there:\n${run.said}`);
    }),

    t.test("a folder that cannot be deleted is not called deleted", async () => {
      const panel = makePanel(scratch("panel-l"));
      const machine = scratch("machine");
      put(path.join(machine, "usr/local/bin/emberhelm"), `exec bash "${panel}/install.sh" "$@"\n`);
      const run = await uninstall({ cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"], env: { STUBBORN: "1" }, machine });
      assert.notEqual(run.code, 0);
      assert.match(run.said, /command emberhelm.*could not be deleted|emberhelm could not be deleted/);
      assert.doesNotMatch(run.said, /Emberhelm is gone/);
      assert.ok(run.said.includes(panel));
    }),
  ];
  await Promise.all(all);

  for (const [whose, ours] of [["this copy", true], ["another copy", false]] as const) {
    await t.test(`the command and the web address of ${whose} ${ours ? "go" : "stay"}`, async () => {
      const machine = scratch("machine"), panel = makePanel(scratch("emberhelm mc panel")), other = path.join(machine, "opt/emberhelm mc panel");
      if (!ours) makePanel(other);
      const at = (file: string) => path.join(machine, file);
      put(at("usr/local/bin/emberhelm"), `#!/bin/bash\nexec bash "${ours ? panel : other}/install.sh" "$@"\n`);
      put(at("etc/nginx/sites-available/emberhelm"), `# Leads to the panel in ${ours ? panel : other}\nserver {\n    listen 80;\n    server_name panel.example.com;\n}\n`);
      fs.mkdirSync(at("etc/nginx/sites-enabled"), { recursive: true });
      fs.symlinkSync(at("etc/nginx/sites-available/emberhelm"), at("etc/nginx/sites-enabled/emberhelm"));
      const run = await uninstall({ cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"], machine });
      assert.equal(run.code, 0, run.output);
      const outside = run.actions.filter((a) => a.includes(machine) || a.startsWith("systemctl")).map((a) => a.replaceAll(`${machine}/`, "/"));
      assert.deepEqual(outside, ours ? [
        "rm -f /usr/local/bin/emberhelm", "rm -f /etc/nginx/sites-enabled/emberhelm /etc/nginx/sites-available/emberhelm", "systemctl reload nginx",
      ] : []);
      if (!ours) for (const left of [/command emberhelm.*emberhelm mc panel/, /panel\.example\.com.*emberhelm mc panel/]) assert.match(run.said, left);
    });
  }

  await t.test("a web address that somebody else has set up stays", async () => {
    const machine = scratch("machine"), panel = makePanel(scratch("panel-j"));
    put(path.join(machine, "etc/nginx/sites-available/emberhelm"), "server {\n    server_name panel.example.com;\n    proxy_pass http://127.0.0.1:6767;\n}\n");
    const run = await uninstall({ cwd: panel, script: path.join(panel, "uninstall.sh"), args: ["--force"], machine });
    assert.deepEqual(run.actions.filter((a) => a.includes("nginx")), []);
    assert.match(run.said, /panel\.example\.com was left/);
  });
});
