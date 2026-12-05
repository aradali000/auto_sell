/* =========================================================
 * ARAD BOT v6.4 FINAL
 * - Player → Team reverse map (faster, more reliable lookup)
 * - Force scoreboard min height 25 (no truncation)
 * - Full render debug logging
 * - AutoSell timeout 3000ms, log reset
 * ========================================================= */

const fs = require('fs');
const path = require('path');
const readline = require('readline');
const blessed = require('blessed');
const mineflayer = require('mineflayer');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/* ================= CONFIG ================= */
const DEFAULT = {
  server: { host: '', port: 25565, version: '1.21.11', auth: 'offline', username: 'AradBot' },
  autoSell: {
    enabled: false, openMethod: 'command', sellCommand: '/sell',
    hotbarSlot: 0, sellGuiSlots: [], confirmSlot: null,
    openDelay: 100, transferDelay: 30, closeDelay: 150, loopDelay: 500,
    maxAttempts: 3, useRightClickTransfer: false
  },
  items: { reservedItems: [] },
  terminal: { chatHeight: 14, sidebarWidth: 40, scoreboardHeight: 25, renderInterval: 100 }
};

function deepMerge(a, b) {
  const out = { ...a };
  for (const k of Object.keys(b || {})) {
    if (b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a[k] && typeof a[k] === 'object')
      out[k] = deepMerge(a[k], b[k]);
    else out[k] = b[k];
  }
  return out;
}

function loadConfig() {
  const file = path.resolve('./config.json');
  if (!fs.existsSync(file)) return DEFAULT;
  return deepMerge(DEFAULT, JSON.parse(fs.readFileSync(file, 'utf8')));
}

/* ================= DEBUG ================= */
let DEBUG_MODE = false;
function rawDebugLog(message) {
  try { fs.appendFileSync('./debug.log', `[${new Date().toISOString()}] ${message}\n`, 'utf8'); } catch (_) {}
}

/* ================= TEXT PARSER ================= */
function plainText(value) {
  if (value === null || value === undefined) return '';
  let result;
  try { result = typeof value.toString === 'function' ? value.toString() : String(value); }
  catch (_) { result = String(value); }
  return String(result).replace(/[§\u00a7][0-9a-fk-orx]/gi, '').replace(/\u0000/g, '').replace(/\r/g, '');
}

function parseChatComponent(c) {
  if (!c) return '';
  try {
    if (typeof c === 'string') return c;
    if (c.type === 'string') return c.value || '';
    if (c.type === 'compound') {
      let t = '';
      if (c.value && c.value.text) t += parseChatComponent(c.value.text);
      if (c.value && c.value.extra) t += parseChatComponent(c.value.extra);
      return t;
    }
    if (c.type === 'list') {
      let lv = c.value;
      if (lv && lv.type === 'compound') lv = lv.value;
      let t = '';
      if (Array.isArray(lv)) for (const item of lv) t += parseChatComponent(item);
      return t;
    }
    let t = '';
    if (c.text !== undefined) t += parseChatComponent(c.text);
    if (c.extra !== undefined) t += parseChatComponent(c.extra);
    return t;
  } catch (_) { return ''; }
}

/* ================= WIZARD ================= */
async function runWizard() {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const ask = q => new Promise(resolve => rl.question(q, resolve));
  const lastFile = './lastConfig.json';
  let saved = null;
  try { if (fs.existsSync(lastFile)) saved = JSON.parse(fs.readFileSync(lastFile, 'utf8')); } catch (_) {}

  console.clear();
  console.log('================================');
  console.log('       ARAD BOT v6.4');
  console.log('      (Offline Mode)');
  console.log('================================\n');

  if (saved && saved.host) {
    console.log(`Last server: ${saved.host}:${saved.port}`);
    const a = (await ask('Use last config? (Y/n): ')).trim().toLowerCase();
    if (a === '' || a === 'y' || a === 'yes') {
      rl.close(); process.stdin.removeAllListeners();
      return saved;
    }
  }

  const username = (await ask('Username: ')).trim() || 'AradBot';
  let host = (await ask('Server IP: ')).trim();
  while (!host) host = (await ask('Server IP required: ')).trim();
  const portRaw = (await ask('Port (25565): ')).trim();
  const port = portRaw ? Number(portRaw) : 25565;

  const result = { username, host, port, auth: 'offline' };
  fs.writeFileSync(lastFile, JSON.stringify(result, null, 2));
  rl.close(); process.stdin.removeAllListeners();
  return result;
}

