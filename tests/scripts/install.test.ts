import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { PROJECT_ROOT, posixShell } from "../helpers/panel.ts";

/** Parts of install.sh, run on their own: as a whole it installs packages and changes the machine. */
const bash = posixShell("bash");
const script = fs.readFileSync(path.join(PROJECT_ROOT, "install.sh"), "utf8").replace(/\r\n/g, "\n");
const part = (name: string) => script.match(new RegExp(`^${name}\\(\\) \\{\\n[^]*?^\\}$`, "m"))?.[0] ?? `${name}() { echo "there is no ${name}" >&2; exit 98; }`;

/** The ports the firewall lets through, on a machine where these answer for SSH. */
function opened(machine: { sshd?: string; ss?: string; SSH_CONNECTION?: string }) {
  const run = spawnSync(bash!, ["-c", `
    ufw() { echo "ufw $*"; }; run_root() { "$@"; }
    sshd() { printf '%s' "$SSHD"; }; ss() { printf '%s' "$SS"; }
    has() { :; }
    ${part("ssh_ports")}
    ${part("configure_ufw_firewall")}
    exec 3>&1; ufw() { echo "ufw $*" >&3; }
    configure_ufw_firewall
  `], { encoding: "utf8", env: { ...process.env, SSHD: machine.sshd ?? "", SS: machine.ss ?? "", SSH_CONNECTION: machine.SSH_CONNECTION ?? "" } });
  assert.equal(run.status, 0, run.stderr);
  const calls = run.stdout.split("\n").filter(Boolean);
  const ssh = calls.filter((c) => /^ufw allow .*SSH/.test(c)).map((c) => c.split(" ")[2]);
  assert.ok(calls.indexOf("ufw --force enable") > calls.findIndex((c) => / allow .*SSH/.test(c)), "the way in is opened before the firewall is turned on");
  return ssh;
}

test("the firewall never closes the port by which the owner reaches the machine", { skip: bash ? false : "needs bash" }, () => {
  assert.deepEqual(opened({}), ["22/tcp"]);
  assert.deepEqual(opened({ sshd: "permitrootlogin no\nport 2222\nport 22\nx11forwarding yes\n" }), ["22/tcp", "2222/tcp"]);
  assert.deepEqual(opened({ SSH_CONNECTION: "203.0.113.7 51000 198.51.100.2 7022" }), ["22/tcp", "7022/tcp"]);
  // Where systemd opens the port for it, as on Ubuntu, and on another address family.
  assert.deepEqual(opened({ ss: [
    'LISTEN 0 4096 0.0.0.0:3322 0.0.0.0:* users:(("sshd",pid=900,fd=3),("systemd",pid=1,fd=60))',
    'LISTEN 0 4096 [::]:3323 [::]:* users:(("sshd",pid=900,fd=4),("systemd",pid=1,fd=61))',
    'LISTEN 0 511 *:8080 *:* users:(("node",pid=70,fd=20))',
  ].join("\n") + "\n" }), ["22/tcp", "3322/tcp", "3323/tcp"]);
});

test("before the firewall is turned on, it says which programs of others it would close off", { skip: bash ? false : "needs bash" }, () => {
  const { stdout } = spawnSync(bash!, ["-c", `run_root() { "$@"; }; ssh_ports() { printf '22\\n2222\\n'; }; ss() { printf '%s' "$SS"; }\n${part("would_close")}\nwould_close`], { encoding: "utf8", env: { ...process.env, SS: [
    "LISTEN 0 511 0.0.0.0:22 0.0.0.0:*", "LISTEN 0 511 [::]:2222 [::]:*", "LISTEN 0 511 *:6767 *:*", "LISTEN 0 511 *:6868 *:*", "LISTEN 0 511 0.0.0.0:443 0.0.0.0:*",
    "LISTEN 0 511 *:25570 *:*", "LISTEN 0 511 127.0.0.1:5432 0.0.0.0:*", "LISTEN 0 511 127.0.0.53%lo:53 0.0.0.0:*", "LISTEN 0 511 [::1]:6010 [::]:*",
    "LISTEN 0 511 0.0.0.0:8080 0.0.0.0:*", "LISTEN 0 511 [::]:8080 [::]:*", "LISTEN 0 511 *:3000 *:*",
  ].join("\n") + "\n" } });
  assert.deepEqual(stdout.trim().split("\n"), ["3000", "8080"]);
});

