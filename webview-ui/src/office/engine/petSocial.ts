import {
  PET_FLEE_MAX_TILES,
  PET_FLEE_MIN_TILES,
  PET_MEET_RADIUS_TILES,
  PET_MEET_RATE_PER_SEC,
  PET_MEET_WAIT_SEC,
  PET_REACT_CHANCE,
  PET_REACT_RADIUS_TILES,
  PET_REACT_RETRY_SEC,
  PET_SOCIAL_COOLDOWN_SEC,
  PET_SOCIAL_HOLD_SEC,
  PET_SOCIAL_MAX_SEC,
  PET_WANDER_PAUSE_MAX_SEC,
  PET_WANDER_PAUSE_MIN_SEC,
  WAITING_BUBBLE_DURATION_SEC,
} from '../../constants.js';
import { findPath } from '../layout/tileMap.js';
import type { Character, Pet, PetSocialKind, TileType as TileTypeVal } from '../types.js';
import { CharacterState, PetState } from '../types.js';
import {
  directionBetween,
  findAdjacentTile,
  manhattanDistance,
  movePetAlongPath,
  tileCenter,
  updateIdleAnimation,
  updateWalkAnimation,
} from './petEntity.js';

export interface PetSocialContext {
  pets: Pet[];
  characters: Map<number, Character>;
  walkableTiles: Array<{ col: number; row: number }>;
  tileMap: TileTypeVal[][];
  blockedTiles: Set<string>;
}

type Tile = { col: number; row: number };

const RECALC_INTERVAL_SEC = 0.5;

/** Agents a pet can react to: real agents, not helpers or ones being despawned. */
function isReactable(ch: Character): boolean {
  return !ch.isSubagent && ch.matrixEffect !== 'despawn';
}

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function standStill(pet: Pet): void {
  const center = tileCenter(pet.tileCol, pet.tileRow);
  pet.x = center.x;
  pet.y = center.y;
  pet.path = [];
  pet.moveProgress = 0;
  pet.state = PetState.IDLE;
  pet.frame = 0;
  pet.frameTimer = 0;
}

/** End an interaction and hand the pet back to its normal behaviour. */
function endSocial(pet: Pet, cooldown: number): void {
  pet.social = null;
  pet.socialCooldown = cooldown;
  pet.followTargetId = null;
  pet.wanderTimer = randomRange(PET_WANDER_PAUSE_MIN_SEC, PET_WANDER_PAUSE_MAX_SEC);
  standStill(pet);
}

function showHeart(pet: Pet): void {
  if (pet.bubbleType !== null) return;
  pet.bubbleType = 'heart';
  pet.bubbleTimer = WAITING_BUBBLE_DURATION_SEC;
}

function faceIfNextTo(pet: Pet, target: Tile): void {
  if (manhattanDistance(pet.tileCol, pet.tileRow, target.col, target.row) === 1) {
    pet.dir = directionBetween(pet.tileCol, pet.tileRow, target.col, target.row);
  }
}

function walkAlongPath(pet: Pet, dt: number): void {
  pet.state = PetState.WALK;
  updateWalkAnimation(pet, dt);
  movePetAlongPath(pet, dt);
}

/** Walk next to `target`. 'arrived' once beside it and settled on a tile. */
function approach(
  pet: Pet,
  dt: number,
  target: Tile,
  ctx: PetSocialContext,
): 'arrived' | 'walking' | 'blocked' {
  const dist = manhattanDistance(pet.tileCol, pet.tileRow, target.col, target.row);
  if (dist <= 1 && pet.moveProgress === 0) {
    standStill(pet);
    faceIfNextTo(pet, target);
    return 'arrived';
  }
  pet.followRecalcTimer -= dt;
  const needPath = pet.path.length === 0 || pet.followRecalcTimer <= 0;
  if (needPath && pet.moveProgress === 0) {
    const adj = findAdjacentTile(
      { tileCol: target.col, tileRow: target.row },
      ctx.tileMap,
      ctx.blockedTiles,
    );
    if (!adj) return 'blocked';
    const path = findPath(
      pet.tileCol,
      pet.tileRow,
      adj.col,
      adj.row,
      ctx.tileMap,
      ctx.blockedTiles,
    );
    if (path.length === 0) return 'blocked';
    pet.path = path;
    pet.followRecalcTimer = RECALC_INTERVAL_SEC;
  }
  walkAlongPath(pet, dt);
  return 'walking';
}

