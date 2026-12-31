import { Game } from "./game.js?v=20261230h";
import { render } from "./render.js?v=20261230h";
import { HERO_DEFS, SKILL_DEFS, RECIPES, WAVE_COUNT, SHARD_UNLOCK, SHARD_LEVEL_COST } from "./data.js?v=20261230h";

const SAVE_KEY = "hdhr.save.v1";
const DEFAULT_SAVE = {
  version: 1,
  unlocked: ["knight", "ranger", "priest", "witch"],
  shards: { ogre: 0 },
  heroLevels: { ogre: 1 },
  bossFirstClear: false,
  active: ["knight", "ranger", "priest"],
  rows: { knight: "front", ranger: "back", priest: "back", witch: "back", ogre: "front" },
  settings: { autoCollect: false, autoSwap: true },
};

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return structuredClone(DEFAULT_SAVE);
    const s = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULT_SAVE),
      ...s,
      shards: { ...DEFAULT_SAVE.shards, ...(s.shards || {}) },
      heroLevels: { ...DEFAULT_SAVE.heroLevels, ...(s.heroLevels || {}) },
      rows: { ...DEFAULT_SAVE.rows, ...(s.rows || {}) },
      settings: { ...DEFAULT_SAVE.settings, ...(s.settings || {}) },
    };
  } catch {
    return structuredClone(DEFAULT_SAVE);
  }
}

let save = loadSave();
function persist() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(save));
  } catch {
    /* ignore private mode */
  }
}

const canvas = document.getElementById("game");
const ctx = canvas.getContext("2d");
canvas.width = 900;
canvas.height = 1600;

const hud = document.getElementById("hud");
const overlay = document.getElementById("overlay");
const hudWave = document.getElementById("hud-wave");
const hudLevel = document.getElementById("hud-level");
const hudXpFill = document.getElementById("hud-xp-fill");
const hudXpText = document.getElementById("hud-xp-text");
const hudCatalyst = document.getElementById("hud-catalyst");
const hudReserve = document.getElementById("hud-reserve");
const toast = document.getElementById("toast");

let game = null;
let overlayKey = "";
let lastTime = performance.now();
let acc = 0;
const STEP = 1 / 60;
let toastTimer = 0;

function showToast(msg) {
  toast.textContent = msg;
  toast.classList.add("show");
  toastTimer = 2.2;
}

function unlockedHeroIds() {
  return save.unlocked.filter((id) => HERO_DEFS[id]);
}

function heroRow(id) {
  return save.rows?.[id] === "front" ? "front" : "back";
}

function normalizeActive() {
  const unlocked = unlockedHeroIds();
  save.active = (save.active || []).filter((id) => unlocked.includes(id));
  // Fill up to 3 active heroes.
  for (const id of unlocked) {
    if (save.active.length >= 3) break;
    if (!save.active.includes(id)) save.active.push(id);
  }
  if (save.active.length === 0 && unlocked.length) save.active = [unlocked[0]];
  save.active = save.active.slice(0, 3);
  if (!save.rows) save.rows = {};
  for (const id of unlocked) {
    if (!save.rows[id]) save.rows[id] = HERO_DEFS[id].front ? "front" : "back";
  }
}

function reservesFor(activeIds) {
  const unlocked = unlockedHeroIds();
  return unlocked.filter((id) => !activeIds.includes(id)).slice(0, 2);
}

