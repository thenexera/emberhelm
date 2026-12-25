#!/bin/bash
# Installs the panel, and is the menu behind the command "emberhelm" afterwards.
#
#   curl -fsSL https://raw.githubusercontent.com/thenexera/emberhelm/main/install.sh | sudo bash
#
#   emberhelm                 the menu
#   emberhelm main            installs the panel, or sets it up again
#   emberhelm dev             installs the developer panel, beside it or alone
#   emberhelm update          brings it to the newest version
#   emberhelm https [domain]  gives it a web address with HTTPS
#   emberhelm owner           makes an owner, or gives one a new password
#   emberhelm status          says what runs, and where
#   emberhelm uninstall       removes the panel with all its servers
#
# These settings answer its questions, for a setup script:
#   NON_INTERACTIVE=true                          asks nothing and takes the usual answers
#   EMBERHELM_OWNER_USER, EMBERHELM_OWNER_PASS    the owner's account; otherwise "admin" and a password that is shown at the end
#   EMBERHELM_RUNTIME=docker | local              how game servers run
#   EMBERHELM_DOMAIN=panel.example.com            a web address with HTTPS

[ -n "$BASH_VERSION" ] || exec bash "$0" "$@"

# Set by a login, but not when a setup script starts this: PM2 would then make a boot service for a user called "undefined".
export USER="${USER:-$(id -un)}"

GREEN='\033[38;5;48m'
CYAN='\033[38;5;51m'
YELLOW='\033[38;5;220m'
AMBER='\033[38;5;214m'
RED='\033[38;5;196m'
GRAY='\033[38;5;245m'
BOLD='\033[1m'
NC='\033[0m'
[ -t 1 ] || GREEN="" CYAN="" YELLOW="" AMBER="" RED="" GRAY="" BOLD="" NC=""   # in a file they would only be in the way

REPO_NAME="emberhelm"
REPO_HTTPS="https://github.com/thenexera/${REPO_NAME}.git"
DEFAULT_INSTALL_DIR="/opt/${REPO_NAME}"
NODE_WANTED=24     # what is installed when the machine has none
NODE_ENOUGH=22     # what is left as it is

LOG=""             # what the last step said
ADDRESS=""         # of this machine, for others
FINAL_URL=""
MADE_UP=""         # the password, when this script chose it

# ---------------------------------------------------------------- Asking and telling

good() { echo -e "  ${GREEN}✓${NC} $1"; }
note() { echo -e "  ${YELLOW}!${NC} $1"; }
bad()  { echo -e "  ${RED}✗${NC} $1" >&2; }
title() { echo -e "\n  ${BOLD}$1${NC}"; }
has()  { command -v "$1" > /dev/null 2>&1; }

# With "curl … | bash" the script itself is the input, so answers come from the terminal, on a line of its own (3).
TERMINAL=""
if [ "${NON_INTERACTIVE:-}" = "true" ]; then :
elif [ -t 0 ]; then TERMINAL=1; exec 3<&0
elif (exec < /dev/tty) 2> /dev/null; then TERMINAL=1; exec 3< /dev/tty
fi

# ask VARIABLE "Question" [the usual answer]      ask_secret VARIABLE "Question"
ask() {
    local typed=""
    echo -ne "  ${AMBER}›${NC} $2${3:+ ${GRAY}[$3]${NC}} "
    IFS= read -r typed <&3 || { echo; return 1; }
    printf -v "$1" '%s' "${typed:-$3}"
}
ask_secret() {
    local typed=""
    echo -ne "  ${AMBER}›${NC} $2 "
    IFS= read -r -s typed <&3 || { echo; return 1; }
    echo
    printf -v "$1" '%s' "$typed"
}
yes_to() {
    local answer=""
    [ -n "$TERMINAL" ] && ask answer "$1 [y/N]" && [[ "$answer" =~ ^[Yy]([Ee][Ss])?$ ]]
}

run_root() {
    if [ "$EUID" -eq 0 ]; then "$@"; else sudo "$@"; fi
}