test("only a domain gets into the settings of the web server", { skip: bash ? false : "needs bash" }, () => {
  const accepted = (name: string) => spawnSync(bash!, ["-c", `${script.match(/^is_domain\(\).*$/m)![0]}\nis_domain "$1"`, "bash", name]).status === 0;
  for (const name of ["panel.example.com", "a.b", "panel.203.0.113.7.sslip.io", "xn--mnchen-3ya.de", "play-now.example.co.uk"]) assert.ok(accepted(name), name);
  for (const name of ["", "example", "203.0.113.7", "a.com;", "a.com { }", "a.com\nlisten 81", "-a.com", "a..com", "https://a.com", "a.com/x", `${"a".repeat(250)}.com`]) assert.ok(!accepted(name), JSON.stringify(name));
});

test("a yes is a yes, and everything else and no terminal are a no", { skip: bash ? false : "needs bash" }, () => {
  const said = (typed: string, terminal = "1") => spawnSync(bash!, ["-c", `TERMINAL=${terminal}; exec 3<&0\n${part("ask")}\n${part("yes_to")}\nyes_to "Sure?"`], { input: typed }).status === 0;
  for (const typed of ["y\n", "Y\n", "yes\n"]) assert.ok(said(typed), typed);
  for (const typed of ["\n", "n\n", "no\n", "yellow\n", ""]) assert.ok(!said(typed), typed);
  assert.ok(!said("y\n", '""'));
});

test("a script that arrives cut off does nothing", { skip: bash ? false : "needs bash" }, (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "emberhelm-install-"));
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  // What is not a function comes to pass while the script arrives, so that has to be harmless. The last line starts everything.
  assert.equal(script.trimEnd().split("\n").at(-1), 'main "$@"');
  const { stdout, status } = spawnSync(bash!, ["-s"], { cwd: folder, encoding: "utf8", input: script.trimEnd().split("\n").slice(0, -1).join("\n") + "\n" });
  assert.deepEqual([stdout, status, fs.readdirSync(folder)], ["", 0, []]);
});

test("how servers run is written into .env, where every way to start the panel finds it, and the rest there stays", { skip: bash ? false : "needs bash" }, (t) => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "emberhelm-install-")), env = path.join(folder, ".env");
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }));
  const run = (code: string) => {
    const { status, stderr } = spawnSync(bash!, ["-c", code], { cwd: folder, encoding: "utf8" });
    assert.equal(status, 0, stderr);
    return fs.readFileSync(env, "utf8");
  };
  const settings = (runtime: string) => {
    const written = run(`${part("put_setting")}\n${part("setup_node_env")}\nsetup_node_env ${runtime}`);
    return ["DEFAULT_RUNTIME", "ENABLE_DOCKER", "JWT_SECRET"].map((name) => written.match(new RegExp(`^${name}=.*$`, "gm")));
  };
  fs.writeFileSync(env, fs.readFileSync(path.join(PROJECT_ROOT, ".env.example"), "utf8").replace(/^JWT_SECRET=.*$/m, 'JWT_SECRET="kept"'));
  assert.deepEqual(settings("local"), [['DEFAULT_RUNTIME="local"'], ['ENABLE_DOCKER="false"'], ['JWT_SECRET="kept"']]);
  assert.deepEqual(settings("docker"), [['DEFAULT_RUNTIME="docker"'], ['ENABLE_DOCKER="true"'], ['JWT_SECRET="kept"']]);

  fs.writeFileSync(env, "PUBLIC_HTTPS_URL=https://panel.example.com"); // without a line break at its end
  assert.match(run(`${part("put_setting")}\n${part("ensure_env_file")}\nensure_env_file`), /^PUBLIC_HTTPS_URL=https:\/\/panel\.example\.com\nJWT_SECRET="\w{64}"\n$/);
});