// ---------- Lobby ----------
function showLobby() {
  game = null;
  overlayKey = "lobby";
  normalizeActive();
  const unlocked = unlockedHeroIds();
  const active = save.active;
  const reserves = reservesFor(active);

  const shards = save.shards.ogre || 0;
  const ogreUnlocked = save.unlocked.includes("ogre");
  const ogreLevel = save.heroLevels.ogre || 1;
  const progress = ogreUnlocked
    ? `Unlocked · Lv${ogreLevel}`
    : `${shards}/${SHARD_UNLOCK} shards`;

  const heroCards = Object.values(HERO_DEFS)
    .map((h) => {
      const isUnlocked = save.unlocked.includes(h.id);
      const isActive = active.includes(h.id);
      const isReserve = reserves.includes(h.id);
      const row = heroRow(h.id);
      if (!isUnlocked) {
        return `<div class="hero-card locked">
          <div class="hero-dot" style="background:${h.color}"></div>
          <div class="hero-name">${h.name}</div>
          <div class="hero-role">${h.title} · ${h.role}</div>
          <div class="hero-lock">🔒 ${progress}</div>
        </div>`;
      }
      return `<div class="hero-card ${isActive ? "selected" : ""} ${isReserve ? "reserve" : ""}" data-hero="${h.id}">
        <div class="hero-dot" style="background:${h.color}"></div>
        <div class="hero-name">${h.name}</div>
        <div class="hero-role">${h.title} · ${h.role}</div>
        <div class="hero-tag">${isActive ? "ACTIVE" : isReserve ? "RESERVE" : "BENCH"}</div>
        ${isActive ? `<button class="row-toggle ${row}" data-row-hero="${h.id}">${row === "front" ? "FRONT ROW" : "BACK ROW"}</button>` : ""}
      </div>`;
    })
    .join("");

  overlay.innerHTML = `
    <div class="panel lobby-panel">
      <div class="eyebrow">Prototype · MVP</div>
      <h1>After the Bloom</h1>
      <p class="sub">Pick 3 active heroes and assign each to front or back row. Skills are random; evolutions must be earned.</p>
      <div class="roster">${heroCards}</div>
      <div class="lobby-row">
        <span class="label">Active: ${active.length}/3</span>
        <span class="label">Reserves: ${reserves.length ? reserves.map((id) => HERO_DEFS[id].name).join(", ") : "—"}</span>
      </div>
      <div class="toggles">
        <label><input type="checkbox" id="set-auto-collect" ${save.settings.autoCollect ? "checked" : ""}/> Auto-collect crystals</label>
        <label><input type="checkbox" id="set-auto-swap" ${save.settings.autoSwap ? "checked" : ""}/> Auto-swap reserves</label>
      </div>
      <div class="boss-progress">Mutagen Shards: <b>${shards}</b> / ${SHARD_UNLOCK} ${ogreUnlocked ? `· Gorgor Lv${ogreLevel}` : ""}</div>
      <button id="start-run" class="btn primary">Start Run</button>
      <button id="reset-save" class="btn ghost small">Reset save</button>
    </div>
  `;

  overlay.classList.remove("hidden");
  overlay.querySelectorAll(".row-toggle").forEach((el) => {
    el.addEventListener("click", (ev) => {
      ev.stopPropagation();
      const id = el.dataset.rowHero;
      save.rows[id] = heroRow(id) === "front" ? "back" : "front";
      persist();
      showLobby();
    });
  });
  overlay.querySelectorAll(".hero-card[data-hero]").forEach((el) => {
    el.addEventListener("click", (ev) => {
      if (ev.target.closest(".row-toggle")) return;
      const id = el.dataset.hero;
      const idx = save.active.indexOf(id);
      if (idx >= 0) {
        if (save.active.length <= 1) {
          showToast("You need at least one active hero.");
          return;
        }
        save.active.splice(idx, 1);
      } else {
        if (save.active.length >= 3) {
          showToast("Max 3 active heroes. Bench a hero first.");
          return;
        }
        save.active.push(id);
      }
      persist();
      showLobby();
    });
  });
  document.getElementById("set-auto-collect").addEventListener("change", (e) => {
    save.settings.autoCollect = e.target.checked;
    persist();
  });
  document.getElementById("set-auto-swap").addEventListener("change", (e) => {
    save.settings.autoSwap = e.target.checked;
    persist();
  });
  document.getElementById("start-run").addEventListener("click", startRun);
  document.getElementById("reset-save").addEventListener("click", () => {
    if (confirm("Reset shards, unlocks, and settings?")) {
      save = structuredClone(DEFAULT_SAVE);
      persist();
      showLobby();
    }
  });
}

function startRun() {
  normalizeActive();
  const active = save.active.map((id) => ({ id, row: heroRow(id) }));
  const reserves = reservesFor(save.active);
  game = new Game({
    save,
    active,
    reserves,
    seed: (Date.now() & 0xffffffff) >>> 0,
    onEvent: () => {},
  });
  overlay.classList.add("hidden");
  overlayKey = "game";
  hud.classList.remove("hidden");
}