# Runs a part that takes a while, with its output in $LOG:   step "What it does" command…
step() {
    local text=$1 wheel='|/-\' turn=0 status=0; shift
    [ -n "$LOG" ] || LOG=$(mktemp) || exit 1
    "$@" < /dev/null > "$LOG" 2>&1 3<&- &   # PM2 goes on for ever, and would keep the terminal
    local pid=$!
    while [ -t 1 ] && kill -0 "$pid" 2> /dev/null; do
        printf "\r  ${CYAN}%s${NC} %s" "${wheel:turn++%4:1}" "$text"
        sleep 0.2
    done
    wait "$pid" || status=$?
    [ ! -t 1 ] || printf "\r"
    if [ $status -eq 0 ]; then good "$text"; return 0; fi
    bad "$text"
    sed -E 's/\x1b\[[0-9;]*[A-Za-z]//g; /^[[:space:]]*$/d; s/^/      /' "$LOG" | tail -n 25 >&2
    return $status
}
# For what the panel cannot do without.
must() { step "$@" || { echo -e "\n  The panel is not installed. Put right what stands above, then run this again: it goes on from here.\n" >&2; exit 1; }; }

# The mark in blocks of two pixels each, with the panel's name and state beside it.
MARK=("......TT......" "....TTSSTT...." "..TTSSSSSSTT.." "TTTTTTSSTTTTTT" "LLTTTTTTTTTTRR" "LLLLTTTTTTRRRR" "LFLLLLTTRRRRFR" "LFFFLLLRRRFFFR" "LLFFFHLRHFFFRR" "LLLLFFHHFFRRRR" "LLLLLFHHFRRRRR" "..LLL.HH.RRR.." "....L....R....")
print_banner() {
    local -A tone=([T]=253 [S]=243 [L]=246 [R]=239 [F]=214 [H]=230)
    local x y up low line version beside
    version=$(sed -nE 's/^  "version": "(.*)",$/\1/p' "$PANEL_ROOT/package.json")
    [ -t 1 ] || { echo -e "\n  Emberhelm $version in $PANEL_ROOT"; return; }
    beside=("" "${BOLD}Emberhelm${NC} $version" "Your game servers, from one place." "${GRAY}Made by Nexera${NC}" "" "${GRAY}$PANEL_ROOT${NC}" "")
    echo
    for ((y = 0; y < ${#MARK[@]}; y += 2)); do
        line=""
        for ((x = 0; x < 14; x++)); do
            up=${MARK[y]:x:1} low=${MARK[y + 1]:x:1}
            case "$up${low:-.}" in
                ..) line+=" " ;;
                .*) line+="\033[38;5;${tone[$low]}m▄${NC}" ;;
                *.) line+="\033[38;5;${tone[$up]}m▀${NC}" ;;
                *) line+="\033[38;5;${tone[$up]};48;5;${tone[$low]}m▀${NC}" ;;
            esac
        done
        echo -e "  $line   ${beside[y / 2]}"
    done
}

# ---------------------------------------------------------------- Where the panel is

# Sets WORK_DIR to the panel that this script belongs to, wherever it is called from. Straight from the web it lies
# nowhere: then it is the panel in this folder or in the usual one, and when there is none, the newest version is fetched.
locate_or_clone_repo() {
    local own="${BASH_SOURCE[0]:-}" place
    [ ! -f "$own" ] || own="$(cd "$(dirname "$own")" && pwd -P)"
    for place in "$own" "$(pwd)" "$(pwd)/${REPO_NAME}" "$DEFAULT_INSTALL_DIR"; do
        if [ -n "$place" ] && [ -f "$place/package.json" ] && [ -f "$place/src/server/index.ts" ]; then WORK_DIR="$place"; return 0; fi
    done
    WORK_DIR="$DEFAULT_INSTALL_DIR"
    has git || must "Installing git" install_packages git ca-certificates
    must "Fetching Emberhelm into $WORK_DIR" fetch_panel
}
fetch_panel() {
    if [ -n "$(ls -A "$WORK_DIR" 2> /dev/null)" ]; then
        echo "There is something else in $WORK_DIR already. Move it away first."
        return 1
    fi
    run_root mkdir -p "$WORK_DIR" && run_root chown "$(id -u):$(id -g)" "$WORK_DIR" || return 1
    GIT_TERMINAL_PROMPT=0 git clone --quiet "$REPO_HTTPS" "$WORK_DIR"
}

