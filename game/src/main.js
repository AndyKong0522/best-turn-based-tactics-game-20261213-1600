// Emberfall Tactics — Main controller, animation choreography, AI turn runner, and game loop.

import { planEnemyTurn } from './ai.js';
import { SoundEngine } from './audio.js';
import {
  computeAbilityTargetTiles,
  computeAttackTiles,
  computeAttackableTargets,
  computeCombatPreview,
  computeCrossTiles,
  computeReachableTiles,
  createBattleState,
  cycleReadyHero,
  finishUnitTurn,
  getAliveUnits,
  getUnitAt,
  getUnitById,
  moveUnitTo,
  reconstructPath,
  resolveAbility,
  resolveAttack,
  switchActiveHeroInCluster,
  triggerTelegraphedZonesForUnit,
  undoHeroMove,
  waitAllActiveCluster,
} from './battle.js';
import { LAYOUT } from './config.js';
import { attachInputHandlers } from './input.js';
import { CAMPAIGN_MAPS } from './maps.js';
import { renderGame, tileToScreen } from './render.js';
import { restoreSquadBetweenMaps } from './units.js';

const canvas = document.getElementById('gameCanvas');
const ctx = canvas.getContext('2d');

const app = {
  screen: 'start', // start | intro | battle | help | pause | victory | campaign_victory | defeat
  prevScreen: 'battle',
  state: createBattleState(0),
  carryHpMap: null,
  audio: new SoundEngine(),
  time: 0,
  ui: {
    mode: 'move', // move | action | attack | ability
    reachable: null,
    prevMap: null,
    attackTiles: [],
    abilityTiles: [],
    aoePreviewTiles: [],
    hoverTile: null,
    hoverPath: null,
    preview: null,
    lockedPreview: false,
    hoverButtonId: null,
    buttons: [],
    initiativeHitboxes: [],
    animating: false,
  },
  fx: {
    popups: [],
    particles: [],
    aoeBursts: [],
    shake: 0,
    moveAnim: null,
    aiTimer: 0,
  },
};

function spawnPopup(x, y, text, color = '#fef08a', delay = 0) {
  const { sx, sy } = tileToScreen(x, y);
  const px = sx + LAYOUT.tileW / 2;
  let py = sy + 14;
  for (const existing of app.fx.popups) {
    if (Math.abs(existing.x - px) < 96 && Math.abs((existing.delay || 0) - delay) < 0.25 && Math.abs(existing.y - py) < 24) {
      py -= 24;
    }
  }
  py = Math.max(LAYOUT.boardY + 18, py);
  app.fx.popups.push({
    x: px,
    y: py,
    text,
    color,
    life: 1.35,
    delay,
  });
}

function spawnParticles(x, y, color, count = 12) {
  const { sx, sy } = tileToScreen(x, y);
  const cx = sx + LAYOUT.tileW / 2;
  const cy = sy + LAYOUT.tileH / 2;
  for (let i = 0; i < count; i++) {
    const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
    const speed = 35 + Math.random() * 75;
    app.fx.particles.push({
      x: cx,
      y: cy,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 18,
      size: 2.2 + Math.random() * 2.5,
      color,
      life: 0.45 + Math.random() * 0.25,
      maxLife: 0.7,
    });
  }
}