// ---------- Draft ----------
function showDraft() {
  overlayKey = "draft";
  const cards = game.currentDraft || [];
  const recipeHints = game.heroes
    .filter((h) => h.alive && !h.evolved && RECIPES.some((r) => r.hero === h.id))
    .map((h) => {
      const r = RECIPES.find((x) => x.hero === h.id);
      const [a, b] = r.pair;
      return `${HERO_DEFS[h.id].name}: ${SKILL_DEFS[a].name} ${h.skills[a]?.level || 0}/3 · ${SKILL_DEFS[b].name} ${h.skills[b]?.level || 0}/3`;
    })
    .join(" &nbsp;|&nbsp; ");

  overlay.innerHTML = `
    <div class="panel draft-panel">
      <div class="eyebrow">Level ${game.level} · Choose a skill</div>
      <div class="recipe-hints">${recipeHints || ""}</div>
      <div class="cards">
        ${cards
          .map(
            (c, i) => `
          <button class="card ${c.type === "evolved" ? "evolved" : ""}" data-card="${i}">
            <div class="card-owner">${c.ownerName || ""}</div>
            <div class="card-type">${c.type === "evolved" ? "EVOLUTION" : c.type === "xp" ? "UTILITY" : "SKILL"}</div>
            <div class="card-name">${c.name}</div>
            <div class="card-level">${c.type === "skill" ? (c.level <= 1 ? "NEW · Lv 1/3" : `UPGRADE · Lv ${c.level - 1} → ${c.level}/3`) : c.type === "evolved" ? "EVOLUTION · MAX" : ""}</div>
            <div class="card-desc">${c.desc}</div>
          </button>`
          )
          .join("")}
      </div>
      <div class="hint">Splice Cores: ${game.catalysts} · Pick 1</div>
    </div>
  `;
  overlay.classList.remove("hidden");
  overlay.querySelectorAll("[data-card]").forEach((el) => {
    el.addEventListener("click", () => {
      const idx = Number(el.dataset.card);
      const card = game.currentDraft[idx];
      game.chooseCard(card);
      overlayKey = "";
      if (game.state === "draft") showDraft();
      else overlay.classList.add("hidden");
    });
  });
}
// ---------- Results ----------
function showResult() {
  overlayKey = game.state;
  const won = game.state === "victory";
  let shardText = "";
  if (won) {
    const gained = awardBossShards();
    shardText = `<div class="reward">Mutagen Shards earned: <b>+${gained}</b> · Total: ${save.shards.ogre || 0}/${SHARD_UNLOCK}</div>`;
  }
  overlay.innerHTML = `
    <div class="panel result-panel ${won ? "win" : "lose"}">
      <div class="eyebrow">${won ? "Victory" : "Defeat"}</div>
      <h1>${won ? "The Horde Falls" : "All Heroes Have Fallen"}</h1>
      <div class="stats">
        <div>Wave reached: ${game.waveNumber()}/${WAVE_COUNT}</div>
        <div>Level reached: ${game.level}</div>
        <div>Splice Cores: ${game.catalysts}</div>
      </div>
      ${shardText}
      <button id="back-to-camp" class="btn primary">Return to Camp</button>
    </div>
  `;
  overlay.classList.remove("hidden");
  document.getElementById("back-to-camp").addEventListener("click", () => {
    hud.classList.add("hidden");
    showLobby();
  });
}

function awardBossShards() {
  let gained;
  if (!save.bossFirstClear) {
    gained = 10;
    save.bossFirstClear = true;
  } else {
    gained = 2 + (Math.random() < 0.2 ? 1 : 0);
  }
  save.shards.ogre = (save.shards.ogre || 0) + gained;
  // unlock boss hero
  if (save.shards.ogre >= SHARD_UNLOCK && !save.unlocked.includes("ogre")) {
    save.unlocked.push("ogre");
    showToast("Gorgor unlocked as a playable hero!");
  }
  const excess = Math.max(0, (save.shards.ogre || 0) - SHARD_UNLOCK);
  save.heroLevels.ogre = 1 + Math.floor(excess / SHARD_LEVEL_COST);
  persist();
  return gained;
}

