import { describe, expect, it } from 'vitest';
import {
  DEFAULT_FILTERS,
  computeClusters,
  computeInsights,
  computeLifeBalance,
  filterNodes,
} from '../utils/analytics';
import { createSampleData } from '../data/sampleData';
import type { MemoryLink, MemoryNode } from '../types/constellation';

function makeNode(overrides: Partial<MemoryNode>): MemoryNode {
  const now = '2026-12-30T10:00:00.000Z';
  return {
    id: 'n1',
    title: 'Test node',
    note: '',
    x: 0,
    y: 0,
    emotion: 'calm',
    secondaryEmotion: null,
    intensity: 5,
    domains: ['Work/Study'],
    status: 'present',
    checkInDate: null,
    answers: [],
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

describe('computeLifeBalance', () => {
  it('splits multi-domain node intensity equally among its domains', () => {
    const nodes: MemoryNode[] = [
      makeNode({ id: 'a', intensity: 8, domains: ['Finance', 'Work/Study'] }), // 4 each
      makeNode({ id: 'b', intensity: 4, domains: ['Finance'] }), // +4 Finance
      makeNode({ id: 'c', intensity: 6, domains: ['Family'], status: 'dropped' }), // ignored
    ];

    const balance = computeLifeBalance(nodes);
    expect(balance.totalIntensity).toBe(12);

    const finance = balance.entries.find((e) => e.domain === 'Finance')!;
    const work = balance.entries.find((e) => e.domain === 'Work/Study')!;
    const family = balance.entries.find((e) => e.domain === 'Family')!;

    expect(finance.intensity).toBe(8);
    expect(finance.percentage).toBeCloseTo(66.7, 1);
    expect(work.intensity).toBe(4);
    expect(work.percentage).toBeCloseTo(33.3, 1);
    expect(family.intensity).toBe(0);
  });
});

describe('filterNodes', () => {
  it('filters immediately by domain, emotion, time, dropped, and search', () => {
    const { nodes } = createSampleData(new Date('2026-12-30T12:00:00Z'));

    const finance = filterNodes(nodes, { ...DEFAULT_FILTERS, domains: ['Finance'] });
    expect(finance.map((n) => n.id)).toEqual(['sample_02', 'sample_idea_04', 'sample_05']);

    const joy = filterNodes(nodes, { ...DEFAULT_FILTERS, emotions: ['joy'] });
    // Matches primary joy AND secondary joy (sample_idea_04)
    expect(joy.map((n) => n.id)).toContain('sample_03');
    expect(joy.map((n) => n.id)).toContain('sample_06');
    expect(joy.map((n) => n.id)).toContain('sample_idea_04');

    const past = filterNodes(nodes, { ...DEFAULT_FILTERS, time: 'past' });
    expect(past.map((n) => n.id)).toEqual(['sample_01', 'sample_02']);

    const search = filterNodes(nodes, { ...DEFAULT_FILTERS, search: 'agency' });
    expect(search.map((n) => n.id)).toEqual(['sample_01']);
  });
});

describe('computeClusters', () => {
  it('groups connected nodes and highlights conflicts first', () => {
    const { nodes, links } = createSampleData(new Date('2026-12-30T12:00:00Z'));
    const clusters = computeClusters(nodes, links);

    expect(clusters).toHaveLength(1);
    expect(clusters[0].nodes).toHaveLength(5);
    expect(clusters[0].hasConflicts).toBe(true);
    expect(clusters[0].conflictLinks).toHaveLength(1);
    expect(clusters[0].conflictLinks[0].fromId).toBe('sample_05');
  });
});

describe('computeInsights', () => {
  it('cites nodes and separates recorded facts from inferred analysis', () => {
    const { nodes, links } = createSampleData(new Date('2026-12-30T12:00:00Z'));
    const target = nodes.find((n) => n.id === 'sample_idea_04')!;
    const insight = computeInsights({ type: 'node', node: target }, nodes, links);

    expect(insight.safetyStop).toBe(false);
    expect(insight.citedNodes.some((c) => c.id === 'sample_idea_04')).toBe(true);
    expect(insight.recorded.length).toBeGreaterThan(0);
    expect(insight.inferred.tradeOffs.length).toBeGreaterThan(0);
    expect(insight.inferred.relatedPast.length).toBeGreaterThan(0);
    expect(insight.inferred.unknowns.length).toBeGreaterThan(0);
    expect(insight.inferred.nextStep.text.length).toBeGreaterThan(10);
  });

  it('stops analysis immediately when self-harm text is present', () => {
    const risky = makeNode({
      id: 'risk_1',
      title: 'Overwhelmed',
      note: 'I feel like I want to hurt myself tonight.',
    });
    const insight = computeInsights({ type: 'node', node: risky }, [risky], [] as MemoryLink[]);
    expect(insight.safetyStop).toBe(true);
    expect(insight.recorded).toHaveLength(0);
  });
});
