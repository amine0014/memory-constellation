import { normalizeEmotion } from '../constants/taxonomy';
import type {
  AIProposal,
  AIProviderId,
  AIStatus,
  Answer,
  CrisisGuidance,
  Domain,
  LinkType,
  MemoryLink,
  MemoryNode,
  NodeStatus,
  ProposedLinkDraft,
  ProposedNodeDraft,
} from '../types/constellation';
import { getTodayIso } from '../utils/checkin';
import { CRISIS_GUIDANCE, detectCrisisText } from '../utils/safety';

export interface KeyHelpLink {
  id: AIProviderId;
  label: string;
  shortLabel: string;
  url: string;
}

export const KEY_HELP_LINKS: KeyHelpLink[] = [
  {
    id: 'gemini',
    label: 'Get free Gemini key',
    shortLabel: 'Gemini (free)',
    url: 'https://aistudio.google.com/apikey',
  },
  {
    id: 'openai',
    label: 'Get OpenAI key',
    shortLabel: 'OpenAI',
    url: 'https://platform.openai.com/api-keys',
  },
  {
    id: 'anthropic',
    label: 'Get Claude key',
    shortLabel: 'Claude',
    url: 'https://console.anthropic.com/settings/keys',
  },
  {
    id: 'compatible',
    label: 'Get OpenRouter key',
    shortLabel: 'OpenRouter',
    url: 'https://openrouter.ai/keys',
  },
];

export interface DetectedProvider {
  provider: AIProviderId;
  label: string;
  model: string;
  baseUrl?: string;
}

/**
 * Automatically detects the AI provider, sensible default model, and base URL
 * from the pasted API key prefix so connecting takes a single paste.
 */
export function detectProviderFromKey(rawKey: string): DetectedProvider | null {
  const key = rawKey.trim();
  if (!key) return null;
  if (key.startsWith('AIza')) {
    return { provider: 'gemini', label: 'Gemini', model: 'gemini-2.5-flash' };
  }
  if (key.startsWith('sk-ant-')) {
    return { provider: 'anthropic', label: 'Claude', model: 'claude-3-5-haiku-latest' };
  }
  if (key.startsWith('sk-or-')) {
    return {
      provider: 'compatible',
      label: 'OpenRouter',
      model: 'openai/gpt-4o-mini',
      baseUrl: 'https://openrouter.ai/api/v1',
    };
  }
  if (key.startsWith('gsk_')) {
    return {
      provider: 'compatible',
      label: 'Groq',
      model: 'llama-3.3-70b-versatile',
      baseUrl: 'https://api.groq.com/openai/v1',
    };
  }
  if (key.startsWith('sk-')) {
    return {
      provider: 'openai',
      label: 'ChatGPT',
      model: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
    };
  }
  return null;
}

interface DirectConfig {
  provider: AIProviderId;
  model: string;
  apiKey: string;
  baseUrl: string | null;
}

// RAM-only session storage: API keys pasted on static/mobile hosts are NEVER written to localStorage or cookies.
let sessionConfig: DirectConfig | null = null;