# "emberhelm" on the command line opens this script again.
register_command() {
    printf '#!/bin/bash\nexec bash "%s/install.sh" "$@"\n' "$PANEL_ROOT" | run_root tee /usr/local/bin/emberhelm > /dev/null
    run_root chmod 755 /usr/local/bin/emberhelm
}

# ---------------------------------------------------------------- What the machine needs

install_packages() {
    if has apt-get; then
        export DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a
        run_root apt-get update -q || true   # a broken list of somebody else's is no reason to stop
        run_root env DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=a apt-get install -y -q "$@"
    elif has dnf; then run_root dnf install -y "$@"
    elif has yum; then run_root yum install -y "$@"
    else echo "Install these with this machine's package manager, then run this again: $*"; return 1
    fi
}

install_tools() {
    local tool missing=()
    for tool in curl git tar unzip openssl; do has "$tool" || missing+=("$tool"); done
    [ ${#missing[@]} -eq 0 ] || install_packages "${missing[@]}" ca-certificates
}

# Building the panel takes about 2 GB of memory. A small machine without swap would end the build, or something else.
needs_swap() {
    local memory swap
    read -r memory swap < <(free -m 2> /dev/null | awk '/^Mem:/ { m = $2 } /^Swap:/ { s = $2 } END { print m, s }')
    [ "${memory:-9999}" -lt 4000 ] && [ "${swap:-0}" -lt 512 ] && [ ! -e /swapfile ]
}
add_swap() {
    if { run_root fallocate -l 2G /swapfile || run_root dd if=/dev/zero of=/swapfile bs=1M count=2048; } &&
        run_root chmod 600 /swapfile && run_root mkswap /swapfile && run_root swapon /swapfile; then
        echo '/swapfile none swap sw 0 0' | run_root tee -a /etc/fstab > /dev/null
    else
        run_root rm -f /swapfile
        return 1
    fi
}

install_docker() {
    has docker || curl -fsSL https://get.docker.com | run_root sh
    has docker || { echo "Docker could not be installed. https://docs.docker.com/engine/install/ says how to do it by hand."; return 1; }
    if ! docker info > /dev/null 2>&1; then
        if has systemctl; then run_root systemctl enable --now docker; else run_root service docker start; fi
    fi
    allow_docker
    docker info > /dev/null
}

# Lets the user who runs the panel use Docker, and nobody else: whoever may use Docker is as good as root. Joining the
# group counts from the next login or restart of the machine on, so until then the socket is theirs.
allow_docker() {
    if [ "$EUID" -eq 0 ] || [ ! -S /var/run/docker.sock ]; then return 0; fi
    run_root usermod -aG docker "$USER" || true
    if ! docker info > /dev/null 2>&1; then
        run_root chown "$USER" /var/run/docker.sock
        run_root chmod 660 /var/run/docker.sock
    fi
}

node_version() { node -v 2> /dev/null | sed -E 's/^v([0-9]+).*/\1/'; }
install_node() {
    local version
    version=$(node_version)
    [ "${version:-0}" -lt "$NODE_ENOUGH" ] || return 0
    if has apt-get; then
        curl -fsSL "https://deb.nodesource.com/setup_${NODE_WANTED}.x" | run_root bash && install_packages nodejs
    elif has dnf; then
        curl -fsSL "https://rpm.nodesource.com/setup_${NODE_WANTED}.x" | run_root bash && install_packages nodejs
    fi
    hash -r
    version=$(node_version)
    [ "${version:-0}" -ge "$NODE_ENOUGH" ] || node_from_its_makers
}
# Straight from nodejs.org, for a machine whose package manager has none that is new enough.
node_from_its_makers() {
    local from="https://nodejs.org/dist/latest-v${NODE_WANTED}.x" kind file folder
    case "$(uname -m)" in
        x86_64) kind=x64 ;;
        aarch64 | arm64) kind=arm64 ;;
        *) echo "There is no Node.js $NODE_WANTED for this kind of processor ($(uname -m))."; return 1 ;;
    esac
    folder=$(mktemp -d) || return 1
    file=$(curl -fsSL "$from/SHASUMS256.txt" | tee "$folder/sums" | awk "/linux-$kind.tar.gz\$/ { print \$2 }")
    curl -fsSL "$from/$file" -o "$folder/$file" && (cd "$folder" && grep " $file\$" sums | sha256sum -c -) &&
        run_root tar -xzf "$folder/$file" -C /usr/local --strip-components=1 --no-same-owner --exclude='*.md' --exclude='*/LICENSE'
    rm -rf "$folder"
    hash -r
    has node && has npm
}

