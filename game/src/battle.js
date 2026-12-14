// Emberfall Tactics — Core tactical state, pathfinding, combat preview, resolution, and initiative.

import { COMBAT_RULES, GRID_COLS, GRID_ROWS } from './config.js';
import { CAMPAIGN_MAPS, getTerrainAt, isInsideBoard, manhattanDist } from './maps.js';
import {
  createUnit,
  getEffectiveAbilityRange,
  getEffectiveAttackRange,
  resetUnitIdCounter,
} from './units.js';

export function createBattleState(mapIndex, carryHpMap = null, campaignStats = null) {
  resetUnitIdCounter();
  const map = CAMPAIGN_MAPS[mapIndex];
  const units = [];

  for (const spawn of map.heroSpawns) {
    const carried = carryHpMap ? carryHpMap[spawn.classId] ?? null : null;
    units.push(createUnit(spawn.classId, spawn.x, spawn.y, null, carried));
  }
  for (const spawn of map.enemySpawns) {
    units.push(createUnit(spawn.classId, spawn.x, spawn.y, spawn.name, null));
  }

  const state = {
    mapIndex,
    map,
    units,
    round: 1,
    queue: [],
    queueCursor: 0,
    activeUnitId: null,
    moveSnapshot: null,
    telegraphedZones: [],
    outcome: null, // 'victory' | 'defeat' | null
    combatLog: [`${map.title}: Defeat all ${map.enemySpawns.length} Ashborn forces.`],
    mapStats: {
      turns: 1,
      damageDealt: 0,
      damageTaken: 0,
      enemiesDefeated: 0,
      abilitiesUsed: 0,
      flanksLanded: 0,
    },
    campaignStats: campaignStats
      ? { ...campaignStats }
      : {
          totalTurns: 0,
          totalDamage: 0,
          totalEnemies: 0,
          mapsCleared: 0,
        },
  };

  startNewRound(state, true);
  return state;
}

export function getUnitById(state, id) {
  return state.units.find((u) => u.id === id) || null;
}

export function getUnitAt(state, x, y) {
  return state.units.find((u) => u.alive && u.x === x && u.y === y) || null;
}

export function getAliveUnits(state, team = null) {
  return state.units.filter((u) => u.alive && (!team || u.team === team));
}

export function pushCombatLog(state, message) {
  state.combatLog.push(message);
  if (state.combatLog.length > 30) {
    state.combatLog.shift();
  }
}

export function buildInitiativeQueue(units) {
  return units
    .filter((u) => u.alive)
    .slice()
    .sort((a, b) => {
      if (b.speed !== a.speed) return b.speed - a.speed;
      if (a.team !== b.team) return a.team === 'hero' ? -1 : 1;
      return a.id.localeCompare(b.id);
    })
    .map((u) => u.id);
}

export function startNewRound(state, isInitial = false) {
  if (!isInitial) {
    state.round += 1;
    state.mapStats.turns = state.round;
  }
  for (const unit of state.units) {
    if (!unit.alive) continue;
    unit.acted = false;
    unit.moved = false;
    if (!isInitial) {
      if (unit.abilityCd > 0) unit.abilityCd -= 1;
      if (unit.shieldTurns > 0) unit.shieldTurns -= 1;
    }
  }
  state.queue = buildInitiativeQueue(state.units);
  state.queueCursor = 0;
  state.moveSnapshot = null;
  selectNextReadyInQueue(state);
}

export function getActiveHeroCluster(state) {
  const cluster = [];
  for (let i = state.queueCursor; i < state.queue.length; i++) {
    const unit = getUnitById(state, state.queue[i]);
    if (!unit || !unit.alive) continue;
    if (unit.team !== 'hero') break;
    if (!unit.acted) cluster.push(unit);
  }
  return cluster;
}

export function selectNextReadyInQueue(state) {
  while (state.queueCursor < state.queue.length) {
    const unit = getUnitById(state, state.queue[state.queueCursor]);
    if (unit && unit.alive && !unit.acted) {
      state.activeUnitId = unit.id;
      state.moveSnapshot = null;
      return unit;
    }
    state.queueCursor += 1;
  }
  if (!checkBattleOutcome(state)) {
    startNewRound(state, false);
    return getUnitById(state, state.activeUnitId);
  }
  state.activeUnitId = null;
  return null;
}

