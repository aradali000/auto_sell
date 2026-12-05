# ARAD BOT

A terminal-based Minecraft bot built on [mineflayer](https://github.com/PrismarineJS/mineflayer)
with a TUI powered by [blessed](https://github.com/chjj/blessed).

## Features

- 🖥️ **TUI** — chat, scoreboard, container, and input in one screen
- 🎯 **Scoreboard parser** — objectives, teams, and scores with a
  player → team reverse map for O(1) lookup
- 📦 **Container viewer** — live grid rendering with item names and counts
- 💰 **AutoSell loop** — command-based or hotbar-item based; supports
  reserved items and dual-slot transfer mode
- 🔍 **Debug mode** — packet-level logging to `debug.log` (gitignored)

## Requirements

- Node.js 18+
- A Minecraft server (offline-mode login)

## Install

```bash
git clone https://github.com/aradali000/auto_sell.git
cd auto_sell
npm install
# macOS / Linux
cp config.example.json config.json

# Windows (CMD)
copy config.example.json config.json
npm start
First run asks for username / server / port. These go to lastConfig.json
(gitignored) and are reused next time.

In-bot commands
Type these in the input bar (prefix .):

Command	Description
.help	List commands
.start / .stop	Start / stop AutoSell
.autosell on|off|once|status|kir|method	AutoSell controls
.gui on|off|close|click <slot>|shift <slot>|rclick <slot>	Container controls
.hotbar list|<0-8>|use	Hotbar controls
.debug on|off	Toggle debug logging
.quit	Disconnect and exit
Any other text is sent to the server chat.

Warning
Use this bot only on servers you own or where the administrator has allowed
bots. AutoSell in particular can be considered abuse on public servers.

License
MIT — see LICENSE.
