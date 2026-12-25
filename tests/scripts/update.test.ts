import test, { after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { PROJECT_ROOT, posixShell } from "../helpers/panel.ts";

/**
 * update.sh with real git, on a small practice panel with its own origin. PM2, npm, Docker and curl are stand-ins:
 * they write down what they were asked for and otherwise behave as far as the script can see like the real ones.
 */
const bash = posixShell("bash");
const skip = bash ? false : "needs bash";
const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "emberhelm-update-")));
after(() => fs.rmSync(base, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

const put = (file: string, content: string, mode?: number) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, { mode });
};
const own = (file: string) => fs.readFileSync(path.join(PROJECT_ROOT, file), "utf8");

const stubs = path.join(base, "stubs");
const note = 'echo "${0##*/} $*" >> "$STATE/calls"';
put(path.join(stubs, "sleep"), "#!/bin/sh\nexit 0\n", 0o755);
put(path.join(stubs, "sudo"), `#!/bin/bash\n${note}\n`, 0o755);
put(path.join(stubs, "npm"), `#!/bin/bash
echo "npm $* | NODE_ENV=\${NODE_ENV-unset}" >> "$STATE/calls"
while [ -e "$STATE/npm-takes-long" ]; do /bin/sleep 0.05; done
case "$1" in
  ci) [ -e "$STATE/npm-ci-fails" ] && { echo "npm ci can only install packages when package.json and package-lock.json are in sync"; exit 1; } ;;&
  ci|install) mkdir -p node_modules; cp src/server/index.ts node_modules/made-for ;;
  run) grep "does not build" src/web/App.tsx && { printf '    at step (/srv/build.js:%s:1)\\n' {1..20}; exit 1; }; mkdir -p dist; cp src/server/index.ts dist/server.cjs; cp index.html dist/index.html ;;
esac
true
`, 0o755);
put(path.join(stubs, "curl"), `#!/usr/bin/env node
const fs = require("fs"), { STATE } = process.env, port = /127\\.0\\.0\\.1:(\\d+)/.exec(process.argv.join(" "))?.[1];
const online = JSON.parse(fs.readFileSync(STATE + "/pm2.json", "utf8")).some((p) => p.pm2_env.status === "online" && p.pm2_env.env.PORT == port);
process.exit(online || fs.existsSync(STATE + "/answers-" + port) ? 0 : 7);
`, 0o755);
put(path.join(stubs, "docker"), `#!/bin/bash
${note}
case "$*" in
  ps*) cat "$STATE/containers" 2> /dev/null ;;
  *RestartCount*) echo 0 ;;
  *Size*) echo 500000000 ;;
  inspect*emberhelm-dev) echo "sha256:old-dev dev-image" ;;
  inspect*emberhelm) echo "sha256:old practice-image" ;;
  build*) [ ! -e "\${*: -1}/.env" ] || grep -q '^\\.env' "\${*: -1}/.dockerignore" || echo "the image gets .env" >> "$STATE/calls" ;;
  *"up -d"*) rm -f "$STATE/answers-6767"; grep -q "does not start" src/server/index.ts || touch "$STATE/answers-6767" ;;
esac
true
`, 0o755);
put(path.join(stubs, "df"), `#!/bin/bash
[ -e "$STATE/free" ] || exec /bin/df "$@"
echo "Filesystem 1M-blocks Used Available Capacity Mounted on"; echo "/dev/practice 40000 39910 $(cat "$STATE/free") 100% /"
`, 0o755);
put(path.join(stubs, "pm2"), `#!/usr/bin/env node
const fs = require("fs"), path = require("path"), { STATE } = process.env;
const [command, ...args] = process.argv.slice(2), file = STATE + "/pm2.json";
let list = JSON.parse(fs.readFileSync(file, "utf8"));
fs.appendFileSync(STATE + "/calls", "pm2 " + process.argv.slice(2).join(" ") + "\\n");
if (command === "jlist") console.log(">>>> In-memory PM2 is out-of-date, do:\\n>>>> $ pm2 update\\n" + JSON.stringify(list));
if (command === "stop") for (const p of list) if (args.includes(p.name)) p.pm2_env.status = "stopped";
if (command === "delete") {
  const found = list.some((p) => args.includes(p.name));
  list = list.filter((p) => !args.includes(p.name));
  if (!found) process.exitCode = 1;
}
if (command === "start") {
  const app = require(path.resolve(args[0])).apps.find((a) => a.name === args[args.indexOf("--only") + 1]);
  if (!app) process.exit(1);
  const script = app.script === "npm" ? "/usr/bin/npm" : path.resolve(app.script);
  const code = app.script === "npm" ? "" : fs.existsSync(script) ? fs.readFileSync(script, "utf8") : "does not start";
  if (code.includes("spoils the records")) fs.writeFileSync(".data/users.json", "in the format of a later version");
  const works = !code.includes("does not start") && fs.existsSync("node_modules/made-for"), log = STATE + "/errors.log";
  if (!works && !code.includes("without a word")) fs.appendFileSync(log, "Error: this is why\\n    at start (/srv/panel/dist/server.cjs:1:7)\\n");
  list.push({ name: app.name, pid: works ? 4242 : 0, pm2_env: {
    status: works ? "online" : "errored", restart_time: works ? 0 : 16, pm_cwd: process.cwd(), pm_exec_path: script, pm_err_log_path: log,
    env: { ...process.env, ...app.env },
  } });
}
fs.writeFileSync(file, JSON.stringify(list));
`, 0o755);