/* ================= TUI ================= */
function buildTUI(config) {
  const T = config.terminal;
  const sbH = Math.max(25, T.scoreboardHeight); // Force min 25
  const screen = blessed.screen({ smartCSR: true, title: 'Arad Bot v6.4', fullUnicode: true });

  let renderTimer = null;
  function requestRender() {
    if (renderTimer) return;
    renderTimer = setTimeout(() => {
      renderTimer = null;
      if (!screen.destroyed) screen.render();
    }, Math.max(50, T.renderInterval || 100));
  }

  const chat = blessed.log({
    top: 0, left: 0, width: `100%-${T.sidebarWidth}`, height: T.chatHeight,
    border: { type: 'line' }, label: ' CHAT / LOGS ', tags: true,
    scrollable: true, alwaysScroll: true, scrollback: 200, mouse: true, keys: true
  });

  const scoreboard = blessed.box({
    top: 0, right: 0, width: T.sidebarWidth, height: sbH,
    border: { type: 'line' }, label: ' SCOREBOARD ', tags: false,
    scrollable: true, alwaysScroll: false, keys: true, mouse: true
  });

  const container = blessed.box({
    top: T.chatHeight, left: 0, width: '100%', height: `100%-${T.chatHeight + 3}`,
    border: { type: 'line' }, label: ' CONTAINER ', tags: true,
    scrollable: true, alwaysScroll: true, scrollback: 150, mouse: true, keys: true
  });

  const input = blessed.textbox({
    bottom: 0, left: 0, width: '100%', height: 3,
    border: { type: 'line' }, label: ' INPUT ', inputOnFocus: true, keys: true, mouse: true
  });

  screen.append(chat); screen.append(scoreboard); screen.append(container); screen.append(input);
  screen.key(['C-c'], () => process.exit(0));

  return { screen, chat, scoreboard, container, input, requestRender };
}

/* ================= LOGGER ================= */
function makeLogger(chat, requestRender) {
  const ts = () => new Date().toISOString().slice(11, 19);
  function write(tag, message, color = 'cyan') {
    const formatted = `[${ts()}] [${tag}] ${message}`;
    chat.log(`{${color}-fg}${formatted}{/${color}-fg}`);
    if (DEBUG_MODE) rawDebugLog(formatted);
    requestRender();
  }
  return {
    info: (t, m) => write(t, m, 'cyan'),
    success: (t, m) => write(t, m, 'green'),
    warn: (t, m) => write(t, m, 'yellow'),
    error: (t, m) => write(t, m, 'red'),
    raw: msg => { chat.log(msg); if (DEBUG_MODE) rawDebugLog(msg); requestRender(); }
  };
}

/* ================= CONTAINER RENDERER ================= */
function renderContainer(window, title) {
  const invStart = window.inventoryStart != null ? window.inventoryStart : window.slots.length;
  const cSlots = window.slots.slice(0, invStart);
  const pSlots = window.slots.slice(invStart);
  const lines = [];
  lines.push(`{bold}{magenta-fg}══ ${plainText(title || 'Container')} ══{/magenta-fg}{/bold}`);
  lines.push(`{gray-fg}Filled: ${cSlots.filter(Boolean).length}/${cSlots.length}{/gray-fg}\n`);

  function grid(slots, start, color) {
    const COLS = 9;
    for (let i = 0; i < slots.length; i += COLS) {
      const row = [];
      for (let j = 0; j < COLS; j++) {
        const idx = i + j;
        if (idx >= slots.length) break;
        const item = slots[idx];
        const n = String(start + idx).padStart(2, '0');
        if (item) {
          const nm = item.name.length > 9 ? item.name.slice(0, 7) + '..' : item.name;
          row.push(`{${color}-fg}[${n}] ${nm} x${item.count}{/${color}-fg}`);
        } else row.push(`{gray-fg}[${n}] ---{/gray-fg}`);
      }
      lines.push(row.join('   '));
    }
  }

  grid(cSlots, 0, 'green');
  if (pSlots.length) {
    lines.push('\n{bold}{yellow-fg}PLAYER INVENTORY{/yellow-fg}{/bold}');
    grid(pSlots, invStart, 'blue');
  }
  return lines.join('\n');
}

