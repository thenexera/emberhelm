#!/bin/bash
# Removes the panel with its servers, containers and programs:   bash uninstall.sh [--force]
#
# What else runs on this machine is left alone, and what could not be removed is said at the end.
# --force does not ask first.

[ -n "$BASH_VERSION" ] || exec bash "$0" "$@"

GREEN='\033[38;5;48m'
CYAN='\033[38;5;51m'
YELLOW='\033[38;5;220m'
AMBER='\033[38;5;214m'
RED='\033[38;5;196m'
BOLD='\033[1m'
NC='\033[0m'
[ -t 1 ] || GREEN="" CYAN="" YELLOW="" AMBER="" RED="" BOLD="" NC=""   # in a file they would only be in the way

# What the installer puts outside the panel's folder begins with this. It is empty; only the tests put a folder of their own here.
MACHINE=""

# Capture original calling directory and panel root
ORIGINAL_CALL_DIR="$(pwd)"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]:-$0}")" 2>/dev/null && pwd -P)"

# This script deletes whole folders, so only accept one that is certainly the panel.
is_panel_dir() {
    [ -f "$1/src/server/index.ts" ] && grep -qE '"name": *"emberhelm"' "$1/package.json" 2>/dev/null
}

# Never delete /, a top-level folder or anyone's home folder, even if the panel was unpacked there.
is_protected_dir() {
    [ "$1" = "$REAL_HOME" ] && return 0
    getent passwd 2>/dev/null | awk -F: '$3 >= 1000 { print $6 }' | grep -qxF -- "$1" && return 0  # with sudo, $HOME is that of root
    case "$1" in
        /?*/?*/?*) return 1 ;;         # e.g. /home/sam/emberhelm
        /home/*|/Users/*) return 0 ;;  # e.g. /home/sam
        /?*/?*) return 1 ;;            # e.g. /opt/emberhelm
        *) return 0 ;;                 # e.g. / or /opt
    esac
}
REAL_HOME="$(cd "$HOME" 2>/dev/null && pwd -P)"

# The panel this script lies in, or the one it was called from. When neither is one, the panel in the usual locations, if there is only one.
PANEL_ROOT=""
for cand in "$SCRIPT_DIR" "$ORIGINAL_CALL_DIR"; do
    if is_panel_dir "$cand"; then
        PANEL_ROOT="$(cd "$cand" && pwd -P)"
        break
    fi
done
if [ -z "$PANEL_ROOT" ]; then
    PANEL_ROOT="$(for cand in "$ORIGINAL_CALL_DIR/emberhelm" "/opt/emberhelm" "$HOME/emberhelm"; do
        is_panel_dir "$cand" && (cd "$cand" && pwd -P)
    done | sort -u)"
    case "$PANEL_ROOT" in *$'\n'*)
        echo "There are several copies of Emberhelm here. Nothing was changed." >&2
        echo "Run the uninstall.sh in the folder of the one that is to go:" >&2
        echo "$PANEL_ROOT" >&2
        exit 1 ;;
    esac
fi

if [ -z "$PANEL_ROOT" ]; then
    echo "Emberhelm was not found here or in the usual locations. Nothing was changed." >&2
    echo "Run this script from inside the panel folder." >&2
    exit 1
fi
if is_protected_dir "$PANEL_ROOT"; then
    echo "The panel is installed directly in $PANEL_ROOT, which may hold other files. Nothing was changed." >&2
    echo "Remove the panel's own files from that folder by hand." >&2
    exit 1
fi

# Whoever may not end the panel would remove only half of it.
if [ "$(id -u)" != 0 ]; then
    BELONGS_TO_ME=1
    [ -O "$PANEL_ROOT" ] || BELONGS_TO_ME=""
    while read -r uid command; do
        case "$command" in "node $PANEL_ROOT/dist/server.cjs"*) [ "$uid" = "$(id -u)" ] || BELONGS_TO_ME="" ;; esac
    done < <(ps -eo uid=,args= 2>/dev/null)
    if [ -z "$BELONGS_TO_ME" ]; then
        echo "The panel in $PANEL_ROOT belongs to another user of this machine. Nothing was changed." >&2
        echo "To uninstall it as root, run: sudo bash \"$PANEL_ROOT/uninstall.sh\"" >&2
        exit 1
    fi