export function switchActiveHeroInCluster(state, heroId) {
  if (state.moveSnapshot) return false;
  const cluster = getActiveHeroCluster(state);
  const found = cluster.find((h) => h.id === heroId);
  if (!found) return false;
  state.activeUnitId = found.id;
  return true;
}

export function cycleReadyHero(state) {
  if (state.moveSnapshot) return null;
  const cluster = getActiveHeroCluster(state);
  if (cluster.length <= 1) return getUnitById(state, state.activeUnitId);
  const idx = cluster.findIndex((h) => h.id === state.activeUnitId);
  const next = cluster[(idx + 1) % cluster.length];
  state.activeUnitId = next.id;
  return next;
}

export function computeReachableTiles(state, unit) {
  const dist = new Map();
  const prev = new Map();
  const startKey = `${unit.x},${unit.y}`;
  dist.set(startKey, 0);

  const open = [{ x: unit.x, y: unit.y, cost: 0 }];
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];

  while (open.length > 0) {
    open.sort((a, b) => a.cost - b.cost);
    const cur = open.shift();
    const curKey = `${cur.x},${cur.y}`;
    if (cur.cost > (dist.get(curKey) ?? Infinity)) continue;

    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!isInsideBoard(nx, ny)) continue;
      const terrain = getTerrainAt(state.map, nx, ny);
      if (!terrain || !terrain.passable) continue;

      const occupant = getUnitAt(state, nx, ny);
      if (occupant && occupant.team !== unit.team) continue;

      const nextCost = cur.cost + terrain.moveCost;
      if (nextCost > unit.move) continue;

      const nKey = `${nx},${ny}`;
      if (nextCost < (dist.get(nKey) ?? Infinity)) {
        dist.set(nKey, nextCost);
        prev.set(nKey, curKey);
        open.push({ x: nx, y: ny, cost: nextCost });
      }
    }
  }

  const reachable = new Map();
  for (const [key, cost] of dist.entries()) {
    const [tx, ty] = key.split(',').map(Number);
    const occupant = getUnitAt(state, tx, ty);
    if (!occupant || occupant.id === unit.id) {
      reachable.set(key, { x: tx, y: ty, cost });
    }
  }
  return { reachable, prev };
}

export function reconstructPath(prev, startX, startY, endX, endY) {
  const path = [];
  let cur = `${endX},${endY}`;
  const startKey = `${startX},${startY}`;
  let guard = 0;
  while (cur && guard < 40) {
    const [x, y] = cur.split(',').map(Number);
    path.push({ x, y });
    if (cur === startKey) break;
    cur = prev.get(cur);
    guard += 1;
  }
  return path.reverse();
}

export function computeAttackTiles(state, unit, atX = unit.x, atY = unit.y) {
  const { minRange, maxRange } = getEffectiveAttackRange(unit, state.map, atX, atY);
  const tiles = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const d = manhattanDist(atX, atY, x, y);
      if (d >= minRange && d <= maxRange) {
        tiles.push({ x, y });
      }
    }
  }
  return tiles;
}

export function computeAttackableTargets(state, unit, atX = unit.x, atY = unit.y) {
  const { minRange, maxRange } = getEffectiveAttackRange(unit, state.map, atX, atY);
  return state.units.filter((target) => {
    if (!target.alive || target.team === unit.team) return false;
    const d = manhattanDist(atX, atY, target.x, target.y);
    return d >= minRange && d <= maxRange;
  });
}

export function computeCrossTiles(cx, cy, radius = 1) {
  const tiles = [];
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      if (Math.abs(dx) + Math.abs(dy) <= radius) {
        const tx = cx + dx;
        const ty = cy + dy;
        if (isInsideBoard(tx, ty)) tiles.push({ x: tx, y: ty });
      }
    }
  }
  return tiles;
}