const LAUNCHER = `
unix() { cygpath -u "$1" 2>/dev/null || printf '%s' "$1"; }
stubs="$(unix "$STUBS")"; export HOME="$(unix "$FAKE_HOME")" PATH="$stubs:$PATH"
unset BASH_ENV ENV
for c in pm2 npm docker sudo curl sleep; do
  [ "$(command -v "$c")" = "$stubs/$c" ] || { echo "refusing: $c is not a stand-in"; exit 99; }
done
exec bash "$(unix "$SCRIPT")" "$@"
`;

// No name and no e-mail address: a server often has none set up for git.
const plainGit = { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: path.join(base, "no-git-config") };
const someone = ["-c", "user.name=practice", "-c", "user.email=practice@example.invalid"];
const git = (cwd: string, ...args: string[]) =>
  execFileSync("git", [...someone, ...args], { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, ...plainGit } }).trim();

/** An origin with version 1 in it, and a copy of that version which runs. Made once, then copied for every test. */
const template = path.join(base, "template");
const VERSION_1: Record<string, string> = {
  "package.json": '{\n  "name": "emberhelm",\n  "version": "1.0.0"\n}\n',
  "package-lock.json": '{\n  "lockfileVersion": 3\n}\n',
  "src/server/index.ts": "// version 1\n",
  "index.html": "<head>\n  <meta charset=\"utf-8\">\n  <title>Emberhelm</title>\n  <link rel=\"icon\">\n</head>\n<p>version 1</p>\n",
  "src/web/App.tsx": "version 1\n",
  "README.md": "How to use the panel\n",
  "docs/old page.md": "seldom read\n",
};
function makeTemplate() {
  const origin = path.join(template, "origin.git"), publisher = path.join(template, "publisher"), panel = path.join(template, "panel");
  fs.mkdirSync(template, { recursive: true });
  git(template, "init", "-q", "--bare", "-b", "main", origin);
  git(template, "clone", "-q", origin, publisher);
  for (const [file, content] of Object.entries(VERSION_1)) put(path.join(publisher, file), content);
  for (const file of ["update.sh", "ecosystem.config.cjs", "docker-compose.yml", ".dockerignore", ".gitignore", ".gitattributes"]) put(path.join(publisher, file), own(file));
  git(publisher, "checkout", "-q", "-B", "main");
  git(publisher, "add", "-A");
  git(publisher, "commit", "-q", "-m", "version 1");
  git(publisher, "push", "-q", "origin", "main");
  git(template, "clone", "-q", origin, panel);
  put(path.join(panel, "dist/server.cjs"), "// version 1\n");
  put(path.join(panel, "dist/index.html"), VERSION_1["index.html"]);
  put(path.join(panel, "node_modules/made-for"), "// version 1\n");
  put(path.join(panel, ".env"), "JWT_SECRET=practice\n");
  put(path.join(panel, ".data/users.json"), '["the owner"]');
  put(path.join(panel, ".data/.jwt_secret"), "practice");
  put(path.join(panel, ".data/servers/one/world/level.dat"), "years of building");
}