fi

# Deleting the folder would also empty a disk or a shared folder that is mounted inside it.
while read -r _ place _; do
    place="$(printf '%b' "$place")"  # a space is written as \040 there
    case "$place" in "$PANEL_ROOT"/*)
        echo "$place is a disk or a shared folder of its own. Uninstalling would empty it, so nothing was changed." >&2
        echo "Unmount it first, then run this script again." >&2
        exit 1 ;;
    esac
done < <(cat /proc/self/mounts 2>/dev/null)

# Whether a path lies in the panel's folder, also when it is written by way of a link.
in_panel() {
    case "$1/" in "$PANEL_ROOT"/*) return 0 ;; esac
    case "$(readlink -f "$1" 2>/dev/null)/" in "$PANEL_ROOT"/*) return 0 ;; esac
    return 1
}

run_pm2() {
    if command -v pm2 > /dev/null 2>&1; then
        pm2 "$@"
    elif [ -x "/usr/local/bin/pm2" ]; then
        /usr/local/bin/pm2 "$@"
    elif [ -x "$PANEL_ROOT/node_modules/.bin/pm2" ]; then
        "$PANEL_ROOT/node_modules/.bin/pm2" "$@"
    else
        return 1
    fi
}

get_docker_cmd() {
    if docker info > /dev/null 2>&1; then
        echo "docker"
    elif command -v sudo > /dev/null 2>&1 && sudo docker info > /dev/null 2>&1; then
        echo "sudo docker"
    else
        echo "docker"
    fi
}

# The steps run with their output hidden. What a step does not take away, it says with `left`, and that is shown at the end.
LEFT=()
UNFINISHED=""
left() { echo "LEFT $1"; }

# Runs a part that takes a while:   step "What it does" command…
step() {
    local text=$1 log line wheel='|/-\' turn=0 before=${#LEFT[@]}; shift
    log=$(mktemp) || log=/dev/null
    ("$@") > "$log" 2>&1 &
    local pid=$!
    while [ -t 1 ] && kill -0 "$pid" 2> /dev/null; do
        printf "\r  ${CYAN}%s${NC} %s" "${wheel:turn++%4:1}" "$text"
        sleep 0.2
    done
    wait "$pid" || UNFINISHED=1
    while IFS= read -r line; do LEFT+=("${line#LEFT }"); done < <(grep '^LEFT ' "$log" 2> /dev/null)
    [ ! -t 1 ] || printf "\r"
    if [ "${#LEFT[@]}" -eq "$before" ]; then echo -e "  ${GREEN}✓${NC} $text"; else echo -e "  ${YELLOW}!${NC} $text, but not all of it"; fi
    [ ! -f "$log" ] || rm -f "$log"
}

echo -e "
  ${BOLD}This deletes Emberhelm for good${NC}

    ${CYAN}$PANEL_ROOT${NC}

  Its servers stop, and all their worlds, plugins, settings and backups are deleted.
  There is no way to get them back.
"
if [ "$1" != "-y" ] && [ "$1" != "--force" ] && [ "$NON_INTERACTIVE" != "true" ]; then
    # The installer's menu may run with a pipe as input (curl | bash), so ask on the terminal itself.
    if [ ! -t 0 ]; then
        if ! (exec < /dev/tty) 2>/dev/null; then
            echo "No terminal to ask for confirmation. Nothing was changed." >&2
            echo "To uninstall and delete all worlds and backups without asking, run: bash uninstall.sh --force" >&2
            exit 1
        fi
        exec < /dev/tty
    fi
    echo -ne "  ${AMBER}›${NC} Type ${BOLD}delete${NC} to go on, or press Enter to keep everything: "
    read -r CONFIRM
    if [ "$CONFIRM" != "delete" ]; then
        echo -e "\n  ${GREEN}✓${NC} Nothing was changed.\n"
        exit 0
    fi
    echo
fi

# The panel goes first: while it runs, it starts servers again that have stopped by themselves.
# Step 1: what PM2 runs of the panel: the panel, the developer panel and the tunnels. Every user has a PM2 of their own, so this looks at the
# one of this user, of whoever typed sudo, of the owner of the folder, and at each one that runs.
pm2_folders() {
    local user home
    {
        echo "${PM2_HOME:-$HOME/.pm2}"
        for user in "$SUDO_USER" "$(stat -c %U "$PANEL_ROOT" 2>/dev/null)"; do
            home="$(getent passwd "$user" 2>/dev/null | cut -d: -f6 | head -n 1)"
            [ -z "$user" ] || [ -z "$home" ] || echo "$home/.pm2"
        done
        ps -eo args= 2>/dev/null | sed -n 's/^PM2 .*God Daemon (\(.*\)) *$/\1/p'
    } | sort -u
}
# The process of the PM2 in this folder, if it runs. PM2 itself is not asked: every question starts it.
pm2_process() {
    local pid
    pid="$(cat "$1/pm2.pid" 2>/dev/null)"
    case "$(ps -o args= -p "${pid:-0}" 2>/dev/null)" in *"God Daemon"*) echo "$pid" ;; esac
}
# With sudo, the node and pm2 of the user who installed them are often not on the path.
while IFS= read -r folder; do
    for dir in "$(dirname "$(readlink "/proc/$(pm2_process "$folder")/exe" 2>/dev/null)")" "${folder%/.pm2}"/.nvm/versions/node/*/bin; do
        case "$dir" in /*) [ ! -x "$dir/node" ] || PATH="$PATH:$dir" ;; esac
    done
done < <(pm2_folders)

# Which of PM2's programs are the panel's: those that lie in its folder, and those that run its package.json, as "npm run dev" does. A program
# of somebody who only stood in the folder when starting it is not one of them.
OURS_IN_PM2='
    const fs = require("fs"), path = require("path"), [folder, ...files] = process.argv.slice(1);
    const real = (file) => { try { return fs.realpathSync(file); } catch { return String(file); } };
    const inside = (file) => `${real(file)}/`.startsWith(`${folder}/`);
    const runsOurPackage = (program, words) => /^(npm|npx|tsx|yarn|pnpm)/.test(program) || (/^(node|bash|sh)$/.test(program) && /npm|tsx|server\.(cjs|ts)/.test(words));
    const ours = (p) => inside(p.pm_exec_path) || (inside(p.pm_cwd) && runsOurPackage(path.basename(String(p.pm_exec_path)), [p.args].flat().join(" ")));
'
panel_programs() {
    run_pm2 jlist 2>/dev/null | node -e "$OURS_IN_PM2"'
        const list = /^\[(\{[^]*|\])/m.exec(fs.readFileSync(0, "utf8"));
        for (const { pm_id, name, pm2_env: p } of JSON.parse(list ? list[0] : "[]")) {
            if (ours(p)) console.log(pm_id);
            else if (inside(p.pm_cwd)) console.error(`LEFT The program ${name} in PM2 was started in the panel'"'"'s folder, but is not a part of the panel, so it was left.`);
        }
    ' "$PANEL_ROOT"
}
# PM2 starts the programs of its saved list after a restart of the machine, and those of the list before when it cannot read that one. "pm2 save"
# would also write down what others only started for a while, and with PM2 switched off it would save an empty list.
forget_saved_programs() {
    if ! command -v node > /dev/null 2>&1; then
        ! grep -qsF "$PANEL_ROOT/" "$@" || left "PM2 still has the panel in its saved list, because Node.js, which is needed to change it, was not found: $1"
        return
    fi
    node -e "$OURS_IN_PM2"'
        for (const file of files.filter((file) => fs.existsSync(file))) {
            const say = (why) => console.log(`LEFT PM2 may still have the panel in its saved list, which ${why}: ${file}`);
            try {
                const target = fs.realpathSync(file), text = fs.readFileSync(target, "utf8");
                let list;
                try { list = JSON.parse(text); } catch {}
                if (!Array.isArray(list)) { if (text.includes(folder)) say("is damaged and was left as it is"); continue; }
                const others = list.filter((p) => !ours(p));
                if (others.length === list.length) continue;
                const { mode, uid, gid } = fs.statSync(target), next = `${target}.next`;
                fs.writeFileSync(next, JSON.stringify(others, null, 2), { mode: 0o600 });
                fs.chownSync(next, uid, gid);
                fs.chmodSync(next, mode & 0o777);
                fs.renameSync(next, target);
            } catch (err) { say(`could not be changed (${err.message})`); }
        }
    ' "$PANEL_ROOT" "$@"
}
remove_programs() {
    local folder id
    while IFS= read -r folder <&3; do
        if [ -n "$(pm2_process "$folder")" ]; then
            for id in $(PM2_HOME="$folder" panel_programs); do PM2_HOME="$folder" run_pm2 delete "$id"; done
        fi
        forget_saved_programs "$folder/dump.pm2" "$folder/dump.pm2.bak"
    done 3< <(pm2_folders)
    return 0
}
step "Stopping the panel and its tunnels" remove_programs

# Step 2: what else runs of the panel: one that was started by hand, and servers without Docker.
words_of() { tr '\0' '\n' < "/proc/$1/$2"; } 2>/dev/null
# Sets KIND to "ours" for the panel and its servers. Whatever else has its place in the folder is "unclear": it can be somebody's shell or
# editor, or a tmux with all their sessions, which stays where it was first started.
look_at() {
    local pid=$1 command environment place file word mark i server=""
    KIND=""
    command="$(words_of "$pid" cmdline)"
    [ -n "$command" ] || return 0                         # a part of the kernel
    case "$command" in *"God Daemon"*) return 0 ;; esac   # PM2 itself, which other people's programs need
    [ "$(readlink "/proc/$pid/ns/pid" 2>/dev/null)" = "$(readlink /proc/self/ns/pid)" ] || return 0  # in a container, where the same path is another folder
    place="$(readlink "/proc/$pid/cwd" 2>/dev/null)"
    environment=$'\n'"$(words_of "$pid" environ)"

    # PM2 writes the file of its program into the environment, and all that the panel starts inherits it.
    file="${environment#*$'\n'pm_exec_path=}"
    if [ "$file" != "$environment" ] && in_panel "${file%%$'\n'*}"; then KIND="ours"; return 0; fi
    case "$(readlink "/proc/$pid/exe" 2>/dev/null)" in */node | */node\ * | */nodejs)
        while IFS= read -r word; do
            word="${word#node }"  # PM2 shows "node <file>" as one word
            case "$word" in /*) ;; *) word="$place/$word" ;; esac
            case "$(readlink -f "$word" 2>/dev/null)" in "$PANEL_ROOT/dist/server.cjs" | "$PANEL_ROOT/src/server/index.ts") KIND="ours"; return 0 ;; esac
        done <<< "$command" ;;
    esac

    # The panel marks its servers.
    for i in "${!SERVER_FOLDERS[@]}"; do
        case "$place/" in "${SERVER_FOLDERS[$i]}"/*) server="${SERVER_IDS[$i]}" ;; esac
    done
    mark="${environment#*$'\n'EMBERHELM_SERVER=}"
    if [ -n "$server" ] && [ "$mark" != "$environment" ]; then
        KIND="ours"
    elif [ -n "$server" ] || in_panel "$place"; then
        KIND="unclear"
        SAYS="${command//$'\n'/ }"
    fi
}
end_processes() {
    local keep=" " pid=$BASHPID parent group own_group folder ours unclear KIND SAYS SERVER_IDS=() SERVER_FOLDERS=()
    own_group="$(ps -o pgid= -p "$pid" 2>/dev/null | tr -d ' ')"
    # Not whatever started this script: a shell in the panel's folder, for example.
    while [ "${pid:-0}" -gt 1 ] 2>/dev/null; do
        keep="$keep$pid "
        pid=$(ps -o ppid= -p "$pid" 2>/dev/null | tr -d ' ')
    done
    for folder in "$PANEL_ROOT"/.data/servers/*/; do
        [ -d "$folder" ] || continue
        SERVER_IDS+=("$(basename "$folder")")
        SERVER_FOLDERS+=("$(readlink -f "$folder")")  # a server may lie on another disk, by way of a link
    done
    for _ in 1 2 3 4; do  # until nothing is found: the panel may have started a server again just before it was ended
        ours=""
        unclear=()
        while read -r pid parent group; do
            case "$keep" in *" $pid "*) continue ;; esac
            [ "$parent" != $$ ] && [ "$parent" != "$BASHPID" ] || continue
            look_at "$pid"
            [ "$KIND" != "ours" ] || ours="$ours $pid"
            # What was started together with this script, such as "| tee uninstall.log", is not worth a word.
            [ "$KIND" != "unclear" ] || [ "$group" = "$own_group" ] || unclear+=("${SAYS:0:100} (process $pid) runs in the panel's folder, but it is not certain that it belongs to the panel, so it was left.")
        done < <(ps -eo pid=,ppid=,pgid=)
        [ -n "$ours" ] || break
        kill -9 $ours
        sleep 0.3
    done
    for folder in "${unclear[@]}"; do left "$folder"; done
    [ -z "$ours" ] || left "The panel or its servers still run, because they could not be ended. Their processes:$ours"
    [ -z "$ours" ]
}
step "Ending what still runs of the panel" end_processes