export function computeAbilityTargetTiles(state, unit, atX = unit.x, atY = unit.y) {
  if (!unit.ability || unit.abilityCd > 0) return [];
  if (unit.ability.kind === 'self_buff') {
    return [{ x: atX, y: atY }];
  }
  const { minRange, maxRange } = getEffectiveAbilityRange(unit, state.map, atX, atY);
  const tiles = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const d = manhattanDist(atX, atY, x, y);
      if (d >= minRange && d <= maxRange) {
        tiles.push({ x, y });
      }
    }
  }
  return tiles;
}

export function isFlankingTarget(state, attacker, defender, atX = attacker.x, atY = attacker.y) {
  const ax = atX - defender.x;
  const ay = atY - defender.y;
  for (const ally of state.units) {
    if (!ally.alive || ally.team !== attacker.team || ally.id === attacker.id) continue;
    const d = manhattanDist(ally.x, ally.y, defender.x, defender.y);
    if (d !== 1) continue;
    const ox = ally.x - defender.x;
    const oy = ally.y - defender.y;
    const dot = ax * ox + ay * oy;
    if (dot <= 0) {
      return { flanking: true, allyName: ally.name, allyId: ally.id };
    }
  }
  return { flanking: false, allyName: null, allyId: null };
}

function evaluateStrike(state, attacker, defender, options = {}) {
  const atX = options.atX ?? attacker.x;
  const atY = options.atY ?? attacker.y;
  const defX = options.defX ?? defender.x;
  const defY = options.defY ?? defender.y;
  const isCounter = Boolean(options.isCounter);
  const powerMult = options.powerMult ?? 1;
  const extraHit = options.hitBonus ?? 0;

  const atkTerrain = getTerrainAt(state.map, atX, atY);
  const defTerrain = getTerrainAt(state.map, defX, defY);

  let hit = COMBAT_RULES.baseHit + extraHit + (attacker.speed - defender.speed) * 2;
  const modifiers = [];

  if (isCounter) {
    hit -= COMBAT_RULES.counterHitPenalty;
    modifiers.push({ label: 'Counter Penalty', value: `-${COMBAT_RULES.counterHitPenalty}% hit`, kind: 'neg' });
  }

  let highGroundActive = false;
  if (atkTerrain && atkTerrain.accBonus > 0) {
    if (attacker.isRanged && defTerrain && defTerrain.blocksArcherBonus) {
      modifiers.push({ label: `${defTerrain.short} Canopy`, value: 'Blocks hill bonus', kind: 'neg' });
    } else {
      highGroundActive = true;
      hit += atkTerrain.accBonus;
      modifiers.push({ label: `${atkTerrain.short} Vantage`, value: `+${atkTerrain.accBonus}% hit`, kind: 'pos' });
    }
  }

  if (defTerrain && defTerrain.evadeBonus > 0) {
    hit -= defTerrain.evadeBonus;
    modifiers.push({
      label: `${defTerrain.short} Cover`,
      value: `-${defTerrain.evadeBonus}% hit, +${defTerrain.defBonus} DEF`,
      kind: 'neg',
      missReason: `${defTerrain.short} Cover`,
      evadeWeight: defTerrain.evadeBonus,
    });
  }

  if (defender.shieldTurns > 0) {
    const shieldReductionPct = Math.round((1 - COMBAT_RULES.shieldWallDamageMult) * 100);
    hit -= COMBAT_RULES.shieldWallEvadeBonus;
    modifiers.push({
      label: 'Shield Wall',
      value: `-${COMBAT_RULES.shieldWallEvadeBonus}% hit, -${shieldReductionPct}% DMG`,
      kind: 'neg',
      missReason: 'Shield Wall',
      evadeWeight: COMBAT_RULES.shieldWallEvadeBonus,
    });
  }

  const flankInfo = isCounter
    ? { flanking: false, allyName: null }
    : isFlankingTarget(state, attacker, defender, atX, atY);

  if (flankInfo.flanking) {
    hit += COMBAT_RULES.flankHitBonus;
    modifiers.push({
      label: `Flank (${flankInfo.allyName})`,
      value: `+${COMBAT_RULES.flankHitBonus}% hit, +25% DMG`,
      kind: 'pos',
    });
  }

  hit = Math.max(COMBAT_RULES.minHit, Math.min(COMBAT_RULES.maxHit, Math.round(hit)));

  const defTotal = defender.def + (defTerrain ? defTerrain.defBonus : 0);
  let rawDmg = Math.max(3, attacker.atk - Math.floor(defTotal * 0.65));
  if (highGroundActive) rawDmg += COMBAT_RULES.highGroundDamageBonus;
  rawDmg *= powerMult;
  if (flankInfo.flanking) rawDmg *= COMBAT_RULES.flankDamageMult;
  if (isCounter) rawDmg *= COMBAT_RULES.counterDamageMult;
  if (defender.shieldTurns > 0) rawDmg *= COMBAT_RULES.shieldWallDamageMult;

  const damage = Math.max(2, Math.round(rawDmg));
  const critChance = Math.min(35, COMBAT_RULES.critChanceBase + (flankInfo.flanking ? 8 : 0) + (highGroundActive ? 5 : 0));

  let primaryMissReason = 'Evasion';
  let topWeight = 0;
  for (const mod of modifiers) {
    if (mod.missReason && (mod.evadeWeight || 0) > topWeight) {
      topWeight = mod.evadeWeight;
      primaryMissReason = mod.missReason;
    }
  }

  return {
    damage,
    hit,
    critChance,
    flanking: flankInfo.flanking,
    flankAlly: flankInfo.allyName,
    flankAllyId: flankInfo.allyId,
    modifiers,
    primaryMissReason,
  };
}

