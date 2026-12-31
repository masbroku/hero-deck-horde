import {
  WORLD,
  HERO_DEFS,
  SKILL_DEFS,
  RECIPES,
  WAVES,
  WAVE_COUNT,
  ENEMY_TYPES,
  XP_CURVE,
} from "./data.js?v=20261230h";

export const MOVE_BANDS = {
  front: { minY: 900, maxY: 1160 },
  back: { minY: 1230, maxY: 1470 },
};
export const COLS = [225, 450, 675];
export function anchorFor(slot, row) {
  return { x: COLS[slot] ?? 450, y: row === "front" ? 1100 : 1320 };
}

function dist(ax, ay, bx, by) {
  return Math.hypot(ax - bx, ay - by);
}

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Game {
  constructor({ save, active = [], reserves = [], seed = Date.now(), onEvent = () => {} }) {
    this.save = save;
    this.settings = save.settings || { autoCollect: false, autoSwap: true };
    this.rng = mulberry32(seed);
    this.onEvent = onEvent;
    this.state = "playing";
    this.time = 0;
    this.waveIndex = 0;
    this.level = 1;
    this.xp = 0;
    this.xpNeeded = XP_CURVE(1);
    this.pendingDrafts = 0;
    this.catalysts = 0;
    this.currentDraft = null;
    this.enemies = [];
    this.crystals = [];
    this.fx = [];
    this.dots = []; // damage-over-time effects attached to enemies via enemy.dot
    this.nextEnemyId = 1;
    this.wavePhase = "intermission";
    this.waveTimer = 1.2;
    this.spawned = 0;
    this.spawnTimer = 0;
    this.specialSpawned = false;
    this.deployTimer = 0;
    this.pendingReserve = null;
    this.deployPromptActive = false;
    this.deployCountdown = 0;
    this.heroes = [];
    this.draggingHero = null;
    this.threat = { alert: false, lead: null, leadDist: Infinity };

    const activeList = (active || []).slice(0, 3);
    activeList.forEach((entry, i) => {
      const def = HERO_DEFS[entry.id];
      if (!def) return;
      const row = entry.row === "front" ? "front" : "back";
      const pos = anchorFor(i, row);
      this.heroes.push(this.makeHero(def, i, pos, true, row));
    });
    const activeIds = activeList.map((e) => e.id);
    for (const rid of (reserves || []).slice(0, 2)) {
      if (!HERO_DEFS[rid] || activeIds.includes(rid)) continue;
      this.heroes.push(this.makeHero(HERO_DEFS[rid], -1, null, false, HERO_DEFS[rid].front ? "front" : "back"));
    }
  }

  makeHero(def, slot, pos, active, row = def.front ? "front" : "back") {
    const lvl = this.save.heroLevels?.[def.id] || 1;
    const mult = 1 + (lvl - 1) * 0.08;
    return {
      def,
      id: def.id,
      name: def.name,
      row,
      side: row,
      slot,
      x: pos ? pos.x : 450,
      y: pos ? pos.y : 1200,
      homeX: pos ? pos.x : 450,
      homeY: pos ? pos.y : 1200,
      hp: Math.round(def.hp * mult),
      maxHp: Math.round(def.hp * mult),
      atk: Math.round(def.atk * mult),
      interval: def.interval,
      range: def.range,
      cooldown: 0.4,
      active,
      alive: true,
      shield: 0,
      shieldTimer: 0,
      regen: 0,
      regenTimer: 0,
      atkBuff: 0,
      atkBuffTimer: 0,
      skills: {}, // id -> { level, cd }
      evolved: false,
      deathTimer: 0,
    };
  }

  getAliveActive() {
    return this.heroes.filter((h) => h.active && h.alive);
  }

  getReserve() {
    return this.heroes.find((h) => !h.active && h.alive) || null;
  }

  aliveEnemies() {
    return this.enemies.filter((e) => e.alive);
  }

  update(dt) {
    if (this.state !== "playing") return;

    if (this.state === "playing" && this.pendingDrafts > 0 && this.currentDraft === null) {
      this.openDraft();
      return;
    }

    this.time += dt;
    this.computeThreat();

    // FX lifecycle
    for (const f of this.fx) {
      f.t += dt;
    }
    this.fx = this.fx.filter((f) => f.t < (f.life || 0.8));

    this.updateHeroes(dt);
    this.updateEnemies(dt);
    this.resolveCollisions();
    this.updateCrystals(dt);
    this.updateWave(dt);

    // win / lose
    if (this.state === "playing") {
      const anyHero = this.heroes.some((h) => h.alive);
      if (!anyHero) {
        this.state = "defeat";
        return;
      }
    }
  }

  // ---------- Heroes ----------
  updateHeroes(dt) {
    for (const h of this.heroes) {
      if (!h.alive) continue;
      if (h.shieldTimer > 0) {
        h.shieldTimer -= dt;
        if (h.shieldTimer <= 0) h.shield = 0;
      }
      if (h.regenTimer > 0) {
        h.regenTimer -= dt;
        if (h.hp < h.maxHp) h.hp = Math.min(h.maxHp, h.hp + h.regen * dt);
      }
      if (h.atkBuffTimer > 0) h.atkBuffTimer -= dt;
      if (!h.active) continue;

      this.updateHeroMovement(h, dt);

      h.cooldown -= dt;

      // skill cooldowns & casting
      for (const [sid, S] of Object.entries(h.skills)) {
        const def = SKILL_DEFS[sid];
        if (!def || def.type !== "active") continue;
        S.cd -= dt;
        if (S.cd <= 0) {
          if (this.castSkill(h, sid, S.level)) {
            S.cd = def.cd;
          } else {
            S.cd = 0.2;
          }
        }
      }

      if (h.cooldown <= 0) {
        const hit = this.basicAttack(h);
        if (hit) h.cooldown = h.interval;
        else h.cooldown = 0.1;
      }
    }
  }

  basicAttack(h) {
    const enemies = this.aliveEnemies();
    if (!enemies.length) return false;
    const inRange = enemies.filter((e) => dist(h.x, h.y, e.x, e.y) <= h.range + e.r);
    if (!inRange.length) return false;
    inRange.sort((a, b) => dist(h.x, h.y, a.x, a.y) - dist(h.x, h.y, b.x, b.y));
    const pLevel = h.skills.piercing ? h.skills.piercing.level : 0;
    const dmgMult = 1 + 0.12 * pLevel;
    const targets = inRange.slice(0, 1 + pLevel);
    for (const t of targets) {
      const dmg = this.heroAtk(h) * dmgMult;
      this.damageEnemy(t, dmg);
      this.addFx({ type: "hit", x: t.x, y: t.y, life: 0.15, color: h.def.color });
    }
    return true;
  }

  heroAtk(h) {
    const buff = h.atkBuffTimer > 0 ? 1 + h.atkBuff : 1;
    return h.atk * buff;
  }

  castSkill(h, sid, level) {
    const enemies = this.aliveEnemies();
    const allies = this.getAliveActive();
    switch (sid) {
      case "shield_bash": {
        if (!enemies.length) return false;
        const t = this.nearestEnemy(h);
        if (!t) return false;
        this.damageEnemy(t, 55 + 35 * level);
        t.stun = Math.max(t.stun || 0, 0.9 + 0.25 * level);
        this.addFx({ type: "burst", x: t.x, y: t.y, color: "#9ecbff", life: 0.35, r: 40 });
        return true;
      }
      case "bulwark": {
        const amt = 35 + 25 * level;
        for (const a of allies) this.addShield(a, amt, 4);
        this.addFx({ type: "burst", x: h.x, y: h.y, color: "#9ecbff", life: 0.4, r: 90 });
        return true;
      }
      case "volley": {
        if (!enemies.length) return false;
        const count = 2 + level;
        for (let i = 0; i < count; i++) {
          const t = enemies[Math.floor(this.rng() * enemies.length)];
          if (t) this.damageEnemy(t, this.heroAtk(h) * 0.6);
        }
        return true;
      }
      case "heal": {
        const t = this.lowestAlly();
        if (!t || t.hp >= t.maxHp) return false;
        const amt = 55 + 45 * level;
        t.hp = Math.min(t.maxHp, t.hp + amt);
        this.addFx({ type: "text", x: t.x, y: t.y - 20, text: `+${Math.round(amt)}`, color: "#7be495" });
        return true;
      }
      case "sanctuary": {
        const regen = 8 + 8 * level;
        for (const a of allies) {
          a.regen = Math.max(a.regen, regen);
          a.regenTimer = Math.max(a.regenTimer, 4);
        }
        return true;
      }
      case "life_pact": {
        if (h.hp <= h.maxHp * 0.15) return false;
        const t = this.lowestAlly();
        if (!t) return false;
        h.hp = Math.max(1, h.hp - h.maxHp * 0.12);
        this.addShield(t, 70 + 40 * level, 6);
        this.addFx({ type: "text", x: t.x, y: t.y - 20, text: "Pact", color: "#c792ea" });
        return true;
      }
      case "hex": {
        if (!enemies.length) return false;
        let t = enemies[0];
        for (const e of enemies) if (e.hp > t.hp) t = e;
        t.dot = { dps: 10 + 8 * level, timer: 4 };
        this.addFx({ type: "burst", x: t.x, y: t.y, color: "#c792ea", life: 0.35, r: 36 });
        return true;
      }
      case "smash": {
        if (!enemies.length) return false;
        const dmg = 50 + 30 * level;
        for (const e of enemies) {
          if (dist(h.x, h.y, e.x, e.y) <= 200) this.damageEnemy(e, dmg);
        }
        this.addFx({ type: "burst", x: h.x, y: h.y, color: "#ef8b5a", life: 0.4, r: 200 });
        return true;
      }
      case "roar": {
        for (const a of allies) {
          a.atkBuff = Math.max(a.atkBuff, 0.12 * level);
          a.atkBuffTimer = Math.max(a.atkBuffTimer, 5);
        }
        this.addFx({ type: "burst", x: h.x, y: h.y, color: "#ef8b5a", life: 0.5, r: 120 });
        return true;
      }
      case "bulwark_quake": {
        for (const e of enemies) {
          this.damageEnemy(e, 90);
          e.stun = Math.max(e.stun || 0, 2);
        }
        for (const a of allies) this.addShield(a, 140, 5);
        this.addFx({ type: "burst", x: 450, y: 900, color: "#9ecbff", life: 0.6, r: 500 });
        return true;
      }
      case "storm_arrows": {
        if (!enemies.length) return false;
        for (let i = 0; i < 12; i++) {
          const t = enemies[Math.floor(this.rng() * enemies.length)];
          if (t) this.damageEnemy(t, this.heroAtk(h) * 0.8);
        }
        return true;
      }
      case "divine_aegis": {
        for (const a of allies) {
          a.hp = Math.min(a.maxHp, a.hp + a.maxHp * 0.45);
          this.addShield(a, 80, 5);
        }
        this.addFx({ type: "burst", x: 450, y: 1000, color: "#ffe082", life: 0.6, r: 500 });
        return true;
      }
      case "blood_hex": {
        if (!enemies.length) return false;
        for (const e of enemies) this.damageEnemy(e, 60);
        const t = this.lowestAlly();
        if (t) {
          t.hp = Math.min(t.maxHp, t.hp + 120);
          this.addFx({ type: "text", x: t.x, y: t.y - 20, text: "+120", color: "#7be495" });
        }
        return true;
      }
      default:
        return false;
    }
  }

  nearestEnemy(h) {
    const enemies = this.aliveEnemies();
    let best = null;
    let bd = Infinity;
    for (const e of enemies) {
      const d = dist(h.x, h.y, e.x, e.y);
      if (d < bd) {
        bd = d;
        best = e;
      }
    }
    return best;
  }

  lowestAlly() {
    const allies = this.getAliveActive();
    if (!allies.length) return null;
    return allies.slice().sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp)[0];
  }

  addShield(hero, amount, duration) {
    hero.shield = Math.max(hero.shield, amount);
    hero.shieldTimer = Math.max(hero.shieldTimer, duration);
  }

  // ---------- Enemies ----------
  spawnEnemy(kind, waveCfg) {
    const def = ENEMY_TYPES[kind];
    const hp = Math.round(def.hp * waveCfg.hpScale);
    const atk = def.atk * waveCfg.atkScale;
    this.enemies.push({
      id: this.nextEnemyId++,
      kind,
      x: 90 + this.rng() * 720,
      y: 30 + this.rng() * 40,
      hp,
      maxHp: hp,
      atk,
      speed: def.speed,
      interval: def.interval,
      cooldown: 0.4 + this.rng() * 0.4,
      range: def.range,
      r: def.r,
      color: def.color,
      alive: true,
      stun: 0,
      dot: null,
      isMiniBoss: kind === "miniboss",
      isBoss: kind === "boss",
    });
  }

  updateEnemies(dt) {
    const heroes = this.getAliveActive();
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.stun > 0) {
        e.stun -= dt;
        continue;
      }
      if (e.dot) {
        e.dot.timer -= dt;
        this.damageEnemy(e, e.dot.dps * dt, true);
        if (e.dot.timer <= 0) e.dot = null;
        if (!e.alive) continue;
      }
      if (!heroes.length) continue;
      const frontHeroes = heroes.filter((h) => this.heroRow(h) === "front");
      const candidates = frontHeroes.length ? frontHeroes : heroes;
      let target = null;
      let bd = Infinity;
      for (const h of candidates) {
        const d = dist(e.x, e.y, h.x, h.y);
        if (d < bd) {
          bd = d;
          target = h;
        }
      }
      if (!target) continue;
      const stopDist = Math.max(e.range + 18, e.r + this.heroRadius(target) + 10);
      if (bd > stopDist) {
        const dx = target.x - e.x;
        const dy = target.y - e.y;
        const len = Math.hypot(dx, dy) || 1;
        e.x += (dx / len) * e.speed * dt;
        e.y += (dy / len) * e.speed * dt;
      } else {
        e.cooldown -= dt;
        if (e.cooldown <= 0) {
          e.cooldown = e.interval;
          this.damageHero(target, e.atk);
          this.addFx({ type: "hit", x: target.x, y: target.y, life: 0.15, color: "#ff6b6b" });
        }
      }
    }
    this.enemies = this.enemies.filter((e) => e.alive);
  }

  damageEnemy(e, dmg, silent = false) {
    if (!e.alive) return;
    e.hp -= dmg;
    if (!silent && this.rng() < 0.5) {
      this.addFx({ type: "float", x: e.x + (this.rng() - 0.5) * 30, y: e.y - 10, text: `${Math.round(dmg)}`, life: 0.45, color: "#ffffff" });
    }
    if (e.hp <= 0) {
      e.alive = false;
      this.onEnemyDeath(e);
    }
  }

  onEnemyDeath(e) {
    this.addFx({ type: "burst", x: e.x, y: e.y, color: e.color, life: 0.35, r: e.r * 2 });
    if (e.kind === "miniboss" || e.kind === "boss") {
      this.dropCrystal(e.x, e.y, "catalyst", e.kind === "boss" ? 8 : 5);
      this.addFx({ type: "text", x: e.x, y: e.y - 30, text: "SPLICE CORE!", life: 1.4, color: "#ffd166" });
    } else if (e.kind === "elite") {
      this.dropCrystal(e.x, e.y, "xp", 3);
    } else if (this.rng() < 0.35) {
      this.dropCrystal(e.x, e.y, "xp", 1);
    }
  }

  damageHero(h, dmg) {
    if (!h.alive) return;
    // summoned reserve isn't targetable here; only active
    if (h.shield > 0) {
      const absorbed = Math.min(h.shield, dmg);
      h.shield -= absorbed;
      dmg -= absorbed;
    }
    h.hp -= dmg;
    if (h.hp <= 0) {
      h.hp = 0;
      h.alive = false;
      h.active = false; // dead out of run
      this.addFx({ type: "burst", x: h.x, y: h.y, color: h.def.color, life: 0.5, r: 70 });
      this.onHeroDeath(h);
    }
  }

  onHeroDeath(h) {
    const reserve = this.getReserve();
    if (!reserve) return;
    if (this.settings.autoSwap) {
      this.pendingReserve = reserve;
      this.deployTimer = 0.7;
    } else {
      if (this.getAliveActive().length === 0) {
        this.state = "deploy";
        this.deployCountdown = 3;
      }
    }
  }

  deployReserve() {
    const reserve = this.getReserve();
    if (!reserve) return false;
    // find an empty active slot position from active dead heroes
    const dead = this.heroes.find((h) => h.def && h.slot >= 0 && !h.active && !h.alive);
    if (!dead) return false;
    reserve.active = true;
    reserve.slot = dead.slot;
    reserve.row = dead.row;
    reserve.side = dead.row;
    const pos = anchorFor(dead.slot, dead.row);
    reserve.x = pos.x;
    reserve.y = pos.y;
    reserve.homeX = pos.x;
    reserve.homeY = pos.y;
    this.pendingReserve = null;
    this.deployPromptActive = false;
    if (this.state === "deploy") this.state = "playing";
    this.addFx({ type: "burst", x: reserve.x, y: reserve.y, color: reserve.def.color, life: 0.5, r: 80 });
    return true;
  }

  // ---------- Crystals ----------
  dropCrystal(x, y, type, value) {
    this.crystals.push({
      x: Math.max(40, Math.min(WORLD.w - 40, x)),
      y: Math.max(60, Math.min(WORLD.h - 80, y)),
      type,
      value,
      age: 0,
      life: type === "catalyst" ? 15 : 9,
      collected: false,
      wobble: this.rng() * Math.PI * 2,
    });
    // field cap / merge: if too many xp crystals, collect oldest
    const xp = this.crystals.filter((c) => c.type === "xp");
    if (xp.length > 40) {
      const oldest = xp.sort((a, b) => b.age - a.age)[0];
      this.collectCrystal(oldest);
    }
  }

  updateCrystals(dt) {
    for (const c of this.crystals) {
      c.age += dt;
      if (this.settings.autoCollect && c.age > 0.45 && !c.collected) {
        this.collectCrystal(c);
      }
    }
    this.crystals = this.crystals.filter((c) => !c.collected && c.age < c.life);
  }

  collectCrystal(c) {
    if (c.collected) return;
    c.collected = true;
    if (c.type === "catalyst") {
      this.catalysts += 1;
      this.addXp(c.value);
      this.addFx({ type: "text", x: c.x, y: c.y - 20, text: `Splice Core +${c.value} XP`, life: 1.2, color: "#ffd166" });
    } else {
      this.addXp(c.value);
      this.addFx({ type: "float", x: c.x, y: c.y - 10, text: `+${c.value}`, life: 0.55, color: "#7be495" });
    }
  }

  addXp(amount) {
    this.xp += amount;
    while (this.xp >= this.xpNeeded) {
      this.xp -= this.xpNeeded;
      this.level += 1;
      this.xpNeeded = XP_CURVE(this.level);
      this.pendingDrafts += 1;
    }
  }

  // ---------- Waves ----------
  updateWave(dt) {
    if (this.wavePhase === "intermission") {
      this.waveTimer -= dt;
      if (this.waveTimer <= 0) {
        this.startWave();
      }
      return;
    }
    const cfg = WAVES[this.waveIndex];
    if (!cfg) return;
    if (this.spawned < cfg.count) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnNext(cfg);
        this.spawnTimer = cfg.interval;
      }
    }
    if (this.spawned >= cfg.count && this.enemies.length === 0) {
      if (this.waveIndex >= WAVE_COUNT - 1) {
        this.state = "victory";
        return;
      }
      this.waveIndex += 1;
      this.wavePhase = "intermission";
      this.waveTimer = 4.5;
    }
  }

  startWave() {
    this.wavePhase = "spawning";
    this.spawned = 0;
    this.spawnTimer = 0;
    this.specialSpawned = false;
    this.addFx({ type: "wave", text: `Wave ${this.waveIndex + 1}`, life: 1.2 });
  }

  spawnNext(cfg) {
    const idx = this.spawned;
    this.spawned += 1;
    // special boss spawns halfway through the wave
    const specialAt = cfg.boss || cfg.miniBoss ? Math.floor(cfg.count / 2) : -1;
    if (specialAt >= 0 && !this.specialSpawned && idx >= specialAt) {
      this.specialSpawned = true;
      this.spawnEnemy(cfg.boss ? "boss" : "miniboss", cfg);
      this.addFx({ type: "text", x: 450, y: 300, text: cfg.boss ? "FINAL BOSS" : "MINI-BOSS", life: 1.4, color: "#ff9f43" });
      return;
    }
    if (idx % cfg.eliteEvery === 0) {
      this.spawnEnemy("elite", cfg);
      return;
    }
    const r = this.rng();
    let kind = "grunt";
    if (r < 0.22) kind = "runner";
    else if (r < 0.32 + cfg.wave * 0.01) kind = "tank";
    this.spawnEnemy(kind, cfg);
  }

  // ---------- Draft ----------
  openDraft() {
    this.currentDraft = this.generateDraft();
    this.state = "draft";
  }

  eligibleEvolutions() {
    if (this.catalysts <= 0) return [];
    const out = [];
    for (const h of this.heroes) {
      if (h.evolved || !h.alive) continue;
      const recipe = RECIPES.find((r) => r.hero === h.id);
      if (!recipe) continue;
      const [a, b] = recipe.pair;
      const la = h.skills[a]?.level || 0;
      const lb = h.skills[b]?.level || 0;
      if (la >= 3 && lb >= 3) {
        out.push({ hero: h, recipe });
      }
    }
    return out;
  }

  generateDraft() {
    const cards = [];
    const evos = this.eligibleEvolutions();
    if (evos.length) {
      const { hero, recipe } = evos[0];
      const ev = SKILL_DEFS[recipe.evolved];
      cards.push({
        type: "evolved",
        heroId: hero.id,
        skillId: recipe.evolved,
        name: ev.name,
        desc: ev.desc,
        ownerName: HERO_DEFS[hero.id].name,
        level: 0,
      });
    }
    const pool = [];
    const eligibleHeroes = this.heroes.filter((h) => !h.evolved && h.alive);
    const investment = (h) =>
      Object.values(h.skills).reduce((sum, sk) => sum + (sk.level || 0), 0);
    const maxInv = Math.max(0, ...eligibleHeroes.map(investment));
    for (const h of eligibleHeroes) {
      const heroWeight = 1 + (maxInv - investment(h)) * 0.4;
      for (const sid of h.def.skills) {
        const def = SKILL_DEFS[sid];
        if (!def) continue;
        const level = h.skills[sid]?.level || 0;
        if (level >= def.maxLevel) continue; // maxed skills never enter the raffle
        let weight = heroWeight;
        const recipe = RECIPES.find((r) => r.hero === h.id && r.pair.includes(sid));
        if (recipe) {
          const partner = recipe.pair.find((p) => p !== sid);
          if ((h.skills[partner]?.level || 0) === 2) weight *= 4;
        }
        pool.push({ type: "skill", heroId: h.id, skillId: sid, level, weight });
      }
    }
    const chosen = new Set(cards.map((c) => c.skillId));
    const need = 3 - cards.length;
    for (let i = 0; i < need; i++) {
      // weighted pick without replacement
      const avail = pool.filter((p) => !chosen.has(p.skillId));
      if (!avail.length) break;
      const totalW = avail.reduce((s, p) => s + p.weight, 0);
      let r = this.rng() * totalW;
      let pick = avail[avail.length - 1];
      for (const p of avail) {
        r -= p.weight;
        if (r <= 0) {
          pick = p;
          break;
        }
      }
      chosen.add(pick.skillId);
      const def = SKILL_DEFS[pick.skillId];
      cards.push({
        type: "skill",
        heroId: pick.heroId,
        skillId: pick.skillId,
        name: def.name,
        desc: def.desc,
        ownerName: HERO_DEFS[pick.heroId].name,
        level: pick.level + 1,
      });
    }
    // filler if somehow fewer than 3
    if (cards.length === 0) {
      cards.push({ type: "xp", name: "Bloom Dust", desc: "Gain 4 XP.", level: 0 });
    }
    return cards;
  }

  chooseCard(card) {
    if (this.state !== "draft") return;
    const hero = this.heroes.find((h) => h.id === card.heroId);
    if (card.type === "skill" && hero) {
      const cur = hero.skills[card.skillId] || { level: 0, cd: 0 };
      cur.level += 1;
      if (!hero.skills[card.skillId]) hero.skills[card.skillId] = cur;
    } else if (card.type === "evolved" && hero) {
      const recipe = RECIPES.find((r) => r.hero === hero.id && r.evolved === card.skillId);
      if (recipe) {
        for (const p of recipe.pair) delete hero.skills[p];
        hero.skills[recipe.evolved] = { level: 1, cd: 0.5 };
        hero.evolved = true;
        this.catalysts -= 1;
      }
    } else if (card.type === "xp") {
      this.addXp(4);
    }
    this.pendingDrafts -= 1;
    this.currentDraft = null;
    this.state = "playing";
    if (this.pendingDrafts > 0) this.openDraft();
  }

  // ---------- Input ----------
  canReposition() {
    return false; // drag-reposition removed
  }

  heroAt(wx, wy) {
    let target = null;
    let bd = Infinity;
    for (const h of this.heroes) {
      if (!h.alive || !h.active) continue;
      const d = dist(wx, wy, h.x, h.y);
      const hitR = this.heroRow(h) === "front" ? 58 : 50;
      if (d <= hitR && d < bd) {
        bd = d;
        target = h;
      }
    }
    return target;
  }

  heroRow(h) {
    return h.row || (h.def.front ? "front" : "back");
  }

  // Topmost front-row hero defines the moving front line.
  getFrontLineY() {
    const fronts = this.heroes.filter(
      (h) => h.alive && h.active && this.heroRow(h) === "front"
    );
    if (!fronts.length) return 1100;
    const minY = Math.min(...fronts.map((h) => h.y));
    return Math.max(760, Math.min(1170, minY));
  }

  // Bands are relative to the front line so the formation advances together.
  getBand(row) {
    const fl = this.getFrontLineY();
    if (row === "front") {
      return { minY: Math.max(720, fl - 60), maxY: Math.min(1180, fl + 160) };
    }
    return { minY: Math.min(1400, fl + 200), maxY: Math.min(1470, fl + 460) };
  }

  clampHeroPos(h, wx, wy) {
    const band = this.getBand(this.heroRow(h));
    const anchor = anchorFor(h.slot, this.heroRow(h));
    let x = Math.max(110, Math.min(WORLD.w - 110, wx));
    x = Math.max(anchor.x - 220, Math.min(anchor.x + 220, x));
    const y = Math.max(band.minY, Math.min(band.maxY, wy));
    return { x, y };
  }

  moveHero(h, wx, wy) {
    if (!h || !h.alive || !h.active) return;
    const p = this.clampHeroPos(h, wx, wy);
    h.x = p.x;
    h.y = p.y;
    h.homeX = p.x;
    h.homeY = p.y;
  }

  heroRadius(h) {
    return h.def.front ? 44 : 36;
  }

  computeThreat() {
    const t = { alert: false, lead: null, leadDist: Infinity };
    if (this.wavePhase === "spawning") {
      const enemies = this.aliveEnemies();
      if (enemies.length) {
        for (const h of this.getAliveActive()) {
          const vision = h.def.vision || 480;
          let bd = Infinity;
          for (const e of enemies) {
            const d = dist(h.x, h.y, e.x, e.y);
            if (d < bd) bd = d;
          }
          if (bd <= vision) {
            t.alert = true;
            if (bd < t.leadDist) {
              t.leadDist = bd;
              t.lead = h;
            }
          }
        }
      }
    }
    this.threat = t;
  }

  updateHeroMovement(h, dt) {
    // When there are no enemies (or none in vision), drift back to the home position.
    const homeDist = Math.hypot(h.x - h.homeX, h.y - h.homeY);
    const enemies = this.aliveEnemies();
    let e = null;
    let bd = Infinity;
    for (const en of enemies) {
      const d = dist(h.x, h.y, en.x, en.y);
      if (d < bd) {
        bd = d;
        e = en;
      }
    }
    const vision = h.def.vision || 480;
    const ownThreat = this.wavePhase === "spawning" && e && bd <= vision;
    if (!ownThreat) {
      const threat = this.threat;
      if (threat.alert && threat.lead && threat.lead !== h) {
        // Team is engaged: drift slowly toward the lead hero until we see an enemy ourselves.
        const lead = threat.lead;
        const lx = lead.x - h.x;
        const ly = lead.y - h.y;
        const ld = Math.hypot(lx, ly);
        if (ld > 4) {
          const followSpeed = 46;
          const step = Math.min(followSpeed * dt, ld);
          const p = this.clampHeroPos(h, h.x + (lx / ld) * step, h.y + (ly / ld) * step);
          h.x = p.x;
          h.y = p.y;
        }
        return;
      }
      // No team alert: drift back to home.
      if (homeDist > 2) {
        const s = 150 * dt;
        const ux = (h.homeX - h.x) / homeDist;
        const uy = (h.homeY - h.y) / homeDist;
        const step = Math.min(s, homeDist);
        const p = this.clampHeroPos(h, h.x + ux * step, h.y + uy * step);
        h.x = p.x;
        h.y = p.y;
      }
      return;
    }

    const row = this.heroRow(h);
    const isMeleeRole = h.def.front;
    const speed = isMeleeRole ? 105 : 88;
    const dx = e.x - h.x;
    const dy = e.y - h.y;
    const len = Math.hypot(dx, dy) || 1;
    const hr = this.heroRadius(h);
    const minGap = hr + e.r + 10;
    let tx = h.x;
    let ty = h.y;
    if (isMeleeRole) {
      // advance until comfortably in attack range, but never overlap the enemy
      const stopAt = Math.max(h.range * 0.7, minGap);
      if (bd > stopAt) {
        tx = h.x + (dx / len) * speed * dt;
        ty = h.y + (dy / len) * speed * dt;
      }
    } else {
      // Ranged: stop at max attack range; only back off when an enemy is much too close.
      const tooClose = Math.max(minGap + 20, h.range * 0.6);
      if (bd < tooClose) {
        tx = h.x - (dx / len) * speed * dt;
        ty = h.y - (dy / len) * speed * dt;
      } else if (bd > h.range) {
        // move just enough to bring the enemy inside attack range
        tx = h.x + (dx / len) * speed * dt;
        ty = h.y + (dy / len) * speed * dt;
      } else if (Math.abs(dx) > 26) {
        tx = h.x + Math.sign(dx) * speed * 0.55 * dt;
        ty = h.y + Math.sign(dy) * speed * 0.3 * dt;
      }
    }
    const p = this.clampHeroPos(h, tx, ty);
    h.x = p.x;
    h.y = p.y;
  }

  resolveCollisions() {
    const heroes = this.getAliveActive();
    // hero-hero separation
    for (let i = 0; i < heroes.length; i++) {
      for (let j = i + 1; j < heroes.length; j++) {
        const a = heroes[i];
        const b = heroes[j];
        const ra = this.heroRadius(a);
        const rb = this.heroRadius(b);
        const minD = ra + rb + 8;
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let d = Math.hypot(dx, dy);
        if (d < minD) {
          if (d < 0.0001) {
            dx = 0;
            dy = -1;
            d = 1;
          }
          const push = (minD - d) / 2;
          const pa = this.clampHeroPos(a, a.x - (dx / d) * push, a.y - (dy / d) * push);
          const pb = this.clampHeroPos(b, b.x + (dx / d) * push, b.y + (dy / d) * push);
          a.x = pa.x; a.y = pa.y;
          b.x = pb.x; b.y = pb.y;
        }
      }
    }
    for (const e of this.enemies) {
      if (!e.alive) continue;
      for (const h of heroes) {
        const hr = this.heroRadius(h);
        const minD = e.r + hr + 5;
        let dx = e.x - h.x;
        let dy = e.y - h.y;
        let d = Math.hypot(dx, dy);
        if (d < minD) {
          if (d < 0.0001) {
            dx = 0;
            dy = -1;
            d = 1;
          }
          const push = minD - d;
          e.x += (dx / d) * push;
          e.y += (dy / d) * push;
        }
      }
    }
  }

  tap(wx, wy) {
    if (this.state !== "playing") return false;
    let target = null;
    let bd = Infinity;
    for (const c of this.crystals) {
      if (c.collected) continue;
      const d = dist(wx, wy, c.x, c.y);
      const hitR = c.type === "catalyst" ? 62 : 46;
      if (d <= hitR && d < bd) {
        bd = d;
        target = c;
      }
    }
    if (target) {
      this.collectCrystal(target);
      return true;
    }
    return false;
  }

  addFx(f) {
    this.fx.push({ t: 0, life: f.life || 0.5, ...f });
  }

  waveNumber() {
    return Math.min(WAVE_COUNT, this.waveIndex + 1);
  }

  getDeployPrompt() {
    if (this.state === "deploy") return true;
    return !this.settings.autoSwap && this.getReserve() && this.getAliveActive().length < 3 && this.heroes.some((h) => !h.active && !h.alive && h.slot >= 0);
  }
}
