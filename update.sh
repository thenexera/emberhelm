#!/bin/bash
# Brings the panel to the newest published version:   bash update.sh [--force]
#
# The new version is fetched and built next to the one that runs. Only when it is ready does the panel stop, change over
# and start again, and if the new version does not answer, the old one is put back. Worlds, backups and everything
# outside this folder stay as they are. How it ended goes to .data/last_update.json, where the panel reads it.
#
# --force builds and starts the panel again even when there is nothing new.

[ -n "$BASH_VERSION" ] || exec bash "$0" "$@"
set -o pipefail
cd -P "$(dirname "${BASH_SOURCE[0]}")" || exit 1

GREEN='\033[38;5;48m'
CYAN='\033[38;5;51m'
YELLOW='\033[38;5;220m'
RED='\033[38;5;196m'
BOLD='\033[1m'
NC='\033[0m'
[ -t 1 ] || GREEN="" CYAN="" YELLOW="" RED="" BOLD="" NC=""   # in a file they would only be in the way

# Files of the project in which people set what fits their machine, such as another port.
SETTINGS="ecosystem.config.cjs docker-compose.yml"

WORK=.backup               # git ignores it, and it is on the same disk as the panel, so moving things there takes no time
NEXT=$WORK/next            # the new version while it is built
SWITCH=$WORK/switch        # what the changeover took out of the way
LOCK=$WORK/update.lock     # the number of the process that is updating; the panel reads it too
LOG=$(mktemp)              # what the last step said

FROM="" TO="" WHY="" STEP="" LEFT="" SAVED="" STARTED=""
ASIDE=()                   # own changes that were put aside
MAIN=() DEV=""             # what PM2 calls the panel, and the developer panel if that runs as well
KIND=main APP="" PORT=6767
ERRORS="" ERRORS_BEFORE=0  # where PM2 writes down what the panel says about errors, and how much of that is old
WAY=pm2 DOCKER=docker PROJECT=""
CONTAINERS=() IMAGES=() OLD_IMAGES=()   # if Docker Compose runs the panel: its containers, the panel itself first

# The button in the panel hands down the panel's own surroundings. npm would leave out the build tools, and PM2 would
# keep the owner's first password in its list.
NO_QUESTIONS=$NON_INTERACTIVE
unset NON_INTERACTIVE NODE_ENV PORT PANEL_TYPE EMBERHELM_OWNER_USER EMBERHELM_OWNER_PASS
# What stands in .env is read from there at every start. Handed down, a setting would stay as it is now for good.
for name in $(sed -nE 's/^([A-Z_]+)=.*/\1/p' .env 2> /dev/null); do unset "$name"; done
PORT=6767

# Setting changes aside is a commit, for which git wants a name. That a script may be run is not a change to it.
git() { command git -c core.fileMode=false -c user.name="Emberhelm update" -c user.email=update@localhost "$@"; }

has() { command -v "$1" > /dev/null 2>&1; }

run_pm2() {
    if has pm2; then pm2 "$@"
    elif [ -x /usr/local/bin/pm2 ]; then /usr/local/bin/pm2 "$@"
    elif [ -x node_modules/.bin/pm2 ]; then node_modules/.bin/pm2 "$@"
    else return 1
    fi
}

compose() {
    if $DOCKER compose version > /dev/null 2>&1; then $DOCKER compose -p "$PROJECT" "$@"
    else ${DOCKER%docker}docker-compose -p "$PROJECT" "$@"
    fi
}

# ---------------------------------------------------------------- What it says, and how it ends

# Runs a part that takes a while, with its output in $LOG:   step "What it does" command…
step() {
    local text=$1 wheel='|/-\' turn=0 status=0; shift
    set -m   # its own process group, so that all of it ends when this script does
    "$@" < /dev/null > "$LOG" 2>&1 &
    STEP=$!
    set +m
    while [ -t 1 ] && kill -0 "$STEP" 2> /dev/null; do
        printf "\r  ${CYAN}%s${NC} %s" "${wheel:turn++%4:1}" "$text"
        sleep 0.2
    done
    wait "$STEP" || status=$?
    STEP=""
    [ ! -t 1 ] || printf "\r"
    if [ $status -eq 0 ]; then echo -e "  ${GREEN}✓${NC} $text"; else echo -e "  ${RED}✗${NC} $text"; fi
    return $status
}