export function computeCombatPreview(state, attacker, defender, atX = attacker.x, atY = attacker.y) {
  const strike = evaluateStrike(state, attacker, defender, { atX, atY });
  const targetHpAfter = Math.max(0, defender.hp - strike.damage);

  const defRange = getEffectiveAttackRange(defender, state.map, defender.x, defender.y);
  const dist = manhattanDist(atX, atY, defender.x, defender.y);
  const inCounterRange = dist >= defRange.minRange && dist <= defRange.maxRange;

  let canCounter = false;
  let counterReason = 'Out of range';
  let counterDmg = 0;
  let counterHit = 0;
  let attackerHpAfter = attacker.hp;

  if (targetHpAfter <= 0) {
    counterReason = 'Lethal strike';
  } else if (inCounterRange) {
    const counter = evaluateStrike(state, defender, attacker, {
      atX: defender.x,
      atY: defender.y,
      defX: atX,
      defY: atY,
      isCounter: true,
    });
    canCounter = true;
    counterReason = 'In range';
    counterDmg = counter.damage;
    counterHit = counter.hit;
    attackerHpAfter = Math.max(0, attacker.hp - counterDmg);
  }

  return {
    attacker,
    defender,
    damage: strike.damage,
    hit: strike.hit,
    critChance: strike.critChance,
    flanking: strike.flanking,
    flankAlly: strike.flankAlly,
    flankAllyId: strike.flankAllyId,
    modifiers: strike.modifiers,
    primaryMissReason: strike.primaryMissReason,
    targetHpAfter,
    canCounter,
    counterReason,
    counterDmg,
    counterHit,
    attackerHpAfter,
  };
}

export function saveMoveSnapshot(state, unit) {
  state.moveSnapshot = {
    unitId: unit.id,
    x: unit.x,
    y: unit.y,
  };
}

export function moveUnitTo(state, unit, destX, destY) {
  if (!state.moveSnapshot && (unit.x !== destX || unit.y !== destY)) {
    saveMoveSnapshot(state, unit);
  }
  unit.x = destX;
  unit.y = destY;
  unit.moved = true;
}

export function undoHeroMove(state) {
  if (!state.moveSnapshot) return false;
  const unit = getUnitById(state, state.moveSnapshot.unitId);
  if (!unit || !unit.alive || unit.acted) return false;
  unit.x = state.moveSnapshot.x;
  unit.y = state.moveSnapshot.y;
  unit.renderX = unit.x;
  unit.renderY = unit.y;
  unit.moved = false;
  state.moveSnapshot = null;
  return true;
}

