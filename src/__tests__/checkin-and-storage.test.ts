import { describe, expect, it } from 'vitest';
import { createSampleData } from '../data/sampleData';
import { isOverdue, markOverdueAsWaiting } from '../utils/checkin';
import { parseImport, serializeExport } from '../utils/storage';
import { getEmotionColor } from '../constants/taxonomy';
import type { MemoryNode } from '../types/constellation';

describe('overdue check-ins', () => {
  it('marks overdue possible plans as waiting and never as past', () => {
    const base = new Date('2026-12-30T12:00:00Z');
    const { nodes } = createSampleData(base);
    const { nodes: updated, changed, overdueNodes } = markOverdueAsWaiting(nodes, '2026-12-30');

    expect(changed).toBe(true);
    expect(overdueNodes).toHaveLength(1);
    expect(overdueNodes[0].id).toBe('sample_05');

    const sample05 = updated.find((n) => n.id === 'sample_05')!;
    expect(sample05.status).toBe('waiting');
    expect(sample05.status).not.toBe('past');
    expect(isOverdue(sample05, '2026-12-30')).toBe(true);
  });
});

describe('JSON export and import', () => {
  it('omits color on export and restores the exact map on import', () => {
    const base = new Date('2026-12-30T12:00:00Z');
    const { nodes, links } = createSampleData(base);

    const exported = serializeExport(nodes, links);
    const parsedRaw = JSON.parse(exported);
    expect(parsedRaw.nodes.every((n: Record<string, unknown>) => !('color' in n))).toBe(true);

    const imported = parseImport(exported);
    expect(imported.ok).toBe(true);
    if (!imported.ok) return;

    expect(imported.nodes).toHaveLength(nodes.length);
    expect(imported.links).toHaveLength(links.length);
    expect(imported.nodes[0]).toEqual(nodes[0]);
    expect(imported.links[0]).toEqual(links[0]);
  });

  it('normalizes emotion aliases and clamps out-of-range coordinates', () => {
    const raw = JSON.stringify({
      version: 1,
      nodes: [
        {
          id: 'idea_04',
          title: 'Quit job to focus on app',
          x: 240,
          y: -150,
          emotion: 'fear',
          intensity: 99,
          domains: ['Finance', 'Work/Study'],
          status: 'possible',
        },
      ],
      links: [],
    });

    const result = parseImport(raw);
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    const node: MemoryNode = result.nodes[0];
    expect(node.emotion).toBe('anxiety');
    expect(getEmotionColor(node.emotion)).toBe('#8B5CF6');
    expect(node.x).toBe(100);
    expect(node.y).toBe(-100);
    expect(node.intensity).toBe(10);
  });

  it('rejects invalid JSON with a readable error', () => {
    const result = parseImport('{ broken json');
    expect(result.ok).toBe(false);
  });

  it('imports fenced AI JSON using tempId/fromRef/toRef seamlessly in Data -> Restore', () => {
    const fenced = [
      'Here is your map:',
      '```json',
      JSON.stringify({
        nodes: [
          { tempId: 'n1', title: 'Old job', x: -50, y: -30, emotion: 'sadness', intensity: 7, domains: ['Work/Study'], status: 'past' },
          { tempId: 'n2', title: 'New path', x: 50, y: 60, emotion: 'joy', intensity: 8, domains: ['Work/Study'], status: 'possible' },
        ],
        links: [{ fromRef: 'n1', toRef: 'n2', type: 'led_to', reason: 'Prompted a change.' }],
      }),
      '```',
    ].join('\n');

    const result = parseImport(fenced);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nodes).toHaveLength(2);
    expect(result.links).toHaveLength(1);
    expect(result.links[0].fromId).toBe('n1');
    expect(result.links[0].toId).toBe('n2');
  });
});