# The last lines a step wrote, without colours, without the places in a program's code that led to an error, and without
# the secret that can stand in a repository's address.
said() { sed -E 's/\x1b\[[0-9;]*[A-Za-z]//g; /^ +at .*:[0-9]+\)?,?( \{)?$/d; /^[[:space:]]*$/d; s#://[^/@ ]*@#://#g' "$LOG" | tail -n "$1"; }
git_said() { said 40 | sed -nE 's/^(fatal|error|remote|ERROR): *//p' | head -n 1; }

quoted() {
    local text=${1//\\/\\\\}
    text=${text//\"/\\\"}
    text=${text//$'\n'/\\n}
    printf '"%s"' "${text//[[:cntrl:]]/ }"
}

# For the panel:   write_down updated|unchanged|refused|failed|unfinished "Why, in whole sentences." "What a program said"
write_down() {
    local file aside=""
    for file in "${ASIDE[@]}"; do aside+="${aside:+, }$(quoted "$file")"; done
    printf '{\n  "at": "%s",\n  "result": "%s",\n  "from": %s,\n  "to": %s,\n  "reason": %s,\n  "details": %s,\n  "aside": [%s]\n}\n' \
        "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$1" "$(quoted "$FROM")" "$(quoted "$TO")" "$(quoted "$2")" "$(quoted "$3")" "$aside" \
        > .data/last_update.json.new && mv .data/last_update.json.new .data/last_update.json
}

# Stands there until the update has ended, so that one which was killed is not taken for a success.
not_finished() { write_down unfinished "The update was cut off before it had ended. Start it again: it first puts back what was half done."; }

# Ends the update, with the same words.
finish() {
    local result=$1 reason=$2 details=$3
    write_down "$@"
    [ -z "$details" ] || printf '\n%s\n' "$details" | sed 's/^/    /'
    echo
    case $result in
        updated) printf "  ${GREEN}${BOLD}The panel now runs %s.${NC}\n" "$TO" ;;
        unchanged) printf "  ${GREEN}${BOLD}This is already the newest version:${NC} %s\n  To build and start it again all the same: bash update.sh --force\n" "$FROM" ;;
        *) printf "  ${RED}${BOLD}The panel was not updated.${NC} %s\n" "$reason" ;;
    esac
    if [ ${#ASIDE[@]} -gt 0 ]; then
        echo -e "\n  ${YELLOW}Your own changes to these files are not in it. They were put aside:${NC}"
        printf '    %s\n' "${ASIDE[@]}"
        echo "  \"git stash list\" shows them, \"git stash pop\" brings them back."
    fi
    echo
    [ "$result" = updated ] || [ "$result" = unchanged ]
    exit
}

clean_up() {
    [ -z "$STEP" ] || kill -- "-$STEP" 2> /dev/null
    rm -rf "$NEXT" "$LOG"
    git worktree prune 2> /dev/null
    rm -f "$LOCK"
}

# ---------------------------------------------------------------- Who runs the panel

# What PM2 has of the panel, one per line:
#   main|dev|elsewhere | name (or the other folder) | status | restarts | port | where its errors go
programs() {
    run_pm2 jlist 2> /dev/null | node -e '
        const fs = require("fs"), real = (file) => { try { return fs.realpathSync(file); } catch { return file; } };
        const list = /^\[(\{[^]*|\])/m.exec(fs.readFileSync(0, "utf8")), here = real(".");
        for (const { name, pm2_env: p } of JSON.parse(list ? list[0] : "[]")) {
            const dev = name === "emberhelm-dev", main = name === "emberhelm";
            const ours = real(p.pm_cwd) === here, built = real(p.pm_exec_path) === real("dist/server.cjs");
            const line = [p.status, p.restart_time, p.env?.PORT ?? "", p.pm_err_log_path].join("|");
            if (ours && (main || built)) console.log(`main|${name}|${line}`);
            else if (ours && dev) console.log(`dev|${name}|${line}`);
            else if (main) console.log(`elsewhere|${p.pm_cwd}|${line}`);
        }
    '
}

# What ecosystem.config.cjs has for the panel (main) or the developer panel (dev), as "name|port".
configured() {
    node -e '
        const { apps } = require(process.cwd() + "/ecosystem.config.cjs");
        const app = apps.find((a) => (a.script === "dist/server.cjs") === (process.argv[1] === "main"));
        if (app) console.log(`${app.name}|${app.env?.PORT ?? 6767}`);
    ' "$1" 2> /dev/null
}

find_containers() {
    local name state folder project id image
    has docker || return 1
    docker info > /dev/null 2>&1 || { has sudo && sudo -n docker info > /dev/null 2>&1 && DOCKER="sudo -n docker"; }
    while IFS='|' read -r name state folder project; do
        [ "$name" = emberhelm ] || { [ "$name" = emberhelm-dev ] && [ "$state" = running ]; } || continue
        [ -n "$folder" ] && [ "$(cd -P "$folder" 2> /dev/null && pwd)" = "$PWD" ] || continue
        read -r id image < <($DOCKER inspect -f '{{.Image}} {{.Config.Image}}' "$name")
        PROJECT=$project CONTAINERS+=("$name") IMAGES+=("$image") OLD_IMAGES+=("$id")
    done < <($DOCKER ps -a --format '{{.Names}}|{{.State}}|{{.Label "com.docker.compose.project.working_dir"}}|{{.Label "com.docker.compose.project"}}' 2> /dev/null | sort -t "|" -k 1,1)
    [ "${CONTAINERS[0]}" = emberhelm ]
}

find_panel() {
    local kind name status _ port log on="" elsewhere="" dev_log=""
    while IFS='|' read -r kind name status _ port log; do
        case $kind in
            main) MAIN+=("$name"); on=$port ERRORS=$log ;;
            dev) [ "$status" != online ] || DEV=$name dev_log=$log ;;
            elsewhere) elsewhere=$name ;;
        esac
    done < <(programs)

    if [ ${#MAIN[@]} -eq 0 ] && [ -z "$DEV" ] && find_containers; then
        WAY=docker
        port=$($DOCKER port emberhelm 6767 2> /dev/null | head -n 1)
        PORT=${port##*:}; PORT=${PORT:-6767}
        return
    fi
    if [ ${#MAIN[@]} -eq 0 ] && [ -n "$DEV" ]; then   # installed for developing only
        KIND=dev MAIN=("$DEV") DEV="" ERRORS=$dev_log
    fi
    IFS='|' read -r APP PORT < <(configured $KIND)
    PORT=${PORT:-6767}
    if [ ${#MAIN[@]} -gt 0 ]; then
        [ -z "$on" ] || [ "$on" = "$PORT" ] || finish refused "The panel runs on port $on, but ecosystem.config.cjs would start it on port $PORT. Put the right port there, then update again."
        return
    fi
    [ -z "$elsewhere" ] || finish refused "The panel on this machine runs from the folder $elsewhere. Run the update there."
    ! answers || finish refused "Something answers on port $PORT, but the PM2 of $(id -un) does not run it, so it could not be started again. Run the update as the user who started the panel."
}

answers() { curl -fsS -m 5 -o /dev/null "http://127.0.0.1:$PORT/api/health" 2> /dev/null; }

# Whether it has to be started again and again.
crashing() {
    if [ "$WAY" = docker ]; then [ "$($DOCKER inspect -f '{{.RestartCount}}' emberhelm)" -gt 2 ]; return; fi
    programs | awk -F'|' -v name="$APP" '$2 == name && ($3 == "errored" || $4 > 2) { bad = 1 } END { exit !bad }'
}

# Waits up to a minute until the panel answers, and makes sure that it stays.
healthy() {
    local start=$SECONDS tries=0
    while [ $((tries++)) -lt 60 ] && [ $((SECONDS - start)) -lt 60 ]; do
        if answers; then
            BACK=$SECONDS
            sleep 3
            answers && ! crashing && return 0
        fi
        ! crashing || return 1
        sleep 1
    done
    return 1
}

start_panel() {
    if [ "$WAY" = docker ]; then
        compose up -d --no-build "${CONTAINERS[@]}"
    else
        [ ${#MAIN[@]} -eq 0 ] || run_pm2 delete "${MAIN[@]}"
        IFS='|' read -r APP PORT < <(configured $KIND)
        MAIN=("$APP")
        run_pm2 start ecosystem.config.cjs --only "$APP"
    fi > /dev/null 2>&1
}

# What the new version said before it gave up. PM2 writes that behind what the old one said.
last_words() {
    local file
    if [ "$WAY" = docker ]; then $DOCKER logs --tail 60 emberhelm; return; fi
    file=$(programs | awk -F'|' -v name="$APP" '$2 == name { print $6; exit }')
    [ "$file" = "$ERRORS" ] || ERRORS_BEFORE=0
    tail -c "+$((ERRORS_BEFORE + 1))" "$file" | tail -n 60
}

# After a restart of the machine, PM2 starts the programs of its saved list. "pm2 save" writes down only what runs now, so when PM2 was
# switched off before, the programs of others have to be put back on it. Twice, because PM2 also keeps the list before the last one.
save_programs() {
    local list="${PM2_HOME:-$HOME/.pm2}/dump.pm2" before
    before="$(cat "$list" 2>/dev/null)"
    run_pm2 save --force && run_pm2 save --force || return 0
    printf '%s' "$before" | node -e '
        const fs = require("fs"), [file, folder] = process.argv.slice(1);
        let before = [];
        try { before = JSON.parse(fs.readFileSync(0, "utf8")); } catch {}
        // A main panel of another folder was replaced by this one. Both would want the same port.
        const now = JSON.parse(fs.readFileSync(file, "utf8")), isOurs = (p) => `${p.pm_cwd}/`.startsWith(`${folder}/`) || p.name === "emberhelm";
        const others = Array.isArray(before) ? before.filter((p) => !isOurs(p) && !now.some(({ name }) => name === p.name)) : [];
        if (others.length > 0) for (const one of [file, `${file}.bak`]) fs.writeFileSync(one, JSON.stringify([...now, ...others], null, 2));
    ' "$list" "$(pwd -P)"
}

start_developer_panel() {
    [ -n "$DEV" ] || return
    run_pm2 delete "$DEV"
    IFS='|' read -r DEV _ < <(configured dev)
    run_pm2 start ecosystem.config.cjs --only "$DEV"
} > /dev/null 2>&1

# ---------------------------------------------------------------- The new version

describe() {
    echo "$(git show "$1:package.json" | sed -nE 's/^ *"version": *"([^"]*)".*/\1/p' | head -n 1) ($(git rev-parse --short=7 "$1"))"
}

fetch() {
    GIT_TERMINAL_PROMPT=0 git -c http.lowSpeedLimit=1000 -c http.lowSpeedTime=60 fetch --no-tags origin main
}

# The new packages lie next to the old ones for a while. A full disk would hurt the game servers most of all.
enough_space() {
    local folder=.
    if [ "$WAY" = docker ]; then
        folder=$($DOCKER info -f '{{.DockerRootDir}}')
        NEEDED=$($DOCKER inspect -f '{{.Size}}' "${OLD_IMAGES[0]}" | awk '{ print int($1 * 1.1 / 1048576) + 100 }')
    else
        NEEDED=$(du -sk node_modules dist 2> /dev/null | awk '{ sum += $1 } END { print int(sum * 1.1 / 1024) + 100 }')
    fi
    FREE=$(df -Pm "$folder" 2> /dev/null | awk 'NR == 2 { print $4 }')
    [ "${FREE:-$NEEDED}" -ge "$NEEDED" ]
}

# Carries what this machine wrote into the project's files over into the new version, before that is built.
keep_settings() {
    local file temp
    temp=$(mktemp -d)
    for file in $SETTINGS; do
        [ -f "$file" ] && [ -f "$NEXT/$file" ] && ! git diff --quiet HEAD -- "$file" || continue
        cp "$file" "$temp/mine"
        git show "HEAD:$file" > "$temp/before"
        # Where both have changed the same lines, this machine's count: they are known to work here.
        git merge-file -q --ours "$temp/mine" "$temp/before" "$NEXT/$file"
        cp "$temp/mine" "$NEXT/$file"
        [ "$file" != ecosystem.config.cjs ] || [ -n "$(cd "$NEXT" && configured main)" ] || cp "$file" "$NEXT/$file"
    done
    rm -rf "$temp"
}

# If the memory runs out, this has to go and not somebody's game server, which also comes first with the processor.
step_back() { echo 1000 > "/proc/$BASHPID/oom_score_adj"; renice -n 10 -p "$BASHPID"; } > /dev/null 2>&1

install_packages() {
    local how="--include=dev --no-audit --no-fund"
    step_back
    cd "$NEXT" || return 1
    npm ci $how || npm install $how || return 1
    has pm2 || [ -x /usr/local/bin/pm2 ] || npm install --no-save $how pm2   # it was among the panel's own packages
}

# Whether docker-compose.yml hands everything to the panel that .env says. One that somebody has changed may not.
hands_over_settings() {
    local name
    while IFS= read -r name; do
        grep -q "[- ]${name}[=:]" "$NEXT/docker-compose.yml" || return 1
    done < <(sed -n 's/^\([A-Za-z_][A-Za-z_0-9]*\)=..*/\1/p' .env)
}

build() {
    step_back
    if [ "$WAY" = docker ]; then
        # Without its settings the panel would lose its key, and with that everybody's sign-in.
        [ ! -f .env ] || hands_over_settings || { cp -p .env "$NEXT/" && sed -i '/^\.env\r*$/d' "$NEXT/.dockerignore"; }
        $DOCKER build -t "${IMAGES[0]}-next" "$NEXT"
        return
    fi
    cd "$NEXT" && NODE_OPTIONS="--max-old-space-size=2048" npm run build && [ -s dist/server.cjs ] && [ -s dist/index.html ]
}

# ---------------------------------------------------------------- The changeover

# Earlier versions wrote the panel's name into the page. It also stands in the settings, and that is where it counts.
only_named() {
    local name='s#<title>.*</title>##'
    [ "$(git show HEAD:index.html | sed "$name")" = "$(sed "$name" index.html)" ]
}

# What somebody changed in the panel's files, and own files in a place where the new version brings one.
own_changes() {
    local file others=()
    for file in $SETTINGS; do others+=(":(exclude)$file"); done
    ! only_named || others+=(":(exclude)index.html")
    ! git diff --quiet HEAD -- package.json || others+=(":(exclude)package-lock.json")   # npm did that
    git diff -z --name-only --no-renames HEAD -- . "${others[@]}"
    git diff -z --name-only --no-renames --diff-filter=A HEAD "$NEW" -- . | while IFS= read -r -d '' file; do
        [ ! -e "$file" ] || git --literal-pathspecs ls-files --error-unmatch -- "$file" > /dev/null 2>&1 || printf '%s\0' "$file"
    done
}

# Takes the files of the new version. The panel does not notice: it runs from dist and node_modules.
change_files() {
    local file
    for file in $SETTINGS package-lock.json index.html; do
        [ ! -f "$file" ] || git diff --quiet HEAD -- "$file" || cp -p "$file" "$SWITCH/settings/" || return 1
    done
    while IFS= read -r -d '' file; do ASIDE+=("$file"); done < <(own_changes)
    : > "$SWITCH/stash"
    if [ ${#ASIDE[@]} -gt 0 ]; then
        git reset -q && git --literal-pathspecs stash push -q -u -m "Before the update to $TO" -- "${ASIDE[@]}" || return 1
        git rev-parse refs/stash > "$SWITCH/stash"
    fi
    mv "$SWITCH/stash" "$SWITCH/aside"   # from here on put_back may reset the files: nothing of anybody's own is left in them
    git reset -q --hard && git merge -q --ff-only "$NEW" || return 1
    for file in $SETTINGS; do
        [ ! -f "$SWITCH/settings/$file" ] || [ ! -f "$NEXT/$file" ] || cp "$NEXT/$file" "$file" || return 1
    done
}

# People, servers and settings as they are at this moment. No worlds: an update does not touch them, and a copy of them
# with every update would fill the disk.
save_records() {
    local file
    for file in .data/*.json .data/.jwt_secret; do
        [ ! -f "$file" ] || [ "$file" = .data/last_update.json ] || cp -p "$file" "$BACKUP/.data/" || return 1
    done
    SAVED=yes
}

change_build() {
    local part
    for part in dist node_modules; do
        [ ! -e "$part" ] || mv "$part" "$SWITCH/$part" || return 1
        mv "$NEXT/$part" "$part" || return 1
    done
}

change_over() {
    local file
    BACKUP=$WORK/emberhelm_backup_$(date +%Y%m%d_%H%M%S)
    rm -rf "$SWITCH"
    WHY="The files of the panel could not be moved"
    mkdir -p "$SWITCH/settings" "$BACKUP/.data" || return 1
    for file in .env ecosystem.config.cjs docker-compose.yml; do
        [ ! -f "$file" ] || cp -p "$file" "$BACKUP/" || return 1
    done
    echo "$OLD" > "$SWITCH/commit"

    # The developer panel starts again by itself with every file that changes, so it has to be off.
    [ -z "$DEV" ] || run_pm2 stop "$DEV"
    [ $KIND = main ] || { LEFT=$SECONDS; run_pm2 stop "${MAIN[@]}"; }
    WHY="The files of the new version could not be put in place"
    change_files || return 1

    LEFT=${LEFT:-$SECONDS}
    if [ "$WAY" = docker ]; then
        save_records || return 1
        for file in "${IMAGES[@]}"; do $DOCKER tag "${IMAGES[0]}-next" "$file" || return 1; done
    else
        [ ${#MAIN[@]} -eq 0 ] || run_pm2 stop "${MAIN[@]}"
        WHY="Something else answers on port $PORT"
        ! answers || return 1
        WHY="The new version could not be put in place"
        save_records && change_build || return 1
    fi
    WHY="The new version did not start" STARTED=yes
    ERRORS_BEFORE=$(stat -c %s "$ERRORS" 2> /dev/null)
    start_panel
    healthy
}

# Undoes the changeover, as far as it got. It goes by what lies in $SWITCH, so it also works after a power cut.
put_back() {
    local part entry
    for part in dist node_modules; do
        [ -e "$SWITCH/$part" ] || continue
        rm -rf "$part"
        mv "$SWITCH/$part" "$part"
    done
    if [ -e "$SWITCH/aside" ]; then
        git reset -q --hard "$(cat "$SWITCH/commit")"
        entry=$(git stash list --format='%gd %H' | awk -v id="$(cat "$SWITCH/aside")" '$2 == id { print $1 }')
        [ -z "$entry" ] || git stash pop -q "$entry"
        [ ! -d "$SWITCH/settings" ] || cp -Rp "$SWITCH/settings/." .
    fi
    rm -rf "$SWITCH"
}

# An earlier update can have been cut off in the middle of its changeover, by a power cut for example.
finish_interrupted() {
    local moved=""
    [ -e "$SWITCH/commit" ] || { rm -rf "$SWITCH"; return; }
    [ ! -e "$SWITCH/dist" ] && [ ! -e "$SWITCH/node_modules" ] || moved=yes
    if [ -n "$moved" ] && [ -e dist/server.cjs ] && [ -e node_modules ] && answers; then
        rm -rf "$SWITCH"   # the new version runs, only this was still to be done
        return
    fi
    echo -e "  ${YELLOW}An earlier update was cut off in the middle.${NC} The version before it is put back first."
    put_back
    [ -z "$moved" ] || start_panel
}

# ---------------------------------------------------------------- From start to end

# "sudo bash update.sh" for a panel that belongs to somebody else: only that user's PM2 knows the panel.
run_as_owner() {
    local owner
    [ "$EUID" -eq 0 ] || return
    owner=$(stat -c %U . 2> /dev/null)
    case $owner in "" | root | UNKNOWN) return ;; esac
    ! grep -qE '^(main|dev)\|' <<< "$(programs)" || return
    rm -f "$LOG"
    export NON_INTERACTIVE=$NO_QUESTIONS
    exec su -s /bin/bash -c "exec bash $(printf '%q ' "$PWD/update.sh" "$@")" "$owner"
}

# One update at a time. The number in the lock only counts while it belongs to an update: after a power cut it can be
# anybody's.
take_lock() {
    local other
    echo $$ > "$LOCK.$$"
    if ! ln "$LOCK.$$" "$LOCK" 2> /dev/null; then
        other=$(cat "$LOCK" 2> /dev/null)
        if grep -aqs "update\.sh" "/proc/$other/cmdline"; then
            rm -f "$LOCK.$$"
            return 1
        fi
        echo $$ > "$LOCK"
    fi
    rm -f "$LOCK.$$"
}

main() {
    local tool answer ask=""
    case $1 in "" | --force) ;; *) echo "Usage: bash update.sh [--force]"; exit 1 ;; esac
    trap '' HUP PIPE   # the end of an SSH session must not end this halfway
    echo -e "\n  ${BOLD}Emberhelm update${NC}\n"
    run_as_owner "$@"
    if ! mkdir -p "$WORK" .data || [ ! -w "$WORK" ] || [ ! -w .data ] || [ ! -w . ]; then
        echo -e "  ${RED}$(id -un) may not change the files in $PWD.${NC} Run the update as the user they belong to."
        exit 1
    fi
    chmod 700 "$WORK" 2> /dev/null   # it gets copies of the accounts, which are nobody else's business
    if ! take_lock; then
        echo -e "  ${YELLOW}An update is already running.${NC} Wait until it has ended.\n"
        exit 1
    fi
    trap clean_up EXIT
    trap 'exit 130' INT TERM
    [ -n "$NO_QUESTIONS" ] || [ ! -t 0 ] || ask=yes
    [ -n "$ask" ] || not_finished

    [ -e .git ] || finish refused "This copy of the panel was not installed with git, so it does not know where new versions come from. Install the panel with install.sh to be able to update it."
    for tool in git curl; do
        has $tool || finish refused "The program $tool is missing on this machine. Install it, then update again."
    done
    find_panel
    finish_interrupted
    OLD=$(git rev-parse HEAD 2> /dev/null) && FROM=$(describe "$OLD")

    step "Looking for a new version" fetch || finish failed "The newest version could not be fetched, so nothing was changed. Git says: $(git_said)" "$(said 6)"
    NEW=$(git rev-parse FETCH_HEAD)
    if git merge-base --is-ancestor "$NEW" "$OLD"; then
        [ "$1" = --force ] || finish unchanged
        NEW=$OLD
    elif ! git merge-base --is-ancestor "$OLD" "$NEW"; then
        TO=$(describe "$NEW")
        finish refused "This copy of the panel has changes of its own in its history, so the new version cannot be put on top without losing them. Nothing was changed. Somebody who knows git has to bring the two together."
    fi
    TO=$(describe "$NEW")
    echo -e "    Now: $FROM\n    New: $TO"
    if [ -n "$ask" ]; then
        read -r -p "    Update the panel? [Y/n] " answer
        [[ ! $answer =~ ^[Nn] ]] || { echo -e "\n  Nothing was changed.\n"; exit 0; }
        not_finished
    fi

    [ "$WAY" = docker ] || [ -n "$APP" ] || finish refused "The file ecosystem.config.cjs does not say how to start the panel."
    enough_space || finish refused "The update needs about $NEEDED MB of free space for a while, and this disk has $FREE MB left. Nothing was changed."
    rm -rf "$NEXT" "$WORK/old"
    git worktree prune
    git worktree add -q --detach "$NEXT" "$NEW" > "$LOG" 2>&1 || finish failed "The new version could not be unpacked, so nothing was changed." "$(said 6)"
    keep_settings
    [ "$WAY" = docker ] || step "Fetching the packages it needs" install_packages || finish failed "The packages of the new version could not be installed, so nothing was changed." "$(said 15)"
    step "Building it, while the panel keeps running" build || finish failed "The new version could not be built, so nothing was changed." "$(said 15)"

    trap '' INT TERM   # from here on it goes through to the end, or back
    if ! change_over > "$LOG" 2>&1; then
        [ -z "$STARTED" ] || last_words > "$LOG" 2>&1
        echo -e "  ${RED}✗${NC} Changing over"
        go_back
    fi
    echo -e "  ${GREEN}✓${NC} Changing over. The panel was away for $((BACK - LEFT)) seconds."
    mv "$SWITCH" "$WORK/old"   # in one move: put_back must not find half of it
    if [ "$WAY" = docker ]; then
        $DOCKER rmi "${IMAGES[0]}-next" "${OLD_IMAGES[@]}" > /dev/null 2>&1
    else
        start_developer_panel
        save_programs > /dev/null 2>&1
    fi
    rm -rf "$WORK/old"
    finish updated
}

go_back() {
    local details now i
    details=$(said 15)
    [ "$WAY" = docker ] || [ ${#MAIN[@]} -eq 0 ] || run_pm2 stop "${MAIN[@]}" > /dev/null 2>&1
    put_back 2> /dev/null
    [ -z "$SAVED" ] || cp -Rp "$BACKUP/.data/." .data/
    [ "$WAY" = pm2 ] || for i in "${!IMAGES[@]}"; do $DOCKER tag "${OLD_IMAGES[i]}" "${IMAGES[i]}"; done > /dev/null 2>&1
    ASIDE=()
    start_panel
    if healthy; then now="$FROM runs again, with everything as it was."; else now="$FROM was put back, but it does not answer either."; fi
    [ "$WAY" = pm2 ] || $DOCKER rmi "${IMAGES[0]}-next" > /dev/null 2>&1
    start_developer_panel
    finish failed "$WHY, so the update was undone. $now" "$details"
}

main "$@"
exit