/* ================= AUTO SELL ================= */
class SellLoop {
  constructor(bot, config, log) {
    this.bot = bot; this.config = config; this.log = log;
    this.running = false; this.paused = false; this.processing = false;
    this.kirMode = false; this.expectingWindow = false;
    this.timer = null; this.cycleId = 0;
  }

  start() {
    if (this.running) return;
    this.running = true; this.paused = false; this.expectingWindow = false;
    this.processing = false; this.cycleId++;
    this.log.success('AUTOSELL', 'Started');
    this.tick(this.cycleId);
  }

  stop() {
    this.running = false; this.cycleId++; this.expectingWindow = false;
    this.processing = false;
    clearTimeout(this.timer); this.timer = null;
    this.log.warn('AUTOSELL', 'Stopped');
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.log.warn('AUTOSELL', 'Paused');
  }

  resume() {
    if (!this.running || !this.paused) return;
    this.paused = false;
    this.log.info('AUTOSELL', 'Resumed');
    this.tick(this.cycleId);
  }

  async tick(id) {
    if (!this.running || this.paused || id !== this.cycleId || this.processing) return;
    this.processing = true;
    try { await this.cycle(id); }
    catch (e) { this.log.error('AUTOSELL', e.message); rawDebugLog(`[AUTOSELL ERROR] ${e.stack}`); }
    finally { this.processing = false; }

    if (this.running && !this.paused && id === this.cycleId) {
      const delay = this.kirMode ? 100 : this.config.autoSell.loopDelay;
      this.timer = setTimeout(() => this.tick(id), delay);
    }
  }

  async sellOnce() {
    if (this.processing) return this.log.warn('AUTOSELL', 'Already processing');
    const id = ++this.cycleId;
    this.processing = true;
    try { await this.cycle(id); }
    catch (e) { this.log.error('AUTOSELL', e.message); }
    finally { this.processing = false; }
  }