# Without Docker, Minecraft runs on the Java of this machine. Newer versions of the game want a newer one.
install_java() {
    local package
    ! has java || return 0
    if has apt-get; then
        for package in openjdk-25-jre-headless openjdk-21-jre-headless; do install_packages "$package" && return 0; done
    else
        for package in java-25-openjdk-headless java-21-openjdk-headless; do install_packages "$package" && return 0; done
    fi
    echo "Install Java 21 or newer by hand. Without it, Minecraft servers cannot start."
    return 1
}

# ---------------------------------------------------------------- The panel itself

# Writes a line into .env, in place of the one about the same setting. The last line may lack its line break.
put_setting() {
    sed -i "/^${1%%=*}=/d" .env 2>/dev/null || true
    [ -z "$(tail -c 1 .env 2>/dev/null)" ] || echo >> .env
    echo "$1" >> .env
}

ensure_env_file() {
    [ -f .env ] || cp .env.example .env
    chmod 600 .env
    if ! grep -q '^JWT_SECRET=' .env || grep -q '^JWT_SECRET=.*change-me' .env; then
        put_setting "JWT_SECRET=\"$(head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n')\""
    fi
}

setup_node_env() {
    if [ "$1" = local ]; then
        put_setting 'DEFAULT_RUNTIME="local"'
        put_setting 'ENABLE_DOCKER="false"'
    else
        put_setting 'DEFAULT_RUNTIME="docker"'
        put_setting 'ENABLE_DOCKER="true"'
    fi
}

write_settings() { ensure_env_file && setup_node_env "$1"; }
install_dependencies() { npm ci --include=dev --no-audit --no-fund; }
build_application() { NODE_OPTIONS="--max-old-space-size=2048" npm run build; }
setup_owner() { npm run --silent createuser; }
has_owner() { grep -qsE '"role": *"owner"' .data/users.json; }

