<p align="center">
  <img src="docs/hero.webp" alt="Emberhelm. Run Minecraft and other game servers from one place. Made by Nexera." width="100%">
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/github/license/thenexera/emberhelm?style=flat-square&labelColor=1a2130&color=ffb43a"></a>
  <img alt="Version" src="https://img.shields.io/github/package-json/v/thenexera/emberhelm?style=flat-square&labelColor=1a2130&color=ffb43a&label=version">
  <img alt="Node.js 22 or newer" src="https://img.shields.io/badge/node.js-22%20or%20newer-4bd28a?style=flat-square&labelColor=1a2130">
  <img alt="Runs on Ubuntu and Debian" src="https://img.shields.io/badge/runs%20on-Ubuntu%20and%20Debian-63c5f2?style=flat-square&labelColor=1a2130">
</p>

<p align="center">
  <a href="#install">Install</a> &nbsp;|&nbsp;
  <a href="#what-you-get">What you get</a> &nbsp;|&nbsp;
  <a href="#looking-after-it">Looking after it</a> &nbsp;|&nbsp;
  <a href="#security">Security</a> &nbsp;|&nbsp;
  <a href="#working-on-the-code">Working on the code</a>
</p>

Emberhelm is a control panel that you host yourself. You make a server in your browser, press **Start**, and play.
Each server is a small island in the night sky. While it runs, its lanterns are lit.

<p align="center">
  <img src="docs/tour.gif" alt="A tour of the panel: starting a server, talking to players in the console, browsing plugins, making a backup and changing the accent colour" width="100%">
</p>

## Install

On a machine with Ubuntu or Debian:

```bash
curl -fsSL https://raw.githubusercontent.com/thenexera/emberhelm/main/install.sh | sudo bash
```

A menu opens. Choose **Install the panel**, pick a name and a password, and open the address it shows at the end.
It takes a minute or two, and it starts again by itself when the machine restarts.

The installer brings what is missing (Node.js, Docker, PM2) and can also set up a web address with HTTPS and a
firewall. It asks before it does either.

<details>
<summary><b>With Docker Compose</b></summary>

<br>

```bash
git clone https://github.com/thenexera/emberhelm.git
cd emberhelm
EMBERHELM_OWNER_USER=admin EMBERHELM_OWNER_PASS=choose-a-long-one docker compose up -d --build
```

Then open port 6767. The panel makes a container for each game server, so it needs Docker's socket.

</details>

<details>
<summary><b>In a setup script, without questions</b></summary>

<br>

```bash
curl -fsSL https://raw.githubusercontent.com/thenexera/emberhelm/main/install.sh \
  | sudo NON_INTERACTIVE=true EMBERHELM_DOMAIN=panel.example.com bash
```

| Setting | What it decides |
| --- | --- |
| `EMBERHELM_OWNER_USER`, `EMBERHELM_OWNER_PASS` | The owner's account. Without them it is `admin`, with a random password that is shown once at the end. |
| `EMBERHELM_RUNTIME` | `docker` for a container for each server, `local` to run them directly on the machine. |
| `EMBERHELM_DOMAIN` | A web address with HTTPS. The domain has to point to the machine already. |

</details>

<details>
<summary><b>What it needs</b></summary>

<br>

