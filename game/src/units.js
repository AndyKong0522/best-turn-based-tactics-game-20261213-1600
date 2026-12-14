// Emberfall Tactics — Hero classes, Ashborn enemies, abilities, and squad persistence.

import { COMBAT_RULES } from './config.js';
import { getTerrainAt } from './maps.js';

export const UNIT_CLASSES = {
  bladewarden: {
    classId: 'bladewarden',
    className: 'Bladewarden',
    defaultName: 'Kael',
    team: 'hero',
    role: 'Vanguard',
    maxHp: 38,
    atk: 13,
    def: 5,
    move: 4,
    minRange: 1,
    maxRange: 1,
    speed: 6,
    isRanged: false,
    color: '#38bdf8',
    accent: '#fbbf24',
    ability: {
      id: 'shield_wall',
      name: 'Shield Wall',
      shortLabel: 'Shield Wall',
      kind: 'self_buff',
      range: 0,
      cooldown: 3,
      summary: 'Brace for 2 turns: -42% damage taken, +16% evade, +6 HP.',
    },
  },
  longbow: {
    classId: 'longbow',
    className: 'Longbow',
    defaultName: 'Lyra',
    team: 'hero',
    role: 'Marksman',
    maxHp: 26,
    atk: 12,
    def: 2,
    move: 4,
    minRange: 2,
    maxRange: 3,
    speed: 9,
    isRanged: true,
    color: '#34d399',
    accent: '#f59e0b',
    ability: {
      id: 'volley',
      name: 'Cinder Volley',
      shortLabel: 'Volley',
      kind: 'aoe_attack',
      range: 3,
      minRange: 2,
      radius: 1,
      powerMult: 0.88,
      hitBonus: 12,
      cooldown: 3,
      summary: 'Rain arrows on a tile + cross (+12% hit, no counter).',
    },
  },
  pyremancer: {
    classId: 'pyremancer',
    className: 'Pyremancer',
    defaultName: 'Vex',
    team: 'hero',
    role: 'Invoker',
    maxHp: 25,
    atk: 14,
    def: 2,
    move: 3,
    minRange: 1,
    maxRange: 2,
    speed: 7,
    isRanged: true,
    color: '#fb923c',
    accent: '#c084fc',
    ability: {
      id: 'ember_nova',
      name: 'Ember Nova',
      shortLabel: 'Ember Nova',
      kind: 'aoe_attack',
      range: 2,
      minRange: 1,
      radius: 1,
      powerMult: 1.0,
      hitBonus: 12,
      appliesBurn: true,
      cooldown: 3,
      summary: 'Ignite a 5-tile cross for fire DMG and 2-turn Burn.',
    },
  },
  mender: {
    classId: 'mender',
    className: 'Mender',
    defaultName: 'Sera',
    team: 'hero',
    role: 'Support',
    maxHp: 28,
    atk: 10,
    def: 3,
    move: 4,
    minRange: 1,
    maxRange: 2,
    speed: 8,
    isRanged: true,
    color: '#2dd4bf',
    accent: '#fef08a',
    ability: {
      id: 'mend',
      name: 'Ember Mend',
      shortLabel: 'Mend',
      kind: 'ally_heal',
      range: 2,
      healAmount: 15,
      cooldown: 2,
      summary: 'Restore 15 HP to an ally (or self) and cleanse Burn.',
    },
  },

  // --- Enemy Archetypes ---
  raider: {
    classId: 'raider',
    className: 'Ash Raider',
    defaultName: 'Raider',
    team: 'enemy',
    role: 'Footman',
    maxHp: 24,
    atk: 10,
    def: 3,
    move: 4,
    minRange: 1,
    maxRange: 1,
    speed: 6,
    isRanged: false,
    color: '#ef4444',
    accent: '#fca5a5',
    ability: null,
  },
  skirmisher: {
    classId: 'skirmisher',
    className: 'Skirmisher',
    defaultName: 'Skirmisher',
    team: 'enemy',
    role: 'Flanker',
    maxHp: 18,
    atk: 11,
    def: 1,
    move: 5,
    minRange: 1,
    maxRange: 1,
    speed: 10,
    isRanged: false,
    color: '#f97316',
    accent: '#fde047',
    ability: null,
  },
  brute: {
    classId: 'brute',
    className: 'Slag Brute',
    defaultName: 'Brute',
    team: 'enemy',
    role: 'Juggernaut',
    maxHp: 38,
    atk: 14,
    def: 5,
    move: 3,
    minRange: 1,
    maxRange: 1,
    speed: 4,
    isRanged: false,
    color: '#b91c1c',
    accent: '#fb923c',
    ability: null,
  },
  archer: {
    classId: 'archer',
    className: 'Ash Archer',
    defaultName: 'Archer',
    team: 'enemy',
    role: 'Sniper',
    maxHp: 20,
    atk: 10,
    def: 1,
    move: 4,
    minRange: 2,
    maxRange: 3,
    speed: 8,
    isRanged: true,
    color: '#e11d48',
    accent: '#f472b6',
    ability: null,
  },
  herald: {
    classId: 'herald',
    className: 'Ash Herald',
    defaultName: 'Ash Herald',
    team: 'enemy',
    role: 'Boss',
    isBoss: true,
    maxHp: 46,
    atk: 13,
    def: 4,
    move: 3,
    minRange: 1,
    maxRange: 2,
    speed: 7,
    isRanged: true,
    color: '#dc2626',
    accent: '#facc15',
    ability: {
      id: 'ember_rain',
      name: 'Ember Rain',
      shortLabel: 'Ember Rain',
      kind: 'telegraph_aoe',
      range: 4,
      radius: 1,
      cooldown: 3,
      summary: 'Marks a 5-tile cross; detonates next Herald turn for 10 DMG.',
    },
  },
};