run_pm2() {
    if has pm2; then pm2 "$@"
    elif [ -x /usr/local/bin/pm2 ]; then /usr/local/bin/pm2 "$@"
    elif [ -x node_modules/.bin/pm2 ]; then node_modules/.bin/pm2 "$@"
    else return 1
    fi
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

start_panel() {
    ! run_pm2 describe "$1" > /dev/null 2>&1 || run_pm2 delete "$1"
    run_pm2 start ecosystem.config.cjs --only "$1" && save_programs
}
# For anybody but root, PM2 only says what has to be run.
start_with_machine() {
    local said status=0 command
    said=$(run_pm2 startup 2>&1) || status=$?
    echo "$said"
    command=$(grep -m 1 -E '^sudo ' <<< "$said")
    if [ -n "$command" ]; then eval "$command"; else return $status; fi
}

# The port belongs to this machine: whoever wants another one writes it into ecosystem.config.cjs.
port_of() { node -p "require('./ecosystem.config.cjs').apps.find((a) => a.name === '$1').env.PORT" 2> /dev/null || { [ "$1" = emberhelm ] && echo 6767 || echo 3000; }; }
answers() { curl -fs --max-time 5 "http://127.0.0.1:$1/api/health" 2> /dev/null | grep -q '"panel"'; }
health_check() {
    local tries
    for ((tries = 0; tries < 60; tries++)); do
        ! answers "$1" || return 0
        ! run_pm2 describe "$2" 2> /dev/null | grep -qE 'status .*(errored|stopped)' || break
        sleep 1
    done
    echo "The panel does not answer on port $1. This is what it said:"
    run_pm2 logs "$2" --lines 25 --nostream 2>&1
    return 1
}

# ---------------------------------------------------------------- How others reach it

# This machine's own address. Behind a router or in a cloud that is a private one, so then a website says how it looks from outside.
find_address() {
    [ -z "$ADDRESS" ] || return 0
    ADDRESS=$(ip -4 route get 1.1.1.1 2> /dev/null | sed -nE 's/.* src ([0-9.]+).*/\1/p' | head -n 1)
    case "$ADDRESS" in
        "" | 10.* | 192.168.* | 172.1[6-9].* | 172.2?.* | 172.3[01].* | 100.*)
            local outside
            outside=$(curl -4fs --max-time 4 https://api.ipify.org 2> /dev/null)
            [[ ! "$outside" =~ ^[0-9.]+$ ]] || ADDRESS=$outside ;;
    esac
    ADDRESS=${ADDRESS:-127.0.0.1}
}

# Every port on which this machine can be reached by SSH. The firewall must not close it: that would lock its owner out.
ssh_ports() {
    {
        echo 22
        [ -z "$SSH_CONNECTION" ] || echo "${SSH_CONNECTION##* }"
        run_root sshd -T 2>/dev/null | awk '$1 == "port" { print $2 }'
        run_root ss -lntpH 2>/dev/null | awk '/"sshd"/ { sub(/.*:/, "", $4); print $4 }'
    } | grep -xE '[0-9]+' | sort -un
}
# The ports other programs answer on now, which the firewall would close.
would_close() {
    local open
    open=" $(ssh_ports | tr '\n' ' ') 80 443 6767 6868 "
    run_root ss -lntH 2> /dev/null | awk '$4 !~ /^(127\.|\[::1\])/ { sub(/.*:/, "", $4); print $4 }' | sort -un |
        while read -r port; do case "$open" in *" $port "*) ;; *) [ "$port" -ge 25565 ] && [ "$port" -le 25599 ] || echo "$port" ;; esac; done
}

configure_ufw_firewall() {
    local port
    has ufw || install_packages ufw || return 1
    for port in $(ssh_ports); do run_root ufw allow "$port/tcp" comment 'SSH' || return 1; done
    run_root ufw allow 80/tcp comment 'Web'
    run_root ufw allow 443/tcp comment 'Web with HTTPS'
    run_root ufw allow 6767/tcp comment 'Emberhelm'
    run_root ufw allow 6868/tcp comment 'Emberhelm SFTP'
    run_root ufw allow 25565:25599/tcp comment 'Game servers'
    run_root ufw allow 25565:25599/udp comment 'Game servers'
    run_root ufw default deny incoming
    run_root ufw default allow outgoing
    run_root ufw --force enable
}
configure_fail2ban() {
    has fail2ban-client || install_packages fail2ban || return 1
    [ -e /etc/fail2ban/jail.d/sshd.local ] ||
        printf '[sshd]\nenabled = true\nmaxretry = 5\nfindtime = 10m\nbantime = 1h\n' | run_root tee /etc/fail2ban/jail.d/sshd.local > /dev/null
    run_root systemctl enable fail2ban && run_root systemctl restart fail2ban
}
offer_firewall() {
    local closed
    [ -n "$TERMINAL" ] && has apt-get || return 0
    ! run_root ufw status 2> /dev/null | grep -q 'Status: active' || return 0
    closed=$(would_close | paste -sd ' ')
    title "Firewall"
    echo "  It lets in SSH, the web, the panel (6767), SFTP (6868) and game servers (25565 to 25599), and nothing else."
    echo "  Whoever tries SSH passwords is locked out for an hour."
    [ -z "$closed" ] || note "Other programs on this machine answer on these ports, which it may close: ${BOLD}$closed${NC}"
    yes_to "Turn on the firewall?" || return 0
    step "Turning on the firewall" configure_ufw_firewall || note "The firewall is not on. The panel works without it."
    step "Locking out who guesses SSH passwords" configure_fail2ban || note "Nobody is locked out. The panel works without it."
}
# A firewall that was there before may not know the panel.
say_if_closed() {
    local rules
    rules=$(run_root ufw status 2> /dev/null)
    [[ "$rules" == "Status: active"* ]] && ! grep -qE "^$1(/tcp)? .*ALLOW" <<< "$rules" || return 0
    note "This machine's firewall closes port $1. Open it with:  ${BOLD}sudo ufw allow $1/tcp${NC}"
}

