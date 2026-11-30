import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  PET_FLEE_MIN_TILES,
  PET_MEET_WAIT_SEC,
  PET_SOCIAL_COOLDOWN_SEC,
  PET_SOCIAL_HOLD_SEC,
} from '../src/constants.js';
import { createCharacter } from '../src/office/engine/characters.js';
import { createPet } from '../src/office/engine/petEntity.js';
import { type PetSocialContext, updatePetSocial } from '../src/office/engine/petSocial.js';
import type { Character, Pet } from '../src/office/types.js';
import { CharacterState, PetState, TileType } from '../src/office/types.js';

const SIZE = 20;

function room(): Pick<PetSocialContext, 'tileMap' | 'blockedTiles' | 'walkableTiles'> {
  const tileMap = Array.from({ length: SIZE }, () =>
    Array.from({ length: SIZE }, () => TileType.FLOOR_1),
  );
  const walkableTiles: Array<{ col: number; row: number }> = [];
  for (let r = 0; r < SIZE; r++)
    for (let c = 0; c < SIZE; c++) walkableTiles.push({ col: c, row: r });
  return { tileMap, blockedTiles: new Set(), walkableTiles };
}

function agentAt(id: number, col: number, row: number): Character {
  const ch = createCharacter(id, 0, null, null);
  ch.tileCol = col;
  ch.tileRow = row;
  return ch;
}

function petAt(id: string, col: number, row: number): Pet {
  return createPet(id, 0, col, row);
}

function ctxFor(pets: Pet[], agents: Character[]): PetSocialContext {
  return { pets, characters: new Map(agents.map((a) => [a.id, a])), ...room() };
}

function run(ctx: PetSocialContext, seconds: number): void {
  for (let t = 0; t < seconds; t += 0.05) for (const p of ctx.pets) updatePetSocial(p, 0.05, ctx);
}

const dist = (a: { tileCol: number; tileRow: number }, b: { tileCol: number; tileRow: number }) =>
  Math.abs(a.tileCol - b.tileCol) + Math.abs(a.tileRow - b.tileRow);

afterEach(() => vi.restoreAllMocks());

describe('pets reacting to agents', () => {
  it('goes to an agent that finished its turn and shows a heart', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const agent = agentAt(1, 8, 8);
    agent.bubbleType = 'waiting';
    const pet = petAt('p', 8, 12);
    const ctx = ctxFor([pet], [agent]);
    run(ctx, 3);
    expect(pet.social?.kind).toBe('celebrate');
    expect(dist(pet, agent)).toBe(1);
    expect(pet.bubbleType).toBe('heart');
  });

  it('does not react to an agent that is waiting for input', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const agent = agentAt(1, 8, 8);
    agent.bubbleType = 'waiting';
    agent.waitingAwaitingInput = true;
    const pet = petAt('p', 8, 10);
    run(ctxFor([pet], [agent]), 1);
    expect(pet.social).toBeNull();
  });

  it('runs away from an agent whose tool failed', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const agent = agentAt(1, 8, 8);
    agent.bubbleType = 'failure';
    const pet = petAt('p', 8, 10);
    const ctx = ctxFor([pet], [agent]);
    run(ctx, 1);
    expect(pet.social?.kind).toBe('flee');
    agent.bubbleType = null;
    run(ctx, 20);
    expect(pet.social).toBeNull();
    expect(dist(pet, agent)).toBeGreaterThanOrEqual(PET_FLEE_MIN_TILES);
  });

  it('keeps an agent company at the whiteboard until it leaves', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const agent = agentAt(1, 8, 8);
    agent.errand = { col: 8, row: 8, dir: 3 };
    agent.state = CharacterState.IDLE;
    const pet = petAt('p', 8, 12);
    const ctx = ctxFor([pet], [agent]);
    run(ctx, 10);
    expect(pet.social?.kind).toBe('companion');
    expect(dist(pet, agent)).toBe(1);
    run(ctx, PET_SOCIAL_HOLD_SEC + 5);
    expect(pet.social?.kind).toBe('companion'); // still there: the agent is still planning
    agent.errand = null;
    run(ctx, 0.2);
    expect(pet.social).toBeNull();
  });

  it('may ignore the event; then waits before looking again', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const agent = agentAt(1, 8, 8);
    agent.bubbleType = 'waiting';
    const pet = petAt('p', 8, 10);
    run(ctxFor([pet], [agent]), 1);
    expect(pet.social).toBeNull();
    expect(pet.socialCooldown).toBeGreaterThan(0);
  });

  it('ignores agents that are far away and helpers', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const far = agentAt(1, 0, 0);
    far.bubbleType = 'waiting';
    const helper = agentAt(2, 8, 10);
    helper.isSubagent = true;
    helper.bubbleType = 'waiting';
    const pet = petAt('p', 12, 12);
    run(ctxFor([pet], [far, helper]), 1);
    expect(pet.social).toBeNull();
  });

  it('does nothing when the agent disappears mid-walk', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const agent = agentAt(1, 8, 8);
    agent.bubbleType = 'waiting';
    const pet = petAt('p', 8, 13);
    const ctx = ctxFor([pet], [agent]);
    run(ctx, 0.2);
    expect(pet.social?.kind).toBe('celebrate');
    ctx.characters.clear();
    run(ctx, 0.2);
    expect(pet.social).toBeNull();
    expect(pet.state).toBe(PetState.IDLE);
  });
});

describe('pets meeting each other', () => {
  it('a close pet walks over to another, both hold with hearts, then part', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const a = petAt('a', 5, 5);
    const b = petAt('b', 9, 5);
    const ctx = ctxFor([a, b], []);
    run(ctx, 0.1);
    expect(a.social?.kind).toBe('meet-visit');
    expect(b.social?.kind).toBe('meet-host');
    run(ctx, 8);
    expect(dist(a, b)).toBe(1);
    expect(a.bubbleType).toBe('heart');
    expect(b.bubbleType).toBe('heart');
    run(ctx, PET_SOCIAL_HOLD_SEC + 1);
    expect(a.social).toBeNull();
    expect(b.social).toBeNull();
    expect(a.socialCooldown).toBeGreaterThan(0);
  });

  it('pets far apart do not meet', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const a = petAt('a', 1, 1);
    const b = petAt('b', 15, 15);
    run(ctxFor([a, b], []), 2);
    expect(a.social).toBeNull();
    expect(b.social).toBeNull();
  });

  it('after meeting they cool down and do not re-meet right away', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const a = petAt('a', 5, 5);
    const b = petAt('b', 9, 5);
    const ctx = ctxFor([a, b], []);
    run(ctx, 20);
    expect(a.social).toBeNull();
    run(ctx, 1);
    expect(a.social).toBeNull();
    expect(a.socialCooldown).toBeLessThanOrEqual(PET_SOCIAL_COOLDOWN_SEC);
  });

  it('a host whose visitor never comes gives up', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const a = petAt('a', 5, 5);
    const b = petAt('b', 9, 5);
    const ctx = ctxFor([a, b], []);
    run(ctx, 0.1);
    // Visitor is pulled out of the interaction.
    a.social = null;
    a.socialCooldown = 100;
    run(ctx, 0.2);
    expect(b.social).toBeNull();
    expect(PET_MEET_WAIT_SEC).toBeGreaterThan(0);
  });
});
