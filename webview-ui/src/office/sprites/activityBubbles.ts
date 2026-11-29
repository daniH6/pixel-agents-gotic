import type { ActivityKind } from '../toolUtils.js';
import type { SpriteData } from '../types.js';

/** Same frame as the other bubbles: 11x13, border B, fill F, tail at the bottom. */
export const BORDER = '#555566';
export const FILL = '#EEEEFF';
const WIDTH = 11;
const HEIGHT = 13;
const INTERIOR_COLS = 9;
const GLYPH_TOP_ROW = 2;

interface Glyph {
  color: string;
  rows: string[];
}

const GLYPHS: Record<ActivityKind, Glyph> = {
  // bullet list
  planning: { color: '#DD8833', rows: ['X.XXX', '.....', 'X.XXX', '.....', 'X.XXX'] },
  // magnifier
  researching: { color: '#7755CC', rows: ['.XXX.', 'X...X', 'X...X', '.XXX.', '....X'] },
  // < >
  coding: {
    color: '#33AA55',
    rows: ['..X.X..', '.X...X.', 'X.....X', '.X...X.', '..X.X..'],
  },
  // play triangle
  running: { color: '#2299AA', rows: ['X....', 'XX...', 'XXX..', 'XX...', 'X....'] },
};

function buildActivityBubble({ color, rows }: Glyph): SpriteData {
  const sprite: SpriteData = [];
  for (let r = 0; r < HEIGHT; r++) sprite.push(new Array<string>(WIDTH).fill(''));

  // Frame: rounded rectangle rows 0-9, corners cut.
  for (let r = 0; r <= 9; r++) {
    for (let c = 0; c < WIDTH; c++) {
      const edgeRow = r === 0 || r === 9;
      const edgeCol = c === 0 || c === WIDTH - 1;
      if (edgeRow && (c === 0 || c === WIDTH - 1)) continue;
      sprite[r][c] = edgeRow || edgeCol ? BORDER : FILL;
    }
  }
  // Tail
  sprite[10][4] = sprite[10][5] = sprite[10][6] = BORDER;
  sprite[11][5] = BORDER;

  const glyphWidth = rows[0].length;
  const left = 1 + Math.floor((INTERIOR_COLS - glyphWidth) / 2);
  rows.forEach((row, i) => {
    for (let j = 0; j < row.length; j++) {
      if (row[j] === 'X') sprite[GLYPH_TOP_ROW + i][left + j] = color;
    }
  });
  return sprite;
}

export const ACTIVITY_BUBBLE_SPRITES: Record<ActivityKind, SpriteData> = {
  planning: buildActivityBubble(GLYPHS.planning),
  researching: buildActivityBubble(GLYPHS.researching),
  coding: buildActivityBubble(GLYPHS.coding),
  running: buildActivityBubble(GLYPHS.running),
};
