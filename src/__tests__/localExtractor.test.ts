import { describe, expect, it } from 'vitest';
import { extractConstellationLocally, hasStructuredAiJson } from '../utils/localExtractor';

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

  it('parses fenced JSON replies from ChatGPT/Claude/Gemini with clamping and no color field', () => {
    const aiReply = [
      'Here is your map:',
      '```json',
      JSON.stringify({
        nodes: [
          {
            tempId: 'n1',
            title: 'Finished degree',
            note: 'Proud milestone',
            x: -140,
            y: 80,
            emotion: 'joy',
            intensity: 12,
            domains: ['Work/Study'],
            status: 'past',
            color: '#FFFFFF',
          },
          {
            tempId: 'n2',
            title: 'Start freelance studio',
            note: 'Considering next quarter',
            x: 60,
            y: 45,
            emotion: 'fear',
            intensity: 8,
            domains: ['Finance', 'Work/Study'],
            status: 'possible',
            checkInDate: '2027-02-01',
          },
        ],
        links: [
          { fromRef: 'n1', toRef: 'n2', type: 'led_to', reason: 'Degree built confidence.' },
        ],
      }),
      '```',
    ].join('\n');

    const res = extractConstellationLocally(aiReply);
    expect(res.safetyStop).toBe(false);
    expect(res.proposedNodes).toHaveLength(2);
    expect(res.proposedNodes[0].x).toBe(-100);
    expect(res.proposedNodes[0].intensity).toBe(10);
    expect('color' in res.proposedNodes[0]).toBe(false);
    expect(res.proposedNodes[1].emotion).toBe('anxiety');
    expect(res.proposedNodes[1].checkInDate).toBe('2027-02-01');
    expect(res.proposedLinks).toHaveLength(1);
    expect(res.proposedLinks[0].type).toBe('led_to');
    expect(hasStructuredAiJson(aiReply)).toBe(true);
    expect(hasStructuredAiJson('just a normal chat message')).toBe(false);
  });

  it('repairs messy mobile AI JSON (smart quotes, comments, trailing commas, aliases, top-level arrays)', () => {
    const messy = [
      'Sure! Here is your map {based on our chats}:',
      '```json',
      '{',
      '  // past milestone',
      '  “nodes”: [',
      '    { “id”: “a”, “name”: “Moved city”, “description”: “Fresh start”, “time”: -40, “impact”: 55, “feeling”: “calm”, “strength”: 7, “domain”: “Family, Work/Study”, },',
      '    { “id”: “b”, “title”: “Build portfolio”, “x”: 35, “y”: 65, “emotion”: “excitement”, “domains”: [“Work/Study”], },',
      '  ],',
      '  “links”: [',
      '    { “from”: “a”, “to”: “b”, “type”: “led_to”, “reason”: “New energy”, },',
      '  ],',
      '}',
      '```',
    ].join('\n');

    const res = extractConstellationLocally(messy);
    expect(res.safetyStop).toBe(false);
    expect(res.proposedNodes).toHaveLength(2);
    expect(res.proposedNodes[0].title).toBe('Moved city');
    expect(res.proposedNodes[0].domains).toEqual(['Family', 'Work/Study']);
    expect(res.proposedNodes[1].emotion).toBe('joy');
    expect(res.proposedLinks).toHaveLength(1);
    expect(res.proposedLinks[0].fromRef).toBe('a');

    // Also accept top-level JSON array
    const arr = extractConstellationLocally('[{"title":"Solo goal","x":50,"y":60,"emotion":"joy","intensity":7}]');
    expect(arr.proposedNodes).toHaveLength(1);
    expect(arr.proposedNodes[0].title).toBe('Solo goal');
  });
});
