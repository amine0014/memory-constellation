import { describe, expect, it } from 'vitest';
import { blendHexColor, computeNodeFade, getDisplayedOrbColor } from '../utils/fade';
import type { MemoryNode } from '../types/constellation';

function makeNode(overrides: Partial<MemoryNode>): MemoryNode {
  return {
    id: 'n1',
    title: 'Test idea',
    note: '',
    x: 40,
    y: 20,
    emotion: 'joy',
    secondaryEmotion: null,
    intensity: 6,
    domains: ['Work/Study'],
    status: 'possible',
    checkInDate: null,
    answers: [],
    createdAt: '2026-12-30T10:00:00.000Z',
    updatedAt: '2026-12-30T10:00:00.000Z',
    ...overrides,
  };
}

describe('computeNodeFade', () => {
  const now = new Date('2026-12-30T12:00:00.000Z');

  it('never fades completed past memories or active present nodes', () => {
    expect(computeNodeFade(makeNode({ status: 'past', checkInDate: '2026-01-01' }), now).factor).toBe(0);
    expect(computeNodeFade(makeNode({ status: 'present', updatedAt: '2025-01-01T00:00:00.000Z' }), now).factor).toBe(0);
  });

  it('darkens overdue waiting/possible ideas monotonically toward black', () => {
    const overdue5 = computeNodeFade(
      makeNode({ status: 'waiting', checkInDate: '2026-12-25' }),
      now,
    );
    const overdue20 = computeNodeFade(
      makeNode({ status: 'waiting', checkInDate: '2026-12-10' }),
      now,
    );
    const overdue60 = computeNodeFade(
      makeNode({ status: 'waiting', checkInDate: '2026-10-31' }),
      now,
    );

    expect(overdue5.factor).toBeGreaterThan(0);
    expect(overdue20.factor).toBeGreaterThan(overdue5.factor);
    expect(overdue60.factor).toBeGreaterThan(overdue20.factor);
    expect(overdue60.factor).toBeLessThanOrEqual(0.98);
    expect(overdue5.reason).toContain('overdue');
  });

  it('gradually fades forgotten possible ideas without a check-in date after 14 days', () => {
    const fresh = computeNodeFade(makeNode({ updatedAt: '2026-12-20T00:00:00.000Z' }), now);
    const dormant = computeNodeFade(makeNode({ updatedAt: '2026-11-15T00:00:00.000Z' }), now);

    expect(fresh.factor).toBe(0);
    expect(dormant.factor).toBeGreaterThan(0.3);
    expect(dormant.reason).toContain('untouched');
  });

  it('immediately darkens dropped ideas and reaches full black after 30+ days', () => {
    const justDropped = computeNodeFade(
      makeNode({ status: 'dropped', updatedAt: '2026-12-30T10:00:00.000Z' }),
      now,
    );
    const oldDropped = computeNodeFade(
      makeNode({ status: 'dropped', updatedAt: '2026-11-01T10:00:00.000Z' }),
      now,
    );

    expect(justDropped.factor).toBeGreaterThanOrEqual(0.65);
    expect(oldDropped.factor).toBe(1);
    expect(oldDropped.reason).toContain('Dropped');
  });

  it('blends derived emotion hex colors smoothly toward obsidian black', () => {
    expect(blendHexColor('#FFC107', '#09090b', 0)).toBe('#ffc107');
    expect(blendHexColor('#FFC107', '#09090b', 1)).toBe('#09090b');

    const faded = getDisplayedOrbColor(
      makeNode({ status: 'dropped', emotion: 'joy', updatedAt: '2026-11-01T00:00:00.000Z' }),
      now,
    );
    expect(faded.color).toBe('#09090b');
  });
});
