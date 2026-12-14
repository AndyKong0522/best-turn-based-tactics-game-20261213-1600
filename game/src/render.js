// Emberfall Tactics — Canvas 2D renderer for battlefield, unit silhouettes, overlays, HUD, and screens.

import { CANVAS_H, CANVAS_W, COMBAT_RULES, GRID_COLS, GRID_ROWS, LAYOUT, PALETTE, TERRAIN_TYPES } from './config.js';
import { CAMPAIGN_MAPS, getTerrainAt } from './maps.js';
import {
  computeMapRating,
  getAliveUnits,
  getUnitAt,
  getUnitById,
} from './battle.js';
import { getEffectiveAttackRange } from './units.js';

function roundRect(ctx, x, y, w, h, r = 6) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function tileSeed(x, y) {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
}

export function tileToScreen(x, y) {
  return {
    sx: LAYOUT.boardX + x * LAYOUT.tileW,
    sy: LAYOUT.boardY + y * LAYOUT.tileH,
  };
}

export function screenToTile(px, py) {
  const x = Math.floor((px - LAYOUT.boardX) / LAYOUT.tileW);
  const y = Math.floor((py - LAYOUT.boardY) / LAYOUT.tileH);
  if (x < 0 || y < 0 || x >= GRID_COLS || y >= GRID_ROWS) return null;
  return { x, y };
}