function playEventEffects(events) {
  let popupIndex = 0;
  for (const ev of events) {
    if (ev.type === 'hit' || ev.type === 'counter_hit') {
      const atk = getUnitById(app.state, ev.attackerId);
      const def = getUnitById(app.state, ev.defenderId);
      if (atk && def) {
        const dx = def.x - atk.x;
        const dy = def.y - atk.y;
        const mag = Math.hypot(dx, dy) || 1;
        atk.lungeX = (dx / mag) * 14;
        atk.lungeY = (dy / mag) * 14;
        if (atk.classId === 'longbow' || atk.classId === 'archer') app.audio.bow();
        else if (atk.classId === 'pyremancer' || atk.classId === 'herald') app.audio.fire();
        else app.audio.sword();
        if (ev.flanking || ev.isCrit) app.audio.flank();
      }
      if (def) {
        def.hitFlash = 1;
        spawnParticles(def.x, def.y, ev.isCrit ? '#fde047' : '#fb7185', ev.isCrit ? 18 : 11);
        spawnPopup(def.x, def.y, ev.label, ev.isCrit ? '#fde047' : '#fda4af', popupIndex * 0.18);
        popupIndex += 1;
      }
      app.fx.shake = Math.max(app.fx.shake, ev.isCrit ? 7 : 4);
    } else if (ev.type === 'defeat') {
      app.audio.defeatUnit();
    } else if (ev.type === 'miss' || ev.type === 'counter_miss') {
      const def = getUnitById(app.state, ev.defenderId);
      app.audio.miss();
      if (def) {
        spawnPopup(def.x, def.y, ev.label, '#cbd5e1', popupIndex * 0.18);
        popupIndex += 1;
      }
    } else if (ev.type === 'heal') {
      const target = getUnitById(app.state, ev.targetId);
      app.audio.heal();
      if (target) {
        spawnParticles(target.x, target.y, '#34d399', 14);
        spawnPopup(target.x, target.y, ev.label, '#6ee7b7', popupIndex * 0.18);
        popupIndex += 1;
      }
    } else if (ev.type === 'buff') {
      const unit = getUnitById(app.state, ev.unitId);
      app.audio.shield();
      if (unit) {
        spawnParticles(unit.x, unit.y, '#60a5fa', 14);
        spawnPopup(unit.x, unit.y, ev.label, '#93c5fd', popupIndex * 0.18);
        popupIndex += 1;
      }
    } else if (ev.type === 'aoe_fx') {
      app.audio.fire();
      app.fx.aoeBursts.push({
        tiles: ev.tiles,
        color: ev.abilityId === 'volley' ? 'rgba(253, 224, 71, 0.55)' : 'rgba(249, 115, 22, 0.65)',
        life: 0.42,
        maxLife: 0.42,
      });
      app.fx.shake = Math.max(app.fx.shake, 5.5);
    } else if (ev.type === 'telegraph') {
      app.audio.telegraph();
      const caster = getUnitById(app.state, ev.casterId);
      if (caster) {
        spawnPopup(caster.x, caster.y, ev.label, '#fb923c', popupIndex * 0.18);
        popupIndex += 1;
      }
    } else if (ev.type === 'hazard') {
      const u = getUnitById(app.state, ev.unitId);
      app.audio.fire();
      if (u) {
        u.hitFlash = 0.85;
        spawnParticles(u.x, u.y, '#f97316', 12);
        spawnPopup(u.x, u.y, ev.label, '#fdba74', popupIndex * 0.18);
        popupIndex += 1;
      }
      app.fx.shake = Math.max(app.fx.shake, 4);
    }
  }
}

function refreshHeroOverlays(preserveMode = false) {
  const ui = app.ui;
  const active = getUnitById(app.state, app.state.activeUnitId);
  ui.preview = null;
  ui.lockedPreview = false;
  ui.hoverPath = null;
  ui.aoePreviewTiles = [];

  if (!active || !active.alive || active.team !== 'hero') {
    ui.reachable = null;
    ui.prevMap = null;
    ui.attackTiles = [];
    ui.abilityTiles = [];
    return;
  }

  if (!preserveMode) {
    ui.mode = active.moved ? 'action' : 'move';
  }

  if (!active.moved) {
    const { reachable, prev } = computeReachableTiles(app.state, active);
    ui.reachable = reachable;
    ui.prevMap = prev;
  } else {
    ui.reachable = null;
    ui.prevMap = null;
  }
  ui.attackTiles = computeAttackTiles(app.state, active);
  ui.abilityTiles = computeAbilityTargetTiles(app.state, active);
}