let unitSeq = 1;

export function resetUnitIdCounter() {
  unitSeq = 1;
}

export function createUnit(classId, x, y, customName = null, carryHp = null) {
  const spec = UNIT_CLASSES[classId];
  const hp = carryHp !== null ? Math.max(1, Math.min(spec.maxHp, carryHp)) : spec.maxHp;
  return {
    id: `${spec.team}_${classId}_${unitSeq++}`,
    classId: spec.classId,
    className: spec.className,
    name: customName || spec.defaultName,
    team: spec.team,
    role: spec.role,
    isBoss: Boolean(spec.isBoss),
    x,
    y,
    renderX: x,
    renderY: y,
    hp,
    displayHp: hp,
    maxHp: spec.maxHp,
    atk: spec.atk,
    def: spec.def,
    move: spec.move,
    minRange: spec.minRange,
    maxRange: spec.maxRange,
    speed: spec.speed,
    isRanged: spec.isRanged,
    color: spec.color,
    accent: spec.accent,
    ability: spec.ability ? { ...spec.ability } : null,
    abilityCd: 0,
    shieldTurns: 0,
    burnTurns: 0,
    acted: false,
    moved: false,
    alive: true,
    deathAlpha: 1,
    hitFlash: 0,
    lungeX: 0,
    lungeY: 0,
  };
}

export function getEffectiveAttackRange(unit, map, atX = unit.x, atY = unit.y) {
  const terrain = getTerrainAt(map, atX, atY);
  let maxR = unit.maxRange;
  if (unit.isRanged && terrain && terrain.rangeBonus > 0) {
    maxR += terrain.rangeBonus;
  }
  return { minRange: unit.minRange, maxRange: maxR };
}

export function getEffectiveAbilityRange(unit, map, atX = unit.x, atY = unit.y) {
  if (!unit.ability) return { minRange: 0, maxRange: 0 };
  const terrain = getTerrainAt(map, atX, atY);
  let maxR = unit.ability.range;
  if (unit.ability.kind === 'aoe_attack' && unit.isRanged && terrain && terrain.rangeBonus > 0) {
    maxR += terrain.rangeBonus;
  }
  return { minRange: unit.ability.minRange ?? 0, maxRange: maxR };
}

export function restoreSquadBetweenMaps(prevHeroes) {
  const carryMap = {};
  for (const h of prevHeroes) {
    if (!h.alive) {
      carryMap[h.classId] = Math.ceil(h.maxHp * 0.5);
    } else {
      const healed = Math.min(h.maxHp, h.hp + Math.ceil(h.maxHp * COMBAT_RULES.betweenMapHealRatio));
      carryMap[h.classId] = healed;
    }
  }
  return carryMap;
}
