// Emberfall Tactics — Terrain decoder and three hand-crafted 10x8 campaign maps.

import { GRID_COLS, GRID_ROWS, TERRAIN_TYPES } from './config.js';

const TILE_CODES = {
  '.': 'plains',
  'F': 'forest',
  'H': 'hill',
  'R': 'ruins',
  'W': 'water',
  'X': 'rock',
  'V': 'vent',
};

function decodeGrid(rows) {
  const grid = [];
  for (let y = 0; y < GRID_ROWS; y++) {
    const line = rows[y];
    const row = [];
    for (let x = 0; x < GRID_COLS; x++) {
      const code = line[x] || '.';
      row.push(TILE_CODES[code] || 'plains');
    }
    grid.push(row);
  }
  return grid;
}

export const CAMPAIGN_MAPS = [
  {
    id: 'ashen-crossing',
    index: 0,
    title: 'Map I — Ashen Crossing',
    subtitle: 'River Ford at the Border',
    briefing:
      'Ashborn raiders hold the twin fords. Seize the western hill for your Longbow, shelter in the Cinder Woods, and flank enemies pinned on the crossing.',
    terrainTips: 'Hills grant +1 ranged range. Forests grant cover and negate enemy archer range bonuses.',
    parTurns: 6,
    grid: decodeGrid([
      '..H.W..F..',
      '.F..W.R..H',
      '....W...F.',
      '..F...V...',
      '..R..V....',
      '....W..F..',
      '.H..W.R...',
      '....W...X.',
    ]),
    heroSpawns: [
      { classId: 'bladewarden', x: 2, y: 3 },
      { classId: 'longbow', x: 1, y: 1 },
      { classId: 'pyremancer', x: 2, y: 4 },
      { classId: 'mender', x: 1, y: 5 },
    ],
    enemySpawns: [
      { classId: 'raider', name: 'Ash Raider', x: 6, y: 2 },
      { classId: 'skirmisher', name: 'Cinder Stalker', x: 6, y: 5 },
      { classId: 'brute', name: 'Slag Brute', x: 7, y: 3 },
      { classId: 'raider', name: 'Ford Reaver', x: 7, y: 6 },
      { classId: 'archer', name: 'Soot Bowman', x: 9, y: 1 },
    ],
  },
  {
    id: 'caldera-ruins',
    index: 1,
    title: 'Map II — Caldera Ruins',
    subtitle: 'The Shattered Sanctuary',
    briefing:
      'The Ashborn fortified an ancient obsidian shrine ringed by active ember vents. Push through shattered ruins without ending your turn on glowing fissures.',
    terrainTips: 'Ruins give heavy cover (+3 DEF, +25% evade). Ember Vents burn for 6 DMG at turn end.',
    parTurns: 7,
    grid: decodeGrid([
      '.X..H...X.',
      '..R.V.R..H',
      'F...R...F.',
      '..V...V...',
      '....X...R.',
      '.H..R.V...',
      '..F...F..X',
      '.X..W.W...',
    ]),
    heroSpawns: [
      { classId: 'bladewarden', x: 2, y: 2 },
      { classId: 'longbow', x: 1, y: 5 },
      { classId: 'pyremancer', x: 1, y: 3 },
      { classId: 'mender', x: 0, y: 4 },
    ],
    enemySpawns: [
      { classId: 'raider', name: 'Shrine Raider', x: 6, y: 1 },
      { classId: 'skirmisher', name: 'Ash Knife', x: 5, y: 3 },
      { classId: 'skirmisher', name: 'Ember Runner', x: 6, y: 5 },
      { classId: 'brute', name: 'Ruin Crusher', x: 7, y: 2 },
      { classId: 'archer', name: 'Spire Marksman', x: 9, y: 1 },
      { classId: 'raider', name: 'Caldera Guard', x: 8, y: 4 },
    ],
  },
  {
    id: 'cinder-spire',
    index: 2,
    title: 'Map III — Cinder Spire',
    subtitle: 'Throne of the Ash Herald',
    briefing:
      'The Ash Herald commands the summit from a ring of vents and ruins. Watch for his telegraphed Ember Rain zones, break his escort, and end the raid.',
    terrainTips: 'Evacuate red-striped Ember Rain zones before the Herald acts again!',
    parTurns: 8,
    grid: decodeGrid([
      'X.H....H.X',
      '..R.W..R..',
      '.F..V..F..',
      '..R...V.R.',
      '....V.R...',
      '.F.....F..',
      '..H.W..R..',
      'X...W...X.',
    ]),
    heroSpawns: [
      { classId: 'bladewarden', x: 2, y: 3 },
      { classId: 'longbow', x: 2, y: 0 },
      { classId: 'pyremancer', x: 1, y: 4 },
      { classId: 'mender', x: 1, y: 2 },
    ],
    enemySpawns: [
      { classId: 'raider', name: 'Spire Guard', x: 5, y: 2 },
      { classId: 'skirmisher', name: 'Cinder Blade', x: 5, y: 5 },
      { classId: 'brute', name: 'Obsidian Brute', x: 6, y: 3 },
      { classId: 'archer', name: 'Pyre Bowman', x: 7, y: 0 },
      { classId: 'herald', name: 'Ash Herald', x: 8, y: 3 },
    ],
  },
];

export function getTerrainAt(map, x, y) {
  if (x < 0 || y < 0 || x >= GRID_COLS || y >= GRID_ROWS) return null;
  const id = map.grid[y][x];
  return TERRAIN_TYPES[id] || TERRAIN_TYPES.plains;
}

export function isInsideBoard(x, y) {
  return x >= 0 && y >= 0 && x < GRID_COLS && y < GRID_ROWS;
}

export function manhattanDist(ax, ay, bx, by) {
  return Math.abs(ax - bx) + Math.abs(ay - by);
}