/** Walk to an exact tile. */
function walkTo(
  pet: Pet,
  dt: number,
  goal: Tile,
  ctx: PetSocialContext,
): 'arrived' | 'walking' | 'blocked' {
  if (pet.tileCol === goal.col && pet.tileRow === goal.row && pet.moveProgress === 0) {
    standStill(pet);
    return 'arrived';
  }
  if (pet.path.length === 0 && pet.moveProgress === 0) {
    const path = findPath(
      pet.tileCol,
      pet.tileRow,
      goal.col,
      goal.row,
      ctx.tileMap,
      ctx.blockedTiles,
    );
    if (path.length === 0) return 'blocked';
    pet.path = path;
  }
  walkAlongPath(pet, dt);
  return 'walking';
}

function begin(
  pet: Pet,
  kind: PetSocialKind,
  fields: { partnerId?: string; agentId?: number; goal?: Tile },
): void {
  pet.social = {
    kind,
    partnerId: fields.partnerId ?? null,
    agentId: fields.agentId ?? null,
    elapsed: 0,
    held: null,
    goal: fields.goal ?? null,
  };
  pet.path = [];
  pet.moveProgress = 0;
  pet.followTargetId = null;
  pet.followRecalcTimer = 0;
}

/** Pick a tile well away from `from`, within reach of the pet. */
function pickFleeTile(pet: Pet, from: Tile, ctx: PetSocialContext): Tile | null {
  const options = ctx.walkableTiles.filter(
    (t) =>
      manhattanDistance(t.col, t.row, from.col, from.row) >= PET_FLEE_MIN_TILES &&
      manhattanDistance(t.col, t.row, pet.tileCol, pet.tileRow) <= PET_FLEE_MAX_TILES,
  );
  return options.length > 0 ? options[Math.floor(Math.random() * options.length)] : null;
}

/** Look for something that makes an idle pet want to do something. */
function tryStart(pet: Pet, dt: number, ctx: PetSocialContext): boolean {
  // Agent events first: a failed tool, a finished turn, an agent planning at a whiteboard.
  let failing: Character | null = null;
  let celebrating: Character | null = null;
  let planning: Character | null = null;
  for (const ch of ctx.characters.values()) {
    if (!isReactable(ch)) continue;
    if (
      manhattanDistance(pet.tileCol, pet.tileRow, ch.tileCol, ch.tileRow) > PET_REACT_RADIUS_TILES
    )
      continue;
    if (ch.bubbleType === 'failure') failing ??= ch;
    else if (ch.bubbleType === 'waiting' && !ch.waitingAwaitingInput) celebrating ??= ch;
    else if (ch.errand && ch.isActive && ch.state === CharacterState.IDLE) planning ??= ch;
  }
  const noticed = failing ?? celebrating ?? planning;
  if (noticed) {
    if (Math.random() >= PET_REACT_CHANCE) {
      pet.socialCooldown = PET_REACT_RETRY_SEC;
      return false;
    }
    if (noticed === failing) {
      const goal = pickFleeTile(pet, { col: noticed.tileCol, row: noticed.tileRow }, ctx);
      if (!goal) return false;
      begin(pet, 'flee', { agentId: noticed.id, goal });
    } else {
      begin(pet, noticed === celebrating ? 'celebrate' : 'companion', { agentId: noticed.id });
    }
    return true;
  }

  // Another pet close by: go and say hello.
  for (const other of ctx.pets) {
    if (other === pet || other.social || other.state !== PetState.IDLE || other.socialCooldown > 0)
      continue;
    if (
      manhattanDistance(pet.tileCol, pet.tileRow, other.tileCol, other.tileRow) >
      PET_MEET_RADIUS_TILES
    )
      continue;
    if (Math.random() >= PET_MEET_RATE_PER_SEC * dt) return false;
    begin(pet, 'meet-visit', { partnerId: other.id });
    begin(other, 'meet-host', { partnerId: pet.id });
    return true;
  }
  return false;
}