function startMoveAnimation(unit, path, onDone) {
  if (!path || path.length <= 1) {
    unit.renderX = unit.x;
    unit.renderY = unit.y;
    onDone();
    return;
  }
  app.ui.animating = true;
  app.fx.moveAnim = {
    unit,
    path,
    segment: 0,
    progress: 0,
    onDone,
  };
}

function handleOutcome(outcome) {
  if (!outcome) return false;
  if (outcome === 'victory') {
    app.audio.victory();
    if (app.state.mapIndex >= CAMPAIGN_MAPS.length - 1) {
      app.screen = 'campaign_victory';
    } else {
      app.screen = 'victory';
    }
  } else if (outcome === 'defeat') {
    app.audio.defeat();
    app.screen = 'defeat';
  }
  return true;
}

function completeActiveTurn(unit) {
  const { hazardEvents, outcome } = finishUnitTurn(app.state, unit);
  playEventEffects(hazardEvents);
  if (handleOutcome(outcome)) return;
  refreshHeroOverlays(false);
  scheduleAiIfNeeded();
}

function scheduleAiIfNeeded() {
  if (app.screen !== 'battle') return;
  const active = getUnitById(app.state, app.state.activeUnitId);
  if (active && active.alive && active.team === 'enemy') {
    app.fx.aiTimer = 0.36;
  }
}

function executeAiTurn() {
  const enemy = getUnitById(app.state, app.state.activeUnitId);
  if (!enemy || !enemy.alive || enemy.team !== 'enemy') return;

  // Trigger any telegraphed Ember Rain belonging to this boss first
  const telegraphEvents = triggerTelegraphedZonesForUnit(app.state, enemy);
  if (telegraphEvents.length > 0) {
    playEventEffects(telegraphEvents);
    const earlyOutcome = getAliveUnits(app.state, 'hero').length === 0 ? 'defeat' : null;
    if (handleOutcome(earlyOutcome)) return;
  }

  const plan = planEnemyTurn(app.state, enemy);
  moveUnitTo(app.state, enemy, plan.destX, plan.destY);

  startMoveAnimation(enemy, plan.movePath, () => {
    app.ui.animating = false;
    if (plan.actionType === 'attack' && plan.targetId) {
      const target = getUnitById(app.state, plan.targetId);
      if (target && target.alive) {
        const events = resolveAttack(app.state, enemy, target);
        playEventEffects(events);
      }
    } else if (plan.actionType === 'ability') {
      const events = resolveAbility(app.state, enemy, plan.targetX, plan.targetY);
      playEventEffects(events);
    }
    completeActiveTurn(enemy);
  });
}

function loadMap(mapIndex, carryHpMap = null, campaignStats = null) {
  app.carryHpMap = carryHpMap;
  app.state = createBattleState(mapIndex, carryHpMap, campaignStats);
  app.fx.popups = [];
  app.fx.particles = [];
  app.fx.aoeBursts = [];
  app.fx.moveAnim = null;
  app.fx.aiTimer = 0;
  app.ui.animating = false;
  app.ui.hoverTile = null;
  app.screen = 'intro';
  refreshHeroOverlays(false);
}

function beginBattleFromIntro() {
  app.screen = 'battle';
  app.audio.startAmbientWind();
  refreshHeroOverlays(false);
  scheduleAiIfNeeded();
}

