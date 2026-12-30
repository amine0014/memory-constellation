import type {
  AIProposal,
  AIProviderId,
  AIStatus,
  Answer,
  CheckInOutcome,
  CrisisGuidance,
  MemoryLink,
  MemoryNode,
  ProposedLinkDraft,
  ProposedNodeDraft,
} from '../types/constellation';
import { getTodayIso } from '../utils/checkin';

export type AnalyzeResponse =
  | { safetyStop: true; guidance: CrisisGuidance }
  | { safetyStop: false; provider: string; proposal: AIProposal };

export type ChatResponse =
  | { safetyStop: true; guidance: CrisisGuidance }
  | {
      safetyStop: false;
      provider: string;
      model: string | null;
      reply: string;
      proposedNodes: ProposedNodeDraft[];
      proposedLinks: ProposedLinkDraft[];
    };

export async function fetchAiStatus(): Promise<AIStatus> {
  try {
    const res = await fetch('/api/ai/status');
    if (!res.ok) {
      return {
        available: false,
        provider: 'none',
        model: null,
        reason: 'AI server is unreachable. You can fill in the four questions manually.',
      };
    }
    return (await res.json()) as AIStatus;
  } catch {
    return {
      available: false,
      provider: 'none',
      model: null,
      reason: 'AI server is offline. You can fill in the four questions manually.',
    };
  }
}

export async function updateAiConfig(payload: {
  provider: AIProviderId;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  persistToEnv?: boolean;
}): Promise<AIStatus> {
  const res = await fetch('/api/ai/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `Could not save model configuration (${res.status}).`);
  }
  return data as AIStatus;
}

export async function testAiConnection(): Promise<{
  ok: boolean;
  message: string;
  provider?: string;
  model?: string | null;
}> {
  const res = await fetch('/api/ai/test', { method: 'POST' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    return { ok: false, message: data?.error || `Connection test failed (${res.status}).` };
  }
  return data;
}

export async function sendAiChat(params: {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  nodes: MemoryNode[];
  links: MemoryLink[];
  allowReadMap: boolean;
  allowFillMap: boolean;
}): Promise<ChatResponse> {
  const res = await fetch('/api/ai/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      today: getTodayIso(),
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `AI chat failed (${res.status}).`);
  }
  return data as ChatResponse;
}

export async function requestAiAnalyze(rawText: string): Promise<AnalyzeResponse> {
  const res = await fetch('/api/ai/analyze', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rawText, today: getTodayIso() }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `AI analysis failed (${res.status}).`);
  }
  return data as AnalyzeResponse;
}

export async function requestAiRefine(params: {
  rawText: string;
  currentProposal: AIProposal;
  answers: Answer[];
  lockedFields: string[];
}): Promise<AnalyzeResponse> {
  const res = await fetch('/api/ai/refine', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ...params,
      today: getTodayIso(),
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error || `AI refinement failed (${res.status}).`);
  }
  return data as AnalyzeResponse;
}

export async function requestCheckInQuestion(
  node: Pick<MemoryNode, 'title' | 'status' | 'emotion'>,
  outcome: CheckInOutcome,
): Promise<string> {
  const fallbacks: Record<CheckInOutcome, string> = {
    done: `Glad you closed this loop on "${node.title}". What helped it move forward, or how do you feel about it now?`,
    still_planned: `No rush at all—"${node.title}" is still on your radar. What got in the way so far, or what changed?`,
    changed: `Plans evolve. What shifted about "${node.title}", and what feels more accurate now?`,
    dropped: `Dropping an idea is a completely valid choice. What made you decide to let "${node.title}" go?`,
  };
  try {
    const res = await fetch('/api/ai/checkin-question', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ node, outcome }),
    });
    if (!res.ok) return fallbacks[outcome];
    const data = await res.json();
    return typeof data?.question === 'string' && data.question.trim() ? data.question : fallbacks[outcome];
  } catch {
    return fallbacks[outcome];
  }
}
