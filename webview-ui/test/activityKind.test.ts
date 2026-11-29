import { describe, expect, it } from 'vitest';

import { ACTIVITY_BUBBLE_SPRITES, BORDER, FILL } from '../src/office/sprites/activityBubbles.js';
import { classifyActivity } from '../src/office/toolUtils.js';

describe('classifyActivity', () => {
  it.each([
    ['TodoWrite', 'planning'],
    ['WebSearch', 'researching'],
    ['Read', 'researching'],
    ['Edit', 'coding'],
    ['Write', 'coding'],
    ['Bash', 'running'],
  ])('%s -> %s', (tool, kind) => {
    expect(classifyActivity(tool)).toBe(kind);
  });

  it('returns null for unknown or missing tools', () => {
    expect(classifyActivity('Task')).toBeNull();
    expect(classifyActivity(null)).toBeNull();
    expect(classifyActivity(undefined)).toBeNull();
  });
});

describe('activity bubble sprites', () => {
  it('are 11x13 and contain the glyph color', () => {
    for (const sprite of Object.values(ACTIVITY_BUBBLE_SPRITES)) {
      expect(sprite).toHaveLength(13);
      for (const row of sprite) expect(row).toHaveLength(11);
      expect(
        sprite.flat().filter((c) => c !== '' && c !== BORDER && c !== FILL).length,
      ).toBeGreaterThan(4);
    }
  });
});