function onTileHover(tile) {
  app.ui.hoverTile = tile;
  if (app.screen !== 'battle' || app.ui.animating) return;

  const active = getUnitById(app.state, app.state.activeUnitId);
  if (!active || active.team !== 'hero') return;

  if (!tile) {
    app.ui.hoverPath = null;
    app.ui.aoePreviewTiles = [];
    if (!app.ui.lockedPreview) app.ui.preview = null;
    return;
  }

  if (app.ui.mode === 'move' && app.ui.reachable) {
    const key = `${tile.x},${tile.y}`;
    if (app.ui.reachable.has(key)) {
      app.ui.hoverPath = reconstructPath(app.ui.prevMap, active.x, active.y, tile.x, tile.y);
      if (!app.ui.lockedPreview) app.ui.preview = null;
      return;
    }
    app.ui.hoverPath = null;
    // Allow hovering directly over an in-range enemy to inspect combat preview!
    const target = getUnitAt(app.state, tile.x, tile.y);
    const inRange = app.ui.attackTiles.some((t) => t.x === tile.x && t.y === tile.y);
    if (target && target.team === 'enemy' && inRange) {
      if (!app.ui.lockedPreview) {
        app.ui.preview = computeCombatPreview(app.state, active, target);
      }
      return;
    }
    if (!app.ui.lockedPreview) app.ui.preview = null;
  } else if (app.ui.mode === 'attack' || app.ui.mode === 'action') {
    const target = getUnitAt(app.state, tile.x, tile.y);
    const inRange = app.ui.attackTiles.some((t) => t.x === tile.x && t.y === tile.y);
    if (!app.ui.lockedPreview) {
      app.ui.preview = target && target.team === 'enemy' && inRange ? computeCombatPreview(app.state, active, target) : null;
    }
  } else if (app.ui.mode === 'ability') {
    const valid = app.ui.abilityTiles.some((t) => t.x === tile.x && t.y === tile.y);
    if (valid && active.ability?.kind === 'aoe_attack') {
      app.ui.aoePreviewTiles = computeCrossTiles(tile.x, tile.y, active.ability.radius || 1);
    } else {
      app.ui.aoePreviewTiles = [];
    }
  }
}

function onTileClick(tx, ty) {
  if (app.screen !== 'battle' || app.ui.animating) return;
  const active = getUnitById(app.state, app.state.activeUnitId);
  if (!active || active.team !== 'hero') return;

  const clickedUnit = getUnitAt(app.state, tx, ty);

  // Clicking another hero in the active ready cluster before moving switches cleanly
  if (
    clickedUnit &&
    clickedUnit.team === 'hero' &&
    clickedUnit.id !== active.id &&
    app.ui.mode === 'move' &&
    !app.state.moveSnapshot
  ) {
    if (switchActiveHeroInCluster(app.state, clickedUnit.id)) {
      app.audio.select();
      refreshHeroOverlays(false);
      return;
    }
  }

  // Ability targeting
  if (app.ui.mode === 'ability') {
    const valid = app.ui.abilityTiles.some((t) => t.x === tx && t.y === ty);
    if (!valid) {
      app.audio.cancel();
      return;
    }
    if (active.ability.kind === 'ally_heal') {
      if (!clickedUnit || clickedUnit.team !== 'hero') {
        app.audio.cancel();
        return;
      }
    }
    const events = resolveAbility(app.state, active, tx, ty);
    playEventEffects(events);
    completeActiveTurn(active);
    return;
  }

  // Attacking an enemy directly (opens locked preview on first click, confirms on second click)
  const inAttackRange = app.ui.attackTiles.some((t) => t.x === tx && t.y === ty);
  if (clickedUnit && clickedUnit.team === 'enemy' && inAttackRange) {
    if (app.ui.lockedPreview && app.ui.preview && app.ui.preview.defender.id === clickedUnit.id) {
      confirmPreviewStrike();
      return;
    }
    app.ui.mode = 'attack';
    app.ui.preview = computeCombatPreview(app.state, active, clickedUnit);
    app.ui.lockedPreview = true;
    app.audio.select();
    return;
  }

  // Moving to a reachable blue tile
  if (app.ui.mode === 'move' && app.ui.reachable) {
    const key = `${tx},${ty}`;
    if (app.ui.reachable.has(key)) {
      if (tx === active.x && ty === active.y) {
        active.moved = true;
        app.ui.mode = 'action';
        app.audio.select();
        refreshHeroOverlays(true);
        return;
      }
      const path = reconstructPath(app.ui.prevMap, active.x, active.y, tx, ty);
      moveUnitTo(app.state, active, tx, ty);
      app.audio.select();
      startMoveAnimation(active, path, () => {
        app.ui.animating = false;
        const targets = computeAttackableTargets(app.state, active);
        app.ui.mode = targets.length > 0 ? 'attack' : 'action';
        refreshHeroOverlays(true);
      });
      return;
    }
  }

  // Clicking empty tile clears locked preview
  if (app.ui.lockedPreview) {
    app.ui.lockedPreview = false;
    app.ui.preview = null;
    app.audio.cancel();
  }
}

