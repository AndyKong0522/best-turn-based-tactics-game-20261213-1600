// Emberfall Tactics — Tactical Enemy AI (pathfinding, cover/hill preference, focus-fire, boss telegraph).

import {
  computeAttackableTargets,
  computeCombatPreview,
  computeCrossTiles,
  computeReachableTiles,
  getAliveUnits,
  reconstructPath,
} from './battle.js';
import { getTerrainAt, isInsideBoard, manhattanDist } from './maps.js';
import { getEffectiveAbilityRange } from './units.js';

// Breadth-first distance field from all living heroes across passable tiles so AI routes cleanly around rivers & crags.
function computeHeroDistanceField(state, heroes) {
  const field = new Map();
  const queue = [];
  for (const h of heroes) {
    const k = `${h.x},${h.y}`;
    field.set(k, 0);
    queue.push({ x: h.x, y: h.y, d: 0 });
  }
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head++];
    for (const [dx, dy] of dirs) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (!isInsideBoard(nx, ny)) continue;
      const terrain = getTerrainAt(state.map, nx, ny);
      if (!terrain || !terrain.passable) continue;
      const nk = `${nx},${ny}`;
      const stepCost = terrain.endTurnDamage > 0 ? 1.4 : 1;
      const nd = cur.d + stepCost;
      if (nd < (field.get(nk) ?? Infinity)) {
        field.set(nk, nd);
        queue.push({ x: nx, y: ny, d: nd });
      }
    }
  }
  return field;
}

function scoreTilePosition(state, unit, x, y, heroes, distField) {
  const terrain = getTerrainAt(state.map, x, y);
  let score = 0;

  if (terrain.endTurnDamage > 0) {
    score -= 26;
  }

  // Prefer hills for ranged units, cover (ruins/forest) for everyone
  if (unit.isRanged && terrain.rangeBonus > 0) {
    score += 18;
  }
  if (terrain.defBonus > 0) {
    score += terrain.defBonus * 4.2 + terrain.evadeBonus * 0.22;
  }

  // Avoid standing inside telegraphed Ember Rain
  for (const zone of state.telegraphedZones) {
    if (zone.tiles.some((t) => t.x === x && t.y === y)) {
      score -= 38;
    }
  }

  let nearestAirDist = Infinity;
  for (const hero of heroes) {
    const d = manhattanDist(x, y, hero.x, hero.y);
    if (d < nearestAirDist) nearestAirDist = d;
  }
  const pathDist = distField.get(`${x},${y}`) ?? nearestAirDist + 4;

  if (unit.isRanged) {
    if (nearestAirDist === 1) score -= 22;
    else if (nearestAirDist === 2 || nearestAirDist === 3) score += 10;
    else score -= pathDist * 2.4;
  } else {
    score -= pathDist * 4.4;
  }

  return score;
}

function planBossEmberRain(state, boss, reachable, prev, heroes, distField) {
  if (!boss.isBoss || !boss.ability || boss.abilityCd > 0) return null;

  let best = null;
  for (const tile of reachable.values()) {
    const abRange = getEffectiveAbilityRange(boss, state.map, tile.x, tile.y);
    for (const hero of heroes) {
      const dist = manhattanDist(tile.x, tile.y, hero.x, hero.y);
      if (dist > abRange.maxRange) continue;
      const cross = computeCrossTiles(hero.x, hero.y, boss.ability.radius || 1);
      const heroesHit = heroes.filter((h) => cross.some((t) => t.x === h.x && t.y === h.y));
      const posScore = scoreTilePosition(state, boss, tile.x, tile.y, heroes, distField);
      const total = posScore + heroesHit.length * 26 + (hero.maxHp - hero.hp) * 0.6;
      if (heroesHit.length >= 2 || (heroesHit.length === 1 && dist >= 2)) {
        if (!best || total > best.score) {
          best = {
            score: total,
            destX: tile.x,
            destY: tile.y,
            movePath: reconstructPath(prev, boss.x, boss.y, tile.x, tile.y),
            actionType: 'ability',
            targetX: hero.x,
            targetY: hero.y,
            targetId: null,
          };
        }
      }
    }
  }
  return best;
}

export function planEnemyTurn(state, enemy) {
  const heroes = getAliveUnits(state, 'hero');
  if (heroes.length === 0) {
    return {
      destX: enemy.x,
      destY: enemy.y,
      movePath: [{ x: enemy.x, y: enemy.y }],
      actionType: 'wait',
      targetId: null,
    };
  }

  const distField = computeHeroDistanceField(state, heroes);
  const { reachable, prev } = computeReachableTiles(state, enemy);

  // Boss checks Ember Rain telegraph opportunity first
  const bossRain = planBossEmberRain(state, enemy, reachable, prev, heroes, distField);
  if (bossRain && bossRain.score > 42) {
    return bossRain;
  }

  let bestPlan = null;

  for (const tile of reachable.values()) {
    const posScore = scoreTilePosition(state, enemy, tile.x, tile.y, heroes, distField);
    const targets = computeAttackableTargets(state, enemy, tile.x, tile.y);

    if (targets.length === 0) {
      const waitScore = posScore - 15;
      if (!bestPlan || waitScore > bestPlan.score) {
        bestPlan = {
          score: waitScore,
          destX: tile.x,
          destY: tile.y,
          movePath: reconstructPath(prev, enemy.x, enemy.y, tile.x, tile.y),
          actionType: 'wait',
          targetId: null,
        };
      }
      continue;
    }

    for (const hero of targets) {
      const preview = computeCombatPreview(state, enemy, hero, tile.x, tile.y);
      const expectedDmg = (preview.damage * preview.hit) / 100;
      const woundedBonus = (1 - hero.hp / hero.maxHp) * 24;
      const lethalBonus = preview.targetHpAfter <= 0 ? 45 : 0;
      const flankBonus = preview.flanking ? 14 : 0;
      const menderPriority = hero.classId === 'mender' ? 8 : 0;
      const counterPenalty = preview.canCounter ? (preview.counterDmg * preview.counterHit) / 100 * 0.75 : 0;

      const totalScore =
        posScore + expectedDmg * 2.6 + woundedBonus + lethalBonus + flankBonus + menderPriority - counterPenalty;

      if (!bestPlan || totalScore > bestPlan.score) {
        bestPlan = {
          score: totalScore,
          destX: tile.x,
          destY: tile.y,
          movePath: reconstructPath(prev, enemy.x, enemy.y, tile.x, tile.y),
          actionType: 'attack',
          targetId: hero.id,
        };
      }
    }
  }

  if (bossRain && (!bestPlan || bossRain.score > bestPlan.score)) {
    return bossRain;
  }

  return (
    bestPlan || {
      destX: enemy.x,
      destY: enemy.y,
      movePath: [{ x: enemy.x, y: enemy.y }],
      actionType: 'wait',
      targetId: null,
    }
  );
}
