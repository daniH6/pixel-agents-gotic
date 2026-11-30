import { describe, expect, it } from 'vitest';

import { PLANNING_ERRAND_DELAY_SEC } from '../src/constants.js';
import { createCharacter } from '../src/office/engine/characters.js';
import {
  type ErrandContext,
  findBoardSpot,
  updateWhiteboardErrand,
  WHITEBOARD_TYPE,
} from '../src/office/engine/whiteboardErrand.js';
import type { Character } from '../src/office/types.js';
import { CharacterState, Direction, TileType } from '../src/office/types.js';

const SIZE = 8;

/** 8x8 room, wall along row 0, a 2x2 whiteboard at (3,0) covering rows 0-1. */
function room(withBoard = true): ErrandContext {
  const tileMap = Array.from({ length: SIZE }, (_, r) =>
    Array.from({ length: SIZE }, () => (r === 0 ? TileType.WALL : TileType.FLOOR_1)),
  );
  const furniture = withBoard ? [{ uid: 'b', type: WHITEBOARD_TYPE, col: 3, row: 0 }] : [];
  const blockedTiles = new Set<string>();
  if (withBoard) for (const c of [3, 4]) for (const r of [0, 1]) blockedTiles.add(`${c},${r}`);
  return {
    furniture,
    getEntry: (type) => (type === WHITEBOARD_TYPE ? { footprintW: 2, footprintH: 2 } : undefined),
    tileMap,
    blockedTiles,
  };
}

function seatedAgent(): Character {
  const ch = createCharacter(1, 0, null, null);
  ch.tileCol = 6;
  ch.tileRow = 5;
  ch.state = CharacterState.TYPE;
  ch.isActive = true;
  return ch;
}

function run(ch: Character, ctx: ErrandContext, seconds: number): void {
  for (let t = 0; t < seconds; t += 0.05) updateWhiteboardErrand(ch, 0.05, ctx);
}

describe('findBoardSpot', () => {
  it('picks a free tile in front of the board, facing it', () => {
    const found = findBoardSpot(room(), { col: 6, row: 5 });
    expect(found).not.toBeNull();
    expect(found?.spot.row).toBe(2);
    expect(found?.spot.dir).toBe(Direction.UP);
    expect([3, 4]).toContain(found?.spot.col);
  });

  it('returns null without a whiteboard', () => {
    expect(findBoardSpot(room(false), { col: 6, row: 5 })).toBeNull();
  });
});

describe('whiteboard errand', () => {
  it('does nothing before the planning delay', () => {
    const ch = seatedAgent();
    ch.currentTool = 'TodoWrite';
    run(ch, room(), PLANNING_ERRAND_DELAY_SEC - 0.5);
    expect(ch.errand).toBeNull();
    expect(ch.state).toBe(CharacterState.TYPE);
  });

  it('walks to the board after continuous planning and faces it', () => {
    const ch = seatedAgent();
    ch.currentTool = 'ExitPlanMode';
    const ctx = room();
    run(ch, ctx, PLANNING_ERRAND_DELAY_SEC + 0.5);
    expect(ch.errand).not.toBeNull();
    expect(ch.state).toBe(CharacterState.WALK);
    run(ch, ctx, 10);
    expect(ch.state).toBe(CharacterState.IDLE);
    expect(ch.tileRow).toBe(2);
    expect(ch.dir).toBe(Direction.UP);
    // Still owned by the errand while planning continues.
    expect(updateWhiteboardErrand(ch, 0.05, ctx)).toBe(true);
  });

  it('ends when other work starts, handing control back', () => {
    const ch = seatedAgent();
    ch.currentTool = 'TodoWrite';
    const ctx = room();
    run(ch, ctx, PLANNING_ERRAND_DELAY_SEC + 10);
    ch.currentTool = 'Edit';
    expect(updateWhiteboardErrand(ch, 0.05, ctx)).toBe(false);
    expect(ch.errand).toBeNull();
  });

  it('ends when the turn ends', () => {
    const ch = seatedAgent();
    ch.currentTool = 'TodoWrite';
    const ctx = room();
    run(ch, ctx, PLANNING_ERRAND_DELAY_SEC + 10);
    ch.isActive = false;
    expect(updateWhiteboardErrand(ch, 0.05, ctx)).toBe(false);
    expect(ch.errand).toBeNull();
  });

  it('stays in its chair when the office has no whiteboard', () => {
    const ch = seatedAgent();
    ch.currentTool = 'TodoWrite';
    run(ch, room(false), PLANNING_ERRAND_DELAY_SEC + 5);
    expect(ch.errand).toBeNull();
    expect(ch.state).toBe(CharacterState.TYPE);
  });

  it('a non-planning tool resets the planning timer', () => {
    const ch = seatedAgent();
    const ctx = room();
    ch.currentTool = 'TodoWrite';
    run(ch, ctx, PLANNING_ERRAND_DELAY_SEC - 0.5);
    ch.currentTool = 'Read';
    run(ch, ctx, 0.1);
    ch.currentTool = 'TodoWrite';
    run(ch, ctx, PLANNING_ERRAND_DELAY_SEC - 0.5);
    expect(ch.errand).toBeNull();
  });
});