function confirmPreviewStrike() {
  if (!app.ui.preview) return;
  const { attacker, defender } = app.ui.preview;
  app.ui.preview = null;
  app.ui.lockedPreview = false;
  const events = resolveAttack(app.state, attacker, defender);
  playEventEffects(events);
  completeActiveTurn(attacker);
}

function handleButtonClick(id) {
  app.audio.select();
  if (id === 'start_campaign') {
    loadMap(0, null, null);
    return;
  }
  if (id === 'begin_battle') {
    beginBattleFromIntro();
    return;
  }
  if (id === 'help') {
    if (app.screen === 'help') app.screen = app.prevScreen;
    else {
      app.prevScreen = app.screen;
      app.screen = 'help';
    }
    return;
  }
  if (id === 'mute') {
    app.audio.toggleMute();
    return;
  }
  if (id === 'pause') {
    if (app.screen === 'pause') app.screen = 'battle';
    else if (app.screen === 'battle') app.screen = 'pause';
    return;
  }
  if (id === 'close_modal') {
    app.screen = app.screen === 'help' ? app.prevScreen : 'battle';
    return;
  }
  if (id === 'restart_map') {
    loadMap(app.state.mapIndex, app.carryHpMap, app.state.campaignStats);
    beginBattleFromIntro();
    return;
  }
  if (id === 'to_title') {
    app.screen = 'start';
    return;
  }
  if (id === 'next_map') {
    const prevHeroes = app.state.units.filter((u) => u.team === 'hero');
    const carry = restoreSquadBetweenMaps(prevHeroes);
    const nextStats = {
      totalTurns: app.state.campaignStats.totalTurns + app.state.round,
      totalDamage: app.state.campaignStats.totalDamage + app.state.mapStats.damageDealt,
      totalEnemies: app.state.campaignStats.totalEnemies + app.state.mapStats.enemiesDefeated,
      mapsCleared: app.state.campaignStats.mapsCleared + 1,
    };
    loadMap(app.state.mapIndex + 1, carry, nextStats);
    return;
  }
  if (id === 'play_again') {
    loadMap(0, null, null);
    return;
  }

  // Battle actions
  if (app.screen !== 'battle' || app.ui.animating) return;
  const active = getUnitById(app.state, app.state.activeUnitId);
  if (!active || active.team !== 'hero') return;

  if (id === 'confirm_attack') {
    confirmPreviewStrike();
  } else if (id === 'cancel_action') {
    onCancel();
  } else if (id === 'act_attack') {
    app.ui.mode = 'attack';
    app.ui.lockedPreview = false;
    app.ui.preview = null;
    app.ui.attackTiles = computeAttackTiles(app.state, active);
    const targets = computeAttackableTargets(app.state, active);
    if (targets.length === 1) {
      app.ui.preview = computeCombatPreview(app.state, active, targets[0]);
      app.ui.lockedPreview = true;
    }
  } else if (id === 'act_ability') {
    if (!active.ability || active.abilityCd > 0) return;
    if (active.ability.kind === 'self_buff') {
      const events = resolveAbility(app.state, active, active.x, active.y);
      playEventEffects(events);
      completeActiveTurn(active);
      return;
    }
    app.ui.mode = 'ability';
    app.ui.lockedPreview = false;
    app.ui.preview = null;
    app.ui.abilityTiles = computeAbilityTargetTiles(app.state, active);
  } else if (id === 'act_wait') {
    completeActiveTurn(active);
  } else if (id === 'act_undo') {
    if (undoHeroMove(app.state)) {
      refreshHeroOverlays(false);
    }
  } else if (id === 'act_wait_all') {
    const { hazardEvents, outcome } = waitAllActiveCluster(app.state);
    playEventEffects(hazardEvents);
    if (handleOutcome(outcome)) return;
    refreshHeroOverlays(false);
    scheduleAiIfNeeded();
  }
}

