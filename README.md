# Shin Azabu 新麻布

English · [中文](README.zh-CN.md)

**[Try the interactive tour](https://sloegin.github.io/ShinAzabu/)** · Desktop browser · English · No installation required

Shin Azabu is a desktop client for herdr-core. It turns your spaces and agents into a miniature 3D office.
Every machine is a floor, every space is a pod of desks, every agent is a paper sticker person. Click someone to open
their conversation (their recent posts and your prompts as Markdown, permission asks, a message box), keep an inbox,
get notifications and sounds, open spaces and hire agents, and forward remote ports. It runs alongside the Herdr app and
sees the same herdr-core world.

![The office on a sunny afternoon: eight spaces, fifteen agents](docs/screens/office.png)

| | |
|---|---|
| ![Two conversation drawers: a finished reply rendered as Markdown, and a permission ask with its options](docs/screens/conversation.png) | ![The inbox: permission asks first, then finished agents](docs/screens/inbox.png) |
| Conversations: replies as Markdown, permission asks with their options | Inbox: what needs you, then what finished |

![A low look across the desks: an idle agent on a pantry stool, others at their desks](docs/screens/wander.png)

*Idle agents leave their desks for the pantry, the sofa, the windows; working ones type, blocked ones wave.*

![The same floor at night in the rain](docs/screens/rain.png)

*Screenshots use the built-in fake world (`--world busy` / `--world demo`, see [development](docs/development.md)), not real data.*

Shin Azabu is an independent client and is not affiliated with Herdr.

Building, tests, development flags and the code layout: [docs/development.md](docs/development.md).

## What it does

- **Office**: one floor per machine (local first, then ssh machines). Spaces are desk pods with a sign; the floor grows
  with the spaces, then compresses, then pages. A live city outside; sky and light follow local time; rain, snow and fog
  follow the real weather where you are (Settings → General → Weather: a city, or located by IP; Open-Meteo / ipapi.co).
- **People**: working agents type, blocked ones stand and wave, done ones keep cheering. Idle agents wander to the
  printer, the pantry (sink, coffee, fridge, vending machine, stools), the sofa, the hub table, plants and windows —
  one to three stops per outing — then go back to their desk; one whose drawer is open (not folded) stays there. A
  monitor shows code while working and a still desktop when its agent is idle; empty desks stay dark. Each office
  terminal has its own desk and a paper robot standing on a box or crate. The robot types when the terminal receives output.
- **Conversations**: click a person (or their computer) to open their drawer; this also calls a wandering agent back to
  their desk. You can open several drawers side by side. When space runs out, the least recently used fold into
  vertical strips. A reply stays unread (the inbox counts it, the agent keeps cheering) until its drawer has the focus:
  a folded one's strip turns teal and glows (orange for an ask), an open one glows green inside its edge. Drafts are
  kept per agent. Posts read oldest → newest with a live "working" line at the bottom; drop files in to paste their
  paths (copied to the agent's machine first when it is remote). The button in a drawer's header switches it, in
  place, between the chat and the agent's own terminal (attached live to its pane; drag the left edge to resize; files dropped on it are pasted at its prompt as paths). Each
  agent opens in the view you used last; one you never opened uses Settings → Agent → "Agents open as". The chat keeps
  the last 1–20 turns (Settings → Agent → "Chat history", 5 by default); after a restart or a resume, a Claude Code,
  Codex or Antigravity agent's earlier turns are read back from its session log, and a change applies at once to the chats that are open.
- **Terminals**: Hire → Shell starts an office terminal in that space and opens it in a terminal drawer beside the
  conversations (xterm.js; drag its left edge to resize, each terminal remembers its own width).
  Cmd+click on macOS or Ctrl+click on Linux opens a URL or a local absolute file path. On Linux, Ctrl+Shift+C copies the selection.
  Shells you opened in Herdr itself have a desk in their space too.
  Closing the drawer keeps the shell running. Click its monitor to reopen it, or type `exit` in the shell to remove the desk.
  If you start an agent in the shell, you can switch between its chat and terminal. When the agent exits back to the shell,
  the desk becomes an office terminal again.
- **Inbox**: permission asks first, then agents that finished while you weren't looking (follows Herdr's "seen").
- **Mods**: a mod is a folder you drop into `~/.config/shinazabu/mods/`. It can put a small model (a fax, say) in
  the office's near corner or the meeting room, open a panel beside the conversations, add entries to the inbox and send
  notifications. Settings → Mods turns them on (after a consent step), gives them an area and shows their status; the
  reception computer lists the mods that have no area, and shows which of them have something unread. How to write one:
  [docs/mods.md](docs/mods.md). Ready-made mods are in `examples/mods/`: [Google Chat](examples/mods/google-chat/README.md) (your own chats in the inbox, read and
  reply in a panel; setup in its README) and `hello-fax`, the minimal sample.
- **Toolbar**: ＋ New floor (add an ssh machine with `hc machine add`), Spaces (per space: look at it, Hire, Manage,
  Ports on a remote space, Close; Manage lists the space's agents and terminals — click one to open its drawer,
  Dismiss / Close ends it after a second click, or a 1.5 s hold when it is busy), Ports (remote port forwarding for
  the shown floor), Settings (theme, language, weather, notifications, sound, the view agents open in), ⛶ (full screen). Closing a
  space keeps its desks as an "Open Space" until its people have walked out; a new space opened meanwhile moves into
  those desks.
- **First launch**: a hands-on welcome tour in a fake "Welcome" office (hire an agent, send it a message, answer a
  permission ask, open a shell), then the window reopens in your real office. Settings → General → "Replay welcome tour"
  runs it again. A web demo of the tour is built into `app/dist-web/` (English, desktop only).
- **Themes**: Settings → Theme: the Azabu office, a spaceship or a sea train. The spaceship's spaces line a long work bay, with a ringed
  planet outside; there rain is a meteor shower, snow an aurora and fog cosmic dust. The sea train is a Taisho-era carriage that crosses
  a calm sea very slowly; turn the view to find the red torii far out. Agents, spaces and mods are the same in all three.
  Want an office of your own? Fill in section 1 of [`docs/theme-prompt.md`](docs/theme-prompt.md) and give the file to your agent in
  a checkout of this repository. Put the folder it makes into `~/.config/shinazabu/themes/` and pick it in Settings → Theme.
- **Orca's bots instead of herdr** (experimental): Settings → Source switches the office to the bots of [Orca](https://www.onorca.dev) on this
  computer, and back; one source at a time. A bot sits at its project, or at "No project". Every group has a table: open its chat
  and its bots come to the table, and each goes back to its desk to work, or some time after the chat is left. A click on the table's sign opens the group chat (one message to everybody, @ names somebody), and lets bots join or leave or closes the group;
  new groups are made in the spaces list. Orca lets only you change groups, so connect it once in Settings → Source with a **Local-only
  link** from Orca's settings. A project can be closed (hidden in Orca, nothing is deleted) and reopened. A bot is made or deleted in Orca
  itself: the office's buttons open it. A bot's drawer has a tab for each chat, its
  main one and one for each group. What Claude bots ask can be answered in the office once **Settings → Agent** is turned on; the others are
  answered in Orca (**Open in Orca**). While Orca does not run, a button starts it without a window until the office closes; the office never
  starts it by itself. Not available with Orca: new spaces, renaming, stopping a bot, terminals, ports, floors for other machines and
  the secretary. Tried with Orca 1.4.324 on macOS.
- **Language**: English by default; Settings → General → Language switches to 中文.

## Secretary

A secretary at the reception desk, on every floor, gets you ready for a standup. They are an ordinary agent running on
this computer. Click them to open their panel at the left edge of the window: Standup and Chat are two tabs on one
page, and their terminal is on its back (Cmd+↑ or the terminal button turns the panel over, and back to the tab you left).

- **Standup**: **Prepare standup** lists the work finished and still unfinished since your last report (the first one
  looks back 24 hours; preparing again within 30 minutes of a report replaces it). Tick what belongs in the report,
  **Drop** unfinished items you no longer want listed, then **Generate report**. Today's part is only what was left
  unfinished, never new plans. Finished turns that no item covers are shown under the list.
- **How it reads**: one item for each piece of work, not for each turn, starting with the project's name and written in
  your own voice, ready to read out to your team. If a project goes by a product name, tell the secretary in the chat:
  they keep it in `memory.md`. The list and the report are in the language of Settings → General → Language, whatever
  `soul.md` says.
- **Turn on**: Settings → Secretary: switch it on; the agent type above the switch is Claude Code unless you pick Codex,
  Antigravity or Kiro. Then switch on **Secretary can read** in the Spaces list; every space is off until you do. Agents
  started in the Herdr app count too. With Claude Code, the first start asks once whether to trust the secretary's
  folder: accept it in the terminal view. Closing the office leaves the secretary running; switching them off ends their
  terminal, discards a standup in progress and keeps the files.
- **Files**: `<config dir>/secretary/` (by default `~/.config/shinazabu/secretary/`). `records/` backs up prompts,
  replies and asks; the secretary's own folder `home/` has `soul.md` (character, tone and report style, but not the
  language; yours to edit) and `memory.md` (what they chose to remember). Records are kept 30 days; those newer than your
  last report stay until the next one, however long the secretary is off. Once a report can no longer be replaced, the
  next cleanup (at office start and every 6 hours) leaves only the report, for 30 days; a standup waiting at its list
  keeps its material. Unfinished items stay until done or dropped.