let count = 0;
function practice() {
  if (!fs.existsSync(template)) makeTemplate();
  const dir = path.join(base, `${++count}`), panel = path.join(dir, "panel"), state = path.join(dir, "state");
  fs.cpSync(template, dir, { recursive: true });
  for (const copy of ["panel", "publisher"]) git(path.join(dir, copy), "remote", "set-url", "origin", path.join(dir, "origin.git"));
  const read = (file: string) => fs.readFileSync(path.join(panel, file), "utf8");
  const pm2 = (): any[] => JSON.parse(fs.readFileSync(path.join(state, "pm2.json"), "utf8"));
  const runs = (programs: any[]) => put(path.join(state, "pm2.json"), JSON.stringify(programs));
  const program = (name: string, script: string, port: number, folder = panel) =>
    ({ name, pid: 7, pm2_env: { status: "online", restart_time: 0, pm_cwd: folder, pm_exec_path: script, pm_err_log_path: path.join(state, "errors.log"), env: { PORT: port } } });
  const main = (extra: object = {}) => program("emberhelm", path.join(panel, "dist/server.cjs"), 6767, (extra as any).folder);
  runs([main()]);

  return {
    dir, panel, state, read, pm2, runs, program, main,
    exists: (file: string) => fs.existsSync(path.join(panel, file)),
    write: (file: string, content: string) => put(path.join(panel, file), content),
    git: (...args: string[]) => git(panel, ...args),
    /** The programs PM2 has and how they are doing: "emberhelm online". */
    programs: () => pm2().map((p) => `${p.name} ${p.pm2_env.status}`).sort(),
    outcome: () => (fs.existsSync(path.join(panel, ".data/last_update.json")) ? JSON.parse(read(".data/last_update.json")) : null),
    /** Puts a new version on the origin. `false` deletes a file. */
    publish(name: string, files: Record<string, string | false>) {
      const publisher = path.join(dir, "publisher");
      for (const [file, content] of Object.entries(files)) {
        if (content === false) fs.rmSync(path.join(publisher, file));
        else put(path.join(publisher, file), content);
      }
      git(publisher, "add", "-A");
      git(publisher, "commit", "-q", "-m", name);
      git(publisher, "push", "-q", "origin", "main");
      return git(publisher, "rev-parse", "HEAD");
    },
    /** With an answer it runs on a terminal, where somebody types that. */
    async update(args: string[] = [], env: Record<string, string> = {}, answer?: string) {
      fs.writeFileSync(path.join(state, "calls"), "");
      const command = ["-c", LAUNCHER, "launcher", ...args];
      const child = spawn(answer ? "script" : bash!, answer ? ["-qec", 'exec bash -c "$LAUNCHER"', "/dev/null"] : command, {
        cwd: base, // not the panel's own folder: the command `emberhelm update` can be typed anywhere
        detached: process.platform !== "win32",
        stdio: ["pipe", "pipe", "pipe"],
        env: { ...process.env, ...plainGit, ...env, LAUNCHER, STUBS: stubs, STATE: state, SCRIPT: path.join(panel, "update.sh"), FAKE_HOME: path.join(dir, "home") },
      });
      child.stdin.end(answer);
      let output = "";
      child.stdout.on("data", (d) => (output += d));
      child.stderr.on("data", (d) => (output += d));
      const code = await new Promise((resolve) => child.on("close", resolve));
      assert.notEqual(code, 99, output);
      const calls = fs.readFileSync(path.join(state, "calls"), "utf8").split("\n").filter(Boolean);
      return { code, output: output.replace(/\x1b\[[0-9;]*m/g, ""), calls };
    },
  };
}
const VERSION_2 = {
  "package.json": VERSION_1["package.json"].replace("1.0.0", "2.0.0"),
  "src/server/index.ts": "// version 2\n",
  "index.html": VERSION_1["index.html"].replace("version 1", "version 2"),
  "src/web/App.tsx": "version 2\n",
};
const NAMED = VERSION_1["index.html"].replace("<title>Emberhelm</title>", "<title>Nether Hosting</title>");
type Practice = ReturnType<typeof practice>;

/** Nothing has happened to the panel: same commit, same build, and it was never stopped. */
function assertUntouched(p: Practice, run: { calls: string[]; output: string }, commit: string) {
  assert.equal(p.git("rev-parse", "HEAD"), commit, run.output);
  assert.equal(p.read("dist/server.cjs"), "// version 1\n");
  assert.equal(p.read("node_modules/made-for"), "// version 1\n");
  assert.deepEqual(p.programs(), ["emberhelm online"]);
  assert.deepEqual(run.calls.filter((c) => /^pm2 (stop|delete|start|restart)/.test(c)), [], "the panel was stopped");
  assert.equal(p.git("stash", "list"), "");
  assert.equal(p.git("worktree", "list").split("\n").length, 1, "the folder of the new version was left behind");
}

test("the panel's own update", { skip, concurrency: 6 }, async (t) => {
  const all: Array<[string, () => Promise<void>]> = [
    ["the new version is built while the old one runs, then takes its place", async () => {
      const p = practice(), from = p.git("rev-parse", "--short=7", "HEAD");
      const to = p.publish("version 2", VERSION_2).slice(0, 7);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal(p.read("src/server/index.ts"), "// version 2\n");
      assert.equal(p.read("dist/server.cjs"), "// version 2\n");
      assert.equal(p.read("node_modules/made-for"), "// version 2\n");
      assert.deepEqual(p.programs(), ["emberhelm online"]);
      const [built, stopped] = [run.calls.findIndex((c) => c.startsWith("npm run build")), run.calls.findIndex((c) => /^pm2 (stop|delete)/.test(c))];
      assert.ok(built >= 0 && built < stopped, `the panel was stopped before the new version was ready:\n${run.calls.join("\n")}`);
      const { at, ...outcome } = p.outcome();
      assert.deepEqual(outcome, { result: "updated", from: `1.0.0 (${from})`, to: `2.0.0 (${to})`, reason: "", details: "", aside: [] });
      assert.ok(Date.now() - Date.parse(at) < 60_000, at);
      assert.equal(p.git("status", "--porcelain"), "");
      assert.equal(p.git("worktree", "list").split("\n").length, 1);
      assert.deepEqual(fs.readdirSync(path.join(p.panel, ".backup")).filter((name) => !name.startsWith("emberhelm_backup_")), []);
    }],

    ["only the records are backed up, not worlds and not earlier backups", async () => {
      const p = practice();
      p.write(".backup/emberhelm_backup_older/.data/users.json", "from an earlier update");
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      const [backup] = fs.readdirSync(path.join(p.panel, ".backup")).filter((name) => !name.endsWith("older"));
      const kept = fs.readdirSync(path.join(p.panel, ".backup", backup), { recursive: true }).map(String).map((f) => f.replaceAll("\\", "/")).sort();
      assert.deepEqual(kept, [".data", ".data/.jwt_secret", ".data/users.json", ".env", "docker-compose.yml", "ecosystem.config.cjs"]);
      assert.equal(p.read(".backup/emberhelm_backup_older/.data/users.json"), "from an earlier update");
    }],

    ["nobody else on the machine can read the accounts that it backs up", async () => {
      if (process.platform === "win32") return; // it has rights of another kind
      const p = practice(), folder = path.join(p.panel, ".backup");
      fs.mkdirSync(folder);
      fs.chmodSync(folder, 0o755); // an earlier version left it like this
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal((fs.statSync(folder).mode & 0o777).toString(8), "700");
    }],

    ["with nothing new it says so and leaves the panel alone", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assertUntouched(p, run, commit);
      assert.equal(p.outcome().result, "unchanged");
      assert.ok(!run.calls.some((c) => c.startsWith("npm")), "it built the same version again");
    }],

    ["on a terminal it asks first, and a no leaves everything as it was", async () => {
      if (spawnSync("script", ["--version"]).status !== 0) return; // no terminal to be had here
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      p.write(".data/last_update.json", '{"result": "unchanged"}');
      p.publish("version 2", VERSION_2);
      const run = await p.update([], {}, "n\n");
      assert.match(run.output, /Update the panel\?/);
      assertUntouched(p, run, commit);
      assert.deepEqual(p.outcome(), { result: "unchanged" }, "the panel would tell of an update that nobody made");
      const again = await p.update([], {}, "\n");
      assert.equal(p.outcome().result, "updated", again.output);
    }],

    ["--force builds and starts the same version again", async () => {
      const p = practice();
      p.write("dist/server.cjs", "damaged");
      const run = await p.update(["--force"]);
      assert.equal(run.code, 0, run.output);
      assert.equal(p.read("dist/server.cjs"), "// version 1\n");
      assert.equal(p.outcome().result, "updated");
    }],

    ["own commits on top of the newest version are nothing new either", async () => {
      const p = practice();
      p.write("README.md", "How we use the panel\n");
      p.git("commit", "-q", "-am", "our own words");
      const commit = p.git("rev-parse", "HEAD");
      const run = await p.update();
      assert.equal(p.outcome().result, "unchanged", run.output);
      assertUntouched(p, run, commit);
    }],

    ["a failed download changes nothing and is not called a success", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      p.publish("version 2", VERSION_2);
      fs.renameSync(path.join(p.dir, "origin.git"), path.join(p.dir, "gone.git"));
      const run = await p.update();
      assert.notEqual(run.code, 0, run.output);
      assertUntouched(p, run, commit);
      assert.equal(p.outcome().result, "failed");
      assert.match(p.outcome().reason, /does not appear to be a git repository|not found|does not exist/i, "git's own words are missing");
    }],

    ["what git says arrives whole, whatever characters it holds", async () => {
      const p = practice();
      p.git("remote", "set-url", "origin", '/nowhere/a "quoted" back\\slash');
      const run = await p.update();
      assert.ok(p.outcome().reason.includes('/nowhere/a "quoted" back\\slash'), run.output);
      assert.match(p.outcome().details, /\n/);
    }],

    ["a secret in the address of the repository is not shown", async () => {
      const p = practice();
      p.git("remote", "set-url", "origin", "https://someone:hunter2@127.0.0.1:9/panel.git");
      const run = await p.update();
      assert.equal(p.outcome().result, "failed", run.output);
      assert.doesNotMatch(run.output + JSON.stringify(p.outcome()), /hunter2/);
    }],

    ["own commits next to new ones are refused in plain words", async () => {
      const p = practice();
      p.write("README.md", "How we use the panel\n");
      p.git("commit", "-q", "-am", "our own words");
      const commit = p.git("rev-parse", "HEAD");
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.notEqual(run.code, 0, run.output);
      assertUntouched(p, run, commit);
      assert.equal(p.outcome().result, "refused");
      assert.match(p.outcome().reason, /changes of its own/i);
    }],

    ["a copy with another history is refused", async () => {
      const p = practice();
      p.git("checkout", "-q", "--orphan", "other");
      p.git("commit", "-q", "-m", "from somewhere else");
      const commit = p.git("rev-parse", "HEAD");
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(p.outcome().result, "refused", run.output);
      assertUntouched(p, run, commit);
    }],

    ["a copy without git is refused", async () => {
      const p = practice();
      fs.rmSync(path.join(p.panel, ".git"), { recursive: true });
      const run = await p.update();
      assert.notEqual(run.code, 0, run.output);
      assert.equal(p.outcome().result, "refused");
      assert.deepEqual(p.programs(), ["emberhelm online"]);
    }],

    ["a version that does not build changes nothing", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      p.write("README.md", "How we use the panel\n");
      p.publish("version 2", { ...VERSION_2, "src/web/App.tsx": "does not build\n" });
      const run = await p.update();
      assert.notEqual(run.code, 0, run.output);
      assertUntouched(p, run, commit);
      assert.equal(p.read("README.md"), "How we use the panel\n");
      assert.equal(p.outcome().result, "failed");
      assert.equal(p.outcome().details, "does not build", "what the build said about it is missing, or lost in lines for programmers");
    }],

    ["npm install helps when npm ci refuses", async () => {
      const p = practice();
      put(path.join(p.state, "npm-ci-fails"), "");
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal(p.read("dist/server.cjs"), "// version 2\n");
    }],

    ["the build tools are installed although the panel runs in production", async () => {
      const p = practice();
      p.publish("version 2", VERSION_2);
      const run = await p.update([], { NODE_ENV: "production", PORT: "6767" });
      assert.equal(run.code, 0, run.output);
      const npm = run.calls.filter((c) => c.startsWith("npm"));
      assert.ok(npm.length >= 2 && npm.every((c) => c.endsWith("NODE_ENV=unset")), npm.join("\n"));
    }],

    ["a version that does not start goes away again, and everything is as before", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      p.write("README.md", "How we use the panel\n");
      p.write("ecosystem.config.cjs", own("ecosystem.config.cjs").replaceAll('"docker"', '"local"'));
      p.write("index.html", NAMED);
      put(path.join(p.state, "errors.log"), "Error: from last week\n");
      const before = p.read("ecosystem.config.cjs");
      p.publish("version 2", { ...VERSION_2, "src/server/index.ts": "does not start, spoils the records\n", "new-in-2.txt": "" });
      const run = await p.update();
      assert.notEqual(run.code, 0, run.output);
      assert.equal(p.git("rev-parse", "HEAD"), commit, run.output);
      assert.equal(p.read("src/server/index.ts"), "// version 1\n");
      assert.equal(p.read("dist/server.cjs"), "// version 1\n");
      assert.equal(p.read("node_modules/made-for"), "// version 1\n");
      assert.equal(p.read("README.md"), "How we use the panel\n");
      assert.equal(p.read("ecosystem.config.cjs"), before);
      assert.equal(p.read("index.html"), NAMED);
      assert.equal(p.read(".data/users.json"), '["the owner"]');
      assert.ok(!p.exists("new-in-2.txt"));
      assert.deepEqual(p.programs(), ["emberhelm online"]);
      assert.equal(p.git("stash", "list"), "");
      const { result, reason, details } = p.outcome();
      assert.equal(result, "failed");
      assert.match(reason, /1\.0\.0/, "it does not say which version runs now");
      assert.equal(details, "Error: this is why", "what the new version said before it gave up is missing, or mixed with older errors");
    }],

    ["old errors are not given as the reason when a new version says nothing", async () => {
      const p = practice();
      put(path.join(p.state, "errors.log"), "Error: from last week\n");
      p.publish("version 2", { ...VERSION_2, "src/server/index.ts": "does not start, without a word\n" });
      const run = await p.update();
      assert.equal(p.outcome().result, "failed", run.output);
      assert.equal(p.outcome().details, "");
    }],

    ["own changes are put aside under a name, and it says which", async () => {
      const p = practice();
      p.write("README.md", "How we use the panel\n");
      p.write("src/web/App.tsx", "our own page\n");
      p.git("rm", "-q", "docs/old page.md");
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal(p.read("README.md"), VERSION_1["README.md"]);
      assert.equal(p.read("src/web/App.tsx"), "version 2\n");
      assert.deepEqual(p.outcome().aside.sort(), ["README.md", "docs/old page.md", "src/web/App.tsx"]);
      assert.match(p.git("stash", "list"), /before the update/i);
      assert.equal(p.git("show", "stash@{0}:src/web/App.tsx"), "our own page");
      assert.match(run.output, /git stash/);
    }],

    ["an own file in the place of a new one is put aside too", async () => {
      const p = practice();
      p.write("docs/start here.md", "our own notes\n");
      p.write("unrelated.txt", "stays where it is\n");
      p.publish("version 2", { ...VERSION_2, "docs/start here.md": "the panel's words\n" });
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal(p.read("docs/start here.md"), "the panel's words\n");
      assert.equal(p.read("unrelated.txt"), "stays where it is\n");
      assert.deepEqual(p.outcome().aside, ["docs/start here.md"]);
    }],

    ["the port that somebody chose for this machine stays, next to what is new in that file", async () => {
      const p = practice();
      p.write("ecosystem.config.cjs", own("ecosystem.config.cjs").replace("PORT: 6767", "PORT: 7070"));
      p.runs([p.program("emberhelm", path.join(p.panel, "dist/server.cjs"), 7070)]);
      p.publish("version 2", { ...VERSION_2, "ecosystem.config.cjs": own("ecosystem.config.cjs").replace('max_memory_restart: "1G"', 'max_memory_restart: "3G"') });
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal(p.pm2()[0].pm2_env.env.PORT, 7070);
      assert.match(p.read("ecosystem.config.cjs"), /max_memory_restart: "3G"/, "the new version's own setting is missing");
      assert.deepEqual(p.outcome().aside, []);
      assert.equal(p.git("stash", "list"), "", "nothing of the person's own was put aside");
    }],

    // Earlier versions did that whenever the name was saved. Now the panel puts it into the page on its way out.
    ["the panel's name in its page is not somebody's own change, and does not hold on to the old page", async () => {
      const p = practice(), page = VERSION_1["index.html"].replace('<link rel="icon">', '<link rel="icon" href="/new.svg">');
      p.write("index.html", NAMED);
      p.publish("version 2", { ...VERSION_2, "index.html": page });
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal(p.read("index.html"), page);
      assert.equal(p.read("dist/index.html"), page);
      assert.deepEqual(p.outcome().aside, []);
      assert.equal(p.git("stash", "list"), "");
      assert.equal(p.git("status", "--porcelain"), "");
    }],

    ["anything else that was changed in the page is put aside like any own change", async () => {
      const p = practice();
      p.write("index.html", NAMED.replace("version 1", "our own words"));
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal(p.read("dist/index.html"), VERSION_2["index.html"]);
      assert.deepEqual(p.outcome().aside, ["index.html"]);
      assert.match(p.git("show", "stash@{0}:index.html"), /our own words/);
    }],

    ["another port in ecosystem.config.cjs is used and kept", async () => {
      const p = practice();
      p.write("ecosystem.config.cjs", own("ecosystem.config.cjs").replace("PORT: 6767", "PORT: 8080"));
      p.runs([p.program("emberhelm", path.join(p.panel, "dist/server.cjs"), 8080)]);
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal(p.pm2()[0].pm2_env.env.PORT, 8080);
    }],

    ["what npm did to package-lock.json is nobody's own change", async () => {
      const p = practice();
      p.write("package-lock.json", '{\n  "lockfileVersion": 3,\n  "peer": true\n}\n');
      p.publish("version 2", { ...VERSION_2, "package-lock.json": '{\n  "lockfileVersion": 3,\n  "new": true\n}\n' });
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.match(p.read("package-lock.json"), /"new"/);
      assert.deepEqual(p.outcome().aside, []);
      assert.equal(p.git("stash", "list"), "");
    }],

    ["a second start is turned away and does not disturb the first", async () => {
      const p = practice();
      const first = spawn(bash!, ["-c", "exec -a 'bash update.sh' tail -f /dev/null"], { stdio: "ignore" });
      try {
        p.write(".backup/update.lock", `${first.pid}\n`);
        p.publish("version 2", VERSION_2);
        const run = await p.update();
        assert.notEqual(run.code, 0, run.output);
        assert.match(run.output, /already running/i);
        assert.equal(p.outcome(), null, "it wrote over the outcome of the one that runs");
        assert.equal(p.read(".backup/update.lock"), `${first.pid}\n`);
        assert.equal(p.read("src/server/index.ts"), "// version 1\n");
      } finally {
        first.kill();
      }
    }],

    ["a lock that a power cut left behind does not block the next update", async () => {
      const p = practice();
      p.write(".backup/update.lock", `${process.pid}\n`); // alive, but no update
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.ok(!p.exists(".backup/update.lock"));
    }],

    ["an update that is killed while it builds is not taken for a success, and does not block the next one", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD"), wait = path.join(p.state, "npm-takes-long");
      put(wait, "");
      p.publish("version 2", VERSION_2);
      const first = p.update();
      while (!fs.readFileSync(path.join(p.state, "calls"), "utf8").includes("npm ci")) await new Promise((r) => setTimeout(r, 50));
      process.kill(Number(p.read(".backup/update.lock")), "SIGKILL");
      fs.rmSync(wait);
      const run = await first;
      assert.equal(p.outcome().result, "unfinished", run.output);
      assert.equal(p.git("rev-parse", "HEAD"), commit);
      assert.deepEqual(p.programs(), ["emberhelm online"]);
      const next = await p.update();
      assert.equal(p.outcome().result, "updated", next.output);
      assert.equal(p.read("dist/server.cjs"), "// version 2\n");
    }],

    ["an update that a power cut ended in the middle is undone before the next one", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      p.publish("version 2", VERSION_2);
      // As the disk looks after the old build was moved out of the way and before the new one is in place.
      p.write("README.md", "How we use the panel\n");
      p.git("stash", "push", "-q", "-m", "Before the update to 2.0.0", "--", "README.md");
      p.write(".backup/switch/commit", `${commit}\n`);
      p.write(".backup/switch/aside", `${p.git("rev-parse", "refs/stash")}\n`);
      p.git("fetch", "-q", "origin", "main");
      p.git("merge", "-q", "--ff-only", "FETCH_HEAD");
      for (const part of ["dist", "node_modules"]) fs.renameSync(path.join(p.panel, part), path.join(p.panel, ".backup/switch", part));
      p.write(".data/users.json", '["the owner", "somebody who came later"]');
      p.runs([{ ...p.main(), pm2_env: { ...p.main().pm2_env, status: "errored" } }]);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.equal(p.outcome().result, "updated");
      assert.match(p.outcome().from, /^1\.0\.0/);
      assert.equal(p.read("dist/server.cjs"), "// version 2\n");
      assert.deepEqual(p.outcome().aside, ["README.md"]);
      assert.equal(p.read(".data/users.json"), '["the owner", "somebody who came later"]', "old records were put over newer ones");
      assert.deepEqual(p.programs(), ["emberhelm online"]);
    }],

    ["a developer panel that ran before runs again, one that did not stays off", async () => {
      const p = practice(), dev = p.program("emberhelm-dev", "/usr/bin/npm", 3000);
      p.runs([p.main(), dev]);
      p.publish("version 2", VERSION_2);
      let run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.deepEqual(p.programs(), ["emberhelm online", "emberhelm-dev online"]);
      p.runs([p.main(), { ...dev, pm2_env: { ...dev.pm2_env, status: "stopped" } }]);
      run = await p.update(["--force"]);
      assert.equal(run.code, 0, run.output);
      assert.deepEqual(p.programs(), ["emberhelm online", "emberhelm-dev stopped"]);
    }],

    ["a panel that PM2 knows by another name comes back under the usual one", async () => {
      const p = practice();
      p.runs([p.program("our-panel", path.join(p.panel, "dist/server.cjs"), 6767), p.program("somebody-elses-bot", "/srv/bot/index.js", 9000, "/srv/bot")]);
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.deepEqual(p.programs(), ["emberhelm online", "somebody-elses-bot online"]);
    }],

    ["a panel that runs from another folder is not touched", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD"), other = path.join(p.dir, "live");
      fs.mkdirSync(other);
      p.runs([p.program("emberhelm", path.join(other, "dist/server.cjs"), 6767, other)]);
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.notEqual(run.code, 0, run.output);
      assertUntouched(p, run, commit);
      assert.equal(p.outcome().result, "refused");
      assert.ok(p.outcome().reason.includes(path.basename(other)), p.outcome().reason);
    }],

    ["a panel on another port than the file would start it on is refused", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      p.runs([p.program("emberhelm", path.join(p.panel, "dist/server.cjs"), 8080)]);
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assertUntouched(p, run, commit);
      assert.equal(p.outcome().result, "refused");
      assert.match(p.outcome().reason, /8080.*6767/);
    }],

    ["if something else holds the port, the old version comes back", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      put(path.join(p.state, "answers-6767"), "");
      p.write("README.md", "How we use the panel\n");
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(p.outcome().result, "failed", run.output);
      assert.equal(p.git("rev-parse", "HEAD"), commit);
      assert.equal(p.read("dist/server.cjs"), "// version 1\n");
      assert.equal(p.read("README.md"), "How we use the panel\n");
      assert.deepEqual(p.outcome().aside, []);
    }],

    ["PM2 is given neither the owner's first password nor what stands in .env, which would then never change again", async () => {
      const p = practice();
      p.write(".env", 'JWT_SECRET=practice\nDEFAULT_RUNTIME="docker"\n');
      p.publish("version 2", VERSION_2);
      const secret = { EMBERHELM_OWNER_USER: "boss", EMBERHELM_OWNER_PASS: "hunter2", DEFAULT_RUNTIME: "docker" };
      const run = await p.update([], secret);
      assert.equal(run.code, 0, run.output);
      assert.deepEqual(Object.keys(p.pm2()[0].pm2_env.env).filter((name) => name in secret), []);
      assert.equal(run.calls.filter((c) => c.startsWith("pm2 save")).length, 2, "PM2 still keeps the older list as a copy");
    }],

    ["nobody gets more rights, and nothing is installed on the machine", async () => {
      const p = practice();
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.equal(run.code, 0, run.output);
      assert.deepEqual(run.calls.filter((c) => c.startsWith("sudo")), []);
    }],

    ["on a disk that is nearly full it does not begin, and says how much is missing", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      put(path.join(p.state, "free"), "90");
      p.publish("version 2", VERSION_2);
      const run = await p.update();
      assert.notEqual(run.code, 0, run.output);
      assert.equal(p.outcome().result, "refused");
      assert.match(p.outcome().reason, /needs about \d{3} MB of free space for a while, and this disk has 90 MB left/);
      assert.equal(p.git("rev-parse", "HEAD"), commit);
      assert.deepEqual(run.calls.filter((c) => /^npm|^pm2 (stop|start|delete)/.test(c)), []);
      assert.deepEqual(p.programs(), ["emberhelm online"]);
    }],

    ["a panel in Docker gets a new image, and the old one back if that does not start", async () => {
      const p = practice(), commit = p.git("rev-parse", "HEAD");
      p.runs([]);
      const compose = (...containers: string[]) => put(path.join(p.state, "containers"), containers.map((line) => line.replace("here", p.panel) + "\n").join(""));
      compose("emberhelm-dev|running|here|practice", "emberhelm|running|here|practice");
      put(path.join(p.state, "answers-6767"), "");
      p.publish("version 2", VERSION_2);
      let run = await p.update();
      assert.equal(run.code, 0, run.output);
      const did = (pattern: RegExp) => run.calls.findIndex((c) => pattern.test(c));
      assert.ok(did(/^docker build .*practice-image/) >= 0 && did(/^docker build/) < did(/^docker compose .*up -d/), run.calls.join("\n"));
      assert.equal(did(/^the image gets \.env$/), -1, "everybody who gets the image has the key");
      assert.match(p.read("docker-compose.yml"), /^  JWT_SECRET: \$\{JWT_SECRET:-\}$/m, "a new key would end everybody's sign-in");
      assert.ok(did(/up -d --no-build emberhelm emberhelm-dev$/) >= 0 && did(/^docker tag .* dev-image$/) >= 0, "the developer panel stays the old one");
      assert.equal(p.outcome().result, "updated");

      const second = p.git("rev-parse", "HEAD");
      assert.notEqual(second, commit);
      p.publish("version 3", { "src/server/index.ts": "does not start\n" });
      compose("emberhelm-dev|exited|here|practice", "emberhelm|running|here|practice");
      put(path.join(p.panel, ".env"), "JWT_SECRET=practice\nJAVA_BIN=/opt/java\n"); // docker-compose.yml does not hand over the second one
      run = await p.update();
      assert.notEqual(run.code, 0, run.output);
      assert.ok(did(/^the image gets \.env$/) >= 0, "a setting that the panel had before is gone");
      assert.equal(p.git("rev-parse", "HEAD"), second);
      assert.ok(did(/^docker tag sha256:old practice-image$/) >= 0, run.calls.join("\n"));
      assert.equal(did(/emberhelm-dev/), -1, "a developer panel that was off was started");
      assert.ok(fs.existsSync(path.join(p.state, "answers-6767")), "the old panel does not run again");
      assert.ok(run.calls.findLastIndex((c) => /^docker rmi .*practice-image-next/.test(c)) > run.calls.findLastIndex((c) => /up -d/.test(c)), "the image that does not start stays on the disk");
      assert.equal(p.outcome().result, "failed");
    }],
  ];
  await Promise.all(all.map(([name, run]) => t.test(name, run)));
});