- 64-bit Ubuntu 22.04 or newer, or Debian 12 or newer.
- 2 GB of memory for the panel and a small server. A Minecraft server with friends wants 4 GB or more.
- Port 6767 for the panel, 6868 for SFTP, and one port for each server (Minecraft's is 25565).

</details>

## What it runs

<table>
  <tr>
    <td align="center" width="14%"><img src="src/web/assets/software/paper.webp" width="52" alt=""><br>Paper</td>
    <td align="center" width="14%"><img src="src/web/assets/software/purpur.webp" width="52" alt=""><br>Purpur</td>
    <td align="center" width="14%"><img src="src/web/assets/software/folia.webp" width="52" alt=""><br>Folia</td>
    <td align="center" width="14%"><img src="src/web/assets/software/spigot.webp" width="52" alt=""><br>Spigot</td>
    <td align="center" width="14%"><img src="src/web/assets/software/vanilla.webp" width="52" alt=""><br>Vanilla</td>
    <td align="center" width="14%"><img src="src/web/assets/software/fabric.webp" width="52" alt=""><br>Fabric</td>
    <td align="center" width="14%"><img src="src/web/assets/software/quilt.webp" width="52" alt=""><br>Quilt</td>
  </tr>
  <tr>
    <td align="center"><img src="src/web/assets/software/forge.webp" width="52" alt=""><br>Forge</td>
    <td align="center"><img src="src/web/assets/software/neoforge.webp" width="52" alt=""><br>NeoForge</td>
    <td align="center"><img src="src/web/assets/software/velocity.webp" width="52" alt=""><br>Velocity</td>
    <td align="center"><img src="src/web/assets/software/bungeecord.webp" width="52" alt=""><br>BungeeCord</td>
    <td align="center"><img src="src/web/assets/software/nodejs.webp" width="52" alt=""><br>Node.js</td>
    <td align="center"><img src="src/web/assets/software/python.webp" width="52" alt=""><br>Python</td>
    <td align="center"></td>
  </tr>
</table>

Each Minecraft version gets the Java it needs, on its own.

## What you get

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/console.webp" alt="The console of a running server">
      <h3>A live console</h3>
      Read along, send commands and keep the ones you use often. Players, memory, processor and network stand beside it.
      When a server cannot start, the panel says why and often has a button that puts it right.
    </td>
    <td width="50%" valign="top">
      <img src="docs/plugins.webp" alt="The plugin catalogue">
      <h3>Plugins, mods and modpacks</h3>
      Search Modrinth without leaving the page. What a plugin needs is installed along with it, and the panel picks the
      version that fits your server. Updates take one click.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/worlds.webp" alt="The three dimensions of a world">
      <h3>Worlds</h3>
      Download your world, bring in another one, or let the Nether grow anew and leave the rest alone.
    </td>
    <td width="50%" valign="top">
      <img src="docs/backups.webp" alt="Backups and schedules">
      <h3>Backups and schedules</h3>
      Back up by hand or on a timer, and go back to any copy. Restarts and commands can run on a timer too.
    </td>
  </tr>
</table>

And also:

- **Files** in the browser with an editor, uploads of any size and zip files, or over SFTP.
- **Players**: who is online, operators, the whitelist and bans.
- **Friends as helpers**: give somebody the console but not the files, or the backups but not the settings.
- **Limits** for memory, processor and disk, for each server and for each person.
- **Networks**: connect servers to a Velocity proxy with one click.
- **Playit.gg tunnels**, for when you cannot open a port at home.
- **Discord messages** when a server crashes, a backup is made or somebody keeps guessing passwords.
- **An API with keys**, for your own tools.
- **Your colours**: five accents, three views, and your own name and logo.

<p align="center">
  <img src="docs/phones.webp" alt="The panel on a phone: overview, console and backups" width="100%">
</p>
<p align="center">All of it works on a phone.</p>

## Looking after it

After the installation there is a command, `emberhelm`. On its own it opens the menu.

| Command | What it does |
| --- | --- |
| `emberhelm status` | Says what runs, and where. |
| `emberhelm update` | Gets the newest version. It is built while the panel keeps running, which is then away for about two seconds. If the new version does not start, the old one comes back. |
| `emberhelm https panel.example.com` | Gives the panel a web address with HTTPS. |
| `emberhelm owner` | Makes an owner, or gives one a new password. |
| `emberhelm dev` | Installs the developer panel on port 3000. |
| `emberhelm uninstall` | Removes the panel **with all its servers, worlds and backups**. It asks first. |

Your servers keep running while the panel updates. There is also an update button under **Settings, Updates**.

Everything that is yours is in one folder, `/opt/emberhelm/.data`. Copy it, and you have copied it all.

## Security

- Sign-in with two-step codes, and a pause after too many wrong passwords.
- With Docker, every server runs in a container of its own, with its own limits.
- Files are opened in a way that no link and no archive can lead out of a server's folder.
- Accounts, keys and worlds lie in a folder that other users of the machine cannot open.
- Each person sees only what they were given. An activity list keeps who did what.
- **Set up HTTPS before others use the panel.** Without it, passwords travel readable for everybody on the way.

Whoever is an administrator of the panel can run programs on the machine, because that is what game servers are.
Give that role only to people you would give the machine to.

Found a weak spot? Please write to us through **Security, Report a vulnerability** on this page, not in a public issue.

## Working on the code

```bash
npm ci
npm run createuser    # makes the first account
NODE_ENV=development PANEL_TYPE=dev PORT=3000 npm run dev    # the panel with live changes, on port 3000

npm test              # all tests
npm run lint          # types
npm run build
```

| Folder | What is in it |
| --- | --- |
| [`src/web`](src/web) | The pages: React, Vite and Tailwind CSS. |
| [`src/server`](src/server) | The panel itself: Express and Socket.IO. `game` runs the servers, `files` guards their folders, `http` answers the pages. |
| [`src/shared`](src/shared) | What both sides have to agree on. |
| [`tests`](tests) | Tests of all of it, the installer, updater and uninstaller included. |
| [`tools/art`](tools/art) | The workshop. Every picture in the panel is rendered from code here, and nothing was drawn by hand or taken from elsewhere. |

## License

[MIT](LICENSE). Use it, change it, share it.

Emberhelm is not an official Minecraft product. It is not approved by or associated with Mojang or Microsoft.

<p align="center">
  <img src="public/emberhelm-mark.svg" width="44" alt=""><br>
  <b>Made by Nexera</b>
</p>