test("the command works on the panel it belongs to, wherever it is typed", { skip: bash ? false : "needs bash" }, (t) => {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "emberhelm-install-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const panel = (folder: string) => {
    fs.mkdirSync(path.join(root, folder, "src/server"), { recursive: true });
    for (const file of ["package.json", "src/server/index.ts"]) fs.writeFileSync(path.join(root, folder, file), "");
    fs.writeFileSync(path.join(root, folder, "install.sh"), `REPO_NAME=emberhelm; DEFAULT_INSTALL_DIR="${root}/opt"\n${part("locate_or_clone_repo")}\nlocate_or_clone_repo; cd "$WORK_DIR"; pwd -P\n`);
  };
  panel("srv/mine");
  panel("home/emberhelm");
  const script = path.join(root, "srv/mine/install.sh");
  const from = (folder: string, args: string[], input?: string) => spawnSync(bash!, args, { cwd: path.join(root, folder), encoding: "utf8", input }).stdout.trim().split("\n").at(-1);
  assert.equal(from("home", [script]), path.join(root, "srv/mine"), "uninstalling here would delete the worlds of the other copy");
  assert.equal(from("home/emberhelm", [script]), path.join(root, "srv/mine"));
  // Straight from the web, the script lies nowhere.
  assert.equal(from("home", [], fs.readFileSync(script, "utf8")), path.join(root, "home/emberhelm"));
});

test("programs of others stay on the list that PM2 starts after a restart of the machine", { skip: bash ? false : "needs bash" }, (t) => {
  const home = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "emberhelm-install-"))), folder = path.join(home, "panel");
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  fs.mkdirSync(folder);
  const program = (name: string, pm_cwd: string, extra: object = {}) => ({ name, pm_cwd, ...extra });
  const updater = fs.readFileSync(path.join(PROJECT_ROOT, "update.sh"), "utf8").replace(/\r\n/g, "\n");
  assert.ok(updater.includes(part("save_programs")), "update.sh does it in the same way");
  const save = (saved: object[] | string | null, running: object[]) => {
    fs.rmSync(path.join(home, "dump.pm2"), { force: true });
    if (saved) for (const file of ["dump.pm2", "dump.pm2.bak"]) fs.writeFileSync(path.join(home, file), typeof saved === "string" ? saved : JSON.stringify(saved));
    fs.writeFileSync(path.join(home, "running"), JSON.stringify(running));
    const run = spawnSync(bash!, ["-c", `
      run_pm2() { [ "$1" = save ] || exit 9; [ ! -f "$PM2_HOME/dump.pm2" ] || cp "$PM2_HOME/dump.pm2" "$PM2_HOME/dump.pm2.bak"; cp "$PM2_HOME/running" "$PM2_HOME/dump.pm2"; }
      ${part("save_programs")}
      save_programs`], { cwd: folder, encoding: "utf8", env: { ...process.env, PM2_HOME: home } });
    assert.equal(run.status, 0, run.stderr);
    return ["dump.pm2", "dump.pm2.bak"].map((file) => JSON.parse(fs.readFileSync(path.join(home, file), "utf8")));
  };
  const ours = program("emberhelm", folder), shop = program("shop", "/srv/shop", { env: { PORT: "80" } });
  // PM2 was switched off, so of the saved ones only the panel runs.
  for (const list of save([program("emberhelm", folder, { password: "in plain text" }), program("emberhelm-dev", folder), shop], [ours])) assert.deepEqual(list, [ours, shop]);
  for (const list of save([program("emberhelm", "/opt/another-copy"), shop], [ours])) assert.deepEqual(list, [ours, shop], "the former panel, which this one replaces, would take the port from it");
  for (const list of save([shop], [ours, { ...shop, env: { PORT: "81" } }])) assert.deepEqual(list, [ours, { ...shop, env: { PORT: "81" } }], "one that runs is saved as it is now");
  for (const list of save(null, [ours])) assert.deepEqual(list, [ours]);
  for (const list of save("damaged", [ours])) assert.deepEqual(list, [ours]);
});