export function resolveAttack(state, attacker, defender, rng = Math.random) {
  const preview = computeCombatPreview(state, attacker, defender);
  const events = [];

  const roll = rng() * 100;
  const hitLanded = roll < preview.hit;
  if (hitLanded) {
    const isCrit = rng() * 100 < preview.critChance;
    const dealt = isCrit ? Math.round(preview.damage * COMBAT_RULES.critDamageMult) : preview.damage;
    defender.hp = Math.max(0, defender.hp - dealt);
    if (attacker.team === 'hero') {
      state.mapStats.damageDealt += dealt;
      if (preview.flanking) state.mapStats.flanksLanded += 1;
    } else {
      state.mapStats.damageTaken += dealt;
    }

    const tag = isCrit ? `CRIT -${dealt}` : preview.flanking ? `FLANK -${dealt}` : `-${dealt}`;
    events.push({
      type: 'hit',
      attackerId: attacker.id,
      defenderId: defender.id,
      damage: dealt,
      isCrit,
      flanking: preview.flanking,
      label: tag,
    });
    pushCombatLog(
      state,
      `${attacker.name} hit ${defender.name} for ${dealt} DMG${isCrit ? ' (CRIT!)' : preview.flanking ? ' (Flank!)' : ''}.`
    );

    if (defender.hp <= 0) {
      defender.alive = false;
      if (defender.team === 'enemy') state.mapStats.enemiesDefeated += 1;
      events.push({ type: 'defeat', unitId: defender.id, name: defender.name });
      pushCombatLog(state, `${defender.name} was defeated!`);
    }
  } else {
    const missText = `MISS — ${preview.primaryMissReason}`;
    events.push({
      type: 'miss',
      attackerId: attacker.id,
      defenderId: defender.id,
      reason: preview.primaryMissReason,
      label: missText,
    });
    pushCombatLog(state, `${attacker.name} missed ${defender.name} (${preview.primaryMissReason}).`);
  }

  // Counterattack if defender survived and is in range
  if (defender.alive && preview.canCounter) {
    const counterStrike = evaluateStrike(state, defender, attacker, { isCounter: true });
    const cRoll = rng() * 100;
    if (cRoll < counterStrike.hit) {
      const cDealt = counterStrike.damage;
      attacker.hp = Math.max(0, attacker.hp - cDealt);
      if (defender.team === 'hero') state.mapStats.damageDealt += cDealt;
      else state.mapStats.damageTaken += cDealt;
      events.push({
        type: 'counter_hit',
        attackerId: defender.id,
        defenderId: attacker.id,
        damage: cDealt,
        label: `COUNTER -${cDealt}`,
      });
      pushCombatLog(state, `${defender.name} countered ${attacker.name} for ${cDealt} DMG.`);
      if (attacker.hp <= 0) {
        attacker.alive = false;
        if (attacker.team === 'enemy') state.mapStats.enemiesDefeated += 1;
        events.push({ type: 'defeat', unitId: attacker.id, name: attacker.name });
        pushCombatLog(state, `${attacker.name} fell in combat!`);
      }
    } else {
      const cMiss = `MISS — ${counterStrike.primaryMissReason}`;
      events.push({
        type: 'counter_miss',
        attackerId: defender.id,
        defenderId: attacker.id,
        reason: counterStrike.primaryMissReason,
        label: cMiss,
      });
      pushCombatLog(state, `${defender.name}'s counter missed (${counterStrike.primaryMissReason}).`);
    }
  }

  return events;
}

