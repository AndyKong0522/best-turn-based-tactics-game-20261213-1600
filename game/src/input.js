// Emberfall Tactics — Mouse and keyboard input routing mapped to canvas coordinates.

import { CANVAS_H, CANVAS_W } from './config.js';
import { screenToTile } from './render.js';

export function attachInputHandlers(canvas, callbacks) {
  function toCanvasCoords(event) {
    const rect = canvas.getBoundingClientRect();
    return {
      px: ((event.clientX - rect.left) / rect.width) * CANVAS_W,
      py: ((event.clientY - rect.top) / rect.height) * CANVAS_H,
    };
  }

  function findButtonAt(buttons, px, py) {
    for (let i = buttons.length - 1; i >= 0; i--) {
      const b = buttons[i];
      if (px >= b.x && px <= b.x + b.w && py >= b.y && py <= b.y + b.h) {
        return b;
      }
    }
    return null;
  }

  function onPointerMove(event) {
    const { px, py } = toCanvasCoords(event);
    const ui = callbacks.getUi();
    const btn = findButtonAt(ui.buttons, px, py);
    ui.hoverButtonId = btn ? btn.id : null;

    if (!btn && callbacks.isBattleActive()) {
      const tile = screenToTile(px, py);
      callbacks.onTileHover(tile);
    } else if (btn) {
      callbacks.onTileHover(null);
    }
  }

  function onPointerDown(event) {
    callbacks.onUserInteract();
    if (event.button === 2) {
      callbacks.onCancel();
      return;
    }
    if (event.button !== 0) return;

    const { px, py } = toCanvasCoords(event);
    const ui = callbacks.getUi();

    const btn = findButtonAt(ui.buttons, px, py);
    if (btn) {
      callbacks.onButtonClick(btn.id);
      return;
    }

    if (callbacks.isBattleActive()) {
      for (const slot of ui.initiativeHitboxes) {
        if (px >= slot.x && px <= slot.x + slot.w && py >= slot.y && py <= slot.y + slot.h) {
          callbacks.onInitiativeClick(slot.unitId);
          return;
        }
      }
      const tile = screenToTile(px, py);
      if (tile) {
        callbacks.onTileClick(tile.x, tile.y);
      }
    }
  }

  function onContextMenu(event) {
    event.preventDefault();
  }

  function onKeyDown(event) {
    callbacks.onUserInteract();
    const key = event.key;
    if (key === 'Tab') {
      event.preventDefault();
      callbacks.onKey('Tab');
      return;
    }
    if (key === 'Enter' || key === ' ') {
      event.preventDefault();
      callbacks.onKey('Enter');
      return;
    }
    if (key === 'Escape') {
      event.preventDefault();
      callbacks.onCancel();
      return;
    }
    if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
      event.preventDefault();
      callbacks.onArrowKey?.(key);
      return;
    }
    callbacks.onKey(key.toLowerCase());
  }

  canvas.addEventListener('mousemove', onPointerMove);
  canvas.addEventListener('mousedown', onPointerDown);
  canvas.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('keydown', onKeyDown);

  return () => {
    canvas.removeEventListener('mousemove', onPointerMove);
    canvas.removeEventListener('mousedown', onPointerDown);
    canvas.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('keydown', onKeyDown);
  };
}
