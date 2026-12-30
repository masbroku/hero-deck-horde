export const WORLD = { w: 900, h: 1600 };

export const HERO_DEFS = {
  knight: {
    id: "knight",
    name: "Kael",
    title: "Shieldbearer",
    role: "Guardian",
    front: true,
    color: "#6ea8ff",
    hp: 360,
    atk: 22,
    interval: 1.05,
    range: 105,
    skills: ["shield_bash", "bulwark"],
    unlock: "default",
  },
  ranger: {
    id: "ranger",
    name: "Ryn",
    title: "Marksman",
    role: "Ranger",
    front: false,
    color: "#7be495",
    hp: 170,
    atk: 27,
    interval: 0.85,
    range: 340,
    skills: ["volley", "piercing"],
    unlock: "default",
  },
  priest: {
    id: "priest",
    name: "Mira",
    title: "Acolyte",
    role: "Support",
    front: false,
    color: "#ffe082",
    hp: 150,
    atk: 14,
    interval: 1.1,
    range: 290,
    skills: ["heal", "sanctuary"],
    unlock: "default",
  },
  witch: {
    id: "witch",
    name: "Sable",
    title: "Pactmaker",
    role: "Caster",
    front: false,
    color: "#c792ea",
    hp: 155,
    atk: 20,
    interval: 1.0,
    range: 270,
    skills: ["life_pact", "hex"],
    unlock: "default",
  },
  ogre: {
    id: "ogre",
    name: "Gorgor",
    title: "Ogre Tyrant",
    role: "Bruiser",
    front: true,
    color: "#ef8b5a",
    hp: 460,
    atk: 36,
    interval: 1.25,
    range: 110,
    skills: ["smash", "roar"],
    unlock: "boss",
  },
};

export const SKILL_DEFS = {
  shield_bash: {
    id: "shield_bash",
    name: "Shield Bash",
    owner: "knight",
    desc: "Stuns and hits the nearest enemy.",
    cd: 5,
    type: "active",
    maxLevel: 3,
  },
  bulwark: {
    id: "bulwark",
    name: "Bulwark",
    owner: "knight",
    desc: "Grants the squad a temporary shield.",
    cd: 10,
    type: "active",
    maxLevel: 3,
  },
  volley: {
    id: "volley",
    name: "Volley",
    owner: "ranger",
    desc: "Fires a burst of arrows at random enemies.",
    cd: 6,
    type: "active",
    maxLevel: 3,
  },
  piercing: {
    id: "piercing",
    name: "Piercing Shot",
    owner: "ranger",
    desc: "Basic attacks pierce extra enemies and deal bonus damage.",
    cd: 0,
    type: "passive",
    maxLevel: 3,
  },
  heal: {
    id: "heal",
    name: "Heal",
    owner: "priest",
    desc: "Heals the lowest-HP ally.",
    cd: 7,
    type: "active",
    maxLevel: 3,
  },
  sanctuary: {
    id: "sanctuary",
    name: "Sanctuary",
    owner: "priest",
    desc: "Grants the squad regeneration for 4s.",
    cd: 12,
    type: "active",
    maxLevel: 3,
  },
  life_pact: {
    id: "life_pact",
    name: "Life Pact",
    owner: "witch",
    desc: "Sacrifices some HP to shield the lowest-HP ally.",
    cd: 10,
    type: "active",
    maxLevel: 3,
  },
  hex: {
    id: "hex",
    name: "Hex",
    owner: "witch",
    desc: "Curses the strongest enemy to take damage over time.",
    cd: 6,
    type: "active",
    maxLevel: 3,
  },
  smash: {
    id: "smash",
    name: "Ground Smash",
    owner: "ogre",
    desc: "AoE damage around the Ogre.",
    cd: 5,
    type: "active",
    maxLevel: 3,
  },
  roar: {
    id: "roar",
    name: "War Roar",
    owner: "ogre",
    desc: "Buffs squad attack for 5s.",
    cd: 11,
    type: "active",
    maxLevel: 3,
  },
  // Evolved skills
  bulwark_quake: {
    id: "bulwark_quake",
    name: "Bulwark Quake",
    owner: "knight",
    desc: "Evolved: AoE stun + squad shield.",
    cd: 10,
    type: "active",
    maxLevel: 1,
    evolved: true,
  },
  storm_arrows: {
    id: "storm_arrows",
    name: "Storm of Arrows",
    owner: "ranger",
    desc: "Evolved: a piercing arrow storm.",
    cd: 8,
    type: "active",
    maxLevel: 1,
    evolved: true,
  },
  divine_aegis: {
    id: "divine_aegis",
    name: "Divine Aegis",
    owner: "priest",
    desc: "Evolved: heal all allies and shield them.",
    cd: 12,
    type: "active",
    maxLevel: 1,
    evolved: true,
  },
  blood_hex: {
    id: "blood_hex",
    name: "Blood Hex",
    owner: "witch",
    desc: "Evolved: drain all enemies to heal an ally.",
    cd: 10,
    type: "active",
    maxLevel: 1,
    evolved: true,
  },
};

export const RECIPES = [
  { hero: "knight", pair: ["shield_bash", "bulwark"], evolved: "bulwark_quake" },
  { hero: "ranger", pair: ["volley", "piercing"], evolved: "storm_arrows" },
  { hero: "priest", pair: ["heal", "sanctuary"], evolved: "divine_aegis" },
  { hero: "witch", pair: ["life_pact", "hex"], evolved: "blood_hex" },
];

// Spawn layout: 12 waves. Wave 4 & 8 -> mini-boss, wave 12 -> final boss.
export const WAVE_COUNT = 12;
export const WAVES = Array.from({ length: WAVE_COUNT }, (_, i) => {
  const wave = i + 1;
  const isMini = wave === 4 || wave === 8;
  const isFinal = wave === 12;
  const count = 7 + Math.floor(wave * 1.6);
  return {
    wave,
    count,
    interval: Math.max(0.24, 0.62 - wave * 0.025),
    miniBoss: isMini,
    boss: isFinal,
    eliteEvery: wave >= 3 ? (wave >= 8 ? 5 : 7) : 999,
    hpScale: 1 + (wave - 1) * 0.17,
    atkScale: 1 + (wave - 1) * 0.07,
  };
});

export const ENEMY_TYPES = {
  grunt: { hp: 34, atk: 9, speed: 108, interval: 1.2, range: 46, r: 17, color: "#e06c75" },
  runner: { hp: 24, atk: 7, speed: 168, interval: 1.05, range: 42, r: 14, color: "#d19a66" },
  tank: { hp: 82, atk: 14, speed: 70, interval: 1.6, range: 50, r: 23, color: "#a06cd5" },
  elite: { hp: 150, atk: 17, speed: 88, interval: 1.35, range: 54, r: 26, color: "#ffd166" },
  miniboss: { hp: 720, atk: 25, speed: 56, interval: 1.7, range: 62, r: 38, color: "#ff9f43" },
  boss: { hp: 1500, atk: 36, speed: 46, interval: 1.6, range: 72, r: 50, color: "#ff4d6d" },
};

export const XP_CURVE = (level) => 3 + level;
export const SHARD_UNLOCK = 20;
export const SHARD_LEVEL_COST = 10;
export const CATALYST = "catalyst";