function maskKey(key: string): string | null {
  const trimmed = key.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return `••••${trimmed.slice(-2)}`;
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function setDirectBrowserConfig(patch: {
  provider: AIProviderId;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
}): AIStatus {
  if (patch.provider === 'none' || patch.provider === 'demo') {
    sessionConfig = null;
    return getDirectBrowserStatus();
  }

  const incomingKey = patch.apiKey?.trim() || '';
  const reuseKey = sessionConfig && sessionConfig.provider === patch.provider ? sessionConfig.apiKey : '';
  const apiKey = incomingKey || reuseKey;
  if (!apiKey) {
    throw new Error('Paste your API key to connect.');
  }

  const detected = detectProviderFromKey(apiKey);
  const defaultModels: Record<string, string> = {
    gemini: 'gemini-2.5-flash',
    openai: 'gpt-4o-mini',
    anthropic: 'claude-3-5-haiku-latest',
    compatible: detected?.model || 'openai/gpt-4o-mini',
  };

  const baseUrl =
    patch.provider === 'openai'
      ? (patch.baseUrl?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '')
      : patch.provider === 'compatible'
        ? (patch.baseUrl?.trim() || detected?.baseUrl || 'https://openrouter.ai/api/v1').replace(/\/+$/, '')
        : null;

  sessionConfig = {
    provider: patch.provider,
    model: patch.model?.trim() || defaultModels[patch.provider] || 'gpt-4o-mini',
    apiKey,
    baseUrl,
  };

  return getDirectBrowserStatus();
}

export function clearDirectBrowserConfig(): void {
  sessionConfig = null;
}

export function hasDirectBrowserConfig(): boolean {
  return Boolean(sessionConfig && sessionConfig.apiKey);
}

export function getDirectBrowserStatus(): AIStatus {
  if (!sessionConfig) {
    return {
      available: false,
      provider: 'none',
      model: null,
      baseUrl: null,
      hasKey: false,
      maskedKey: null,
      serverOnline: false,
      directBrowser: false,
      reason: 'Paste any Gemini, OpenAI, Claude, or OpenRouter key to connect (kept in RAM for this tab only).',
    };
  }
  return {
    available: true,
    provider: sessionConfig.provider,
    model: sessionConfig.model,
    baseUrl: sessionConfig.baseUrl,
    hasKey: true,
    maskedKey: maskKey(sessionConfig.apiKey),
    serverOnline: false,
    directBrowser: true,
    reason: `Connected directly in this tab (RAM-only, never saved to storage).`,
  };
}

function extractJsonObject(text: string): Record<string, unknown> {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : text.trim();
  try {
    return JSON.parse(candidate) as Record<string, unknown>;
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
    }
    throw new Error('AI returned unexpected text instead of JSON.');
  }
}

function clamp(n: unknown, min: number, max: number, fallback = 0): number {
  const num = Number(n);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function normalizeDomains(raw: unknown): Domain[] {
  const valid: Domain[] = ['Finance', 'Work/Study', 'Family', 'Friends'];
  if (!Array.isArray(raw)) return ['Work/Study'];
  const out: Domain[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const low = item.toLowerCase();
    const match = valid.find((d) => d.toLowerCase() === low)
      || (low.includes('money') || low.includes('budget') ? 'Finance' : null)
      || (low.includes('work') || low.includes('study') || low.includes('job') ? 'Work/Study' : null)
      || (low.includes('family') || low.includes('partner') ? 'Family' : null)
      || (low.includes('friend') || low.includes('social') ? 'Friends' : null);
    if (match && !out.includes(match)) out.push(match);
  }
  return out.length > 0 ? out : ['Work/Study'];
}

function sanitizeProposal(raw: Record<string, unknown>): AIProposal {
  const x = clamp(raw.x, -100, 100, 0);
  const y = clamp(raw.y, -100, 100, 0);
  const emotion = normalizeEmotion(raw.emotion, 'calm');
  const sec = raw.secondaryEmotion ? normalizeEmotion(raw.secondaryEmotion, emotion) : null;
  const statuses: NodeStatus[] = ['past', 'present', 'possible', 'waiting', 'dropped'];
  const status: NodeStatus = statuses.includes(raw.status as NodeStatus)
    ? (raw.status as NodeStatus)
    : x <= -15
      ? 'past'
      : x >= 15
        ? 'possible'
        : 'present';
  const r = (raw.reasons && typeof raw.reasons === 'object' ? raw.reasons : {}) as Record<string, unknown>;
  return {
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, 80) : 'Untitled thought',
    x,
    y,
    emotion,
    secondaryEmotion: sec && sec !== emotion ? sec : null,
    intensity: clamp(raw.intensity, 1, 10, 5),
    domains: normalizeDomains(raw.domains),
    status,
    checkInDate: typeof raw.checkInDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(raw.checkInDate) ? raw.checkInDate : null,
    reasons: {
      time: String(r.time || 'Placed along the past-to-future axis.'),
      impact: String(r.impact || 'Estimated overall impact.'),
      emotion: String(r.emotion || 'Matched primary tone.'),
      domains: String(r.domains || 'Matched relevant domains.'),
    },
    uncertainFields: Array.isArray(raw.uncertainFields)
      ? (raw.uncertainFields.filter((f) => ['time', 'impact', 'emotion', 'domains', 'intensity'].includes(String(f))) as AIProposal['uncertainFields'])
      : [],
    followUpQuestions: Array.isArray(raw.followUpQuestions)
      ? raw.followUpQuestions.map((q) => String(q).trim()).filter(Boolean).slice(0, 3)
      : [],
  };
}