# Step 3: the containers of this panel: its servers, and the panel itself when it was started with its docker-compose.yml. Names alone prove
# nothing: another copy of the panel uses the same ones, and Compose calls two copies by one name when their folders have the same name.
remove_containers() {
    local DOCKER_CLI ids id name place project image folder uses ours images="" projects="" status=0 data
    command -v docker > /dev/null 2>&1 || return 0
    data="$(readlink -f "$PANEL_ROOT/.data")"  # it may lie on another disk, by way of a link
    DOCKER_CLI=$(get_docker_cmd)
    if ! ids=$($DOCKER_CLI ps -aq); then
        left "Docker does not answer. If the panel has servers in containers, those are still there."
        return 1
    fi
    for id in $ids; do
        uses=""
        ours=""
        {
            read -r name
            read -r place
            read -r project
            read -r image
            while IFS= read -r folder; do
                [ -n "$folder" ] || continue
                case "$(readlink -f "$folder")/" in "$data"/servers/*) uses=1 ;; esac
                ! in_panel "$folder" || uses=1
            done
        } < <($DOCKER_CLI inspect -f '{{.Name}}{{"\n"}}{{index .Config.Labels "com.docker.compose.project.working_dir"}}{{"\n"}}{{index .Config.Labels "com.docker.compose.project"}}{{"\n"}}{{.Image}}{{"\n"}}{{range .Mounts}}{{.Source}}{{"\n"}}{{end}}' "$id")
        if [ -n "$place" ] && in_panel "$place"; then
            ours=1
            images="$images $image"
            projects="$projects $project"
        fi
        case "$name" in /emberhelm-server-*) [ -z "$uses" ] || ours=1 ;; esac
        if [ -n "$ours" ]; then
            $DOCKER_CLI rm -f -v "$id" || { left "The container ${name#/} could not be removed."; status=1; }
        elif [ -n "$uses" ]; then
            left "The container ${name#/} uses the panel's folder, but the panel did not make it, so it was left."
        fi
    done
    for image in $images; do $DOCKER_CLI image rm "$image"; done  # Docker refuses when somebody else uses it
    for project in $projects; do
        [ -z "$($DOCKER_CLI ps -aq --filter "label=com.docker.compose.project=$project")" ] || continue
        for id in $($DOCKER_CLI network ls -q --filter "label=com.docker.compose.project=$project"); do $DOCKER_CLI network rm "$id"; done
    done
    # The network between Velocity proxies and their servers, which every copy of the panel uses
    id="$($DOCKER_CLI network ls -q --filter "name=^emberhelm-servers$")"
    [ -z "$id" ] || [ -n "$($DOCKER_CLI ps -aq --filter "network=$id")" ] || $DOCKER_CLI network rm "$id"
    return $status
}
step "Removing the panel's containers" remove_containers

# Step 4: what the installer put outside the folder. With several copies of the panel on the machine, each of these belongs to one of them.
remove_file() { rm "$@" 2>/dev/null || sudo rm "$@" || left "${*: -1} could not be deleted."; }
COMMAND_FILE="$MACHINE/usr/local/bin/emberhelm"
command_starts() {
    if [ -L "$COMMAND_FILE" ]; then dirname "$(readlink -f "$COMMAND_FILE")"; else sed -nE 's/^exec bash "(.*)\/install\.sh".*/\1/p' "$COMMAND_FILE" 2>/dev/null | head -n 1; fi
}
clean_machine() {
    local place name site="$MACHINE/etc/nginx/sites-available/emberhelm" enabled="$MACHINE/etc/nginx/sites-enabled/emberhelm"
    if [ -e "$COMMAND_FILE" ] || [ -L "$COMMAND_FILE" ]; then
        place="$(command_starts)"
        if [ -n "$place" ] && in_panel "$place"; then remove_file -f "$COMMAND_FILE"; else left "The command emberhelm was left, because it starts ${place:-something else}."; fi
    fi

    [ -f "$site" ] || site="$enabled"
    if [ -f "$site" ]; then
        name="$(sed -nE 's/^[[:space:]]*server_name[[:space:]]+([^; ]+).*/\1/p' "$site" | head -n 1)"
        place="$(sed -nE '1s/^# Leads to the panel in (.*)$/\1/p' "$site")"  # the installer has written it there
        if [ -n "$place" ] && in_panel "$place"; then
            remove_file -f "$enabled" "$MACHINE/etc/nginx/sites-available/emberhelm"
            systemctl reload nginx 2>/dev/null || sudo systemctl reload nginx
            [ ! -d "$MACHINE/etc/letsencrypt/live/$name" ] || left "The certificate for $name was left. To delete it: certbot delete --cert-name $name"
        else
            left "The web address ${name:-of the panel} was left, because it belongs to ${place:-somebody else}. nginx has it in $site"
        fi
    fi

    return 0
}
step "Removing its command and its web address" clean_machine

# Step 5: the panel's folder, with all servers, worlds and backups
delete_folder() {
    local link target
    # A link is deleted, but not what it leads to.
    while IFS= read -r link; do
        target="$(readlink -f "$link")"
        [ ! -e "$link" ] || in_panel "$target" || left "$target was left with everything in it. The panel had it by way of the link ${link#"$PANEL_ROOT"/}."
    done < <(find "$PANEL_ROOT" -maxdepth 4 -name node_modules -prune -o -type l -print 2>/dev/null | head -n 20)
    for link in "$ORIGINAL_CALL_DIR" "$(dirname "${BASH_SOURCE[0]:-$0}")"; do
        [ ! -L "$link" ] || [ "$(readlink -f "$link")" != "$PANEL_ROOT" ] || left "$link was a link to the panel's folder and now leads nowhere."
    done

    # Switch out of target directory to prevent 'directory busy' errors
    cd /tmp 2>/dev/null || cd / 2>/dev/null
    rm -rf "$PANEL_ROOT" 2>/dev/null || sudo rm -rf "$PANEL_ROOT"
    [ -e "$PANEL_ROOT" ] || return 0
    left "The panel's folder could not be deleted completely. To delete the rest: sudo rm -rf \"$PANEL_ROOT\""
    return 1
}
step "Deleting the panel with its servers, worlds and backups" delete_folder

echo
if [ -z "$UNFINISHED" ]; then
    echo -e "  ${BOLD}Emberhelm is gone.${NC} Nothing else on this machine was touched."
else
    echo -e "  ${RED}${BOLD}Emberhelm could not be removed completely.${NC}"
fi
if [ "${#LEFT[@]}" -gt 0 ]; then
    echo
    echo -e "  ${YELLOW}${BOLD}Left on this machine:${NC}"
    printf '    %s\n' "${LEFT[@]}"
fi
echo "  Node.js, PM2 and Docker stay installed, because other programs may use them."
echo

[ -z "$UNFINISHED" ]
