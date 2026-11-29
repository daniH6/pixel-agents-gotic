import { describe, expect, it } from 'vitest';

import { FAILURE_BUBBLE_DURATION_SEC, THINKING_BUBBLE_DELAY_SEC } from '../src/constants.js';
import { OfficeState } from '../src/office/engine/officeState.js';

function officeWithAgent(): OfficeState {
  const os = new OfficeState();
  os.addAgent(1, undefined, undefined, undefined, true);
  return os;
}

/** Advance the office `seconds` in 50 ms steps. */
function run(os: OfficeState, seconds: number): void {
  for (let t = 0; t < seconds; t += 0.05) os.update(0.05);
}

describe('failure bubble', () => {
  it('shows the red X, then clears itself after its duration', () => {
    const os = officeWithAgent();
    os.showFailureBubble(1);
    expect(os.characters.get(1)?.bubbleType).toBe('failure');
    run(os, FAILURE_BUBBLE_DURATION_SEC + 0.3);
    expect(os.characters.get(1)?.bubbleType).toBeNull();
  });

  it('replaces a lingering permission prompt (the tool already ran)', () => {
    const os = officeWithAgent();
    os.showPermissionBubble(1);
    os.showFailureBubble(1);
    expect(os.characters.get(1)?.bubbleType).toBe('failure');
  });

  it('turn end after a failed tool shows the red X, not the green check', () => {
    const os = officeWithAgent();
    os.showPermissionBubble(1);
    os.showFailureBubble(1);
    run(os, FAILURE_BUBBLE_DURATION_SEC + 0.3);
    os.showWaitingBubble(1);
    expect(os.characters.get(1)?.bubbleType).toBe('failure');
  });

  it('turn end after a new successful tool shows the green check', () => {
    const os = officeWithAgent();
    os.showFailureBubble(1);
    os.setAgentTool(1, 'Read');
    os.showWaitingBubble(1);
    expect(os.characters.get(1)?.bubbleType).toBe('waiting');
  });

  it('turn end awaiting input keeps the input bubble even after a failure', () => {
    const os = officeWithAgent();
    os.showFailureBubble(1);
    os.showWaitingBubble(1, true);
    expect(os.characters.get(1)?.bubbleType).toBe('waiting');
  });

  it('does not cover a finished-turn bubble', () => {
    const os = officeWithAgent();
    os.showWaitingBubble(1);
    os.showFailureBubble(1);
    expect(os.characters.get(1)?.bubbleType).toBe('waiting');
  });

  it('is dismissed by a click with a quick fade', () => {
    const os = officeWithAgent();
    os.showFailureBubble(1);
    os.dismissBubble(1);
    run(os, 0.5);
    expect(os.characters.get(1)?.bubbleType).toBeNull();
  });
});

describe('thinking bubble', () => {
  it('appears only after the delay, while the agent is active between tools', () => {
    const os = officeWithAgent();
    os.setAgentActive(1, true);
    os.setAgentBetweenTools(1, true);
    run(os, THINKING_BUBBLE_DELAY_SEC - 0.3);
    expect(os.characters.get(1)?.bubbleType).toBeNull();
    run(os, 0.6);
    expect(os.characters.get(1)?.bubbleType).toBe('thinking');
  });

  it('goes away as soon as a tool starts again', () => {
    const os = officeWithAgent();
    os.setAgentActive(1, true);
    os.setAgentBetweenTools(1, true);
    run(os, THINKING_BUBBLE_DELAY_SEC + 0.3);
    expect(os.characters.get(1)?.bubbleType).toBe('thinking');
    os.setAgentBetweenTools(1, false);
    expect(os.characters.get(1)?.bubbleType).toBeNull();
  });

  it('never shows for an agent that is not active', () => {
    const os = officeWithAgent();
    os.setAgentActive(1, false);
    os.setAgentBetweenTools(1, true);
    run(os, THINKING_BUBBLE_DELAY_SEC + 1);
    expect(os.characters.get(1)?.bubbleType).toBeNull();
  });

  it('does not replace a permission prompt', () => {
    const os = officeWithAgent();
    os.setAgentActive(1, true);
    os.showPermissionBubble(1);
    os.setAgentBetweenTools(1, true);
    run(os, THINKING_BUBBLE_DELAY_SEC + 1);
    expect(os.characters.get(1)?.bubbleType).toBe('permission');
  });

  it('a failure replaces the thinking bubble, which is not restored mid-failure', () => {
    const os = officeWithAgent();
    os.setAgentActive(1, true);
    os.setAgentBetweenTools(1, true);
    run(os, THINKING_BUBBLE_DELAY_SEC + 0.3);
    os.showFailureBubble(1);
    expect(os.characters.get(1)?.bubbleType).toBe('failure');
    run(os, 0.5);
    expect(os.characters.get(1)?.bubbleType).toBe('failure');
  });
});
