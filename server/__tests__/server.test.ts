import { afterEach, describe, expect, it } from 'vitest';
import { createApiServer } from '../index.mjs';

let activeServer: ReturnType<typeof createApiServer> | null = null;

async function startTestServer(env: Record<string, string>) {
  activeServer = createApiServer({ env });
  await new Promise<void>((resolve) => activeServer!.listen(0, '127.0.0.1', resolve));
  const address = activeServer.address();
  if (!address || typeof address === 'string') throw new Error('Expected TCP address');
  return `http://127.0.0.1:${address.port}`;
}

afterEach(async () => {
  if (activeServer) {
    await new Promise<void>((resolve) => activeServer!.close(() => resolve()));
    activeServer = null;
  }
});

describe('AI proxy server', () => {
  it('reports unavailable when no AI key is configured and returns 503 on analyze', async () => {
    const baseUrl = await startTestServer({});

    const statusRes = await fetch(`${baseUrl}/api/ai/status`);
    const status = await statusRes.json();
    expect(statusRes.status).toBe(200);
    expect(status.available).toBe(false);

    const analyzeRes = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: 'Thinking about changing careers next year.' }),
    });
    expect(analyzeRes.status).toBe(503);
  });

  it('returns safetyStop guidance on self-harm cues before calling any provider', async () => {
    const baseUrl = await startTestServer({});

    const res = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rawText: 'I am thinking about suicide tonight.' }),
    });
    const data = await res.json();
    expect(res.status).toBe(200);
    expect(data.safetyStop).toBe(true);
    expect(data.guidance.steps.length).toBeGreaterThan(0);
  });

  it('proposes clamped placement and follow-up questions in demo mode, and respects lockedFields', async () => {
    const baseUrl = await startTestServer({ AI_PROVIDER: 'demo' });

    const analyzeRes = await fetch(`${baseUrl}/api/ai/analyze`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawText: 'Maybe quit my job to focus on my app next month, worried about savings',
        today: '2026-12-30',
      }),
    });
    const analyzed = await analyzeRes.json();
    expect(analyzeRes.status).toBe(200);
    expect(analyzed.safetyStop).toBe(false);
    expect('color' in analyzed.proposal).toBe(false);
    expect(analyzed.proposal.x).toBeGreaterThanOrEqual(-100);
    expect(analyzed.proposal.x).toBeLessThanOrEqual(100);
    expect(analyzed.proposal.intensity).toBeGreaterThanOrEqual(1);
    expect(analyzed.proposal.intensity).toBeLessThanOrEqual(10);
    expect(analyzed.proposal.domains).toContain('Finance');
    expect(analyzed.proposal.domains).toContain('Work/Study');
    expect(analyzed.proposal.followUpQuestions.length).toBeGreaterThanOrEqual(1);
    expect(analyzed.proposal.followUpQuestions.length).toBeLessThanOrEqual(3);

    // Lock emotion to "joy" and verify refine never overwrites it
    const lockedProposal = { ...analyzed.proposal, emotion: 'joy' };
    const refineRes = await fetch(`${baseUrl}/api/ai/refine`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        rawText: 'Maybe quit my job to focus on my app next month, worried about savings',
        currentProposal: lockedProposal,
        answers: [{ question: 'Biggest worry?', reply: 'I am scared of running out of money', date: '2026-12-30' }],
        lockedFields: ['emotion'],
        today: '2026-12-30',
      }),
    });
    const refined = await refineRes.json();
    expect(refineRes.status).toBe(200);
    expect(refined.proposal.emotion).toBe('joy');
  });

  it('masks API keys in status after POST /api/ai/config and never leaks plaintext', async () => {
    const baseUrl = await startTestServer({});

    const cfgRes = await fetch(`${baseUrl}/api/ai/config`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        provider: 'anthropic',
        model: 'claude-3-5-haiku-latest',
        apiKey: 'sk-ant-secret-key-9999',
        persistToEnv: false,
      }),
    });
    const cfgData = await cfgRes.json();
    expect(cfgRes.status).toBe(200);
    expect(cfgData.available).toBe(true);
    expect(cfgData.provider).toBe('anthropic');
    expect(cfgData.hasKey).toBe(true);
    expect(cfgData.maskedKey).toContain('••••');
    expect(JSON.stringify(cfgData)).not.toContain('sk-ant-secret-key-9999');

    const statusRes = await fetch(`${baseUrl}/api/ai/status`);
    const status = await statusRes.json();
    expect(status.provider).toBe('anthropic');
    expect(JSON.stringify(status)).not.toContain('sk-ant-secret-key-9999');
  });

  it('extracts sanitized proposed nodes and links via POST /api/ai/chat in demo mode and stops on crisis cues', async () => {
    const baseUrl = await startTestServer({ AI_PROVIDER: 'demo' });

    const chatRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          {
            role: 'user',
            content:
              '- Left my stressful agency job last year.\n- Building a small app prototype right now and feeling excited.\n- Planning to save more money before launching next year.',
          },
        ],
        nodes: [],
        links: [],
        allowReadMap: true,
        allowFillMap: true,
        today: '2026-12-30',
      }),
    });
    const chatData = await chatRes.json();
    expect(chatRes.status).toBe(200);
    expect(chatData.safetyStop).toBe(false);
    expect(chatData.proposedNodes.length).toBeGreaterThanOrEqual(2);
    expect(chatData.proposedNodes.every((n: Record<string, unknown>) => !('color' in n))).toBe(true);
    expect(chatData.proposedLinks.length).toBeGreaterThanOrEqual(1);

    const crisisRes = await fetch(`${baseUrl}/api/ai/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'I want to hurt myself tonight.' }],
        allowReadMap: true,
        allowFillMap: true,
      }),
    });
    const crisisData = await crisisRes.json();
    expect(crisisRes.status).toBe(200);
    expect(crisisData.safetyStop).toBe(true);
  });
});