is_domain() { [[ "$1" =~ ^([A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z][A-Za-z0-9-]*$ ]] && [ ${#1} -le 253 ]; }
write_site() {
    run_root tee /etc/nginx/sites-available/emberhelm > /dev/null << EOF_SITE
# Leads to the panel in $PANEL_ROOT
server {
    listen 80;
    listen [::]:80;
    server_name $1;
    client_max_body_size 512M;

    location / {
        proxy_pass http://127.0.0.1:$2;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_set_header Host \$host;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
        proxy_read_timeout 86400s;
    }
}
EOF_SITE
    run_root ln -sf /etc/nginx/sites-available/emberhelm /etc/nginx/sites-enabled/emberhelm
    if ! run_root nginx -t; then
        run_root rm -f /etc/nginx/sites-enabled/emberhelm   # the other websites on this machine go on
        return 1
    fi
    run_root systemctl enable --now nginx && run_root systemctl reload nginx
}
get_certificate() { run_root certbot --nginx -d "$1" --non-interactive --agree-tos --register-unsafely-without-email --redirect; }

# A web address with HTTPS:   setup_https [domain]
setup_https() {
    local domain="$1" port usual
    port=$(port_of emberhelm)
    find_address
    usual="panel.${ADDRESS}.sslip.io"
    if [ -z "$domain" ]; then
        title "Web address"
        echo "  Type a domain that points to $ADDRESS, or press Enter for a free one."
        [ -n "$TERMINAL" ] && ask domain "Domain" "$usual" || return 0
    fi
    is_domain "$domain" || { bad "\"$domain\" is not a domain."; return 1; }
    if ! has apt-get || { [ -n "$(run_root ss -lntH 'sport = :80' 2> /dev/null)" ] && ! pgrep -x nginx > /dev/null; }; then
        note "Another web server runs on this machine, or it is one this script does not know."
        echo "    Let it pass $domain on to http://127.0.0.1:$port, write PUBLIC_HTTPS_URL=\"https://$domain\" into"
        echo "    $PANEL_ROOT/.env and restart the panel."
        return 0
    fi
    step "Installing nginx and certbot" install_packages nginx certbot python3-certbot-nginx &&
        step "Leading $domain to the panel" write_site "$domain" "$port" || return 1
    if step "Getting a certificate for $domain" get_certificate "$domain"; then
        put_setting "PUBLIC_HTTPS_URL=\"https://$domain\""
        ! run_pm2 describe emberhelm > /dev/null 2>&1 || step "Restarting the panel" run_pm2 restart emberhelm
        FINAL_URL="https://$domain"
        good "The panel is at ${BOLD}$FINAL_URL${NC}"
    else
        FINAL_URL="http://$domain"
        note "The panel is at $FINAL_URL, without HTTPS. Check that the domain points to $ADDRESS and that ports 80 and 443"
        echo "    are open, then run:  emberhelm https $domain"
    fi
}

# ---------------------------------------------------------------- What the menu offers

# Asks for the owner's account and leaves it where createuser looks for it.
ask_owner() {
    local again=""
    while true; do
        ask EMBERHELM_OWNER_USER "Name, at least 3 characters" "admin" || return 1
        [ ${#EMBERHELM_OWNER_USER} -lt 3 ] || break
        note "The name is too short."
    done
    while true; do
        ask_secret EMBERHELM_OWNER_PASS "Password, at least 8 characters (it is not shown)" || return 1
        [ ${#EMBERHELM_OWNER_PASS} -ge 8 ] || { note "The password is too short."; continue; }
        ask_secret again "The same password again" || return 1
        [ "$EMBERHELM_OWNER_PASS" != "$again" ] || break
        note "These are not the same."
    done
}
# Once the account exists, nobody needs the password any more. PM2 would keep it in its list, in plain text.
forget_password() { unset EMBERHELM_OWNER_USER EMBERHELM_OWNER_PASS; }

create_owner() {
    title "The owner's account"
    echo "  A name that exists gets the new password and becomes the owner."
    [ -n "$TERMINAL" ] || { bad "There is no terminal to ask on."; return 1; }
    ask_owner || return 1
    export EMBERHELM_OWNER_USER EMBERHELM_OWNER_PASS
    step "Saving the account" setup_owner
    local status=$?
    forget_password
    return $status
}

# install_panel emberhelm | emberhelm-dev
install_panel() {
    local program=$1 way="${EMBERHELM_RUNTIME:-}" port owner="" room
    [ "$program" = emberhelm ] && title "Installing the panel" || title "Installing the developer panel"
    room=$(df -Pm . | awk 'NR == 2 { print $4 }')
    [ "${room:-9999}" -ge 3000 ] || note "There is only ${room} MB of room on this disk. The panel takes about 2000, and every server more."

    if [ -z "$way" ] && [ -n "$TERMINAL" ]; then
        echo "  How should game servers run?"
        echo -e "    ${BOLD}1${NC}  In Docker, each in a container of its own (best)"
        echo -e "    ${BOLD}2${NC}  Directly on this machine, where Docker cannot be used"
        ask way "Choose" "1" || return 1
    fi
    case "${way:-1}" in
        1 | docker) way=docker ;;
        2 | local) way=local ;;
        *) bad "\"$way\" is neither docker nor local."; return 1 ;;
    esac

    if has_owner && [ -z "$EMBERHELM_OWNER_PASS" ]; then
        good "The accounts stay as they are"
    else
        if [ -n "$EMBERHELM_OWNER_USER" ] && [ -n "$EMBERHELM_OWNER_PASS" ]; then :
        elif [ -n "$TERMINAL" ]; then
            echo -e "\n  Choose the account you will sign in with."
            ask_owner || return 1
        else
            EMBERHELM_OWNER_USER="admin"
            EMBERHELM_OWNER_PASS=$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')
            MADE_UP=$EMBERHELM_OWNER_PASS
        fi
        owner=$EMBERHELM_OWNER_USER
        export EMBERHELM_OWNER_USER EMBERHELM_OWNER_PASS
    fi

    echo
    must "Installing the tools it needs" install_tools
    if needs_swap; then step "Adding 2 GB of swap, because this machine has little memory" add_swap || note "The build may run out of memory."; fi
    must "Installing Node.js" install_node
    if [ "$way" = docker ]; then must "Installing Docker" install_docker
    else step "Installing Java" install_java || note "Go on without it: other kinds of servers work, Minecraft does not."
    fi
    must "Writing the settings" write_settings "$way"
    must "Installing the panel's packages" install_dependencies
    has pm2 || step "Installing PM2, which keeps the panel running" run_root npm install -g pm2 --no-audit --no-fund || true   # the panel brings one along
    [ -z "$owner" ] || must "Making the owner's account" setup_owner
    forget_password
    must "Building the panel" build_application
    port=$(port_of "$program")
    must "Starting the panel" start_panel "$program"
    must "Waiting until it answers" health_check "$port" "$program"
    step "Starting it with the machine from now on" start_with_machine || note "After a restart of the machine, start it with:  pm2 resurrect"
    step "Making the command \"emberhelm\"" register_command

    if [ "$program" = emberhelm ]; then
        offer_firewall
        if [ -n "${EMBERHELM_DOMAIN:-}" ]; then setup_https "$EMBERHELM_DOMAIN"
        elif [ -n "$TERMINAL" ]; then
            title "HTTPS"
            echo "  Without it, passwords travel readable for everybody on the way."
            ! yes_to "Set up a web address with HTTPS?" || setup_https
        fi
    fi

    find_address
    title "${GREEN}Emberhelm is ready${NC}"
    echo -e "    Open       ${BOLD}${CYAN}${FINAL_URL:-http://$ADDRESS:$port}${NC}"
    [ -z "$owner" ] || echo -e "    Name       ${BOLD}$owner${NC}"
    [ -z "$MADE_UP" ] || echo -e "    Password   ${BOLD}$MADE_UP${NC}   ${YELLOW}change it on the Account page${NC}"
    echo -e "    Menu       ${BOLD}emberhelm${NC}"
    [ -n "$FINAL_URL" ] || say_if_closed "$port"
    echo
}

show_status() {
    local program port state
    find_address
    title "What runs"
    for program in emberhelm emberhelm-dev; do
        port=$(port_of "$program")
        if answers "$port"; then state="${GREEN}runs${NC} at http://$ADDRESS:$port"; else state="${GRAY}does not run${NC}"; fi
        [ "$program" = emberhelm ] && echo -e "    Panel             $state" || echo -e "    Developer panel   $state"
    done
    ! has docker || echo -e "    Game servers      $(docker ps -q --filter name=^emberhelm-server- 2> /dev/null | wc -l) in Docker"
    echo -e "    Memory            $(free -h 2> /dev/null | awk '/^Mem:/ { print $3 " of " $2 " in use" }')"
    echo -e "    Disk              $(df -Ph . | awk 'NR == 2 { print $4 " free" }')"
}

menu() {
    local choice
    while true; do
        print_banner
        echo
        echo -e "    ${BOLD}1${NC}  Install the panel"
        echo -e "    ${BOLD}2${NC}  Update it"
        echo -e "    ${BOLD}3${NC}  What runs"
        echo -e "    ${BOLD}4${NC}  Web address with HTTPS"
        echo -e "    ${BOLD}5${NC}  Make an owner, or give one a new password"
        echo -e "    ${BOLD}6${NC}  Install the developer panel"
        echo -e "    ${BOLD}7${NC}  Uninstall"
        echo -e "    ${BOLD}0${NC}  Leave"
        echo
        ask choice "Choose" || return 0
        case "$choice" in
            1) install_panel emberhelm ;;
            2) bash update.sh <&3 3<&- ;;
            3) show_status ;;
            4) setup_https ;;
            5) create_owner ;;
            6) install_panel emberhelm-dev ;;
            7) go_to uninstall.sh <&3 ;;
            0 | q | exit) return 0 ;;
            *) bad "\"$choice\" is not in the list." ;;
        esac
        ask choice "Press Enter to go back to the menu" || return 0
    done
}

