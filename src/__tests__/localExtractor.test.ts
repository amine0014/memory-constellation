import { describe, expect, it } from 'vitest';
import { extractConstellationLocally } from '../utils/localExtractor';

describe('extractConstellationLocally', () => {
  it('extracts clamped proposed nodes and links without a color property', () => {
    const res = extractConstellationLocally(
      '- Left my stressful agency job last year.\n- Building an exciting app prototype right now.\n- Planning to save more money before launching next year.',
      '2026-12-30',
    );

    expect(res.safetyStop).toBe(false);
    expect(res.proposedNodes.length).toBeGreaterThanOrEqual(2);
    expect(res.proposedNodes.every((n) => !('color' in n))).toBe(true);
    expect(res.proposedNodes.every((n) => n.x >= -100 && n.x <= 100 && n.y >= -100 && n.y <= 100)).toBe(true);
    expect(res.proposedNodes.every((n) => n.intensity >= 1 && n.intensity <= 10)).toBe(true);
    expect(res.proposedLinks.length).toBeGreaterThanOrEqual(1);
  });

  it('triggers safetyStop immediately on self-harm cues', () => {
    const res = extractConstellationLocally('I want to hurt myself tonight.');
    expect(res.safetyStop).toBe(true);
    expect(res.proposedNodes).toHaveLength(0);
  });
});