function friendlyError(name: string, status: number): Error {
  if (status === 401 || status === 403) return new Error(`${name} rejected this API key (${status}). Check the key.`);
  if (status === 404) return new Error(`${name} model or endpoint not found (${status}).`);
  if (status === 429) return new Error(`${name} rate limit reached (${status}). Try again shortly.`);
  return new Error(`${name} returned HTTP ${status}.`);
}

async function callDirectProvider(
  cfg: DirectConfig,
  systemPrompt: string,
  messages: Array<{ role: 'user' | 'assistant'; content: string }>,
  jsonMode: boolean,
): Promise<string> {
  if (cfg.provider === 'gemini') {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cfg.model)}:generateContent?key=${encodeURIComponent(cfg.apiKey)}`;
    const contents = messages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: {
          temperature: 0.45,
          ...(jsonMode ? { responseMimeType: 'application/json' } : {}),
        },
      }),
    });
    if (!res.ok) throw friendlyError('Gemini', res.status);
    const data = await res.json();
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  }

  if (cfg.provider === 'anthropic') {
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': cfg.apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: cfg.model,
        max_tokens: 1024,
        temperature: 0.45,
        system: systemPrompt,
        messages,
      }),
    });
    if (!res.ok) throw friendlyError('Claude', res.status);
    const data = await res.json();
    return data?.content?.[0]?.text || '';
  }

  const base = (cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const res = await fetch(`${base}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${cfg.apiKey}`,
    },
    body: JSON.stringify({
      model: cfg.model,
      temperature: 0.45,
      messages: [{ role: 'system', content: systemPrompt }, ...messages],
      ...(jsonMode && cfg.provider === 'openai' ? { response_format: { type: 'json_object' } } : {}),
    }),
  });
  if (!res.ok) throw friendlyError(cfg.provider === 'compatible' ? 'Custom API' : 'OpenAI', res.status);
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || '';
}

export async function testDirectBrowserConnection(): Promise<{
  ok: boolean;
  message: string;
  provider?: string;
  model?: string | null;
}> {
  if (!sessionConfig) {
    return { ok: false, message: 'Paste your API key first.' };
  }
  try {
    await callDirectProvider(sessionConfig, 'Reply with OK.', [{ role: 'user', content: 'ping' }], false);
    return {
      ok: true,
      provider: sessionConfig.provider,
      model: sessionConfig.model,
      message: `Connected directly to ${sessionConfig.provider} (${sessionConfig.model}).`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: sessionConfig.provider,
      model: sessionConfig.model,
      message: err instanceof Error ? err.message : 'Direct connection test failed.',
    };
  }
}

export async function chatDirectBrowser(params: {
  messages: Array<{ role: 'user' | 'assistant'; content: string }>;
  nodes: MemoryNode[];
  links: MemoryLink[];
  allowReadMap: boolean;
  allowFillMap: boolean;
}): Promise<
  | { safetyStop: true; guidance: CrisisGuidance }
  | {
      safetyStop: false;
      provider: string;
      model: string | null;
      reply: string;
      proposedNodes: ProposedNodeDraft[];
      proposedLinks: ProposedLinkDraft[];
    }
> {
  const latest = [...params.messages].reverse().find((m) => m.role === 'user')?.content || '';
  if (detectCrisisText(latest).triggered) {
    return { safetyStop: true, guidance: CRISIS_GUIDANCE };
  }
  if (!sessionConfig) {
    throw new Error('Connect an AI model first.');
  }

  const mapText =
    params.allowReadMap && params.nodes.length > 0
      ? JSON.stringify({
          nodes: params.nodes.slice(0, 50).map((n) => ({
            id: n.id,
            title: n.title,
            x: n.x,
            y: n.y,
            emotion: n.emotion,
            intensity: n.intensity,
            domains: n.domains,
            status: n.status,
          })),
          links: params.links.slice(0, 60).map((l) => ({ fromId: l.fromId, toId: l.toId, type: l.type })),
        })
      : '';

  const systemParts = [
    `You are a calm reflection companion inside Memory Constellation (today: ${getTodayIso()}).`,
    `Not therapy or financial advice. Never decide for the user or invent facts not shared.`,
    mapText ? `User's shared map:\n${mapText}` : `User did not share an existing map.`,
  ];

  if (params.allowFillMap) {
    systemParts.push(
      `Return ONLY valid JSON (no "color" field): { "reply": "...", "proposedNodes": [{ "tempId": "tmp_1", "title": "...", "note": "...", "x": -100..100, "y": -100..100, "emotion": "joy|sadness|anger|anxiety|calm", "secondaryEmotion": null, "intensity": 1..10, "domains": ["Finance"|"Work/Study"|"Family"|"Friends"], "status": "past|present|possible", "checkInDate": "YYYY-MM-DD"|null }], "proposedLinks": [{ "fromRef": "id or tmp_1", "toRef": "id or tmp_2", "type": "supports|conflicts|led_to", "reason": "..." }] }`,
    );
  }

  const text = await callDirectProvider(
    sessionConfig,
    systemParts.join('\n\n'),
    params.messages.slice(-12),
    params.allowFillMap,
  );

  if (!params.allowFillMap) {
    return {
      safetyStop: false,
      provider: sessionConfig.provider,
      model: sessionConfig.model,
      reply: text.trim(),
      proposedNodes: [],
      proposedLinks: [],
    };
  }

  try {
    const parsed = extractJsonObject(text);
    const rawNodes = Array.isArray(parsed.proposedNodes) ? parsed.proposedNodes : [];
    const proposedNodes: ProposedNodeDraft[] = rawNodes.slice(0, 12).map((item, idx) => {
      const r = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const s = sanitizeProposal(r);
      return {
        tempId: typeof r.tempId === 'string' && r.tempId.trim() ? r.tempId.trim() : `dir_tmp_${idx + 1}`,
        title: s.title,
        note: typeof r.note === 'string' ? r.note.trim().slice(0, 320) : '',
        x: s.x,
        y: s.y,
        emotion: s.emotion,
        secondaryEmotion: s.secondaryEmotion,
        intensity: s.intensity,
        domains: s.domains,
        status: s.status,
        checkInDate: s.checkInDate,
      };
    });
    const rawLinks = Array.isArray(parsed.proposedLinks) ? parsed.proposedLinks : [];
    const validTypes: LinkType[] = ['supports', 'conflicts', 'led_to'];
    const proposedLinks: ProposedLinkDraft[] = rawLinks
      .slice(0, 20)
      .filter((l): l is Record<string, unknown> => Boolean(l) && typeof l === 'object')
      .map((l) => ({
        fromRef: String(l.fromRef || '').trim(),
        toRef: String(l.toRef || '').trim(),
        type: validTypes.includes(l.type as LinkType) ? (l.type as LinkType) : 'supports',
        reason: typeof l.reason === 'string' ? l.reason.trim().slice(0, 180) : '',
      }))
      .filter((l) => l.fromRef && l.toRef && l.fromRef !== l.toRef);

    return {
      safetyStop: false,
      provider: sessionConfig.provider,
      model: sessionConfig.model,
      reply: typeof parsed.reply === 'string' && parsed.reply.trim() ? parsed.reply.trim() : 'Prepared suggested additions below.',
      proposedNodes,
      proposedLinks,
    };
  } catch {
    return {
      safetyStop: false,
      provider: sessionConfig.provider,
      model: sessionConfig.model,
      reply: text.trim(),
      proposedNodes: [],
      proposedLinks: [],
    };
  }
}