go_to() { [ -z "$LOG" ] || rm -f "$LOG"; exec bash "$PANEL_ROOT/$1" "${@:2}"; }

# Only here at the end does anything start, so a script that arrives cut off does nothing.
main() {
    if [ "$EUID" -ne 0 ] && ! has sudo; then bad "Run this as root, or install sudo."; exit 1; fi
    [ "$EUID" -eq 0 ] || sudo -v || exit 1   # it asks for the password now, and not in the middle of a step
    trap '[ -z "$LOG" ] || rm -f "$LOG"' EXIT
    WORK_DIR="."
    locate_or_clone_repo
    cd "$WORK_DIR" || exit 1
    PANEL_ROOT="$(pwd -P)"
    # What came straight from the web hands over to the file that belongs to this version of the panel.
    [ -f "${BASH_SOURCE[0]:-}" ] || go_to install.sh "$@"

    case "${1:-}" in
        main) print_banner; install_panel emberhelm ;;
        dev) print_banner; install_panel emberhelm-dev ;;
        update) shift; go_to update.sh "$@" ;;
        https) setup_https "${2:-}" ;;
        owner) create_owner ;;
        status) show_status; echo ;;
        uninstall) shift; go_to uninstall.sh "$@" ;;
        "") if [ -n "$TERMINAL" ]; then menu; else print_banner; install_panel emberhelm; fi ;;
        *) sed -nE '2,20s/^# ?//p' "$PANEL_ROOT/install.sh"; exit 1 ;;
    esac
}
main "$@"
