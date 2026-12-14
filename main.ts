// Emberfall Tactics — make.fun entry hand-in program (Node 22+, stdlib only).
// Copies game/ and screenshots/ into MAKEFUN_OUTPUT_DIR (or /output) and builds dossier.json.

import { cpSync, existsSync, lstatSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  buildDossier,
  DossierError,
  readGameTree,
  type DossierCaps,
} from './vendor/makefun-game.ts';

const REPO_ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)));
const OUTPUT_DIR = resolve(process.env.MAKEFUN_OUTPUT_DIR || '/output');

const GATE_CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyEntryAssets(sourceRoot: string, targetRoot: string): void {
  const gameSrc = join(sourceRoot, 'game');
  const shotsSrc = join(sourceRoot, 'screenshots');

  if (!existsSync(join(gameSrc, 'index.html'))) {
    throw new DossierError('game/index.html is required before handing in the entry');
  }

  mkdirSync(targetRoot, { recursive: true });
  cpSync(gameSrc, join(targetRoot, 'game'), { recursive: true });

  const shotsDest = join(targetRoot, 'screenshots');
  mkdirSync(shotsDest, { recursive: true });
  if (existsSync(shotsSrc)) {
    cpSync(shotsSrc, shotsDest, { recursive: true });
  }
}

function summarizeOutputTree(targetRoot: string): string {
  const gameDir = join(targetRoot, 'game');
  const shotsDir = join(targetRoot, 'screenshots');
  let gameDetail = 'game: unreadable';
  try {
    const tree = readGameTree(gameDir, GATE_CAPS);
    gameDetail = `game: ${tree.files.length} files (${tree.count} entries, ${tree.totalBytes} bytes)`;
  } catch (err) {
    gameDetail = `game check: ${(err as Error).message}`;
  }

  const shotList = existsSync(shotsDir)
    ? readdirSync(shotsDir)
        .filter((name) => !name.startsWith('.') && lstatSync(join(shotsDir, name)).isFile())
        .sort()
    : [];
  return `${gameDetail}; screenshots: ${shotList.length} (${shotList.join(', ')})`;
}

function main(): void {
  copyEntryAssets(REPO_ROOT, OUTPUT_DIR);
  try {
    const dossierBytes = buildDossier(OUTPUT_DIR, GATE_CAPS);
    writeFileSync(join(OUTPUT_DIR, 'dossier.json'), dossierBytes);
  } catch (error) {
    if (error instanceof DossierError) {
      const limitNote = error.limit ? ` [limit: ${error.limit}]` : '';
      console.error(`Emberfall hand-in rejected${limitNote}: ${error.message}`);
      console.error(`Output summary -> ${summarizeOutputTree(OUTPUT_DIR)}`);
      process.exitCode = 1;
      return;
    }
    throw error;
  }
}

main();