  async cycle(id) {
    const cfg = this.config.autoSell;
    const bot = this.bot;
    if (!bot.entity) return;

    if (bot.currentWindow) {
      try { bot.currentWindow.close(); } catch (_) {}
      await sleep(300);
    }

    const maxAttempts = this.kirMode ? 10 : Math.max(1, cfg.maxAttempts);

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      if (id !== this.cycleId || this.paused || !this.running) return;
      if (bot.currentWindow) { try { bot.currentWindow.close(); } catch (_) {} await sleep(200); }

      this.expectingWindow = true;
      try {
        if (cfg.openMethod === 'command') {
          bot.chat(cfg.sellCommand || '/sell');
          this.log.info('AUTOSELL', 'Sell command sent');
        } else {
          const slot = cfg.hotbarSlot | 0;
          bot.setQuickBarSlot(slot);
          await sleep(cfg.openDelay);
          if (id !== this.cycleId) return;
          if (!bot.inventory.slots[36 + slot]) {
            this.log.warn('AUTOSELL', 'Hotbar slot empty');
            this.expectingWindow = false;
            continue;
          }
          bot.activateItem();
        }
      } catch (e) { this.expectingWindow = false; continue; }

      const window = await this.waitWindow(3000);
      this.expectingWindow = false;

      if (id !== this.cycleId) { if (window) try { window.close(); } catch (_) {} return; }
      if (!window) {
        if (attempt === maxAttempts - 1) this.log.warn('AUTOSELL', 'No GUI after retries');
        continue;
      }

      const moved = await this.transfer(window);
      if (cfg.confirmSlot != null && id === this.cycleId) {
        await sleep(100);
        try { await bot.clickWindow(cfg.confirmSlot, 0, 0); } catch (_) {}
      }
      await sleep(cfg.closeDelay);
      if (id === this.cycleId && bot.currentWindow === window) {
        try { window.close(); } catch (_) {}
      }
      if (moved > 0) this.log.success('AUTOSELL', `Transferred ${moved} items`);
      return;
    }
  }

  waitWindow(ms) {
    return new Promise(resolve => {
      if (this.bot.currentWindow) return resolve(this.bot.currentWindow);
      const timer = setTimeout(() => {
        try { this.bot.removeListener('windowOpen', onOpen); } catch (_) {}
        resolve(null);
      }, ms);
      const onOpen = w => {
        clearTimeout(timer);
        try { this.bot.removeListener('windowOpen', onOpen); } catch (_) {}
        resolve(w);
      };
      this.bot.once('windowOpen', onOpen);
    });
  }

  async transfer(window) {
    const cfg = this.config.autoSell;
    const bot = this.bot;
    const start = window.inventoryStart != null ? window.inventoryStart : window.slots.length;
    const items = [];
    for (let i = start; i < window.slots.length; i++) {
      const it = window.slots[i];
      if (!it) continue;
      if ((this.config.items.reservedItems || []).includes(it.name)) continue;
      items.push({ slot: i });
    }

    let moved = 0;
    for (let i = 0; i < items.length; i++) {
      if (!this.processing || bot.currentWindow !== window) break;
      try {
        if (Array.isArray(cfg.sellGuiSlots) && cfg.sellGuiSlots.length > 0) {
          if (i >= cfg.sellGuiSlots.length) break;
          await bot.clickWindow(items[i].slot, 0, 0);
          await sleep(cfg.transferDelay);
          await bot.clickWindow(cfg.sellGuiSlots[i], 0, 0);
        } else {
          await bot.clickWindow(items[i].slot, cfg.useRightClickTransfer ? 1 : 0, cfg.useRightClickTransfer ? 0 : 1);
        }
        moved++;
        await sleep(cfg.transferDelay);
      } catch (_) { break; }
    }
    return moved;
  }
}