export async function analyzeDirectBrowser(rawText: string): Promise<
  { safetyStop: true; guidance: CrisisGuidance } | { safetyStop: false; provider: string; proposal: AIProposal }
> {
  if (detectCrisisText(rawText).triggered) {
    return { safetyStop: true, guidance: CRISIS_GUIDANCE };
  }
  if (!sessionConfig) throw new Error('Connect an AI model first.');
  const prompt = `Today: ${getTodayIso()}. Analyze this thought and return ONLY JSON (no "color" field) with keys: title, x (-100..100), y (-100..100), emotion (joy|sadness|anger|anxiety|calm), secondaryEmotion (or null), intensity (1..10), domains (subset of Finance, Work/Study, Family, Friends), status (past|present|possible), checkInDate (YYYY-MM-DD|null), reasons ({time,impact,emotion,domains}), uncertainFields ([]), followUpQuestions (up to 3 short strings).\n\nEntry: """${rawText}"""`;
  const text = await callDirectProvider(
    sessionConfig,
    'Return ONLY valid JSON matching the requested schema.',
    [{ role: 'user', content: prompt }],
    true,
  );
  return { safetyStop: false, provider: sessionConfig.provider, proposal: sanitizeProposal(extractJsonObject(text)) };
}

export async function refineDirectBrowser(params: {
  rawText: string;
  currentProposal: AIProposal;
  answers: Answer[];
  lockedFields: string[];
}): Promise<
  { safetyStop: true; guidance: CrisisGuidance } | { safetyStop: false; provider: string; proposal: AIProposal }
