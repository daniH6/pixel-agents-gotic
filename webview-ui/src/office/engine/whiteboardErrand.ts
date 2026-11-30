import { PLANNING_ERRAND_DELAY_SEC, WALK_FRAME_DURATION_SEC } from '../../constants.js';
import { findPath, isWalkable } from '../layout/tileMap.js';
import { classifyActivity } from '../toolUtils.js';
import type { Character, PlacedFurniture, TileType as TileTypeVal } from '../types.js';
import { CharacterState, Direction } from '../types.js';
import { stepAlongPath, tileCenter } from './characters.js';

/** Furniture type of the board an agent walks to while planning. */
export const WHITEBOARD_TYPE = 'WHITEBOARD';

interface Footprint {
  footprintW: number;
  footprintH: number;
}

export interface ErrandContext {
  furniture: PlacedFurniture[];
  getEntry: (type: string) => Footprint | undefined;
  tileMap: TileTypeVal[][];
  blockedTiles: Set<string>;
}

type Spot = { col: number; row: number; dir: Direction };

/** The walkable tile next to a whiteboard that is closest to `from` by path, facing the board. */
export function findBoardSpot(
  ctx: ErrandContext,
  from: { col: number; row: number },
): { spot: Spot; path: Array<{ col: number; row: number }> } | null {
  let best: { spot: Spot; path: Array<{ col: number; row: number }> } | null = null;

  for (const item of ctx.furniture) {
    if (item.type !== WHITEBOARD_TYPE) continue;
    const entry = ctx.getEntry(item.type);
    if (!entry) continue;

    for (let dr = 0; dr < entry.footprintH; dr++) {
      for (let dc = 0; dc < entry.footprintW; dc++) {
        const boardCol = item.col + dc;
        const boardRow = item.row + dr;
        // Each neighbour of a board tile, and the way it faces to look at that tile.
        const neighbours: Spot[] = [
          { col: boardCol, row: boardRow + 1, dir: Direction.UP },
          { col: boardCol, row: boardRow - 1, dir: Direction.DOWN },
          { col: boardCol - 1, row: boardRow, dir: Direction.RIGHT },
          { col: boardCol + 1, row: boardRow, dir: Direction.LEFT },
        ];
        for (const spot of neighbours) {
          if (!isWalkable(spot.col, spot.row, ctx.tileMap, ctx.blockedTiles)) continue;
          const path =
            spot.col === from.col && spot.row === from.row
              ? []
              : findPath(from.col, from.row, spot.col, spot.row, ctx.tileMap, ctx.blockedTiles);
          if (path.length === 0 && !(spot.col === from.col && spot.row === from.row)) continue;
          if (!best || path.length < best.path.length) best = { spot, path };
        }
      }
    }
  }
  return best;
}

/**
 * Whiteboard errand for one frame. An agent that has been planning for
 * PLANNING_ERRAND_DELAY_SEC walks to a whiteboard and stands facing it until it
 * starts other work or its turn ends. Returns true while the errand owns the
 * character this frame (the normal state machine is skipped); on the frame it
 * ends, the errand is cleared and the normal machine takes over from where the
 * character stands, which sends an active agent back to its chair.
 */
export function updateWhiteboardErrand(ch: Character, dt: number, ctx: ErrandContext): boolean {
  const kind = ch.isActive ? classifyActivity(ch.currentTool) : null;
  const planning = kind === 'planning';

  if (!ch.errand) {
    ch.planningSec = planning ? ch.planningSec + dt : 0;
    if (ch.planningSec < PLANNING_ERRAND_DELAY_SEC) return false;
    // Only leave a chair the agent is sitting in; otherwise try again next frame.
    if (ch.state !== CharacterState.TYPE) return false;
    ch.planningSec = 0;
    const found = findBoardSpot(ctx, { col: ch.tileCol, row: ch.tileRow });
    if (!found) return false;
    ch.errand = found.spot;
    ch.path = found.path;
    ch.moveProgress = 0;
    ch.state = found.path.length > 0 ? CharacterState.WALK : CharacterState.IDLE;
    ch.frame = 0;
    ch.frameTimer = 0;
    return true;
  }

  // Errand over: other work started, or the turn ended.
  if (!ch.isActive || (kind !== null && !planning)) {
    ch.errand = null;
    return false;
  }

  if (ch.state === CharacterState.WALK && ch.path.length > 0) {
    ch.frameTimer += dt;
    if (ch.frameTimer >= WALK_FRAME_DURATION_SEC) {
      ch.frameTimer -= WALK_FRAME_DURATION_SEC;
      ch.frame = (ch.frame + 1) % 4;
    }
    stepAlongPath(ch, dt);
    return true;
  }

  // Arrived (or nothing to walk): stand at the board facing it.
  const center = tileCenter(ch.tileCol, ch.tileRow);
  ch.x = center.x;
  ch.y = center.y;
  ch.path = [];
  ch.moveProgress = 0;
  ch.state = CharacterState.IDLE;
  ch.dir = ch.errand.dir;
  ch.frame = 0;
  return true;
}