// ---------- HUD / overlay sync ----------
function updateHud() {
  if (!game) return;
  hudWave.textContent = `Wave ${game.waveNumber()}/${WAVE_COUNT}`;
  hudLevel.textContent = `Lv ${game.level}`;
  const pct = Math.max(0, Math.min(1, game.xp / game.xpNeeded));
  hudXpFill.style.width = `${Math.round(pct * 100)}%`;
  hudXpText.textContent = `${Math.floor(game.xp)}/${game.xpNeeded} XP`;
  hudCatalyst.textContent = `Splice Cores: ${game.catalysts}`;

  const reserve = game.getReserve();
  const canDeploy = reserve && !game.settings.autoSwap && game.heroes.some((h) => h.slot >= 0 && !h.alive && !h.active);
  if (canDeploy && game.state === "playing") {
    hudReserve.classList.remove("hidden");
    hudReserve.textContent = `Deploy ${reserve.name}`;
  } else {
    hudReserve.classList.add("hidden");
  }
}

function syncOverlay() {
  if (!game) return;
  if (game.state === "draft" && overlayKey !== "draft") {
    showDraft();
  } else if (game.state === "deploy" && overlayKey !== "deploy") {
    overlayKey = "deploy";
    overlay.innerHTML = `
      <div class="panel deploy-panel">
        <div class="eyebrow">Reserves</div>
        <h1>Deploy a Reserve</h1>
        <p class="sub">All active heroes are down. Tap to deploy the last reserve.</p>
        <button id="deploy-now" class="btn primary">Deploy Reserve</button>
        <div class="hint" id="deploy-countdown">Auto-deploy in 3.0s</div>
      </div>`;
    overlay.classList.remove("hidden");
    document.getElementById("deploy-now").addEventListener("click", () => {
      game.deployReserve();
      overlay.classList.add("hidden");
      overlayKey = "game";
    });
  } else if ((game.state === "victory" || game.state === "defeat") && overlayKey !== game.state) {
    showResult();
  } else if (game.state === "playing") {
    if (overlayKey === "deploy" || overlayKey === "draft") {
      overlay.classList.add("hidden");
      overlayKey = "game";
    }
  }
  if (game.state === "deploy") {
    const cd = document.getElementById("deploy-countdown");
    if (cd) cd.textContent = `Auto-deploy in ${Math.max(0, game.deployCountdown).toFixed(1)}s`;
  }
}

// ---------- Loop ----------
function frame(now) {
  let dt = Math.min((now - lastTime) / 1000, 0.25);
  lastTime = now;
  if (toastTimer > 0) {
    toastTimer -= dt;
    if (toastTimer <= 0) toast.classList.remove("show");
  }
  if (game) {
    acc += dt;
    let guard = 0;
    while (acc >= STEP && guard++ < 8) {
      if (game.state === "playing") {
        game.update(STEP);
        // auto-swap pending reserve
        if (game.pendingReserve) {
          game.deployTimer -= STEP;
          if (game.deployTimer <= 0) game.deployReserve();
        }
      } else if (game.state === "deploy") {
        game.deployCountdown -= STEP;
        if (game.deployCountdown <= 0) {
          game.deployReserve();
        }
      }
      acc -= STEP;
    }
    render(ctx, game, now / 1000);
    updateHud();
    syncOverlay();
  }
  requestAnimationFrame(frame);
}

// ---------- Input ----------
function pointerToWorld(ev) {
  const rect = canvas.getBoundingClientRect();
  const x = ((ev.clientX - rect.left) / rect.width) * canvas.width;
  const y = ((ev.clientY - rect.top) / rect.height) * canvas.height;
  return { x, y };
}
canvas.addEventListener("pointerdown", (ev) => {
  if (!game || game.state !== "playing") return;
  const { x, y } = pointerToWorld(ev);
  game.tap(x, y);
});

document.getElementById("hud-reserve").addEventListener("click", () => {
  if (game && game.deployReserve()) {
    overlay.classList.add("hidden");
    overlayKey = "game";
  }
});

// expose for tests / dev
window.__game = {
  get current() {
    return game;
  },
  get save() {
    return save;
  },
  resetSave() {
    save = structuredClone(DEFAULT_SAVE);
    persist();
    showLobby();
  },
};

normalizeActive();
showLobby();
requestAnimationFrame(frame);