function drawTerrainTile(ctx, terrain, gx, gy, sx, sy, w, h, time) {
  ctx.fillStyle = terrain.baseColor;
  ctx.fillRect(sx, sy, w, h);

  const seed = tileSeed(gx, gy);

  if (terrain.id === 'plains') {
    ctx.fillStyle = terrain.accentColor;
    ctx.fillRect(sx + 2, sy + 2, w - 4, h - 4);
    // Subtle grass/ash tufts
    ctx.strokeStyle = 'rgba(130, 118, 98, 0.35)';
    ctx.lineWidth = 1.2;
    const tx = sx + 12 + seed * 36;
    const ty = sy + 18 + ((seed * 7) % 1) * 22;
    ctx.beginPath();
    ctx.moveTo(tx, ty + 6);
    ctx.lineTo(tx - 3, ty);
    ctx.moveTo(tx, ty + 6);
    ctx.lineTo(tx + 1, ty - 2);
    ctx.moveTo(tx, ty + 6);
    ctx.lineTo(tx + 4, ty + 1);
    ctx.stroke();
  } else if (terrain.id === 'forest') {
    ctx.fillStyle = '#182b22';
    ctx.fillRect(sx + 1, sy + 1, w - 2, h - 2);
    const trees = [
      { ox: 18, oy: 20, r: 10 },
      { ox: 44, oy: 18, r: 11 },
      { ox: 31, oy: 34, r: 12 },
    ];
    for (const tr of trees) {
      ctx.fillStyle = 'rgba(0,0,0,0.3)';
      ctx.beginPath();
      ctx.ellipse(sx + tr.ox + 2, sy + tr.oy + 7, tr.r * 0.9, tr.r * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#254a36';
      ctx.beginPath();
      ctx.arc(sx + tr.ox, sy + tr.oy, tr.r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#386e4f';
      ctx.beginPath();
      ctx.arc(sx + tr.ox - 2, sy + tr.oy - 3, tr.r * 0.58, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.fillStyle = 'rgba(110, 231, 183, 0.72)';
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.fillText('COV', sx + 4, sy + 11);
  } else if (terrain.id === 'hill') {
    ctx.fillStyle = '#534336';
    ctx.fillRect(sx + 1, sy + 1, w - 2, h - 2);
    // Topographic elevation terraces
    ctx.fillStyle = '#6b5645';
    roundRect(ctx, sx + 6, sy + 7, w - 12, h - 14, 10);
    ctx.fill();
    ctx.fillStyle = '#856c57';
    roundRect(ctx, sx + 14, sy + 13, w - 28, h - 26, 8);
    ctx.fill();
    // Up-chevron range icon
    ctx.strokeStyle = '#fde68a';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(sx + w - 14, sy + 13);
    ctx.lineTo(sx + w - 10, sy + 8);
    ctx.lineTo(sx + w - 6, sy + 13);
    ctx.stroke();
    ctx.fillStyle = 'rgba(253, 230, 138, 0.85)';
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.fillText('HILL', sx + 4, sy + 11);
  } else if (terrain.id === 'ruins') {
    ctx.fillStyle = '#2f2b35';
    ctx.fillRect(sx + 1, sy + 1, w - 2, h - 2);
    // Stone ruins walls & pillars
    ctx.fillStyle = '#575062';
    ctx.fillRect(sx + 8, sy + 10, 14, 30);
    ctx.fillRect(sx + 42, sy + 14, 14, 28);
    ctx.fillRect(sx + 8, sy + 10, 48, 8);
    ctx.fillStyle = '#736a82';
    ctx.fillRect(sx + 10, sy + 11, 10, 5);
    ctx.fillRect(sx + 44, sy + 15, 10, 5);
    ctx.fillStyle = 'rgba(216, 180, 254, 0.78)';
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.fillText('RUIN', sx + 4, sy + 11);
  } else if (terrain.id === 'water') {
    ctx.fillStyle = '#122638';
    ctx.fillRect(sx, sy, w, h);
    const wave = Math.sin(time * 2.4 + gx * 0.9 + gy * 1.1) * 3;
    ctx.strokeStyle = 'rgba(56, 189, 248, 0.34)';
    ctx.lineWidth = 1.6;
    for (let r = 0; r < 3; r++) {
      const wy = sy + 13 + r * 14;
      ctx.beginPath();
      ctx.moveTo(sx + 8 + wave, wy);
      ctx.quadraticCurveTo(sx + w / 2, wy - 3, sx + w - 8 + wave, wy);
      ctx.stroke();
    }
  } else if (terrain.id === 'rock') {
    ctx.fillStyle = '#1d191e';
    ctx.fillRect(sx, sy, w, h);
    // Jagged obsidian crag
    ctx.fillStyle = '#3c343f';
    ctx.beginPath();
    ctx.moveTo(sx + 8, sy + h - 8);
    ctx.lineTo(sx + 24, sy + 10);
    ctx.lineTo(sx + 40, sy + 20);
    ctx.lineTo(sx + 54, sy + 12);
    ctx.lineTo(sx + 58, sy + h - 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#574c5b';
    ctx.beginPath();
    ctx.moveTo(sx + 24, sy + 10);
    ctx.lineTo(sx + 32, sy + 24);
    ctx.lineTo(sx + 16, sy + h - 8);
    ctx.closePath();
    ctx.fill();
  } else if (terrain.id === 'vent') {
    ctx.fillStyle = '#331c16';
    ctx.fillRect(sx + 1, sy + 1, w - 2, h - 2);
    const pulse = 0.55 + 0.45 * Math.sin(time * 4.2 + gx + gy);
    const cx = sx + w / 2;
    const cy = sy + h / 2 + 2;
    const grad = ctx.createRadialGradient(cx, cy, 3, cx, cy, 24);
    grad.addColorStop(0, `rgba(253, 224, 71, ${0.85 * pulse})`);
    grad.addColorStop(0.45, `rgba(249, 115, 22, ${0.65 * pulse})`);
    grad.addColorStop(1, 'rgba(249, 115, 22, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(cx, cy, 24, 0, Math.PI * 2);
    ctx.fill();
    // Fissure cracks
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 12, cy - 4);
    ctx.lineTo(cx, cy);
    ctx.lineTo(cx + 13, cy + 5);
    ctx.moveTo(cx, cy);
    ctx.lineTo(cx + 5, cy - 10);
    ctx.stroke();
    ctx.fillStyle = '#fdba74';
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.fillText('VENT', sx + 4, sy + 11);
  }

  // Crisp subtle grid lines
  ctx.strokeStyle = 'rgba(255, 244, 232, 0.12)';
  ctx.lineWidth = 1;
  ctx.strokeRect(sx + 0.5, sy + 0.5, w - 1, h - 1);
}

export function drawUnitSilhouette(ctx, unit, cx, cy, scale = 1, isIcon = false) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.scale(scale, scale);

  const primary = unit.color;
  const accent = unit.accent;
  const dark = '#120d11';

  if (!isIcon) {
    // Ground shadow
    ctx.fillStyle = 'rgba(0, 0, 0, 0.46)';
    ctx.beginPath();
    ctx.ellipse(0, 13, 17, 6.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Team base ring
    ctx.strokeStyle = unit.team === 'hero' ? '#38bdf8' : '#f43f5e';
    ctx.lineWidth = unit.isBoss ? 2.8 : 2;
    ctx.beginPath();
    ctx.ellipse(0, 12, unit.isBoss ? 19 : 16, 6, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.lineWidth = 1.6;
  ctx.strokeStyle = dark;

  switch (unit.classId) {
    case 'bladewarden': {
      // Heavy cape & armored torso
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(-11, 10);
      ctx.lineTo(-10, -4);
      ctx.lineTo(10, -4);
      ctx.lineTo(11, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Pauldrons
      ctx.fillStyle = accent;
      ctx.beginPath();
      ctx.arc(-10, -2, 5, 0, Math.PI * 2);
      ctx.arc(10, -2, 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Crested helmet
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.arc(0, -10, 6.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = accent;
      ctx.fillRect(-2, -19, 4, 5);
      // Kite shield (left)
      ctx.fillStyle = '#1e3a8a';
      ctx.beginPath();
      ctx.moveTo(-16, -4);
      ctx.lineTo(-6, -4);
      ctx.lineTo(-7, 7);
      ctx.lineTo(-11, 12);
      ctx.lineTo(-15, 7);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = accent;
      ctx.stroke();
      // Broadsword (right)
      ctx.strokeStyle = '#f8fafc';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(13, 6);
      ctx.lineTo(15, -14);
      ctx.stroke();
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(10, 2);
      ctx.lineTo(18, 2);
      ctx.stroke();
      break;
    }

    case 'longbow': {
      // Ranger cloak
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(-10, 10);
      ctx.lineTo(-6, -6);
      ctx.lineTo(6, -6);
      ctx.lineTo(10, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Pointed hood
      ctx.fillStyle = '#065f46';
      ctx.beginPath();
      ctx.moveTo(0, -19);
      ctx.lineTo(-7, -7);
      ctx.lineTo(7, -7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Drawn Longbow
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(8, -1, 12, -Math.PI * 0.45, Math.PI * 0.45);
      ctx.stroke();
      // Bowstring + arrow
      ctx.strokeStyle = '#fef3c7';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(10, -12);
      ctx.lineTo(4, -1);
      ctx.lineTo(10, 10);
      ctx.moveTo(4, -1);
      ctx.lineTo(20, -1);
      ctx.stroke();
      break;
    }

    case 'pyremancer': {
      // Ember robe
      ctx.fillStyle = '#4c1d95';
      ctx.beginPath();
      ctx.moveTo(-11, 11);
      ctx.lineTo(-7, -5);
      ctx.lineTo(7, -5);
      ctx.lineTo(11, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Flame collar
      ctx.fillStyle = primary;
      ctx.beginPath();
      ctx.moveTo(-9, -4);
      ctx.lineTo(0, 2);
      ctx.lineTo(9, -4);
      ctx.lineTo(6, -9);
      ctx.lineTo(-6, -9);
      ctx.closePath();
      ctx.fill();
      // Horned cowl head
      ctx.fillStyle = '#1e1b4b';
      ctx.beginPath();
      ctx.arc(0, -11, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Glowing eyes
      ctx.fillStyle = '#fde047';
      ctx.fillRect(-3, -12, 2, 2);
      ctx.fillRect(1, -12, 2, 2);
      // Spire staff + floating fire orb
      ctx.strokeStyle = '#a855f7';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(12, 10);
      ctx.lineTo(12, -13);
      ctx.stroke();
      ctx.fillStyle = '#ff6b2b';
      ctx.beginPath();
      ctx.arc(12, -15, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fef08a';
      ctx.beginPath();
      ctx.arc(12, -15, 2, 0, Math.PI * 2);
      ctx.fill();
      break;
    }

    case 'mender': {
      // Ivory-teal vestments
      ctx.fillStyle = '#0f766e';
      ctx.beginPath();
      ctx.moveTo(-10, 11);
      ctx.lineTo(-7, -5);
      ctx.lineTo(7, -5);
      ctx.lineTo(10, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Stole
      ctx.fillStyle = '#fef08a';
      ctx.fillRect(-2.5, -4, 5, 14);
      // Halo ring behind head
      ctx.strokeStyle = '#99f6e4';
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(0, -12, 8.5, Math.PI * 1.1, Math.PI * 1.9);
      ctx.stroke();
      // Hooded head
      ctx.fillStyle = '#ecfeff';
      ctx.beginPath();
      ctx.arc(0, -11, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = dark;
      ctx.stroke();
      // Lantern staff + emerald cross
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-12, 10);
      ctx.lineTo(-12, -12);
      ctx.stroke();
      ctx.fillStyle = '#34d399';
      ctx.fillRect(-15, -14, 6, 2);
      ctx.fillRect(-13, -16, 2, 6);
      break;
    }

    case 'raider': {
      ctx.fillStyle = '#7f1d1d';
      ctx.beginPath();
      ctx.moveTo(-10, 10);
      ctx.lineTo(-9, -4);
      ctx.lineTo(9, -4);
      ctx.lineTo(10, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Spiked helm
      ctx.fillStyle = '#450a0a';
      ctx.beginPath();
      ctx.arc(0, -10, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#f87171';
      ctx.fillRect(-3, -11, 6, 2);
      // Curved cleaver axe
      ctx.strokeStyle = '#94a3b8';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-12, 8);
      ctx.lineTo(-12, -12);
      ctx.stroke();
      ctx.fillStyle = '#e2e8f0';
      ctx.beginPath();
      ctx.moveTo(-12, -12);
      ctx.lineTo(-20, -8);
      ctx.lineTo(-18, -1);
      ctx.lineTo(-12, -4);
      ctx.closePath();
      ctx.fill();
      break;
    }

    case 'skirmisher': {
      // Crouched agile body
      ctx.fillStyle = '#9a3412';
      ctx.beginPath();
      ctx.moveTo(-9, 10);
      ctx.lineTo(-6, -3);
      ctx.lineTo(7, -5);
      ctx.lineTo(10, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Scarf & mask
      ctx.fillStyle = accent;
      ctx.fillRect(-7, -7, 14, 3);
      ctx.fillStyle = '#27272a';
      ctx.beginPath();
      ctx.arc(0, -10, 5.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      // Twin daggers
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(-10, 3);
      ctx.lineTo(-18, -5);
      ctx.moveTo(10, 3);
      ctx.lineTo(18, -5);
      ctx.stroke();
      break;
    }

    case 'brute': {
      // Massive hulking frame
      ctx.fillStyle = '#450a0a';
      ctx.beginPath();
      ctx.moveTo(-15, 11);
      ctx.lineTo(-16, -6);
      ctx.lineTo(16, -6);
      ctx.lineTo(15, 11);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Horned iron mask
      ctx.fillStyle = '#78350f';
      ctx.beginPath();
      ctx.arc(0, -10, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.moveTo(-6, -14);
      ctx.lineTo(-12, -20);
      ctx.moveTo(6, -14);
      ctx.lineTo(12, -20);
      ctx.stroke();
      // Heavy war-maul
      ctx.strokeStyle = '#78716c';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-15, 9);
      ctx.lineTo(-15, -14);
      ctx.stroke();
      ctx.fillStyle = '#ea580c';
      ctx.fillRect(-21, -18, 12, 7);
      break;
    }

    case 'archer': {
      ctx.fillStyle = '#881337';
      ctx.beginPath();
      ctx.moveTo(-9, 10);
      ctx.lineTo(-6, -5);
      ctx.lineTo(6, -5);
      ctx.lineTo(9, 10);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Peaked visor
      ctx.fillStyle = '#3f0f24';
      ctx.beginPath();
      ctx.moveTo(0, -18);
      ctx.lineTo(-7, -7);
      ctx.lineTo(7, -7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Recurve bone bow (facing left toward heroes)
      ctx.strokeStyle = '#f472b6';
      ctx.lineWidth = 2.3;
      ctx.beginPath();
      ctx.arc(-8, -1, 11, Math.PI * 0.55, Math.PI * 1.45);
      ctx.stroke();
      ctx.strokeStyle = '#fecdd3';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-10, -11);
      ctx.lineTo(-5, -1);
      ctx.lineTo(-10, 9);
      ctx.moveTo(-5, -1);
      ctx.lineTo(-19, -1);
      ctx.stroke();
      break;
    }

    case 'herald': {
      // Levitating cinder halo
      ctx.strokeStyle = '#facc15';
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      ctx.arc(0, -12, 13, Math.PI * 0.95, Math.PI * 2.05);
      ctx.stroke();
      // Royal volcanic mantle
      ctx.fillStyle = '#7f1d1d';
      ctx.beginPath();
      ctx.moveTo(-15, 12);
      ctx.lineTo(-11, -7);
      ctx.lineTo(11, -7);
      ctx.lineTo(15, 12);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      // Crowned helm
      ctx.fillStyle = '#18181b';
      ctx.beginPath();
      ctx.arc(0, -12, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.fillStyle = '#facc15';
      ctx.beginPath();
      ctx.moveTo(-7, -18);
      ctx.lineTo(-5, -24);
      ctx.lineTo(0, -19);
      ctx.lineTo(5, -24);
      ctx.lineTo(7, -18);
      ctx.closePath();
      ctx.fill();
      // Twin-pronged cinder scepter
      ctx.strokeStyle = '#fb923c';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(-14, 11);
      ctx.lineTo(-14, -17);
      ctx.moveTo(-18, -21);
      ctx.lineTo(-14, -15);
      ctx.lineTo(-10, -21);
      ctx.stroke();
      break;
    }
  }

  ctx.restore();
}

export function renderGame(ctx, app) {
  const { screen, state, ui, fx, time } = app;
  ui.buttons = [];
  ui.initiativeHitboxes = [];

  ctx.save();
  ctx.fillStyle = PALETTE.bgDeep;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  if (screen === 'start') {
    renderStartScreen(ctx, app);
    ctx.restore();
    return;
  }

  // Screen shake offset
  if (fx.shake > 0.2) {
    const sx = (Math.random() - 0.5) * fx.shake * 2;
    const sy = (Math.random() - 0.5) * fx.shake * 2;
    ctx.translate(sx, sy);
  }

  renderTopBar(ctx, state, ui, app.audio.muted, time);
  renderBoard(ctx, state, ui, fx, time);
  renderSidePanel(ctx, state, ui, time);
  renderBottomBar(ctx, state);

  if (screen === 'intro') {
    renderMapIntroOverlay(ctx, state, ui);
  } else if (screen === 'help') {
    renderHelpOverlay(ctx, ui);
  } else if (screen === 'pause') {
    renderPauseOverlay(ctx, state, ui);
  } else if (screen === 'victory' || screen === 'campaign_victory' || screen === 'defeat') {
    renderEndOverlay(ctx, screen, state, ui);
  }

  ctx.restore();
}

function renderTopBar(ctx, state, ui, muted, time) {
  ctx.fillStyle = '#191318';
  ctx.fillRect(0, 0, CANVAS_W, LAYOUT.topBarH);
  ctx.fillStyle = 'rgba(245, 158, 11, 0.35)';
  ctx.fillRect(0, LAYOUT.topBarH - 1, CANVAS_W, 1);

  // Left: Map & Objective Banner
  const enemiesLeft = getAliveUnits(state, 'enemy').length;
  ctx.fillStyle = PALETTE.heroAccent;
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText(`MAP ${state.mapIndex + 1}/3 · ROUND ${state.round}`, 16, 20);

  roundRect(ctx, 14, 26, 238, 22, 5);
  ctx.fillStyle = enemiesLeft > 0 ? 'rgba(244, 63, 94, 0.18)' : 'rgba(52, 211, 153, 0.22)';
  ctx.fill();
  ctx.strokeStyle = enemiesLeft > 0 ? 'rgba(244, 63, 94, 0.65)' : 'rgba(52, 211, 153, 0.75)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.fillStyle = PALETTE.textMain;
  ctx.font = 'bold 11.5px "Segoe UI", sans-serif';
  const objText =
    state.mapIndex === 2
      ? `Defeat Ash Herald & Raiders — ${enemiesLeft} remain`
      : `Defeat all Ashborn — ${enemiesLeft} remain`;
  ctx.fillText(objText, 22, 41);

  // Middle: Initiative Queue Bar
  ctx.fillStyle = PALETTE.textSoft;
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText('TURN ORDER', 264, 15);

  const queueUnits = state.queue
    .map((id) => getUnitById(state, id))
    .filter((u) => u && u.alive);

  const slotW = 48;
  const slotGap = 5;
  const startX = 264;
  const maxShown = Math.min(queueUnits.length, 10);

  for (let i = 0; i < maxShown; i++) {
    const unit = queueUnits[i];
    const isActive = unit.id === state.activeUnitId;
    const x = startX + i * (slotW + slotGap);
    const y = isActive ? 18 : 21;
    const h = isActive ? 34 : 30;

    ctx.save();
    if (unit.acted) ctx.globalAlpha = 0.42;

    roundRect(ctx, x, y, slotW, h, 5);
    ctx.fillStyle = isActive
      ? unit.team === 'hero'
        ? '#16354d'
        : '#4c1622'
      : '#241c23';
    ctx.fill();

    ctx.strokeStyle = isActive
      ? '#fbbf24'
      : unit.team === 'hero'
      ? 'rgba(56, 189, 248, 0.55)'
      : 'rgba(244, 63, 94, 0.55)';
    ctx.lineWidth = isActive ? 2 : 1;
    ctx.stroke();

    // Mini silhouette
    drawUnitSilhouette(ctx, unit, x + 15, y + 17, 0.52, true);

    // Name tag + mini HP bar
    ctx.fillStyle = PALETTE.textMain;
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.fillText(unit.name.slice(0, 4), x + 26, y + 14);

    const hpPct = Math.max(0, unit.displayHp / unit.maxHp);
    ctx.fillStyle = '#0f0c0f';
    ctx.fillRect(x + 25, y + 19, 19, 4);
    ctx.fillStyle = unit.team === 'hero' ? '#38bdf8' : '#f43f5e';
    ctx.fillRect(x + 25, y + 19, Math.round(19 * hpPct), 4);

    if (isActive) {
      const pulse = 0.65 + 0.35 * Math.sin(time * 5);
      ctx.fillStyle = `rgba(251, 191, 36, ${pulse})`;
      ctx.font = 'bold 8px "Segoe UI", sans-serif';
      ctx.fillText('NOW', x + 26, y + 31);
    }

    ctx.restore();
    ui.initiativeHitboxes.push({ x, y, w: slotW, h, unitId: unit.id });
  }

  // Far-right utility buttons
  const utilButtons = [
    { id: 'help', label: 'H ?', x: 816, y: 14, w: 40, h: 28 },
    { id: 'mute', label: muted ? 'M X' : 'M ♪', x: 862, y: 14, w: 40, h: 28 },
    { id: 'pause', label: 'P II', x: 908, y: 14, w: 38, h: 28 },
  ];
  for (const btn of utilButtons) {
    const hovered = ui.hoverButtonId === btn.id;
    roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 5);
    ctx.fillStyle = hovered ? '#3b2e38' : '#251d24';
    ctx.fill();
    ctx.strokeStyle = hovered ? PALETTE.borderGlow : PALETTE.borderMuted;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = PALETTE.textMain;
    ctx.font = 'bold 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + 18);
    ctx.textAlign = 'left';
    ui.buttons.push(btn);
  }
}

function renderBoard(ctx, state, ui, fx, time) {
  const bw = GRID_COLS * LAYOUT.tileW;
  const bh = GRID_ROWS * LAYOUT.tileH;

  // Frame
  roundRect(ctx, LAYOUT.boardX - 4, LAYOUT.boardY - 4, bw + 8, bh + 8, 6);
  ctx.fillStyle = '#0e0b0e';
  ctx.fill();
  ctx.strokeStyle = PALETTE.borderMuted;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // 1. Terrain tiles
  for (let y = 0; y < GRID_ROWS; y++) {
    for (let x = 0; x < GRID_COLS; x++) {
      const terrain = getTerrainAt(state.map, x, y);
      const { sx, sy } = tileToScreen(x, y);
      drawTerrainTile(ctx, terrain, x, y, sx, sy, LAYOUT.tileW, LAYOUT.tileH, time);
    }
  }

  // 2. Telegraphed Boss Ember Rain zones
  for (const zone of state.telegraphedZones) {
    const pulse = 0.55 + 0.45 * Math.sin(time * 6);
    for (const t of zone.tiles) {
      const { sx, sy } = tileToScreen(t.x, t.y);
      ctx.fillStyle = `rgba(239, 68, 68, ${0.22 + 0.16 * pulse})`;
      ctx.fillRect(sx + 1, sy + 1, LAYOUT.tileW - 2, LAYOUT.tileH - 2);
      ctx.strokeStyle = '#f97316';
      ctx.lineWidth = 2;
      ctx.strokeRect(sx + 2, sy + 2, LAYOUT.tileW - 4, LAYOUT.tileH - 4);
      ctx.fillStyle = '#fef08a';
      ctx.font = 'bold 9px "Segoe UI", sans-serif';
      ctx.fillText('RAIN!', sx + LAYOUT.tileW - 31, sy + LAYOUT.tileH - 5);
    }
  }

  // 3. Move & Attack / Ability Translucent Overlays (never hide terrain!)
  const activeUnit = getUnitById(state, state.activeUnitId);
  if (activeUnit && activeUnit.alive && activeUnit.team === 'hero' && !ui.animating) {
    if (ui.mode === 'move' && ui.reachable) {
      for (const tile of ui.reachable.values()) {
        if (tile.x === activeUnit.x && tile.y === activeUnit.y) continue;
        const { sx, sy } = tileToScreen(tile.x, tile.y);
        ctx.fillStyle = PALETTE.moveFill;
        ctx.fillRect(sx + 2, sy + 2, LAYOUT.tileW - 4, LAYOUT.tileH - 4);
        drawCornerBrackets(ctx, sx + 3, sy + 3, LAYOUT.tileW - 6, LAYOUT.tileH - 6, PALETTE.moveStroke, 7);
      }
      // Also highlight immediate attack range outline in subtle crimson so ranges read at a glance
      for (const tile of ui.attackTiles || []) {
        const key = `${tile.x},${tile.y}`;
        if (ui.reachable.has(key)) continue;
        const { sx, sy } = tileToScreen(tile.x, tile.y);
        ctx.fillStyle = 'rgba(244, 63, 94, 0.14)';
        ctx.fillRect(sx + 2, sy + 2, LAYOUT.tileW - 4, LAYOUT.tileH - 4);
        drawCornerBrackets(ctx, sx + 4, sy + 4, LAYOUT.tileW - 8, LAYOUT.tileH - 8, 'rgba(251, 113, 133, 0.55)', 5);
      }
    } else if (ui.mode === 'attack' || ui.mode === 'action') {
      for (const tile of ui.attackTiles || []) {
        const { sx, sy } = tileToScreen(tile.x, tile.y);
        ctx.fillStyle = PALETTE.attackFill;
        ctx.fillRect(sx + 2, sy + 2, LAYOUT.tileW - 4, LAYOUT.tileH - 4);
        drawCornerBrackets(ctx, sx + 3, sy + 3, LAYOUT.tileW - 6, LAYOUT.tileH - 6, PALETTE.attackStroke, 8);
      }
    } else if (ui.mode === 'ability') {
      const isHeal = activeUnit.ability?.kind === 'ally_heal';
      for (const tile of ui.abilityTiles || []) {
        const { sx, sy } = tileToScreen(tile.x, tile.y);
        ctx.fillStyle = isHeal ? PALETTE.healFill : PALETTE.abilityFill;
        ctx.fillRect(sx + 2, sy + 2, LAYOUT.tileW - 4, LAYOUT.tileH - 4);
        drawCornerBrackets(
          ctx,
          sx + 3,
          sy + 3,
          LAYOUT.tileW - 6,
          LAYOUT.tileH - 6,
          isHeal ? PALETTE.healStroke : PALETTE.abilityStroke,
          8
        );
      }
      // Blast radius preview
      for (const tile of ui.aoePreviewTiles || []) {
        const { sx, sy } = tileToScreen(tile.x, tile.y);
        ctx.fillStyle = 'rgba(255, 107, 43, 0.42)';
        ctx.fillRect(sx + 2, sy + 2, LAYOUT.tileW - 4, LAYOUT.tileH - 4);
        ctx.strokeStyle = '#fde047';
        ctx.lineWidth = 2;
        ctx.strokeRect(sx + 2, sy + 2, LAYOUT.tileW - 4, LAYOUT.tileH - 4);
      }
    }
  }

  // 4. Path Preview line
  if (ui.hoverPath && ui.hoverPath.length > 1 && ui.mode === 'move' && !ui.animating) {
    ctx.save();
    ctx.strokeStyle = '#7dd3fc';
    ctx.lineWidth = 3.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.setLineDash([6, 4]);
    ctx.beginPath();
    ui.hoverPath.forEach((step, idx) => {
      const { sx, sy } = tileToScreen(step.x, step.y);
      const px = sx + LAYOUT.tileW / 2;
      const py = sy + LAYOUT.tileH / 2;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
    ctx.setLineDash([]);
    const last = ui.hoverPath[ui.hoverPath.length - 1];
    const { sx, sy } = tileToScreen(last.x, last.y);
    ctx.fillStyle = '#38bdf8';
    ctx.beginPath();
    ctx.arc(sx + LAYOUT.tileW / 2, sy + LAYOUT.tileH / 2, 5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 4b. Attack trajectory arc & Flanking ally connector when Combat Preview is open
  if (ui.preview && !ui.animating) {
    const atk = ui.preview.attacker;
    const def = ui.preview.defender;
    const aPt = tileToScreen(atk.x, atk.y);
    const dPt = tileToScreen(def.x, def.y);
    const ax = aPt.sx + LAYOUT.tileW / 2;
    const ay = aPt.sy + LAYOUT.tileH / 2 - 4;
    const dx = dPt.sx + LAYOUT.tileW / 2;
    const dy = dPt.sy + LAYOUT.tileH / 2 - 4;

    ctx.save();
    // Flank link from flanking ally to defender
    if (ui.preview.flanking && ui.preview.flankAllyId) {
      const ally = getUnitById(state, ui.preview.flankAllyId);
      if (ally && ally.alive) {
        const fPt = tileToScreen(ally.x, ally.y);
        const fx = fPt.sx + LAYOUT.tileW / 2;
        const fy = fPt.sy + LAYOUT.tileH / 2;
        ctx.strokeStyle = 'rgba(251, 191, 36, 0.9)';
        ctx.lineWidth = 2.4;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(fx, fy);
        ctx.lineTo(dx, dy);
        ctx.stroke();
      }
    }

    // Main curved attack arc from attacker to defender
    const mx = (ax + dx) / 2;
    const my = (ay + dy) / 2 - Math.min(48, Math.hypot(dx - ax, dy - ay) * 0.28);
    ctx.strokeStyle = '#fb923c';
    ctx.lineWidth = 2.6;
    ctx.setLineDash([7, 5]);
    ctx.beginPath();
    ctx.moveTo(ax, ay);
    ctx.quadraticCurveTo(mx, my, dx, dy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Arrowhead near defender
    const angle = Math.atan2(dy - my, dx - mx);
    ctx.fillStyle = '#fde047';
    ctx.beginPath();
    ctx.moveTo(dx, dy);
    ctx.lineTo(dx - Math.cos(angle - 0.45) * 10, dy - Math.sin(angle - 0.45) * 10);
    ctx.lineTo(dx - Math.cos(angle + 0.45) * 10, dy - Math.sin(angle + 0.45) * 10);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // 5. Hovered tile cursor
  if (ui.hoverTile) {
    const { sx, sy } = tileToScreen(ui.hoverTile.x, ui.hoverTile.y);
    ctx.strokeStyle = 'rgba(253, 224, 71, 0.9)';
    ctx.lineWidth = 2;
    ctx.strokeRect(sx + 1, sy + 1, LAYOUT.tileW - 2, LAYOUT.tileH - 2);
  }

  // 6. Units (sorted by Y for clean overlap)
  const visibleUnits = state.units
    .filter((u) => u.alive || u.deathAlpha > 0.02)
    .slice()
    .sort((a, b) => a.renderY - b.renderY);

  for (const unit of visibleUnits) {
    const px = LAYOUT.boardX + unit.renderX * LAYOUT.tileW + LAYOUT.tileW / 2 + unit.lungeX;
    const py = LAYOUT.boardY + unit.renderY * LAYOUT.tileH + LAYOUT.tileH / 2 + 2 + unit.lungeY;

    ctx.save();
    ctx.globalAlpha = unit.alive ? (unit.acted ? 0.68 : 1) : Math.max(0, unit.deathAlpha);

    // Active unit pulsing selection ring
    if (unit.alive && unit.id === state.activeUnitId) {
      const pulse = 0.6 + 0.4 * Math.sin(time * 5.2);
      ctx.strokeStyle = `rgba(251, 191, 36, ${pulse})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.ellipse(px, py + 12, 22, 8.5, 0, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Target reticle on previewed defender
    if (ui.preview && ui.preview.defender.id === unit.id) {
      ctx.strokeStyle = '#fde047';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      ctx.arc(px, py - 2, 22, 0, Math.PI * 2);
      ctx.stroke();
      if (ui.preview.flanking) {
        roundRect(ctx, px - 24, py - 34, 48, 13, 3);
        ctx.fillStyle = '#f59e0b';
        ctx.fill();
        ctx.fillStyle = '#181014';
        ctx.font = 'bold 9px "Segoe UI", sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('FLANK!', px, py - 24);
        ctx.textAlign = 'left';
      }
    }

    drawUnitSilhouette(ctx, unit, px, py, unit.isBoss ? 1.12 : 0.96, false);

    // Hit flash overlay
    if (unit.hitFlash > 0) {
      ctx.fillStyle = `rgba(255, 255, 255, ${Math.min(0.75, unit.hitFlash)})`;
      ctx.beginPath();
      ctx.arc(px, py - 2, 16, 0, Math.PI * 2);
      ctx.fill();
    }

    // Status badges (Shield Wall / Burn)
    if (unit.alive && unit.shieldTurns > 0) {
      ctx.fillStyle = '#3b82f6';
      ctx.beginPath();
      ctx.arc(px + 17, py - 14, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 8px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('S', px + 17, py - 11);
      ctx.textAlign = 'left';
    }
    if (unit.alive && unit.burnTurns > 0) {
      ctx.fillStyle = '#f97316';
      ctx.beginPath();
      ctx.arc(px - 17, py - 14, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 8px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('B', px - 17, py - 11);
      ctx.textAlign = 'left';
    }

    // Crisp HP bar beneath unit
    if (unit.alive) {
      const barW = unit.isBoss ? 46 : 40;
      const barH = 5;
      const bx = px - barW / 2;
      const by = py + 17;
      ctx.fillStyle = 'rgba(10, 8, 10, 0.88)';
      ctx.fillRect(bx - 1, by - 1, barW + 2, barH + 2);
      const pct = Math.max(0, unit.displayHp / unit.maxHp);
      ctx.fillStyle = unit.team === 'hero' ? (pct < 0.35 ? '#facc15' : '#34d399') : '#f43f5e';
      ctx.fillRect(bx, by, Math.round(barW * pct), barH);
    }

    ctx.restore();
  }

  // 7. Particles, Projectiles & AoE flashes
  for (const burst of fx.aoeBursts) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, burst.life / burst.maxLife);
    for (const t of burst.tiles) {
      const { sx, sy } = tileToScreen(t.x, t.y);
      ctx.fillStyle = burst.color;
      ctx.fillRect(sx + 3, sy + 3, LAYOUT.tileW - 6, LAYOUT.tileH - 6);
    }
    ctx.restore();
  }

  for (const p of fx.particles) {
    ctx.save();
    ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // 8. Floating Combat Popups (damage, miss reason, heal) — stacked cleanly without overlap
  const visiblePopups = fx.popups.filter((pop) => (pop.delay || 0) <= 0);
  if (visiblePopups.length > 0) {
    ctx.save();
    ctx.font = 'bold 13px "Segoe UI", sans-serif';
    const padX = 6;
    const pillH = 20;
    const gapX = 6;
    const gapY = 4;
    const minBoardX = LAYOUT.boardX + 4;
    const maxBoardX = LAYOUT.boardX + bw - 4;
    const minBoardY = LAYOUT.boardY + 18;
    const maxBoardY = LAYOUT.boardY + bh - 8;

    const layoutItems = visiblePopups
      .map((pop, idx) => {
        const textW = ctx.measureText(pop.text).width;
        const pillW = textW + padX * 2;
        const halfW = pillW / 2;
        const drawX = Math.max(minBoardX + halfW, Math.min(maxBoardX - halfW, pop.x));
        const drawY = Math.max(minBoardY, Math.min(maxBoardY, pop.y));
        return { pop, idx, pillW, halfW, drawX, drawY };
      })
      .sort((a, b) => (b.pop.life - a.pop.life) || (b.drawY - a.drawY) || (b.idx - a.idx));

    const placed = [];
    for (const item of layoutItems) {
      const overlaps = (y) => {
        const top = y - 14;
        const bottom = top + pillH;
        const left = item.drawX - item.halfW;
        const right = item.drawX + item.halfW;
        for (const box of placed) {
          if (left < box.right + gapX && right > box.left - gapX && top < box.bottom + gapY && bottom > box.top - gapY) {
            return box;
          }
        }
        return null;
      };

      let y = item.drawY;
      let hit = overlaps(y);
      let guard = 0;
      while (hit && guard < 12) {
        y = hit.top - gapY - pillH + 14;
        hit = overlaps(y);
        guard += 1;
      }

      if (y < minBoardY) {
        y = item.drawY;
        hit = overlaps(y);
        guard = 0;
        while (hit && guard < 12) {
          y = hit.bottom + gapY + 14;
          hit = overlaps(y);
          guard += 1;
        }
        y = Math.min(maxBoardY, Math.max(minBoardY, y));
      }

      item.drawY = y;
      placed.push({
        left: item.drawX - item.halfW,
        right: item.drawX + item.halfW,
        top: y - 14,
        bottom: y - 14 + pillH,
      });
    }

    for (let i = layoutItems.length - 1; i >= 0; i--) {
      const { pop, pillW, drawX, drawY } = layoutItems[i];
      ctx.save();
      const alpha = Math.min(1, pop.life / 0.35);
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.font = 'bold 13px "Segoe UI", sans-serif';
      ctx.textAlign = 'center';
      roundRect(ctx, drawX - pillW / 2, drawY - 14, pillW, pillH, 4);
      ctx.fillStyle = 'rgba(15, 11, 14, 0.9)';
      ctx.fill();
      ctx.strokeStyle = pop.color;
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = pop.color;
      ctx.fillText(pop.text, drawX, drawY);
      ctx.textAlign = 'left';
      ctx.restore();
    }
    ctx.restore();
  }

  // 9. Subtle drifting ash/ember motes across the volcanic battlefield
  for (let i = 0; i < 10; i++) {
    const mx = LAYOUT.boardX + ((i * 83 + time * (12 + (i % 3) * 4)) % bw);
    const my = LAYOUT.boardY + bh - ((i * 59 + time * (14 + (i % 4) * 5)) % bh);
    ctx.fillStyle = i % 2 === 0 ? 'rgba(251, 146, 60, 0.28)' : 'rgba(253, 224, 71, 0.22)';
    ctx.beginPath();
    ctx.arc(mx, my, 1.4, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawCornerBrackets(ctx, x, y, w, h, color, len) {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  ctx.moveTo(x, y + len);
  ctx.lineTo(x, y);
  ctx.lineTo(x + len, y);

  ctx.moveTo(x + w - len, y);
  ctx.lineTo(x + w, y);
  ctx.lineTo(x + w, y + len);

  ctx.moveTo(x + w, y + h - len);
  ctx.lineTo(x + w, y + h);
  ctx.lineTo(x + w - len, y + h);

  ctx.moveTo(x + len, y + h);
  ctx.lineTo(x, y + h);
  ctx.lineTo(x, y + h - len);
  ctx.stroke();
}

function renderSidePanel(ctx, state, ui) {
  const { panelX: px, panelY: py, panelW: pw } = LAYOUT;

  if (ui.preview) {
    renderCombatPreviewPanel(ctx, ui.preview, px, py, pw, ui);
  } else {
    renderUnitInspectorPanel(ctx, state, ui, px, py, pw);
    renderActionDeck(ctx, state, ui, px, py + 198, pw);
  }

  renderTerrainCard(ctx, state, ui, px, py + 344, pw, 96);
}

function renderCombatPreviewPanel(ctx, preview, px, py, pw, ui) {
  const ph = 336;
  roundRect(ctx, px, py, pw, ph, 7);
  ctx.fillStyle = '#20161c';
  ctx.fill();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Header
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText('COMBAT PREVIEW', px + 12, py + 21);
  if (preview.flanking) {
    roundRect(ctx, px + pw - 84, py + 8, 74, 18, 4);
    ctx.fillStyle = 'rgba(245, 158, 11, 0.28)';
    ctx.fill();
    ctx.strokeStyle = '#fbbf24';
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 10px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('FLANK +25%', px + pw - 47, py + 20);
    ctx.textAlign = 'left';
  }

  // Attacker & Defender stacked rows with predicted HP drain bars (never overlaps)
  const atk = preview.attacker;
  const def = preview.defender;
  roundRect(ctx, px + 10, py + 30, pw - 20, 68, 5);
  ctx.fillStyle = '#151015';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Row 1: Attacker
  drawUnitSilhouette(ctx, atk, px + 28, py + 47, 0.56, true);
  ctx.fillStyle = PALETTE.heroPrimary;
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  ctx.fillText(atk.name, px + 48, py + 44);
  ctx.fillStyle = preview.attackerHpAfter < atk.hp ? '#fda4af' : PALETTE.textSoft;
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(`HP ${atk.hp} -> ${preview.attackerHpAfter}`, px + pw - 16, py + 44);
  ctx.textAlign = 'left';
  const barX = px + 48;
  const barW = pw - 64;
  ctx.fillStyle = '#0c090c';
  ctx.fillRect(barX, py + 49, barW, 5);
  ctx.fillStyle = 'rgba(244, 63, 94, 0.55)';
  ctx.fillRect(barX, py + 49, Math.round(barW * (atk.hp / atk.maxHp)), 5);
  ctx.fillStyle = '#34d399';
  ctx.fillRect(barX, py + 49, Math.round(barW * (preview.attackerHpAfter / atk.maxHp)), 5);

  // Subtle divider
  ctx.fillStyle = 'rgba(255,255,255,0.07)';
  ctx.fillRect(px + 16, py + 62, pw - 32, 1);

  // Row 2: Defender
  drawUnitSilhouette(ctx, def, px + 28, py + 81, 0.56, true);
  ctx.fillStyle = PALETTE.enemyPrimary;
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  ctx.fillText(def.name, px + 48, py + 78);
  ctx.fillStyle = preview.targetHpAfter <= 0 ? '#fde047' : '#fda4af';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(
    preview.targetHpAfter <= 0 ? `HP ${def.hp} -> 0 (KO)` : `HP ${def.hp} -> ${preview.targetHpAfter}`,
    px + pw - 16,
    py + 78
  );
  ctx.textAlign = 'left';
  ctx.fillStyle = '#0c090c';
  ctx.fillRect(barX, py + 83, barW, 5);
  ctx.fillStyle = 'rgba(253, 224, 71, 0.65)';
  ctx.fillRect(barX, py + 83, Math.round(barW * (def.hp / def.maxHp)), 5);
  ctx.fillStyle = '#f43f5e';
  ctx.fillRect(barX, py + 83, Math.round(barW * (preview.targetHpAfter / def.maxHp)), 5);

  // Big Metrics row: DMG / HIT / CRIT
  const stats = [
    { label: 'DAMAGE', value: `${preview.damage}`, color: '#fb923c' },
    { label: 'HIT %', value: `${preview.hit}%`, color: preview.hit >= 75 ? '#34d399' : '#fde047' },
    { label: 'CRIT %', value: `${preview.critChance}%`, color: '#c084fc' },
  ];
  stats.forEach((st, idx) => {
    const bx = px + 10 + idx * 80;
    roundRect(ctx, bx, py + 104, 75, 42, 5);
    ctx.fillStyle = '#291d24';
    ctx.fill();
    ctx.fillStyle = PALETTE.textSoft;
    ctx.font = 'bold 9.5px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(st.label, bx + 37.5, py + 118);
    ctx.fillStyle = st.color;
    ctx.font = 'bold 17px "Segoe UI", sans-serif';
    ctx.fillText(st.value, bx + 37.5, py + 139);
    ctx.textAlign = 'left';
  });

  // Counterattack Forecast
  roundRect(ctx, px + 10, py + 152, pw - 20, 34, 5);
  ctx.fillStyle = preview.canCounter ? 'rgba(244, 63, 94, 0.16)' : 'rgba(52, 211, 153, 0.12)';
  ctx.fill();
  ctx.strokeStyle = preview.canCounter ? 'rgba(244, 63, 94, 0.55)' : 'rgba(52, 211, 153, 0.45)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = preview.canCounter ? '#fda4af' : '#6ee7b7';
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  const counterLine = preview.canCounter
    ? `Counterattack: ${preview.counterDmg} DMG · ${preview.counterHit}% Hit`
    : `No Counterattack (${preview.counterReason})`;
  ctx.fillText(counterLine, px + 18, py + 173);

  // Itemized Modifiers
  ctx.fillStyle = PALETTE.textSoft;
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText('TERRAIN & TACTICAL MODIFIERS', px + 12, py + 204);

  const mods = preview.modifiers.length > 0
    ? preview.modifiers
    : [{ label: 'Open Ground', value: 'Base accuracy & defense', kind: 'neutral' }];

  mods.slice(0, 4).forEach((m, idx) => {
    const my = py + 219 + idx * 17;
    ctx.fillStyle = m.kind === 'pos' ? '#6ee7b7' : m.kind === 'neg' ? '#fda4af' : PALETTE.textSoft;
    ctx.font = '10.5px "Segoe UI", sans-serif';
    ctx.fillText(`• ${m.label}: ${m.value}`, px + 14, my);
  });

  // Confirm / Cancel buttons
  const confirmBtn = { id: 'confirm_attack', label: 'CONFIRM STRIKE [Enter]', x: px + 10, y: py + 292, w: 162, h: 32 };
  const cancelBtn = { id: 'cancel_action', label: 'Esc', x: px + 178, y: py + 292, w: 68, h: 32 };

  for (const btn of [confirmBtn, cancelBtn]) {
    const hovered = ui.hoverButtonId === btn.id;
    roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 5);
    ctx.fillStyle =
      btn.id === 'confirm_attack'
        ? hovered
          ? '#ea580c'
          : '#c2410c'
        : hovered
        ? '#3b2e38'
        : '#2a2128';
    ctx.fill();
    ctx.strokeStyle = btn.id === 'confirm_attack' ? '#fdba74' : PALETTE.borderMuted;
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + 20);
    ctx.textAlign = 'left';
    ui.buttons.push(btn);
  }
}

function renderUnitInspectorPanel(ctx, state, ui, px, py, pw) {
  const ph = 190;
  roundRect(ctx, px, py, pw, ph, 7);
  ctx.fillStyle = PALETTE.bgPanel;
  ctx.fill();
  ctx.strokeStyle = PALETTE.borderMuted;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const hoverUnit = ui.hoverTile ? getUnitAt(state, ui.hoverTile.x, ui.hoverTile.y) : null;
  const inspected = hoverUnit || getUnitById(state, state.activeUnitId) || getAliveUnits(state, 'hero')[0];

  if (!inspected) return;

  // Portrait box
  roundRect(ctx, px + 10, py + 10, 52, 52, 6);
  ctx.fillStyle = inspected.team === 'hero' ? '#132a3b' : '#38131d';
  ctx.fill();
  ctx.strokeStyle = inspected.team === 'hero' ? PALETTE.heroPrimary : PALETTE.enemyPrimary;
  ctx.lineWidth = 1.4;
  ctx.stroke();
  drawUnitSilhouette(ctx, inspected, px + 36, py + 39, 0.9, true);

  // Name & Class
  ctx.fillStyle = PALETTE.textMain;
  ctx.font = 'bold 15px "Segoe UI", sans-serif';
  ctx.fillText(inspected.name, px + 70, py + 26);

  ctx.fillStyle = inspected.team === 'hero' ? PALETTE.heroAccent : '#fda4af';
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  ctx.fillText(`${inspected.className} · ${inspected.role}`, px + 70, py + 42);

  // HP Bar
  const hpPct = Math.max(0, inspected.displayHp / inspected.maxHp);
  roundRect(ctx, px + 70, py + 48, pw - 82, 12, 4);
  ctx.fillStyle = '#0e0a0d';
  ctx.fill();
  roundRect(ctx, px + 70, py + 48, Math.max(4, Math.round((pw - 82) * hpPct)), 12, 4);
  ctx.fillStyle = inspected.team === 'hero' ? '#34d399' : '#f43f5e';
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 10px "Segoe UI", sans-serif';
  ctx.fillText(`HP ${inspected.hp} / ${inspected.maxHp}`, px + 76, py + 58);

  // Stat Strip
  const effRange = getEffectiveAttackRange(inspected, state.map);
  const rngText = effRange.minRange === effRange.maxRange ? `${effRange.maxRange}` : `${effRange.minRange}-${effRange.maxRange}`;
  const statItems = [
    ['MOV', inspected.move],
    ['RNG', rngText],
    ['ATK', inspected.atk],
    ['DEF', inspected.def],
    ['SPD', inspected.speed],
  ];
  statItems.forEach(([k, v], i) => {
    const sx = px + 10 + i * 48;
    roundRect(ctx, sx, py + 70, 44, 34, 4);
    ctx.fillStyle = PALETTE.bgPanelAlt;
    ctx.fill();
    ctx.fillStyle = PALETTE.textSoft;
    ctx.font = 'bold 9px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(k, sx + 22, py + 82);
    ctx.fillStyle = PALETTE.textMain;
    ctx.font = 'bold 13px "Segoe UI", sans-serif';
    ctx.fillText(String(v), sx + 22, py + 98);
    ctx.textAlign = 'left';
  });

  // Ability Card
  roundRect(ctx, px + 10, py + 112, pw - 20, 68, 5);
  ctx.fillStyle = '#151015';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  ctx.stroke();

  if (inspected.ability) {
    ctx.fillStyle = '#fbbf24';
    ctx.font = 'bold 11.5px "Segoe UI", sans-serif';
    ctx.fillText(inspected.ability.name, px + 18, py + 129);

    const cdLabel = inspected.abilityCd === 0 ? 'READY' : `CD ${inspected.abilityCd}T`;
    ctx.fillStyle = inspected.abilityCd === 0 ? '#34d399' : '#fb923c';
    ctx.font = 'bold 10px "Segoe UI", sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText(cdLabel, px + pw - 18, py + 129);
    ctx.textAlign = 'left';

    drawWrappedText(ctx, inspected.ability.summary, px + 18, py + 145, pw - 36, 14, PALETTE.textSoft, '10.5px "Segoe UI", sans-serif');
  } else {
    ctx.fillStyle = PALETTE.textSoft;
    ctx.font = 'bold 11px "Segoe UI", sans-serif';
    ctx.fillText('Ashborn Combatant', px + 18, py + 131);
    const note = inspected.isRanged
      ? 'Prefers hills and distance. Weak at close range.'
      : 'Seeks cover and focus-fires wounded Emberguard.';
    drawWrappedText(ctx, note, px + 18, py + 147, pw - 36, 14, PALETTE.textDim, '10.5px "Segoe UI", sans-serif');
  }
}

function renderActionDeck(ctx, state, ui, px, py, pw) {
  const ph = 138;
  roundRect(ctx, px, py, pw, ph, 7);
  ctx.fillStyle = PALETTE.bgPanel;
  ctx.fill();
  ctx.strokeStyle = PALETTE.borderMuted;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const active = getUnitById(state, state.activeUnitId);
  if (!active || active.team !== 'hero') {
    ctx.fillStyle = '#fb7185';
    ctx.font = 'bold 13px "Segoe UI", sans-serif';
    ctx.fillText('ENEMY TURN', px + 14, py + 28);
    ctx.fillStyle = PALETTE.textSoft;
    ctx.font = '11.5px "Segoe UI", sans-serif';
    ctx.fillText(active ? `${active.name} is advancing...` : 'Resolving turn order...', px + 14, py + 50);
    return;
  }

  ctx.fillStyle = PALETTE.heroPrimary;
  ctx.font = 'bold 11px "Segoe UI", sans-serif';
  const modeHint =
    ui.mode === 'move'
      ? `${active.name.toUpperCase()} — CLICK BLUE TILE TO MOVE`
      : ui.mode === 'attack'
      ? `${active.name.toUpperCase()} — SELECT TARGET`
      : ui.mode === 'ability'
      ? `${active.name.toUpperCase()} — TARGET ${active.ability.name.toUpperCase()}`
      : `${active.name.toUpperCase()} — CHOOSE ACTION`;
  ctx.fillText(modeHint, px + 12, py + 20);

  const canUndo = Boolean(state.moveSnapshot);
  const canAbility = Boolean(active.ability && active.abilityCd === 0);
  const btns = [
    { id: 'act_attack', label: '[1] Attack', x: px + 10, y: py + 30, w: 114, h: 30, active: ui.mode === 'attack', enabled: true },
    {
      id: 'act_ability',
      label: `[2] ${active.ability ? active.ability.shortLabel || active.ability.name : 'Skill'}`,
      x: px + 132,
      y: py + 30,
      w: 114,
      h: 30,
      active: ui.mode === 'ability',
      enabled: canAbility,
    },
    { id: 'act_wait', label: '[3] Wait', x: px + 10, y: py + 66, w: 114, h: 28, active: false, enabled: true },
    { id: 'act_undo', label: '[U] Undo Move', x: px + 132, y: py + 66, w: 114, h: 28, active: false, enabled: canUndo },
    { id: 'act_wait_all', label: '[W] Wait Ready Squad', x: px + 10, y: py + 100, w: pw - 20, h: 28, active: false, enabled: !canUndo },
  ];

  for (const btn of btns) {
    const hovered = btn.enabled && ui.hoverButtonId === btn.id;
    roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 5);
    ctx.fillStyle = !btn.enabled
      ? '#181317'
      : btn.active
      ? '#b45309'
      : hovered
      ? '#3a2d37'
      : '#261e25';
    ctx.fill();
    ctx.strokeStyle = btn.active ? '#fde047' : hovered ? '#fbbf24' : PALETTE.borderMuted;
    ctx.lineWidth = btn.active ? 1.6 : 1;
    ctx.stroke();

    ctx.fillStyle = btn.enabled ? PALETTE.textMain : PALETTE.textDim;
    ctx.font = 'bold 11px "Segoe UI", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(btn.label, btn.x + btn.w / 2, btn.y + 19);
    ctx.textAlign = 'left';

    if (btn.enabled) ui.buttons.push(btn);
  }
}

function renderTerrainCard(ctx, state, ui, px, py, pw, ph) {
  roundRect(ctx, px, py, pw, ph, 7);
  ctx.fillStyle = PALETTE.bgPanel;
  ctx.fill();
  ctx.strokeStyle = PALETTE.borderMuted;
  ctx.lineWidth = 1.2;
  ctx.stroke();

  const tile = ui.hoverTile || (() => {
    const active = getUnitById(state, state.activeUnitId);
    return active ? { x: active.x, y: active.y } : { x: 0, y: 0 };
  })();
  const terrain = getTerrainAt(state.map, tile.x, tile.y) || TERRAIN_TYPES.plains;

  // Miniature terrain preview
  ctx.save();
  roundRect(ctx, px + 10, py + 12, 46, 40, 5);
  ctx.clip();
  drawTerrainTile(ctx, terrain, tile.x, tile.y, px + 10, py + 12, 46, 40, 0);
  ctx.restore();
  ctx.strokeStyle = PALETTE.borderMuted;
  ctx.strokeRect(px + 10, py + 12, 46, 40);

  ctx.fillStyle = PALETTE.textMain;
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText(`${terrain.name} (${String.fromCharCode(65 + tile.x)}${tile.y + 1})`, px + 64, py + 25);

  const costLabel = terrain.passable ? `Move Cost: ${terrain.moveCost}` : 'Impassable';
  ctx.fillStyle = terrain.endTurnDamage > 0 ? '#fb923c' : PALETTE.heroAccent;
  ctx.font = 'bold 10.5px "Segoe UI", sans-serif';
  ctx.fillText(costLabel, px + 64, py + 42);

  drawWrappedText(ctx, terrain.summary, px + 12, py + 66, pw - 24, 14, PALETTE.textSoft, '10.5px "Segoe UI", sans-serif');
}

function renderBottomBar(ctx, state) {
  const y = CANVAS_H - LAYOUT.bottomBarH;
  ctx.fillStyle = '#171116';
  ctx.fillRect(0, y, CANVAS_W, LAYOUT.bottomBarH);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fillRect(0, y, CANVAS_W, 1);

  const latest = state.combatLog[state.combatLog.length - 1] || '';
  ctx.fillStyle = PALETTE.textMain;
  ctx.font = '11.5px "Segoe UI", sans-serif';
  ctx.fillText(`▸ ${latest}`, 16, y + 18);

  ctx.fillStyle = PALETTE.textDim;
  ctx.font = '10.5px "Segoe UI", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('Tab: Hero · 1/2/3: Act · U: Undo · Esc: Cancel · H: Guide · R: Restart', CANVAS_W - 16, y + 18);
  ctx.textAlign = 'left';
}

function renderStartScreen(ctx, app) {
  const { ui, time } = app;
  const grad = ctx.createLinearGradient(0, 0, 0, CANVAS_H);
  grad.addColorStop(0, '#170f15');
  grad.addColorStop(0.55, '#261418');
  grad.addColorStop(1, '#120b0f');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  // Subtle decorative tactical grid backdrop
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.08)';
  ctx.lineWidth = 1;
  for (let x = 0; x < CANVAS_W; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, CANVAS_H);
    ctx.stroke();
  }
  for (let y = 0; y < CANVAS_H; y += 48) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(CANVAS_W, y);
    ctx.stroke();
  }

  // Rising ambient ember motes
  for (let i = 0; i < 24; i++) {
    const px = ((i * 97 + time * 18) % CANVAS_W);
    const py = CANVAS_H - (((i * 63 + time * (26 + (i % 4) * 8)) % (CANVAS_H + 40)));
    ctx.fillStyle = i % 2 === 0 ? 'rgba(251, 146, 60, 0.55)' : 'rgba(253, 224, 71, 0.45)';
    ctx.beginPath();
    ctx.arc(px, py, 1.8 + (i % 3), 0, Math.PI * 2);
    ctx.fill();
  }

  // Title banner
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fb923c';
  ctx.font = 'bold 13px "Segoe UI", sans-serif';
  ctx.fillText('TURN-BASED VOLCANIC FRONTIER TACTICS', CANVAS_W / 2, 74);

  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 48px "Segoe UI", sans-serif';
  ctx.fillText('EMBERFALL TACTICS', CANVAS_W / 2, 126);

  ctx.fillStyle = PALETTE.textSoft;
  ctx.font = '14px "Segoe UI", sans-serif';
  ctx.fillText(
    'Command four Emberguard heroes across three volcanic battlefields against the Ashborn raiders and the Ash Herald.',
    CANVAS_W / 2,
    158
  );

  // Showcase unit silhouettes
  const showcase = [
    { classId: 'bladewarden', color: '#38bdf8', accent: '#fbbf24', team: 'hero', label: 'Bladewarden' },
    { classId: 'longbow', color: '#34d399', accent: '#f59e0b', team: 'hero', label: 'Longbow' },
    { classId: 'pyremancer', color: '#fb923c', accent: '#c084fc', team: 'hero', label: 'Pyremancer' },
    { classId: 'mender', color: '#2dd4bf', accent: '#fef08a', team: 'hero', label: 'Mender' },
    { classId: 'herald', color: '#dc2626', accent: '#facc15', team: 'enemy', isBoss: true, label: 'Ash Herald' },
  ];
  showcase.forEach((u, idx) => {
    const cx = 220 + idx * 130;
    const cy = 238;
    drawUnitSilhouette(ctx, u, cx, cy, 1.28, false);
    ctx.fillStyle = u.team === 'hero' ? '#bae6fd' : '#fda4af';
    ctx.font = 'bold 11.5px "Segoe UI", sans-serif';
    ctx.fillText(u.label, cx, cy + 36);
  });

  // How to play card
  roundRect(ctx, 140, 296, 680, 118, 8);
  ctx.fillStyle = 'rgba(24, 17, 22, 0.88)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 158, 11, 0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.textAlign = 'left';
  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText('HOW TO PLAY', 164, 320);

  const tips = [
    '1. Click highlighted blue tiles to move your active hero, then Attack [1], use Class Ability [2], or Wait [3].',
    '2. Terrain decides fights: Forests & Ruins grant cover, Hills boost ranged reach, Ember Vents burn at turn end.',
    '3. Flank enemies from opposite an ally for +15% Hit & +25% DMG. Inspect full combat previews before striking!',
  ];
  ctx.fillStyle = PALETTE.textMain;
  ctx.font = '12px "Segoe UI", sans-serif';
  tips.forEach((line, i) => ctx.fillText(line, 164, 346 + i * 22));

  // Start Button
  const startBtn = { id: 'start_campaign', label: 'BEGIN CAMPAIGN  [Enter]', x: CANVAS_W / 2 - 140, y: 440, w: 280, h: 48 };
  const hovered = ui.hoverButtonId === startBtn.id;
  roundRect(ctx, startBtn.x, startBtn.y, startBtn.w, startBtn.h, 8);
  ctx.fillStyle = hovered ? '#ea580c' : '#c2410c';
  ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 16px "Segoe UI", sans-serif';
  ctx.fillText(startBtn.label, CANVAS_W / 2, startBtn.y + 30);
  ctx.textAlign = 'left';
  ui.buttons.push(startBtn);
}

function renderMapIntroOverlay(ctx, state, ui) {
  ctx.fillStyle = 'rgba(10, 7, 10, 0.72)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const w = 520;
  const h = 250;
  const x = (CANVAS_W - w) / 2;
  const y = (CANVAS_H - h) / 2;

  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = '#1e151b';
  ctx.fill();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fb923c';
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText(`CAMPAIGN STAGE ${state.mapIndex + 1} OF ${CAMPAIGN_MAPS.length}`, CANVAS_W / 2, y + 32);

  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 26px "Segoe UI", sans-serif';
  ctx.fillText(state.map.title, CANVAS_W / 2, y + 66);

  ctx.textAlign = 'left';
  drawWrappedText(ctx, state.map.briefing, x + 32, y + 102, w - 64, 20, PALETTE.textMain, '13px "Segoe UI", sans-serif');
  drawWrappedText(ctx, `Tactical Tip: ${state.map.terrainTips}`, x + 32, y + 162, w - 64, 18, '#fde68a', '12px "Segoe UI", sans-serif');

  const btn = { id: 'begin_battle', label: 'DEPLOY SQUAD [Enter]', x: CANVAS_W / 2 - 115, y: y + 194, w: 230, h: 38 };
  const hovered = ui.hoverButtonId === btn.id;
  roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 6);
  ctx.fillStyle = hovered ? '#ea580c' : '#c2410c';
  ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 14px "Segoe UI", sans-serif';
  ctx.fillText(btn.label, CANVAS_W / 2, btn.y + 24);
  ctx.textAlign = 'left';
  ui.buttons.push(btn);
}

function renderHelpOverlay(ctx, ui) {
  ctx.fillStyle = 'rgba(10, 7, 10, 0.8)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const w = 680;
  const h = 420;
  const x = (CANVAS_W - w) / 2;
  const y = (CANVAS_H - h) / 2;

  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = '#1b1419';
  ctx.fill();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 20px "Segoe UI", sans-serif';
  ctx.fillText('TERRAIN & TACTICS GUIDE', x + 24, y + 36);

  const terrainList = Object.values(TERRAIN_TYPES);
  terrainList.forEach((t, idx) => {
    const col = idx % 2;
    const row = Math.floor(idx / 2);
    const tx = x + 24 + col * 320;
    const ty = y + 58 + row * 62;
    ctx.save();
    roundRect(ctx, tx, ty, 42, 38, 4);
    ctx.clip();
    drawTerrainTile(ctx, t, idx, row, tx, ty, 42, 38, 0);
    ctx.restore();
    ctx.strokeStyle = PALETTE.borderMuted;
    ctx.strokeRect(tx, ty, 42, 38);

    ctx.fillStyle = PALETTE.textMain;
    ctx.font = 'bold 12px "Segoe UI", sans-serif';
    ctx.fillText(`${t.name} (Cost ${t.passable ? t.moveCost : '∞'})`, tx + 52, ty + 14);
    drawWrappedText(ctx, t.summary, tx + 52, ty + 30, 250, 14, PALETTE.textSoft, '10.5px "Segoe UI", sans-serif');
  });

  ctx.fillStyle = '#fbbf24';
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText('COMBAT & KEYS: Flank opposite an ally (+15% Hit, +25% DMG) · Tab cycles heroes · U undoes move · P pauses · M mutes · R restarts.', x + 24, y + 344);

  const closeBtn = { id: 'close_modal', label: 'CLOSE GUIDE [H / Esc]', x: CANVAS_W / 2 - 110, y: y + 366, w: 220, h: 36 };
  roundRect(ctx, closeBtn.x, closeBtn.y, closeBtn.w, closeBtn.h, 6);
  ctx.fillStyle = ui.hoverButtonId === closeBtn.id ? '#ea580c' : '#c2410c';
  ctx.fill();
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 13px "Segoe UI", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(closeBtn.label, CANVAS_W / 2, closeBtn.y + 23);
  ctx.textAlign = 'left';
  ui.buttons.push(closeBtn);
}

function renderPauseOverlay(ctx, state, ui) {
  ctx.fillStyle = 'rgba(10, 7, 10, 0.78)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const w = 360;
  const h = 230;
  const x = (CANVAS_W - w) / 2;
  const y = (CANVAS_H - h) / 2;

  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = '#1b1419';
  ctx.fill();
  ctx.strokeStyle = '#f59e0b';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = '#fef3c7';
  ctx.font = 'bold 22px "Segoe UI", sans-serif';
  ctx.fillText('BATTLE PAUSED', CANVAS_W / 2, y + 40);
  ctx.fillStyle = PALETTE.textSoft;
  ctx.font = '12px "Segoe UI", sans-serif';
  ctx.fillText(`${state.map.title} · Round ${state.round}`, CANVAS_W / 2, y + 62);

  const buttons = [
    { id: 'close_modal', label: 'Resume Battle [P / Esc]', y: y + 84 },
    { id: 'restart_map', label: 'Restart Map [R]', y: y + 128 },
    { id: 'to_title', label: 'Return to Title', y: y + 172 },
  ];
  for (const b of buttons) {
    const btn = { id: b.id, label: b.label, x: x + 40, y: b.y, w: w - 80, h: 34 };
    roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 6);
    ctx.fillStyle = ui.hoverButtonId === btn.id ? '#c2410c' : '#2a2128';
    ctx.fill();
    ctx.strokeStyle = PALETTE.borderMuted;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12.5px "Segoe UI", sans-serif';
    ctx.fillText(btn.label, CANVAS_W / 2, btn.y + 22);
    ui.buttons.push(btn);
  }
  ctx.textAlign = 'left';
}

function renderEndOverlay(ctx, screen, state, ui) {
  ctx.fillStyle = 'rgba(10, 7, 10, 0.82)';
  ctx.fillRect(0, 0, CANVAS_W, CANVAS_H);

  const w = 520;
  const h = 340;
  const x = (CANVAS_W - w) / 2;
  const y = (CANVAS_H - h) / 2;

  const isDefeat = screen === 'defeat';
  const isCampaignWin = screen === 'campaign_victory';
  const rating = computeMapRating(state);
  const standing = getAliveUnits(state, 'hero').length;

  roundRect(ctx, x, y, w, h, 10);
  ctx.fillStyle = '#1b141a';
  ctx.fill();
  ctx.strokeStyle = isDefeat ? '#f43f5e' : '#fbbf24';
  ctx.lineWidth = 2.2;
  ctx.stroke();

  ctx.textAlign = 'center';
  ctx.fillStyle = isDefeat ? '#fda4af' : '#fb923c';
  ctx.font = 'bold 12px "Segoe UI", sans-serif';
  ctx.fillText(
    isDefeat ? 'THE EMBERGUARD HAS FALLEN' : isCampaignWin ? 'THE ASHBORN RAID IS BROKEN' : state.map.title.toUpperCase(),
    CANVAS_W / 2,
    y + 34
  );

  ctx.fillStyle = isDefeat ? '#f43f5e' : '#fef3c7';
  ctx.font = 'bold 30px "Segoe UI", sans-serif';
  ctx.fillText(
    isDefeat ? 'DEFEAT' : isCampaignWin ? 'CAMPAIGN VICTORY!' : 'MAP CLEARED!',
    CANVAS_W / 2,
    y + 72
  );

  if (!isDefeat) {
    ctx.fillStyle = '#fde047';
    ctx.font = 'bold 18px "Segoe UI", sans-serif';
    ctx.fillText(`${'★'.repeat(rating.stars)}${'☆'.repeat(3 - rating.stars)}  RANK ${rating.grade} — ${rating.label}`, CANVAS_W / 2, y + 104);
  }

  // Stats grid
  const rows = isCampaignWin
    ? [
        ['Total Rounds', `${state.campaignStats.totalTurns + state.round}`],
        ['Ashborn Defeated', `${state.campaignStats.totalEnemies + state.mapStats.enemiesDefeated}`],
        ['Total Damage Dealt', `${state.campaignStats.totalDamage + state.mapStats.damageDealt}`],
        ['Heroes Standing', `${standing} / 4`],
      ]
    : [
        ['Rounds Taken', `${state.round} (Par ${state.map.parTurns})`],
        ['Heroes Standing', `${standing} / 4`],
        ['Damage Dealt', `${state.mapStats.damageDealt}`],
        ['Flank Strikes', `${state.mapStats.flanksLanded}`],
      ];

  rows.forEach(([k, v], i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    const bx = x + 32 + col * 234;
    const by = y + 126 + row * 58;
    roundRect(ctx, bx, by, 222, 48, 6);
    ctx.fillStyle = '#251c24';
    ctx.fill();
    ctx.textAlign = 'left';
    ctx.fillStyle = PALETTE.textSoft;
    ctx.font = 'bold 10px "Segoe UI", sans-serif';
    ctx.fillText(k.toUpperCase(), bx + 12, by + 18);
    ctx.fillStyle = PALETTE.textMain;
    ctx.font = 'bold 16px "Segoe UI", sans-serif';
    ctx.fillText(v, bx + 12, by + 39);
  });

  if (!isDefeat && !isCampaignWin) {
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6ee7b7';
    ctx.font = '12px "Segoe UI", sans-serif';
    ctx.fillText(
      `Emberguard heroes recover ${Math.round(COMBAT_RULES.betweenMapHealRatio * 100)}% HP before marching to the next battlefield.`,
      CANVAS_W / 2,
      y + 260
    );
  }

  const primaryAction = isDefeat
    ? { id: 'restart_map', label: 'RETRY MAP [Enter]' }
    : isCampaignWin
    ? { id: 'play_again', label: 'PLAY AGAIN [Enter]' }
    : { id: 'next_map', label: 'NEXT BATTLEFIELD [Enter]' };

  const btn = { id: primaryAction.id, label: primaryAction.label, x: CANVAS_W / 2 - 130, y: y + 278, w: 260, h: 42 };
  roundRect(ctx, btn.x, btn.y, btn.w, btn.h, 7);
  ctx.fillStyle = ui.hoverButtonId === btn.id ? '#ea580c' : '#c2410c';
  ctx.fill();
  ctx.strokeStyle = '#fde047';
  ctx.lineWidth = 1.6;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = '#fff';
  ctx.font = 'bold 14px "Segoe UI", sans-serif';
  ctx.fillText(btn.label, CANVAS_W / 2, btn.y + 26);
  ctx.textAlign = 'left';
  ui.buttons.push(btn);
}

function drawWrappedText(ctx, text, x, y, maxWidth, lineHeight, color, font) {
  ctx.fillStyle = color;
  ctx.font = font;
  const words = text.split(' ');
  let line = '';
  let cy = y;
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      ctx.fillText(line, x, cy);
      line = w;
      cy += lineHeight;
    } else {
      line = test;
    }
  }
  if (line) ctx.fillText(line, x, cy);
}