- **Clearing** (Settings → Secretary, each with a second click): **Clear soul** restores the default, **Clear memory**
  empties it, and **Delete all records** removes the backup, standups, reports and unfinished items (soul and memory
  stay). Each starts a new session. None deletes the agent programs' own session logs. Switching a space off stops its
  records being used, even if you switch it on again, and drops its unfinished items and any standup in progress; the
  records stay on disk until they expire, and reports already made and the memory stay.
- **Not a sandbox**: the secretary runs as you. The office hands them only material from allowed spaces and tells them
  to stay in their folder, but they could open other files.
- **What can be missed or slip in**:
  - Work done while the office is closed is read back only for agents still there, only for Claude Code, Codex and
    Antigravity, and only from the recent end of the session log, so a long stretch can be partly missing.
  - For Kiro and OpenCode, prompts typed in the terminal are not seen, and a turn that ends with the next prompt already
    queued is not recorded.
  - Nothing said before a space was switched on, or while the secretary was off, is added later.
  - An agent that moved between spaces before the office first saw it, or left a space and came back while the office was
    closed (it counts as having stayed), brings what it did elsewhere along.
  - `/resume` in an existing terminal may bring in another space's session.

## Keys and mouse

Cmd is Ctrl off the Mac, except Cmd+W, Cmd+O and Cmd+arrow keys, which are Alt+W, Alt+O and Alt+arrow keys there (Ctrl+W and Ctrl+O stay the shell's in a terminal). Settings → Shortcuts lists them too.

| Key | What it does |
|---|---|
| Hold Space | Name tags over everyone (agent icon, name, space colour); let go to hide them. Not while typing in a field or a terminal. |
| Cmd+W (Alt+W off the Mac) | Closes what is on top: an open form, then the quick radial, then the active drawer (a terminal drawer only hides; its shell keeps running). Never closes the window; on the Mac Cmd+Shift+W and Cmd+Q do, elsewhere the window's × or Alt+F4. |
| Cmd+O (Alt+O off the Mac) | Opens the New space form for the floor you are on, as the dock's button does; also from inside a terminal. |
| F11 | Full screen on / off, like the toolbar's ⛶ (on the Mac the system's Ctrl+Cmd+F works too). |
| Shift+Cmd+↓ (Shift+Alt+↓ off the Mac) | Folds every open drawer into a strip, also from inside a terminal (where Esc is the shell's); none closes. A click on a strip opens it again; Cmd+← / Cmd+→ can enter strips with reminders. |
| Cmd+← / Cmd+→ (Alt+← / Alt+→ off the Mac) | The eligible drawer to the left / right becomes active, skipping manually folded drawers without reminders; with no drawer focused (after a click outside them), → goes to the leftmost and ← to the rightmost. On the Mac, in a text field it first moves the caret to the start / end of the whole text; the next press switches. |
| Shift+Cmd+← / → (Shift+Alt off the Mac) | Moves the active drawer left / right. On the Mac, in a text field it first selects to the line's start / end; it moves once the caret sits at that end of the field with nothing selected. |
| Cmd+↑ (Alt+↑ off the Mac) | Turns the active agent's drawer over, chat ⇄ terminal, as its switch button does. The first press switches views, preserving the draft’s caret or selection. |
| Cmd+↓ (Alt+↓ off the Mac) | Folds the active drawer into a strip and focuses the drawer on its left that has not been manually folded (on its right from the leftmost; none left: the focus leaves the drawers). Cmd+W closes it. |
| Esc | Goes back one step in the quick radial, or dismisses an open form or list. While an input method is composing, Esc cancels the candidate. |
| Enter | Sends the message. Shift+Enter (or Alt+Enter) is a new line. In a form, Enter submits (Cmd+Enter in a multi-line field). |
| ↑ / ↓, Tab | In a folder field: move through the suggestions; Tab completes. |
| F1 | Debug overlay. |

| Mouse | What it does |
|---|---|
| Drag | Turn the camera. |
| Right-drag (or Cmd/Ctrl/Shift+drag) | Pan. |
| Scroll | Zoom. |
| Click a mod's model, or the reception computer | A mod's model opens its panel. The reception computer opens a ring of the mods that have no area, plus Manage (Settings → Mods). |
| Click a person or their monitor | Open their drawer (and call them back to their desk). |
| Click a space's sign | The radial menu offers Find (top), Hire (left), Dismiss (right) and Close (bottom). Choose Find to locate an agent or terminal. Click the center of the second ring to go back. Hover to locate them, then click to open their drawer. Closing and dismissing need a second click, and a second click within 1.5 s is ignored. An agent that is working (or waiting for approval) or a terminal still running a program says so, and after those 1.5 s is dismissed only by holding its slice (or Manage's button) for another 1.5 s. |
| Drop files on a chat or terminal | Puts their paths into the message or the terminal prompt. |