function onCancel() {
  if (app.screen === 'help' || app.screen === 'pause') {
    app.screen = app.screen === 'help' ? app.prevScreen : 'battle';
    app.audio.cancel();
    return;
  }
  if (app.screen !== 'battle' || app.ui.animating) return;
  if (app.ui.lockedPreview || app.ui.preview) {
    app.ui.lockedPreview = false;
    app.ui.preview = null;
    app.audio.cancel();
    return;
  }
  if (app.ui.mode === 'ability' || app.ui.mode === 'attack') {
    const active = getUnitById(app.state, app.state.activeUnitId);
    app.ui.mode = active && active.moved ? 'action' : 'move';
    app.ui.aoePreviewTiles = [];
    app.audio.cancel();
    return;
  }
  if (undoHeroMove(app.state)) {
    app.audio.cancel();
    refreshHeroOverlays(false);
  }
}

function onKey(key) {
  if (key === 'm') {
    app.audio.toggleMute();
    return;
  }
  if (key === 'h') {
    handleButtonClick('help');
    return;
  }
  if (key === 'p' && (app.screen === 'battle' || app.screen === 'pause')) {
    handleButtonClick('pause');
    return;
  }
  if (key === 'r' && (app.screen === 'battle' || app.screen === 'pause' || app.screen === 'defeat')) {
    handleButtonClick('restart_map');
    return;
  }
  if (key === 'Enter') {
    if (app.screen === 'start') handleButtonClick('start_campaign');
    else if (app.screen === 'intro') handleButtonClick('begin_battle');
    else if (app.screen === 'victory') handleButtonClick('next_map');
    else if (app.screen === 'campaign_victory') handleButtonClick('play_again');
    else if (app.screen === 'defeat') handleButtonClick('restart_map');
    else if (app.screen === 'battle' && app.ui.preview) confirmPreviewStrike();
    return;
  }
  if (app.screen !== 'battle' || app.ui.animating) return;

  if (key === 'Tab') {
    const next = cycleReadyHero(app.state);
    if (next) {
      app.audio.select();
      refreshHeroOverlays(false);
    }
  } else if (key === '1') {
    handleButtonClick('act_attack');
  } else if (key === '2') {
    handleButtonClick('act_ability');
  } else if (key === '3') {
    handleButtonClick('act_wait');
  } else if (key === 'u') {
    handleButtonClick('act_undo');
  } else if (key === 'w') {
    handleButtonClick('act_wait_all');
  }
}

function onInitiativeClick(unitId) {
  if (app.screen !== 'battle' || app.ui.animating) return;
  if (switchActiveHeroInCluster(app.state, unitId)) {
    app.audio.select();
    refreshHeroOverlays(false);
  }
}

function onArrowKey(key) {
  if (app.screen !== 'battle' || app.ui.animating) return;
  const active = getUnitById(app.state, app.state.activeUnitId);
  const base = app.ui.hoverTile || (active ? { x: active.x, y: active.y } : { x: 0, y: 0 });
  const delta = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  }[key];
  if (!delta) return;
  const nx = Math.max(0, Math.min(9, base.x + delta[0]));
  const ny = Math.max(0, Math.min(7, base.y + delta[1]));
  onTileHover({ x: nx, y: ny });
}

attachInputHandlers(canvas, {
  getUi: () => app.ui,
  isBattleActive: () => app.screen === 'battle',
  onUserInteract: () => app.audio.unlock(),
  onTileHover,
  onTileClick,
  onButtonClick: handleButtonClick,
  onInitiativeClick,
  onCancel,
  onKey,
  onArrowKey,
});