/**
 * Pet social behaviour for one frame: pets greeting each other, and reacting to
 * agents (celebrating a finished turn, running from a failure, keeping an agent
 * company at the whiteboard). Returns true while the pet is busy with one, in
 * which case the normal pet FSM is skipped this frame; ending an interaction
 * hands the pet back to it.
 */
export function updatePetSocial(pet: Pet, dt: number, ctx: PetSocialContext): boolean {
  pet.socialCooldown = Math.max(0, pet.socialCooldown - dt);
  const soc = pet.social;

  if (!soc) {
    if (pet.state !== PetState.IDLE || pet.socialCooldown > 0) return false;
    if (!tryStart(pet, dt, ctx)) return false;
    return true;
  }

  soc.elapsed += dt;
  if (soc.elapsed >= PET_SOCIAL_MAX_SEC) {
    endSocial(pet, PET_SOCIAL_COOLDOWN_SEC);
    return true;
  }

  const agent = soc.agentId !== null ? ctx.characters.get(soc.agentId) : undefined;
  const partner = soc.partnerId !== null ? ctx.pets.find((p) => p.id === soc.partnerId) : undefined;

  switch (soc.kind) {
    case 'flee': {
      const goal = soc.goal;
      if (!goal || walkTo(pet, dt, goal, ctx) !== 'walking')
        endSocial(pet, PET_SOCIAL_COOLDOWN_SEC);
      return true;
    }

    case 'meet-host': {
      // Wait where it is for the visitor; hold once they are beside it.
      if (!partner || partner.social?.partnerId !== pet.id) {
        endSocial(pet, PET_SOCIAL_COOLDOWN_SEC);
        return true;
      }
      if (soc.held === null) {
        updateIdleAnimation(pet, dt);
        const near =
          manhattanDistance(pet.tileCol, pet.tileRow, partner.tileCol, partner.tileRow) <= 1 &&
          partner.moveProgress === 0;
        if (near) {
          soc.held = 0;
          faceIfNextTo(pet, { col: partner.tileCol, row: partner.tileRow });
          showHeart(pet);
        } else if (soc.elapsed >= PET_MEET_WAIT_SEC) {
          endSocial(pet, PET_SOCIAL_COOLDOWN_SEC);
        }
        return true;
      }
      updateIdleAnimation(pet, dt);
      soc.held += dt;
      if (soc.held >= PET_SOCIAL_HOLD_SEC) endSocial(pet, PET_SOCIAL_COOLDOWN_SEC);
      return true;
    }

    case 'meet-visit':
    case 'celebrate':
    case 'companion': {
      const targetTile: Tile | null =
        soc.kind === 'meet-visit'
          ? partner
            ? { col: partner.tileCol, row: partner.tileRow }
            : null
          : agent
            ? { col: agent.tileCol, row: agent.tileRow }
            : null;
      if (!targetTile) {
        endSocial(pet, PET_SOCIAL_COOLDOWN_SEC);
        return true;
      }
      if (soc.held === null) {
        const result = approach(pet, dt, targetTile, ctx);
        if (result === 'blocked') endSocial(pet, PET_SOCIAL_COOLDOWN_SEC);
        else if (result === 'arrived') {
          soc.held = 0;
          showHeart(pet);
        }
        return true;
      }
      updateIdleAnimation(pet, dt);
      soc.held += dt;
      // A companion stays while the agent is still at the whiteboard; the others for a moment.
      const over =
        soc.kind === 'companion'
          ? !agent || !agent.errand || !agent.isActive
          : soc.held >= PET_SOCIAL_HOLD_SEC;
      if (over) endSocial(pet, PET_SOCIAL_COOLDOWN_SEC);
      return true;
    }
  }
}