## Requirements

- Tested on macOS and Linux.
- Node.js 26 and npm are recommended. The locked dependencies also support Node.js 22 from 22.22.2 and 24 from 24.15.0.
- For your real office, install [herdr-core](https://github.com/herdrdev/herdr-core). Shin Azabu looks for `hc` in
  `SHINAZABU_HC` (full executable path), then on `PATH`, then in `~/.local/bin`, `/opt/homebrew/bin` and `/usr/local/bin`.
  If it cannot connect, it tries `hc server start`. You can leave the Herdr app closed.
- Or, with Orca as the source, the Orca app. On Linux, put its `orca` command on `PATH`, or its full path in `SHINAZABU_ORCA`.

## Download

Packages are on the [Releases page](https://github.com/SloeGin/ShinAzabu/releases). They bring their own Node.js; `hc` stays separate.

- **macOS (Apple silicon):** open the `.dmg` and drag the app to Applications. The app is not signed with an Apple developer
  certificate, so macOS stops the first start: choose System Settings → Privacy & Security → "Open Anyway".
- **Debian, Ubuntu (x64):** `sudo apt install ./ShinAzabu-<version>-linux-amd64.deb`.
- **Other Linux (x64):** unpack the `.tar.gz` and run `shinazabu`. It needs unprivileged user namespaces for its sandbox; without
  them it does not start. Do not get around that with `--no-sandbox`.

## Run from source

Run these commands from the repository root.

```sh
cd app
npm install
npm start
```

The first install downloads Electron and installs the backend dependencies. On first launch, the welcome tour uses
sample data. Finish or skip it to enter your real office. To try just the tour without `hc`, run
`npm start -- --world welcome` instead of `npm start` from `app/`.

**Weather privacy.** Live weather is on by default after you finish or skip the first desktop tour.
With no city set, ipapi.co estimates your location from your IP address. Open-Meteo receives coordinates for forecasts
and any city you enter for geocoding. Disable live weather under Settings → General. To prevent the very first lookup,
launch with `SHINAZABU_NO_NET=1 npm start` and turn off live weather before restarting. The web tour makes no weather requests.

A second normal launch focuses the existing window. Closing the window stops the Shin Azabu backend.
One small background program, `agent-remote`, goes on: it carries what agents ask to the office or to a remote. It starts only when there is
a Codex agent, or when answering in the office or a remote is turned on. Settings → Agent → Background program → **Stop** ends it.
Settings live in `~/.config/shinazabu/config.json`. Set `SHINAZABU_CONFIG_DIR` to use another directory.

## Linux

- From source on Ubuntu 23.10 or later, Electron may stop with "The SUID sandbox helper binary was found, but is not configured
  correctly". Allow its sandbox from `app/`: `sudo chown root node_modules/electron/dist/chrome-sandbox && sudo chmod 4755
  node_modules/electron/dist/chrome-sandbox`. The `.deb` needs none of this.
- Electron may need GTK 3, NSS and libasound. Opening local files uses `xdg-open`.
- Notifications: shown by the app itself (Electron), so a click brings the window forward and opens that person. A
  backend run without the app uses `notify-send` (libnotify); without it there are none, silently.
- Sounds: `paplay`, playing freedesktop's `complete.oga` (done) and `dialog-warning.oga` (needs you).

## Codex terminals on local and SSH machines

New space and Hire use herdr-core's terminal.run for both local and SSH rooms.
Each new or resumed Codex terminal starts its own App Server on the target machine.
No launcher installation is required there. The terminal connects through a Unix socket under
`~/.cache/agent-remote/codex/pane.XXXXXXXX/`. The server exits with its terminal.
Compatible local clients such as PSV Agent Remote can connect to these sockets
to read and control sessions. No TCP listener is opened.

If the server cannot start, Office falls back to `codex --no-daemon`. To use standalone Codex for all rooms,
start the Office backend with `SHINAZABU_CODEX_SERVER=0`.

## Known limits

- Claude Code, Codex and Antigravity can show prompts entered in the terminal when their session logs are available.
  When a reply has to be read from the terminal screen, its Markdown may include fragments of the terminal interface.
- Codex history requires a unique open session file or an explicit resume ID. Otherwise the drawer falls back to
  the terminal screen. Two agents in the same folder can have different conversations.
- **Answer in the office:** Settings → Agent → **Turn on…** lets Claude Code hand its approvals and questions to the office through a
  hook, instead of being read from the screen. You see what is written into Claude Code's settings first. Codex hired in the office needs
  no setting.
- **Remote control:** Settings → Remote lets the office handle a [PSV Agent Remote](https://github.com/SloeGin/PSV_Agent_Remote): approvals, questions,
  messages, photos and voice, through an MQTT broker on any computer, with TLS and a login if you want. It goes on while the office is closed. **Add
  a remote…** pairs one: it scans a code or shows six digits. From then on only paired remotes are heard, and all they say and hear is sealed
  between them and this computer. Without pairing, anybody who reaches the broker can approve commands. With the broker on your network, macOS asks once whether Shin Azabu may find devices there: allow it. To write a
  remote for another device, see [its protocol](https://github.com/SloeGin/PSV_Agent_Remote/blob/main/docs/remote-protocol.md). Voice needs `whisper-cli` (whisper.cpp) on this computer.
  A computer without the office can be set up from a terminal, with `agent-remote` from the PSV Agent Remote repository.
- If Shin Azabu cannot read the approval options, choose **Switch to terminal** to answer there. If the connection
  drops while sending an answer, check the terminal before trying again.
- New space and Hire can continue one of the agent's three most recent sessions in that folder (Claude Code, Codex,
  Antigravity, Kiro). Sessions another live agent has open are left out: exactly for Claude Code, by a best guess for
  Codex (a fresh `codex` is matched to the session that began after it), Antigravity (its conversation list's status)
  and Kiro (the status `kiro-cli chat --list-sessions` reports).
- Forwards update on the backend's 5 s scan; while the ports menu is open the backend scans that machine over ssh.
- People are picked by their sticker's box, so the transparent corners of wide poses can catch a click.
- Adding a machine that needs a password, a new host key or herdr-core installed has to be done in your own terminal;
  the New floor dialog shows the command.

## License

MIT, see [LICENSE](LICENSE). See also the [agent icon notices](app/renderer/assets/agents/LICENSES.md).
Vendored libraries keep their own licenses, next to them in `app/renderer/vendor/`:
three.js r128 (MIT), marked (MIT), DOMPurify (Apache-2.0 or MPL-2.0), xterm.js 5.5.0 + addon-fit 0.10.0 + addon-webgl 0.18.0 (MIT), qrcode-generator 2.0.4 (MIT). Weather data comes from
[Open-Meteo](https://open-meteo.com/) (CC BY 4.0; its free API is for non-commercial use).