export function resolveAbility(state, caster, targetX, targetY, rng = Math.random) {
  const ab = caster.ability;
  if (!ab || caster.abilityCd > 0) return [];
  const events = [];
  caster.abilityCd = ab.cooldown;
  if (caster.team === 'hero') state.mapStats.abilitiesUsed += 1;

  if (ab.kind === 'self_buff') {
    caster.shieldTurns = 2;
    const heal = Math.min(6, caster.maxHp - caster.hp);
    caster.hp += heal;
    events.push({
      type: 'buff',
      unitId: caster.id,
      label: heal > 0 ? `SHIELD WALL (+${heal} HP)` : 'SHIELD WALL',
    });
    const shieldReductionPct = Math.round((1 - COMBAT_RULES.shieldWallDamageMult) * 100);
    pushCombatLog(
      state,
      `${caster.name} raised Shield Wall (-${shieldReductionPct}% DMG, +${COMBAT_RULES.shieldWallEvadeBonus}% evade).`
    );
    return events;
  }

  if (ab.kind === 'ally_heal') {
    const ally = getUnitAt(state, targetX, targetY);
    if (ally && ally.team === caster.team) {
      const restored = Math.min(ab.healAmount, ally.maxHp - ally.hp);
      ally.hp += restored;
      const cleansed = ally.burnTurns > 0;
      ally.burnTurns = 0;
      events.push({
        type: 'heal',
        casterId: caster.id,
        targetId: ally.id,
        amount: restored,
        label: cleansed ? `+${restored} HP & CLEANSE` : `+${restored} HP`,
      });
      pushCombatLog(state, `${caster.name} cast Ember Mend on ${ally.name} (+${restored} HP${cleansed ? ', Burn cleansed' : ''}).`);
    }
    return events;
  }

  if (ab.kind === 'aoe_attack') {
    const tiles = computeCrossTiles(targetX, targetY, ab.radius || 1);
    events.push({ type: 'aoe_fx', abilityId: ab.id, tiles, centerX: targetX, centerY: targetY });
    for (const tile of tiles) {
      const target = getUnitAt(state, tile.x, tile.y);
      if (!target || target.team === caster.team) continue;
      const strike = evaluateStrike(state, caster, target, {
        powerMult: ab.powerMult ?? 1,
        hitBonus: ab.hitBonus ?? 0,
      });
      if (rng() * 100 < strike.hit) {
        const dealt = strike.damage;
        target.hp = Math.max(0, target.hp - dealt);
        if (caster.team === 'hero') state.mapStats.damageDealt += dealt;
        else state.mapStats.damageTaken += dealt;
        if (ab.appliesBurn) target.burnTurns = 2;
        events.push({
          type: 'hit',
          attackerId: caster.id,
          defenderId: target.id,
          damage: dealt,
          label: ab.appliesBurn ? `-${dealt} BURN` : `-${dealt}`,
        });
        pushCombatLog(state, `${caster.name}'s ${ab.name} scorched ${target.name} for ${dealt} DMG.`);
        if (target.hp <= 0) {
          target.alive = false;
          if (target.team === 'enemy') state.mapStats.enemiesDefeated += 1;
          events.push({ type: 'defeat', unitId: target.id, name: target.name });
          pushCombatLog(state, `${target.name} was defeated!`);
        }
      } else {
        events.push({
          type: 'miss',
          attackerId: caster.id,
          defenderId: target.id,
          reason: strike.primaryMissReason,
          label: `MISS — ${strike.primaryMissReason}`,
        });
        pushCombatLog(state, `${caster.name}'s ${ab.name} missed ${target.name} (${strike.primaryMissReason}).`);
      }
    }
    return events;
  }

  if (ab.kind === 'telegraph_aoe') {
    const tiles = computeCrossTiles(targetX, targetY, ab.radius || 1);
    state.telegraphedZones.push({
      ownerId: caster.id,
      name: ab.name,
      tiles,
      damage: COMBAT_RULES.emberRainDamage,
    });
    events.push({
      type: 'telegraph',
      casterId: caster.id,
      tiles,
      label: 'EMBER RAIN MARKED!',
    });
    pushCombatLog(state, `${caster.name} telegraphed Ember Rain! Move off the red zones.`);
    return events;
  }

  return events;
}

export function triggerTelegraphedZonesForUnit(state, unit) {
  const triggered = [];
  const remaining = [];
  for (const zone of state.telegraphedZones) {
    if (zone.ownerId === unit.id) {
      triggered.push(zone);
    } else {
      remaining.push(zone);
    }
  }
  state.telegraphedZones = remaining;

  const events = [];
  for (const zone of triggered) {
    events.push({ type: 'aoe_fx', abilityId: 'ember_rain', tiles: zone.tiles });
    for (const tile of zone.tiles) {
      const victim = getUnitAt(state, tile.x, tile.y);
      if (!victim || !victim.alive) continue;
      const dmg = victim.shieldTurns > 0 ? Math.round(zone.damage * COMBAT_RULES.shieldWallDamageMult) : zone.damage;
      victim.hp = Math.max(0, victim.hp - dmg);
      if (victim.team === 'hero') state.mapStats.damageTaken += dmg;
      events.push({ type: 'hazard', unitId: victim.id, damage: dmg, label: `EMBER RAIN -${dmg}` });
      pushCombatLog(state, `Ember Rain erupted on ${victim.name} for ${dmg} fire DMG!`);
      if (victim.hp <= 0) {
        victim.alive = false;
        if (victim.team === 'enemy') state.mapStats.enemiesDefeated += 1;
        events.push({ type: 'defeat', unitId: victim.id, name: victim.name });
        pushCombatLog(state, `${victim.name} was consumed by Ember Rain!`);
      }
    }
  }
  return events;
}