// Expose read-only inspection helper for verification
window.__EMBERFALL__ = {
  getState: () => ({
    screen: app.screen,
    mapIndex: app.state.mapIndex,
    round: app.state.round,
    activeUnitId: app.state.activeUnitId,
    mode: app.ui.mode,
    hasPreview: Boolean(app.ui.preview),
    preview: app.ui.preview
      ? {
          attacker: app.ui.preview.attacker.name,
          defender: app.ui.preview.defender.name,
          damage: app.ui.preview.damage,
          hit: app.ui.preview.hit,
          flanking: app.ui.preview.flanking,
          canCounter: app.ui.preview.canCounter,
        }
      : null,
    canUndo: Boolean(app.state.moveSnapshot),
    heroesAlive: getAliveUnits(app.state, 'hero').length,
    enemiesAlive: getAliveUnits(app.state, 'enemy').length,
    units: app.state.units.map((u) => ({
      id: u.id,
      name: u.name,
      team: u.team,
      classId: u.classId,
      x: u.x,
      y: u.y,
      hp: u.hp,
      maxHp: u.maxHp,
      alive: u.alive,
      acted: u.acted,
      moved: u.moved,
    })),
    buttons: app.ui.buttons.map((b) => ({ id: b.id, x: b.x, y: b.y, w: b.w, h: b.h })),
    combatLog: app.state.combatLog.slice(-5),
  }),
};

let lastTs = performance.now();

function update(dt) {
  app.time += dt;

  // Smooth unit visual interpolation
  for (const u of app.state.units) {
    u.displayHp += (u.hp - u.displayHp) * Math.min(1, dt * 10);
    u.hitFlash = Math.max(0, u.hitFlash - dt * 3.5);
    u.lungeX *= Math.pow(0.001, dt);
    u.lungeY *= Math.pow(0.001, dt);
    if (!u.alive && u.deathAlpha > 0) {
      u.deathAlpha = Math.max(0, u.deathAlpha - dt * 1.9);
    }
  }

  // Movement animation along tile path
  if (app.fx.moveAnim) {
    const anim = app.fx.moveAnim;
    const speed = 7.5;
    anim.progress += dt * speed;
    if (anim.progress >= 1) {
      anim.progress = 0;
      anim.segment += 1;
      app.audio.step();
      if (anim.segment >= anim.path.length - 1) {
        const dest = anim.path[anim.path.length - 1];
        anim.unit.renderX = dest.x;
        anim.unit.renderY = dest.y;
        const done = anim.onDone;
        app.fx.moveAnim = null;
        done();
      }
    }
    if (app.fx.moveAnim) {
      const a = anim.path[anim.segment];
      const b = anim.path[anim.segment + 1];
      anim.unit.renderX = a.x + (b.x - a.x) * anim.progress;
      anim.unit.renderY = a.y + (b.y - a.y) * anim.progress;
    }
  }

  // AI step pacing
  if (app.screen === 'battle' && !app.ui.animating && app.fx.aiTimer > 0) {
    app.fx.aiTimer -= dt;
    if (app.fx.aiTimer <= 0) {
      executeAiTurn();
    }
  }

  // Screen shake decay
  app.fx.shake = Math.max(0, app.fx.shake - dt * 22);

  // Update VFX
  for (let i = app.fx.popups.length - 1; i >= 0; i--) {
    const p = app.fx.popups[i];
    if (p.delay > 0) {
      p.delay = Math.max(0, p.delay - dt);
      continue;
    }
    p.y -= dt * 22;
    p.life -= dt;
    if (p.life <= 0) app.fx.popups.splice(i, 1);
  }
  for (let i = app.fx.particles.length - 1; i >= 0; i--) {
    const p = app.fx.particles[i];
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += 120 * dt;
    p.life -= dt;
    if (p.life <= 0) app.fx.particles.splice(i, 1);
  }
  for (let i = app.fx.aoeBursts.length - 1; i >= 0; i--) {
    app.fx.aoeBursts[i].life -= dt;
    if (app.fx.aoeBursts[i].life <= 0) app.fx.aoeBursts.splice(i, 1);
  }
}

function tick(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  update(dt);
  renderGame(ctx, app);
  requestAnimationFrame(tick);
}

requestAnimationFrame(tick);