> {
  const combined = [params.rawText, ...params.answers.map((a) => a.reply)].join('\n');
  if (detectCrisisText(combined).triggered) {
    return { safetyStop: true, guidance: CRISIS_GUIDANCE };
  }
  if (!sessionConfig) throw new Error('Connect an AI model first.');
  const prompt = `Refine this JSON proposal using the answers. Do NOT modify lockedFields: ${JSON.stringify(params.lockedFields)}.\nOriginal: ${params.rawText}\nCurrent: ${JSON.stringify(params.currentProposal)}\nAnswers: ${JSON.stringify(params.answers)}`;
  const text = await callDirectProvider(
    sessionConfig,
    'Return ONLY valid JSON matching the placement schema.',
    [{ role: 'user', content: prompt }],
    true,
  );
  const next = sanitizeProposal(extractJsonObject(text));
  for (const field of params.lockedFields) {
    if (field === 'title') next.title = params.currentProposal.title;
    if (field === 'x') next.x = params.currentProposal.x;
    if (field === 'y') next.y = params.currentProposal.y;
    if (field === 'emotion') next.emotion = params.currentProposal.emotion;
    if (field === 'secondaryEmotion') next.secondaryEmotion = params.currentProposal.secondaryEmotion;
    if (field === 'intensity') next.intensity = params.currentProposal.intensity;
    if (field === 'domains') next.domains = [...params.currentProposal.domains];
    if (field === 'status') next.status = params.currentProposal.status;
    if (field === 'checkInDate') next.checkInDate = params.currentProposal.checkInDate;
  }
  return { safetyStop: false, provider: sessionConfig.provider, proposal: next };
}