export function applyEndOfTurnHazards(state, unit) {
  const events = [];
  if (!unit.alive) return events;

  const terrain = getTerrainAt(state.map, unit.x, unit.y);
  if (terrain && terrain.endTurnDamage > 0) {
    const dmg = terrain.endTurnDamage;
    unit.hp = Math.max(0, unit.hp - dmg);
    if (unit.team === 'hero') state.mapStats.damageTaken += dmg;
    events.push({ type: 'hazard', unitId: unit.id, damage: dmg, label: `VENT -${dmg}` });
    pushCombatLog(state, `${unit.name} took ${dmg} fire DMG from the Ember Vent!`);
  }

  if (unit.alive && unit.hp > 0 && unit.burnTurns > 0) {
    const burnDmg = COMBAT_RULES.burnTickDamage || 4;
    unit.burnTurns -= 1;
    unit.hp = Math.max(0, unit.hp - burnDmg);
    if (unit.team === 'hero') state.mapStats.damageTaken += burnDmg;
    events.push({ type: 'hazard', unitId: unit.id, damage: burnDmg, label: `BURN -${burnDmg}` });
    pushCombatLog(state, `${unit.name} suffered ${burnDmg} Burn DMG.`);
  }

  if (unit.hp <= 0 && unit.alive) {
    unit.alive = false;
    if (unit.team === 'enemy') state.mapStats.enemiesDefeated += 1;
    events.push({ type: 'defeat', unitId: unit.id, name: unit.name });
    pushCombatLog(state, `${unit.name} succumbed to flames!`);
  }

  return events;
}

export function finishUnitTurn(state, unit) {
  const hazardEvents = applyEndOfTurnHazards(state, unit);
  unit.acted = true;
  state.moveSnapshot = null;

  // Clear telegraphed zones belonging to defeated bosses
  state.telegraphedZones = state.telegraphedZones.filter((z) => {
    const owner = getUnitById(state, z.ownerId);
    return owner && owner.alive;
  });

  const outcome = checkBattleOutcome(state);
  if (!outcome) {
    selectNextReadyInQueue(state);
  } else {
    state.activeUnitId = null;
  }
  return { hazardEvents, outcome };
}

export function waitAllActiveCluster(state) {
  const cluster = getActiveHeroCluster(state);
  const allHazards = [];
  for (const hero of cluster) {
    if (!hero.alive || hero.acted) continue;
    const { hazardEvents, outcome } = finishUnitTurn(state, hero);
    allHazards.push(...hazardEvents);
    if (outcome) return { hazardEvents: allHazards, outcome };
  }
  return { hazardEvents: allHazards, outcome: state.outcome };
}

export function checkBattleOutcome(state) {
  const heroesAlive = getAliveUnits(state, 'hero').length;
  const enemiesAlive = getAliveUnits(state, 'enemy').length;
  if (enemiesAlive === 0) {
    state.outcome = 'victory';
    return 'victory';
  }
  if (heroesAlive === 0) {
    state.outcome = 'defeat';
    return 'defeat';
  }
  return null;
}

export function computeMapRating(state) {
  const heroesStanding = getAliveUnits(state, 'hero').length;
  const par = state.map.parTurns;
  let score = 0;
  if (heroesStanding === 4) score += 2;
  else if (heroesStanding >= 3) score += 1;
  if (state.round <= par) score += 2;
  else if (state.round <= par + 2) score += 1;

  if (score >= 4) return { grade: 'S', stars: 3, label: 'Master Tactician' };
  if (score >= 2) return { grade: 'A', stars: 2, label: 'Seasoned Commander' };
  return { grade: 'B', stars: 1, label: 'Hard-Won Victory' };
}