/* ================= MAIN ================= */
async function main() {
  const config = loadConfig();
  const user = await runWizard();

  config.server = { ...config.server, ...user };
  config.autoSell.enabled = false;

  const TUI = buildTUI(config);
  const { screen, chat, scoreboard, container, input, requestRender } = TUI;
  const log = makeLogger(chat, requestRender);

  let bot;
  let scoreboardRenderTimer = null;

  let sidebarObjectiveName = null;
  const objectives = {};
  const teams = {};
  const playerTeamMap = new Map(); // ★ player rawName → team object

  log.success('SYSTEM', 'ARAD BOT v6.4');
  log.info('CONFIG', `${user.host}:${user.port} | ${user.username}`);
  rawDebugLog(`--- BOT STARTED [${new Date().toISOString()}] ---`);

  try {
    bot = mineflayer.createBot({
      host: config.server.host, port: config.server.port,
      version: config.server.version, auth: 'offline',
      username: config.server.username,
      viewDistance: 'tiny', physicsEnabled: false
    });
  } catch (e) {
    log.error('CONNECT', e.message);
    process.exit(1);
  }

  const sell = new SellLoop(bot, config, log);

  /* ================= SCOREBOARD PACKET HANDLERS ================= */
  bot._client.on('packet', (data, meta) => {
    if (!meta.name.startsWith('scoreboard_') && meta.name !== 'teams' && meta.name !== 'scoreboard_team') return;

    if (DEBUG_MODE) rawDebugLog(`[PACKET] ${meta.name} -> ${JSON.stringify(data)}`);

    /* ---------- OBJECTIVE ---------- */
    if (meta.name === 'scoreboard_objective') {
      if (data.action === 0 || data.action === 2) {
        const titleComp = data.displayText || data.displayName;
        objectives[data.name] = {
          title: plainText(parseChatComponent(titleComp)),
          items: objectives[data.name]?.items || new Map()
        };
      } else if (data.action === 1) {
        delete objectives[data.name];
        if (sidebarObjectiveName === data.name) sidebarObjectiveName = null;
      }
      scheduleScoreboardRender();
    }

    /* ---------- DISPLAY ---------- */
    if (meta.name === 'scoreboard_display_objective') {
      if (data.position === 1) {
        sidebarObjectiveName = data.name;
      } else if (sidebarObjectiveName === data.name) {
        sidebarObjectiveName = null;
      }
      scheduleScoreboardRender();
    }

    /* ---------- TEAMS ---------- */
    if (meta.name === 'teams' || meta.name === 'scoreboard_team') {
      const mode = data.mode;
      const teamName = data.team || (typeof data.name === 'string' ? data.name : null);
      if (!teamName) return;

      const isCreate = (mode === 'add' || mode === 'create' || mode === 0);
      const isRemove = (mode === 'remove' || mode === 1);
      const isUpdate = (mode === 'change' || mode === 'update' || mode === 2);
      const isJoin   = (mode === 'join' || mode === 3);
      const isLeave  = (mode === 'leave' || mode === 4);

      if (isCreate) {
        const prefix = plainText(parseChatComponent(data.prefix));
        const suffix = plainText(parseChatComponent(data.suffix));
        const players = data.players || [];
        teams[teamName] = { prefix, suffix, players: new Set(players) };
        // Reverse map: player → team
        for (const p of players) playerTeamMap.set(p, teams[teamName]);
        if (DEBUG_MODE) rawDebugLog(`[TEAM-CREATE] "${teamName}" prefix=${JSON.stringify(prefix)} players=${JSON.stringify(players)}`);
      } else if (isRemove) {
        const old = teams[teamName];
        if (old) {
          for (const p of old.players) playerTeamMap.delete(p);
          delete teams[teamName];
        }
      } else if (isUpdate) {
        if (teams[teamName]) {
          teams[teamName].prefix = plainText(parseChatComponent(data.prefix));
          teams[teamName].suffix = plainText(parseChatComponent(data.suffix));
          // Update reverse map
          for (const p of teams[teamName].players) playerTeamMap.set(p, teams[teamName]);
        }
      } else if (isJoin) {
        if (!teams[teamName]) teams[teamName] = { prefix: '', suffix: '', players: new Set() };
        for (const p of (data.players || [])) {
          teams[teamName].players.add(p);
          playerTeamMap.set(p, teams[teamName]);
        }
      } else if (isLeave) {
        if (teams[teamName]) {
          for (const p of (data.players || [])) {
            teams[teamName].players.delete(p);
            playerTeamMap.delete(p);
          }
        }
      }
      scheduleScoreboardRender();
    }

    /* ---------- SCORE ---------- */
    if (meta.name === 'scoreboard_score') {
      const obj = objectives[data.scoreName];
      if (obj) {
        const rawName = data.itemName || data.entityName;
        if (!rawName) { scheduleScoreboardRender(); return; }

        const isRemove = (data.action === 1);
        if (isRemove) {
          obj.items.delete(rawName);
        } else {
          let text = '';
          if (data.displayName) text = parseChatComponent(data.displayName);
          obj.items.set(rawName, {
            rawName: rawName,
            name: plainText(text),
            value: data.value,
            hideValue: (data.number_format === 2)
          });
        }
      }
      scheduleScoreboardRender();
    }
  });

  /* ================= SCOREBOARD RENDER ================= */
  function renderScoreboard() {
    if (!sidebarObjectiveName || !objectives[sidebarObjectiveName]) {
      scoreboard.setContent('Waiting for scoreboard...');
      requestRender();
      return;
    }

    const obj = objectives[sidebarObjectiveName];
    const itemsArray = Array.from(obj.items.values());
    itemsArray.sort((a, b) => b.value - a.value);

    if (DEBUG_MODE) {
      rawDebugLog(`[RENDER] obj="${sidebarObjectiveName}" items=${itemsArray.length} teams=${Object.keys(teams).length} ptm=${playerTeamMap.size}`);
    }

    const lines = [obj.title, '────────────────────'];

    for (const item of itemsArray) {
      let displayText = item.name;
      let showValue = !item.hideValue;

      // ★ Primary lookup: playerTeamMap (O(1))
      if (!displayText) {
        const team = playerTeamMap.get(item.rawName);
        if (team) {
          displayText = (team.prefix || '') + (team.suffix || '');
          showValue = false;
        }
      }

      // ★ Fallback: iterate teams
      if (!displayText) {
        for (const tName in teams) {
          const team = teams[tName];
          for (const p of team.players) {
            if (p === item.rawName) {
              displayText = (team.prefix || '') + (team.suffix || '');
              showValue = false;
              break;
            }
          }
          if (displayText) break;
        }
      }

      // ★ Last fallback: strip codes from rawName
      if (!displayText) displayText = plainText(item.rawName);

      if (DEBUG_MODE) {
        rawDebugLog(`[RENDER-ITEM] raw=${JSON.stringify(item.rawName)} display=${JSON.stringify(displayText)} value=${item.value}`);
      }

      // Empty spacer (preserve layout)
      if (!displayText.trim()) {
        lines.push('');
        continue;
      }

      lines.push(showValue ? `${displayText}  ${item.value}` : displayText);
    }

    const content = lines.join('\n');
    if (DEBUG_MODE) {
      rawDebugLog(`[RENDER-CONTENT]\n${content}`);
    }
    scoreboard.setContent(content);
    scoreboard.setScrollPerc(0);
    requestRender();
  }

  function scheduleScoreboardRender() {
    if (scoreboardRenderTimer) return;
    scoreboardRenderTimer = setTimeout(() => {
      scoreboardRenderTimer = null;
      renderScoreboard();
    }, 100);
  }

  /* ================= SPAWN ================= */
  bot.once('spawn', () => {
    log.success('BOT', `Connected as ${bot.username}`);
    if (bot.physics) bot.physics.enabled = false;

    bot.on('windowOpen', (window) => {
      container.setContent(renderContainer(window, plainText(window.title)));
      requestRender();
      if (sell.running && !sell.expectingWindow) sell.pause();
    });

    bot.on('windowClose', () => {
      container.setContent('{gray-fg}No container open{/gray-fg}');
      requestRender();
      if (sell.paused) sell.resume();
    });

    container.setContent('{gray-fg}No container open{/gray-fg}');
    scoreboard.setContent('Reading server scoreboard...');
    requestRender();
    log.warn('SYSTEM', 'AutoSell is OFF');
  });

  /* ================= CHAT ================= */
  bot.on('message', message => {
    if (message.position === 'game_info') return;
    chat.log(`{white-fg}${message.toString()}{/white-fg}`);
    if (DEBUG_MODE) rawDebugLog(`[CHAT] ${message.toString()}`);
    requestRender();
  });

  /* ================= CONNECTION ================= */
  bot.on('kicked', r => { log.error('BOT', `Kicked: ${plainText(r)}`); rawDebugLog(`[KICKED] ${plainText(r)}`); });
  bot.on('end', r => { log.warn('BOT', `Disconnected: ${r || 'Unknown'}`); sell.stop(); if (scoreboardRenderTimer) clearTimeout(scoreboardRenderTimer); });
  bot.on('error', e => { log.error('BOT', e.message); rawDebugLog(`[BOT ERROR] ${e.stack}`); });

  /* ================= INPUT ================= */
  input.on('submit', line => {
    const text = String(line || '').trim();
    input.clearValue(); input.focus(); requestRender();
    if (!text) return;
    if (text.startsWith('.')) { handleCommand(text.slice(1).trim()); return; }
    if (!bot || !bot.entity) return log.warn('CHAT', 'Not connected');
    bot.chat(text);
    log.raw(`{green-fg}You: ${text}{/green-fg}`);
  });

  /* ================= COMMANDS ================= */
  function handleCommand(line) {
    const [command, ...args] = line.split(/\s+/);
    const cmd = (command || '').toLowerCase();
    const sub = (args[0] || '').toLowerCase();

    switch (cmd) {
      case 'help':
        log.info('HELP', '.start | .stop | .quit | .debug on|off');
        log.info('HELP', '.autosell on|off|once|kir|status|method');
        log.info('HELP', '.gui on|off|close|status|click|shift|rclick <slot>');
        log.info('HELP', '.hotbar list|<0-8>|use');
        break;

      case 'debug':
        if (sub === 'on') {
          DEBUG_MODE = true;
          try { fs.writeFileSync('./debug.log', '', 'utf8'); } catch (_) {}
          rawDebugLog(`--- DEBUG MODE ENABLED ---`);
          log.success('DEBUG', 'Enabled. Log reset.');
          // Force re-render to capture current state
          renderScoreboard();
        } else if (sub === 'off') {
          DEBUG_MODE = false;
          log.warn('DEBUG', 'Disabled');
        } else log.info('DEBUG', `is ${DEBUG_MODE ? 'ON' : 'OFF'}`);
        break;

      case 'start': sell.start(); break;
      case 'stop': sell.stop(); break;
      case 'quit': case 'exit':
        sell.stop(); if (bot) bot.quit();
        setTimeout(() => process.exit(0), 200); break;

      case 'autosell':
        if (sub === 'status') log.info('AUTOSELL', `Running=${sell.running} | Paused=${sell.paused} | KIR=${sell.kirMode}`);
        else if (sub === 'on') sell.start();
        else if (sub === 'off') sell.stop();
        else if (sub === 'once') sell.sellOnce();
        else if (sub === 'kir') {
          sell.kirMode = !sell.kirMode;
          log.success('AUTOSELL', `KIR ${sell.kirMode ? 'ON' : 'OFF'}`);
          if (sell.running) { sell.stop(); sell.start(); }
        } else if (sub === 'method') {
          const m = (args[1] || '').toLowerCase();
          if (m === 'command' || m === 'hotbar') { config.autoSell.openMethod = m; log.success('AUTOSELL', `Method: ${m}`); }
        } else log.warn('AUTOSELL', 'Invalid');
        break;

      case 'gui': case 'container': {
        const slot = Number(args[1]);
        if (sub === 'on') container.show();
        else if (sub === 'off') container.hide();
        else if (sub === 'close') { if (bot.currentWindow) try { bot.currentWindow.close(); } catch (_) {} }
        else if (sub === 'click' && Number.isInteger(slot)) bot.clickWindow(slot, 0, 0);
        else if (sub === 'shift' && Number.isInteger(slot)) bot.clickWindow(slot, 0, 1);
        else if (sub === 'rclick' && Number.isInteger(slot)) bot.clickWindow(slot, 1, 0);
        requestRender();
        break;
      }

      case 'hotbar':
        if (!bot.entity) break;
        if (sub === 'list' || !sub) {
          for (let i = 0; i < 9; i++) {
            const item = bot.inventory.slots[36 + i];
            log.raw(`${i === bot.quickBarSlot ? '»' : ' '} [${i}] ${item ? item.name : 'Empty'}`);
          }
        } else if (sub === 'use') {
          bot.setQuickBarSlot(config.autoSell.hotbarSlot);
          setTimeout(() => bot.activateItem(), 150);
        } else {
          const slot = Number(sub);
          if (Number.isInteger(slot) && slot >= 0 && slot <= 8) {
            config.autoSell.hotbarSlot = slot;
            bot.setQuickBarSlot(slot);
            log.success('HOTBAR', `Selected ${slot}`);
          }
        }
        break;

      default: log.warn('CMD', `Unknown: ${cmd}`);
    }
  }

  input.focus();
  requestRender();
}

main().catch(e => {
  console.error('FATAL:', e.message);
  process.exit(1);
});
