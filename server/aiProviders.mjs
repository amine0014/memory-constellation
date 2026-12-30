import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

export const VALID_EMOTIONS = ['joy', 'sadness', 'anger', 'anxiety', 'calm'];
export const VALID_DOMAINS = ['Finance', 'Work/Study', 'Family', 'Friends'];
export const VALID_STATUSES = ['past', 'present', 'possible', 'waiting', 'dropped'];
export const VALID_LINK_TYPES = ['supports', 'conflicts', 'led_to'];
export const VALID_PROVIDERS = ['anthropic', 'openai', 'gemini', 'compatible', 'demo', 'none'];

export const DEFAULT_MODELS = {
  anthropic: 'claude-3-5-haiku-latest',
  openai: 'gpt-4o-mini',
  gemini: 'gemini-2.5-flash',
  compatible: 'llama3.2',
  demo: 'local-demo-responder',
};

const EMOTION_ALIASES = {
  joy: 'joy',
  excitement: 'joy',
  excited: 'joy',
  happy: 'joy',
  happiness: 'joy',
  hope: 'joy',
  hopeful: 'joy',
  proud: 'joy',
  sadness: 'sadness',
  sad: 'sadness',
  regret: 'sadness',
  grief: 'sadness',
  disappointment: 'sadness',
  anger: 'anger',
  angry: 'anger',
  frustration: 'anger',
  frustrated: 'anger',
  annoyed: 'anger',
  resentment: 'anger',
  anxiety: 'anxiety',
  anxious: 'anxiety',
  fear: 'anxiety',
  scared: 'anxiety',
  worry: 'anxiety',
  worried: 'anxiety',
  stress: 'anxiety',
  stressed: 'anxiety',
  nervous: 'anxiety',
  overwhelmed: 'anxiety',
  calm: 'calm',
  clarity: 'calm',
  peace: 'calm',
  peaceful: 'calm',
  relieved: 'calm',
  relief: 'calm',
  content: 'calm',
  grounded: 'calm',
};

export function loadLocalEnv(envPath = path.join(ROOT_DIR, '.env')) {
  if (!fs.existsSync(envPath)) return;
  try {
    const content = fs.readFileSync(envPath, 'utf8');
    for (const line of content.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      let value = trimmed.slice(eq + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (key && process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // Ignore unreadable .env files gracefully
  }
}

export function maskApiKey(key) {
  if (!key || typeof key !== 'string') return null;
  const trimmed = key.trim();
  if (!trimmed) return null;
  if (trimmed.length <= 8) return '••••' + trimmed.slice(-2);
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

export function isLocalBaseUrl(baseUrl) {
  if (!baseUrl || typeof baseUrl !== 'string') return false;
  try {
    const parsed = new URL(baseUrl);
    return (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '::1'
    );
  } catch {
    return false;
  }
}

export function getProviderConfig(env = process.env) {
  const explicit = env.AI_PROVIDER?.trim().toLowerCase();

  if (explicit === 'anthropic' && env.ANTHROPIC_API_KEY?.trim()) {
    return {
      available: true,
      provider: 'anthropic',
      model: env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODELS.anthropic,
      baseUrl: null,
      apiKey: env.ANTHROPIC_API_KEY.trim(),
      reason: 'Connected via server-side Anthropic (Claude) API key.',
    };
  }
  if (explicit === 'openai' && env.OPENAI_API_KEY?.trim()) {
    return {
      available: true,
      provider: 'openai',
      model: env.OPENAI_MODEL?.trim() || DEFAULT_MODELS.openai,
      baseUrl: (env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, ''),
      apiKey: env.OPENAI_API_KEY.trim(),
      reason: 'Connected via server-side OpenAI (ChatGPT) API key.',
    };
  }
  if (explicit === 'gemini' && env.GEMINI_API_KEY?.trim()) {
    return {
      available: true,
      provider: 'gemini',
      model: env.GEMINI_MODEL?.trim() || DEFAULT_MODELS.gemini,
      baseUrl: null,
      apiKey: env.GEMINI_API_KEY.trim(),
      reason: 'Connected via server-side Gemini API key.',
    };
  }
  if (explicit === 'compatible' && env.OPENAI_BASE_URL?.trim()) {
    const baseUrl = env.OPENAI_BASE_URL.trim().replace(/\/+$/, '');
    const apiKey = env.OPENAI_API_KEY?.trim() || '';
    if (apiKey || isLocalBaseUrl(baseUrl)) {
      return {
        available: true,
        provider: 'compatible',
        model: env.OPENAI_MODEL?.trim() || DEFAULT_MODELS.compatible,
        baseUrl,
        apiKey,
        reason: `Connected via OpenAI-compatible endpoint (${baseUrl}).`,
      };
    }
  }
  if (explicit === 'demo') {
    return {
      available: true,
      provider: 'demo',
      model: DEFAULT_MODELS.demo,
      baseUrl: null,
      apiKey: '',
      reason: 'Local demo mode enabled (no external API key required; data stays on your machine).',
    };
  }

  // Fallback auto-detection by present keys
  if (env.GEMINI_API_KEY?.trim()) {
    return {
      available: true,
      provider: 'gemini',
      model: env.GEMINI_MODEL?.trim() || DEFAULT_MODELS.gemini,
      baseUrl: null,
      apiKey: env.GEMINI_API_KEY.trim(),
      reason: 'Connected via server-side Gemini API key.',
    };
  }
  if (env.OPENAI_API_KEY?.trim()) {
    const baseUrl = (env.OPENAI_BASE_URL?.trim() || 'https://api.openai.com/v1').replace(/\/+$/, '');
    return {
      available: true,
      provider: 'openai',
      model: env.OPENAI_MODEL?.trim() || DEFAULT_MODELS.openai,
      baseUrl,
      apiKey: env.OPENAI_API_KEY.trim(),
      reason: 'Connected via server-side OpenAI-compatible API key.',
    };
  }
  if (env.ANTHROPIC_API_KEY?.trim()) {
    return {
      available: true,
      provider: 'anthropic',
      model: env.ANTHROPIC_MODEL?.trim() || DEFAULT_MODELS.anthropic,
      baseUrl: null,
      apiKey: env.ANTHROPIC_API_KEY.trim(),
      reason: 'Connected via server-side Anthropic API key.',
    };
  }
  return {
    available: false,
    provider: 'none',
    model: null,
    baseUrl: null,
    apiKey: '',
    reason:
      'No AI provider configured. Open AI Chat → Connect Model to add Claude, ChatGPT, Gemini, Ollama, or Demo mode.',
  };
}

export function toPublicStatus(config) {
  return {
    available: Boolean(config.available),
    provider: config.provider || 'none',
    model: config.model || null,
    baseUrl: config.baseUrl || null,
    hasKey: Boolean(config.apiKey && config.apiKey.trim()),
    maskedKey: maskApiKey(config.apiKey),
    reason: config.reason || '',
  };
}

export function buildConfigFromPatch(currentConfig, patch = {}) {
  const provider = VALID_PROVIDERS.includes(patch.provider) ? patch.provider : currentConfig.provider || 'none';
  if (provider === 'none') {
    return {
      available: false,
      provider: 'none',
      model: null,
      baseUrl: null,
      apiKey: '',
      reason: 'AI disconnected. Manual capture remains available.',
    };
  }
  if (provider === 'demo') {
    return {
      available: true,
      provider: 'demo',
      model: DEFAULT_MODELS.demo,
      baseUrl: null,
      apiKey: '',
      reason: 'Local demo mode enabled (no external API key required; data stays on your machine).',
    };
  }

  const incomingKey = typeof patch.apiKey === 'string' ? patch.apiKey.trim() : '';
  const reuseExistingKey = currentConfig.provider === provider ? currentConfig.apiKey || '' : '';
  const apiKey = incomingKey || reuseExistingKey;

  const model =
    (typeof patch.model === 'string' && patch.model.trim()) ||
    (currentConfig.provider === provider && currentConfig.model) ||
    DEFAULT_MODELS[provider];

  let baseUrl = null;
  if (provider === 'openai') {
    baseUrl = (
      (typeof patch.baseUrl === 'string' && patch.baseUrl.trim()) ||
      (currentConfig.provider === 'openai' && currentConfig.baseUrl) ||
      'https://api.openai.com/v1'
    ).replace(/\/+$/, '');
  } else if (provider === 'compatible') {
    baseUrl = (
      (typeof patch.baseUrl === 'string' && patch.baseUrl.trim()) ||
      (currentConfig.provider === 'compatible' && currentConfig.baseUrl) ||
      'http://localhost:11434/v1'
    ).replace(/\/+$/, '');
  }

  if (provider !== 'compatible' && !apiKey) {
    throw new Error(`An API key is required for ${provider}.`);
  }
  if (provider === 'compatible' && !apiKey && !isLocalBaseUrl(baseUrl)) {
    throw new Error('An API key is required for non-local OpenAI-compatible endpoints.');
  }

  const labels = {
    anthropic: 'Anthropic (Claude)',
    openai: 'OpenAI (ChatGPT)',
    gemini: 'Google Gemini',
    compatible: `Custom (${baseUrl})`,
  };

  return {
    available: true,
    provider,
    model,
    baseUrl,
    apiKey,
    reason: `Connected to ${labels[provider]} · ${model} (key kept server-side).`,
  };
}

export function saveConfigToEnvFile(config, envPath = path.join(ROOT_DIR, '.env')) {
  let lines = [];
  if (fs.existsSync(envPath)) {
    lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  }
  const updates = new Map();
  updates.set('AI_PROVIDER', config.provider);
  if (config.provider === 'anthropic') {
    updates.set('ANTHROPIC_MODEL', config.model || DEFAULT_MODELS.anthropic);
    if (config.apiKey) updates.set('ANTHROPIC_API_KEY', config.apiKey);
  } else if (config.provider === 'openai' || config.provider === 'compatible') {
    updates.set('OPENAI_MODEL', config.model || DEFAULT_MODELS[config.provider]);
    if (config.baseUrl) updates.set('OPENAI_BASE_URL', config.baseUrl);
    if (config.apiKey) updates.set('OPENAI_API_KEY', config.apiKey);
  } else if (config.provider === 'gemini') {
    updates.set('GEMINI_MODEL', config.model || DEFAULT_MODELS.gemini);
    if (config.apiKey) updates.set('GEMINI_API_KEY', config.apiKey);
  }

  const seen = new Set();
  const nextLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const eq = trimmed.indexOf('=');
    if (eq === -1) return line;
    const key = trimmed.slice(0, eq).trim();
    if (updates.has(key)) {
      seen.add(key);
      return `${key}=${updates.get(key)}`;
    }
    return line;
  });

  for (const [key, value] of updates.entries()) {
    if (!seen.has(key)) {
      nextLines.push(`${key}=${value}`);
    }
  }
  fs.writeFileSync(envPath, `${nextLines.join('\n').replace(/\n+$/, '')}\n`, 'utf8');
}

export function createRuntimeConfigStore(env = process.env) {
  let current = getProviderConfig(env);
  return {
    get: () => current,
    getPublicStatus: () => toPublicStatus(current),
    update: (patch, opts = {}) => {
      const next = buildConfigFromPatch(current, patch);
      current = next;
      if (opts.persistToEnv) {
        saveConfigToEnvFile(next, opts.envPath);
      }
      return toPublicStatus(current);
    },
  };
}

export function clamp(num, min, max, fallback = 0) {
  const n = Number(num);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function normalizeEmotion(raw, fallback = 'calm') {
  if (typeof raw !== 'string') return fallback;
  const key = raw.trim().toLowerCase();
  if (EMOTION_ALIASES[key]) return EMOTION_ALIASES[key];
  for (const [alias, canonical] of Object.entries(EMOTION_ALIASES)) {
    if (key.includes(alias)) return canonical;
  }
  return fallback;
}

export function normalizeDomains(raw) {
  if (!Array.isArray(raw)) return ['Work/Study'];
  const mapped = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const low = item.trim().toLowerCase();
    let match = null;
    if (low === 'finance' || low.includes('money') || low.includes('budget')) match = 'Finance';
    else if (
      low === 'work/study' ||
      low.includes('work') ||
      low.includes('study') ||
      low.includes('job') ||
      low.includes('career')
    )
      match = 'Work/Study';
    else if (low === 'family' || low.includes('partner') || low.includes('parent') || low.includes('home'))
      match = 'Family';
    else if (low === 'friends' || low.includes('friend') || low.includes('social')) match = 'Friends';
    if (match && !mapped.includes(match)) mapped.push(match);
  }
  return mapped.length > 0 ? mapped : [];
}

function addDaysIso(baseIso, days) {
  const d = baseIso ? new Date(`${baseIso}T12:00:00Z`) : new Date();
  if (Number.isNaN(d.getTime())) return '';
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function sanitizeProposal(raw, fallback = {}) {
  const x = clamp(raw?.x ?? fallback.x ?? 0, -100, 100, 0);
  const y = clamp(raw?.y ?? fallback.y ?? 0, -100, 100, 0);
  const intensity = clamp(raw?.intensity ?? fallback.intensity ?? 5, 1, 10, 5);
  const emotion = normalizeEmotion(raw?.emotion ?? fallback.emotion ?? 'calm', 'calm');

  let secondaryEmotion = null;
  if (raw?.secondaryEmotion) {
    const normSec = normalizeEmotion(raw.secondaryEmotion, null);
    if (normSec && normSec !== emotion) secondaryEmotion = normSec;
  } else if (raw?.secondaryEmotion === undefined && fallback.secondaryEmotion) {
    if (fallback.secondaryEmotion !== emotion) secondaryEmotion = fallback.secondaryEmotion;
  }

  let domains = normalizeDomains(raw?.domains ?? fallback.domains);
  if (domains.length === 0) domains = ['Work/Study'];

  let status = VALID_STATUSES.includes(raw?.status)
    ? raw.status
    : x < -12
      ? 'past'
      : x > 12
        ? 'possible'
        : 'present';
  if (raw?.status === undefined && VALID_STATUSES.includes(fallback.status)) {
    status = fallback.status;
  }

  let checkInDate = null;
  const candidateDate = raw?.checkInDate ?? fallback.checkInDate;
  if (typeof candidateDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(candidateDate.trim())) {
    checkInDate = candidateDate.trim();
  }

  const titleRaw =
    typeof raw?.title === 'string' && raw.title.trim()
      ? raw.title.trim()
      : fallback.title || 'Untitled thought';
  const title = titleRaw.slice(0, 80);

  const reasons = {
    time: String(raw?.reasons?.time || fallback.reasons?.time || 'Placed along the past-to-future axis based on your phrasing.'),
    impact: String(raw?.reasons?.impact || fallback.reasons?.impact || 'Estimated overall life impact from the context shared.'),
    emotion: String(raw?.reasons?.emotion || fallback.reasons?.emotion || 'Matched the primary emotional tone in your note.'),
    domains: String(raw?.reasons?.domains || fallback.reasons?.domains || 'Selected domains mentioned or implied by your entry.'),
  };

  const allowedUncertain = ['time', 'impact', 'emotion', 'domains', 'intensity'];
  const uncertainFields = Array.isArray(raw?.uncertainFields)
    ? [...new Set(raw.uncertainFields.filter((f) => allowedUncertain.includes(f)))]
    : [];

  const followUpQuestions = Array.isArray(raw?.followUpQuestions)
    ? raw.followUpQuestions
        .map((q) => (typeof q === 'string' ? q.trim() : ''))
        .filter(Boolean)
        .slice(0, 3)
    : [];

  return {
    title,
    x,
    y,
    emotion,
    secondaryEmotion,
    intensity,
    domains,
    status,
    checkInDate,
    reasons,
    uncertainFields,
    followUpQuestions,
  };
}

export function sanitizeProposedNode(raw, index = 0) {
  const base = sanitizeProposal(raw);
  const tempId =
    typeof raw?.tempId === 'string' && raw.tempId.trim()
      ? raw.tempId.trim()
      : `ai_tmp_${index + 1}`;
  const note = typeof raw?.note === 'string' ? raw.note.trim().slice(0, 400) : '';
  return {
    tempId,
    title: base.title,
    note,
    x: base.x,
    y: base.y,
    emotion: base.emotion,
    secondaryEmotion: base.secondaryEmotion,
    intensity: base.intensity,
    domains: base.domains,
    status: base.status,
    checkInDate: base.checkInDate,
  };
}

export function sanitizeProposedLinks(rawLinks) {
  if (!Array.isArray(rawLinks)) return [];
  const cleaned = [];
  for (const l of rawLinks) {
    if (!l || typeof l !== 'object') continue;
    const fromRef = typeof l.fromRef === 'string' ? l.fromRef.trim() : '';
    const toRef = typeof l.toRef === 'string' ? l.toRef.trim() : '';
    if (!fromRef || !toRef || fromRef === toRef) continue;
    const type = VALID_LINK_TYPES.includes(l.type) ? l.type : 'supports';
    const reason = typeof l.reason === 'string' ? l.reason.trim().slice(0, 200) : '';
    cleaned.push({ fromRef, toRef, type, reason });
  }
  return cleaned.slice(0, 12);
}

export function applyLockedFields(nextProposal, currentProposal, lockedFields = []) {
  if (!Array.isArray(lockedFields) || lockedFields.length === 0 || !currentProposal) {
    return nextProposal;
  }
  const merged = { ...nextProposal, reasons: { ...nextProposal.reasons } };
  for (const field of lockedFields) {
    if (field === 'title' && currentProposal.title !== undefined) merged.title = currentProposal.title;
    if (field === 'x' && currentProposal.x !== undefined) merged.x = currentProposal.x;
    if (field === 'y' && currentProposal.y !== undefined) merged.y = currentProposal.y;
    if (field === 'emotion' && currentProposal.emotion !== undefined) merged.emotion = currentProposal.emotion;
    if (field === 'secondaryEmotion') merged.secondaryEmotion = currentProposal.secondaryEmotion ?? null;
    if (field === 'intensity' && currentProposal.intensity !== undefined) merged.intensity = currentProposal.intensity;
    if (field === 'domains' && Array.isArray(currentProposal.domains)) merged.domains = [...currentProposal.domains];
    if (field === 'status' && currentProposal.status !== undefined) merged.status = currentProposal.status;
    if (field === 'checkInDate') merged.checkInDate = currentProposal.checkInDate ?? null;
  }
  merged.uncertainFields = (merged.uncertainFields || []).filter((f) => {
    if (f === 'time' && lockedFields.includes('x')) return false;
    if (f === 'impact' && lockedFields.includes('y')) return false;
    if (f === 'emotion' && lockedFields.includes('emotion')) return false;
    if (f === 'intensity' && lockedFields.includes('intensity')) return false;
    if (f === 'domains' && lockedFields.includes('domains')) return false;
    return true;
  });
  return merged;
}

function extractJsonObject(text) {
  if (typeof text !== 'string') throw new Error('Model returned empty text.');
  const trimmed = text.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : trimmed;
  try {
    return JSON.parse(candidate);
  } catch {
    const start = candidate.indexOf('{');
    const end = candidate.lastIndexOf('}');
    if (start !== -1 && end > start) {
      return JSON.parse(candidate.slice(start, end + 1));
    }
    throw new Error('Could not parse JSON from AI response.');
  }
}

const PLACEMENT_SYSTEM_PROMPT = `You are a calm, thoughtful assistant inside Memory Constellation, a personal reflection map.
Never give therapy, diagnosis, or financial advice. Never decide for the user or predict outcomes as certain.
Always reply with ONLY a valid JSON object matching this exact schema (no markdown commentary, no "color" field):
{
  "title": "short 3-7 word title",
  "x": number (-100 long past, 0 now, +100 distant future/hypothetical),
  "y": number (-100 harmful, 0 neutral, +100 beneficial),
  "emotion": "joy" | "sadness" | "anger" | "anxiety" | "calm",
  "secondaryEmotion": "joy" | "sadness" | "anger" | "anxiety" | "calm" | null,
  "intensity": number (1 to 10),
  "domains": array of 1+ from ["Finance", "Work/Study", "Family", "Friends"],
  "status": "past" | "present" | "possible",
  "checkInDate": "YYYY-MM-DD" | null,
  "reasons": {
    "time": "1 short sentence explaining x placement",
    "impact": "1 short sentence explaining y impact",
    "emotion": "1 short sentence explaining emotion choice",
    "domains": "1 short sentence explaining domains"
  },
  "uncertainFields": subset of ["time", "impact", "emotion", "domains", "intensity"],
  "followUpQuestions": up to 3 short, gentle questions about what is missing. Each under 18 words.
}`;

async function callGemini(config, systemPrompt, contents, { json = true } = {}) {
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(config.model)}:generateContent?key=${encodeURIComponent(config.apiKey)}`;
  const body = {
    systemInstruction: { parts: [{ text: systemPrompt }] },
    contents,
    generationConfig: {
      temperature: 0.45,
      ...(json ? { responseMimeType: 'application/json' } : {}),
    },
  };
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(formatProviderError('Gemini', res.status));
  }
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
}

async function callOpenAICompatible(config, systemPrompt, messages, { json = true } = {}) {
  const baseUrl = (config.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '');
  const headers = { 'Content-Type': 'application/json' };
  if (config.apiKey) headers.Authorization = `Bearer ${config.apiKey}`;
  const body = {
    model: config.model,
    temperature: 0.45,
    messages: [{ role: 'system', content: systemPrompt }, ...messages],
    ...(json ? { response_format: { type: 'json_object' } } : {}),
  };
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(formatProviderError(config.provider === 'compatible' ? 'Custom endpoint' : 'OpenAI', res.status));
  }
  const data = await res.json();
  return data?.choices?.[0]?.message?.content || '';
}

async function callAnthropic(config, systemPrompt, messages) {
  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': config.apiKey,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 1024,
      temperature: 0.45,
      system: systemPrompt,
      messages,
    }),
  });
  if (!res.ok) {
    throw new Error(formatProviderError('Anthropic (Claude)', res.status));
  }
  const data = await res.json();
  return data?.content?.[0]?.text || '';
}

function formatProviderError(name, status) {
  if (status === 401 || status === 403) return `${name} rejected the API key (${status}). Double-check your key.`;
  if (status === 404) return `${name} could not find that model or URL (${status}).`;
  if (status === 429) return `${name} rate limit reached (${status}). Wait a moment and try again.`;
  return `${name} returned HTTP ${status}. Check your API key, model name, and endpoint.`;
}

function buildDemoProposal(rawText, today, previousAnswers = []) {
  const combined = [rawText, ...previousAnswers.map((a) => a.reply || '')].join(' ').trim();
  const lower = combined.toLowerCase();

  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  const words = cleaned.split(' ').slice(0, 7).join(' ');
  const title = cleaned.length > words.length ? `${words.replace(/[,.;:]+$/, '')}…` : words || 'New reflection';

  let x = 0;
  let status = 'present';
  let timeReason = 'No strong past or future cue found yet, so this starts near "now".';
  const uncertainFields = [];

  if (/\b(last\s+year|years?\s+ago|used\s+to|childhood|long\s+ago|graduated)\b/.test(lower)) {
    x = -68;
    status = 'past';
    timeReason = 'Your wording points to an experience further in the past.';
  } else if (/\b(yesterday|last\s+week|last\s+month|happened|finished|ended|quit\s+last|missed|regret|completed|saved|built)\b/.test(lower)) {
    x = -32;
    status = 'past';
    timeReason = 'Sounds like something that has already happened recently.';
  } else if (/\b(maybe|thinking\s+about|might|plan\s+to|planning\s+to|considering|want\s+to|should\s+i|could\s+i|next\s+month|next\s+year|someday|quit\s+job|move|launch|start|goal|dream)\b/.test(lower)) {
    x = /\b(next\s+year|someday|eventually|long[\s-]?term)\b/.test(lower) ? 72 : 46;
    status = 'possible';
    timeReason = 'Reads as a future option or plan still being weighed.';
  } else if (/\b(today|currently|right\s+now|lately|this\s+week|ongoing|working\s+on|studying|building)\b/.test(lower)) {
    x = 0;
    status = 'present';
    timeReason = 'Describes something unfolding right now.';
  } else {
    x = 12;
    status = 'possible';
    uncertainFields.push('time');
  }

  let y = 0;
  let impactReason = 'Overall life impact is unclear from the short note—you can tune this slider.';
  const posHits = (lower.match(/\b(great|better|happy|excited|grow|learn|freedom|save|saved|proud|helpful|good|calm|relief|opportunity|focus|dream|love|support|enjoy|thriving|steady|progress)\b/g) || []).length;
  const negHits = (lower.match(/\b(hurt|bad|worse|burnout|burned|drain|toxic|debt|broke|stress|stressed|risk|scared|worry|worried|regret|lost|angry|frustrated|fight|conflict|exhausted|stuck|fear)\b/g) || []).length;
  if (posHits > negHits) {
    y = Math.min(85, 25 + (posHits - negHits) * 18);
    impactReason = 'Sounds mostly beneficial overall, though trade-offs may still exist.';
  } else if (negHits > posHits) {
    y = Math.max(-85, -25 - (negHits - posHits) * 18);
    impactReason = 'Signals strain or downside that may be weighing on you.';
  } else if (posHits > 0 && negHits > 0) {
    y = 15;
    impactReason = 'Contains both upside and downside—a mixed trade-off.';
    uncertainFields.push('impact');
  } else {
    uncertainFields.push('impact');
  }

  const scores = {
    joy: (lower.match(/\b(joy|excited|exciting|happy|thrilled|hope|hopeful|proud|love|fun|win|great|enjoy)\b/g) || []).length,
    sadness: (lower.match(/\b(sad|regret|miss|lonely|grief|disappointed|down|lost|burnout|burned)\b/g) || []).length,
    anger: (lower.match(/\b(angry|anger|frustrated|annoyed|mad|unfair|resent|furious|fed\s+up)\b/g) || []).length,
    anxiety: (lower.match(/\b(anxious|anxiety|fear|afraid|scared|worry|worried|nervous|risk|uncertain|stressed|stress|overwhelmed|quit|leap|unsure)\b/g) || []).length,
    calm: (lower.match(/\b(calm|clear|clarity|peace|peaceful|steady|grounded|relieved|relief|ready|saved|stable|balanced)\b/g) || []).length,
  };
  const ranked = Object.entries(scores).sort((a, b) => b[1] - a[1]);
  const emotion = ranked[0][1] > 0 ? ranked[0][0] : 'calm';
  const secondaryEmotion = ranked[1][1] > 0 ? ranked[1][0] : null;
  const emotionReason =
    ranked[0][1] > 0
      ? `Words in your note align most closely with ${emotion}${secondaryEmotion ? `, with a trace of ${secondaryEmotion}` : ''}.`
      : 'No strong feeling word stood out yet, so Calm is a neutral placeholder—your choice always wins.';
  if (ranked[0][1] === 0) uncertainFields.push('emotion');

  let intensity = 5;
  if (/\b(very|extremely|huge|massive|terrified|exhausted|obsessed|quit|life-changing|can'?t\s+stop|deeply)\b/.test(lower) || /!/.test(combined)) {
    intensity = 8;
  } else if (/\b(really|pretty|strongly|stressed|anxious|excited|burnout|big|major)\b/.test(lower)) {
    intensity = 7;
  } else if (/\b(small|minor|slightly|tiny|casual|quick|little)\b/.test(lower)) {
    intensity = 3;
  } else {
    uncertainFields.push('intensity');
  }

  const domains = [];
  if (/\b(money|budget|salary|pay|rent|debt|savings|save|saved|invest|finance|financial|runway|cost|income|buy|afford)\b/.test(lower)) domains.push('Finance');
  if (/\b(job|work|career|boss|app|startup|project|study|school|exam|degree|college|client|business|office|agency|focus|learn|course)\b/.test(lower)) domains.push('Work/Study');
  if (/\b(family|mom|dad|mother|father|sister|brother|partner|spouse|wife|husband|kid|child|parent|home)\b/.test(lower)) domains.push('Family');
  if (/\b(friend|friends|dinner|party|social|hangout|crew|buddy|roommate|community|travel)\b/.test(lower)) domains.push('Friends');
  const domainsReason =
    domains.length > 0
      ? `Detected cues connected to ${domains.join(' and ')}.`
      : 'No life domain was named explicitly, so Work/Study is a placeholder to confirm.';
  if (domains.length === 0) {
    domains.push('Work/Study');
    uncertainFields.push('domains');
  }

  let checkInDate = null;
  if (status === 'possible') {
    checkInDate = addDaysIso(today, x >= 60 ? 21 : 14);
  }

  const followUpQuestions = [];
  if (!/\b(because|so\s+that|in\s+order|reason|want\s+more|goal)\b/.test(lower)) {
    followUpQuestions.push('What is the main reason this matters to you right now?');
  }
  if (!/\b(worried|worry|risk|afraid|fear|downside|concern|if\s+it\s+fails)\b/.test(lower)) {
    followUpQuestions.push('What is your biggest worry or hesitation about it?');
  }
  if (status === 'possible' && !/\b(by\s+\w+|deadline|next\s+week|next\s+month|friday|monday|date|202\d)\b/.test(lower)) {
    followUpQuestions.push('Is there a natural deadline or check-in date you want to revisit this?');
  }
  if (!/\b(partner|family|mom|dad|friend|friends|boss|team|kids|spouse|alone|just\s+me)\b/.test(lower)) {
    followUpQuestions.push('Who else in your life would be affected by this?');
  }
  if (uncertainFields.includes('emotion')) {
    followUpQuestions.unshift('Which feeling stands out most strongly—and how intense is it (1 to 10)?');
  }

  return sanitizeProposal({
    title,
    x,
    y,
    emotion,
    secondaryEmotion,
    intensity,
    domains,
    status,
    checkInDate,
    reasons: {
      time: timeReason,
      impact: impactReason,
      emotion: emotionReason,
      domains: domainsReason,
    },
    uncertainFields,
    followUpQuestions: followUpQuestions.slice(0, 3),
  });
}

async function runProviderJson(config, systemPrompt, userPrompt, fallbackFactory) {
  if (config.provider === 'demo') return fallbackFactory();
  let text = '';
  if (config.provider === 'gemini') {
    text = await callGemini(config, systemPrompt, [{ role: 'user', parts: [{ text: userPrompt }] }]);
  } else if (config.provider === 'openai' || config.provider === 'compatible') {
    text = await callOpenAICompatible(config, systemPrompt, [{ role: 'user', content: userPrompt }]);
  } else if (config.provider === 'anthropic') {
    text = await callAnthropic(config, systemPrompt, [{ role: 'user', content: userPrompt }]);
  } else {
    throw new Error('Unsupported AI provider.');
  }
  return extractJsonObject(text);
}

export async function testProviderConnection(config) {
  if (!config.available) {
    return { ok: false, message: 'No AI provider is currently configured.' };
  }
  if (config.provider === 'demo') {
    return {
      ok: true,
      provider: 'demo',
      model: config.model,
      message: 'Local demo mode is active and ready (no external API call needed).',
    };
  }
  try {
    if (config.provider === 'gemini') {
      await callGemini(config, 'Reply with OK.', [{ role: 'user', parts: [{ text: 'ping' }] }], { json: false });
    } else if (config.provider === 'openai' || config.provider === 'compatible') {
      await callOpenAICompatible(config, 'Reply with OK.', [{ role: 'user', content: 'ping' }], { json: false });
    } else if (config.provider === 'anthropic') {
      await callAnthropic(config, 'Reply with OK.', [{ role: 'user', content: 'ping' }]);
    }
    return {
      ok: true,
      provider: config.provider,
      model: config.model,
      message: `Connected successfully to ${config.provider} (${config.model}).`,
    };
  } catch (err) {
    return {
      ok: false,
      provider: config.provider,
      model: config.model,
      message: err instanceof Error ? err.message : 'Connection test failed.',
    };
  }
}

export async function analyzeThought({ rawText, today, config }) {
  const prompt = [
    `Today's date: ${today || new Date().toISOString().slice(0, 10)}.`,
    `Analyze this raw thought or plan and propose its Memory Constellation placement.`,
    `User entry:\n"""${rawText}"""`,
  ].join('\n');

  const rawResult = await runProviderJson(config, PLACEMENT_SYSTEM_PROMPT, prompt, () =>
    buildDemoProposal(rawText, today, []),
  );
  return sanitizeProposal(rawResult);
}

export async function refineThought({ rawText, currentProposal, answers, lockedFields, today, config }) {
  const qaBlock = (answers || [])
    .map((a, i) => `Q${i + 1}: ${a.question}\nA${i + 1}: ${a.reply || '(skipped)'}`)
    .join('\n');

  const prompt = [
    `Today's date: ${today || new Date().toISOString().slice(0, 10)}.`,
    `Original entry:\n"""${rawText}"""`,
    `Current proposal JSON:\n${JSON.stringify(currentProposal)}`,
    `Follow-up answers:\n${qaBlock}`,
    `Locked fields edited directly by the user (DO NOT CHANGE these values):\n${JSON.stringify(lockedFields || [])}`,
    `Return an updated JSON proposal matching the exact schema. Only refine unlocked fields. Return empty followUpQuestions if no further questions are needed.`,
  ].join('\n\n');

  const rawResult = await runProviderJson(config, PLACEMENT_SYSTEM_PROMPT, prompt, () =>
    buildDemoProposal(rawText, today, answers || []),
  );
  const sanitized = sanitizeProposal(rawResult, currentProposal);
  return applyLockedFields(sanitized, currentProposal, lockedFields);
}

export async function buildCheckInQuestion({ node, outcome, config }) {
  const localQuestions = {
    done: `Glad you closed this loop on "${node.title}". What helped it move forward, or how do you feel about it now?`,
    still_planned: `No rush at all—"${node.title}" is still on your radar. What got in the way so far, and what small step fits best?`,
    changed: `Plans evolve. What shifted about "${node.title}", and what feels more accurate now?`,
    dropped: `Dropping an idea is a completely valid choice. What made you decide to let "${node.title}" go?`,
  };
  const fallback = localQuestions[outcome] || localQuestions.still_planned;

  if (!config.available || config.provider === 'demo') return fallback;

  try {
    const rawResult = await runProviderJson(
      config,
      'Return ONLY JSON: { "question": "..." }. Calm, non-judgmental tone, zero guilt or pressure.',
      `Write ONE gentle follow-up question (under 24 words) for plan "${node.title}" with outcome "${outcome}".`,
      () => ({ question: fallback }),
    );
    if (typeof rawResult?.question === 'string' && rawResult.question.trim()) {
      return rawResult.question.trim().slice(0, 220);
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function normalizeMessyJson(rawText) {
  return rawText
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'")
    .replace(/,\s*([}\]])/g, '$1')
    .trim();
}

function tryExtractStructuredChatJson(rawText) {
  const candidates = [];
  const fenceRegex = /```(?:json|js|javascript)?\s*([\s\S]*?)```/gi;
  let m;
  while ((m = fenceRegex.exec(rawText)) !== null) {
    if (m[1]?.trim()) candidates.push(normalizeMessyJson(m[1]));
  }
  candidates.push(normalizeMessyJson(rawText));

  for (const cand of candidates) {
    try {
      const parsed = JSON.parse(cand);
      const rawNodes = Array.isArray(parsed)
        ? parsed
        : Array.isArray(parsed?.nodes)
          ? parsed.nodes
          : Array.isArray(parsed?.proposedNodes)
            ? parsed.proposedNodes
            : null;
      if (!rawNodes || rawNodes.length === 0) continue;
      const proposedNodes = rawNodes
        .slice(0, 25)
        .map((n, i) =>
          sanitizeProposedNode(
            {
              ...n,
              title: n?.title || n?.name || n?.label,
              note: n?.note || n?.description || n?.summary || '',
              x: n?.x ?? n?.time,
              y: n?.y ?? n?.impact,
              domains: n?.domains ?? (typeof n?.domain === 'string' ? [n.domain] : undefined),
              tempId: n?.tempId || n?.id || `json_tmp_${i + 1}`,
            },
            i,
          ),
        );
      const rawLinks = Array.isArray(parsed?.links)
        ? parsed.links
        : Array.isArray(parsed?.proposedLinks)
          ? parsed.proposedLinks
          : [];
      const proposedLinks = sanitizeProposedLinks(
        rawLinks.map((l) => ({
          fromRef: l?.fromRef || l?.fromId || l?.from || '',
          toRef: l?.toRef || l?.toId || l?.to || '',
          type: l?.type,
          reason: l?.reason,
        })),
      );
      return { proposedNodes, proposedLinks };
    } catch {
      // Keep scanning other candidates
    }
  }
  return null;
}

function buildDemoChatResponse({ messages, nodes, allowReadMap, allowFillMap, today }) {
  const latestUser = [...messages].reverse().find((m) => m.role === 'user')?.content || '';
  const trimmed = latestUser.trim();

  // If user pasted a structured JSON reply from ChatGPT / Claude / Gemini, parse it directly
  if (allowFillMap && trimmed) {
    const structured = tryExtractStructuredChatJson(trimmed);
    if (structured) {
      const { proposedNodes, proposedLinks } = structured;
      const reply = `Imported structured AI reply: found ${proposedNodes.length} thought${proposedNodes.length === 1 ? '' : 's'}${proposedLinks.length > 0 ? ` and ${proposedLinks.length} link${proposedLinks.length === 1 ? '' : 's'}` : ''}. Review them below, uncheck anything that feels off, and click **Add selected to constellation**.`;
      return { reply, proposedNodes, proposedLinks };
    }
  }

  const proposedNodes = [];
  const proposedLinks = [];

  if (allowFillMap && trimmed) {
    // Split multi-line bullets or sentences into distinct candidate thoughts
    const rawParts = trimmed
      .split(/\r?\n+|(?<=[.!?])\s+/)
      .map((s) => s.replace(/^[\s\-*•\d.)]+/, '').trim())
      .filter((s) => s.length >= 10 && !/^(hi|hello|hey|can you|please|what do you|help me)\b/i.test(s));

    const parts = rawParts.slice(0, 6);
    parts.forEach((part, idx) => {
      const p = buildDemoProposal(part, today, []);
      // Spread nodes cleanly across X slightly if several land close together
      const xOffset = parts.length > 1 ? ((idx % 3) - 1) * 12 : 0;
      const nodeDraft = sanitizeProposedNode(
        {
          tempId: `ai_tmp_${idx + 1}`,
          title: p.title,
          note: part.slice(0, 280),
          x: clamp(p.x + xOffset, -100, 100, p.x),
          y: p.y,
          emotion: p.emotion,
          secondaryEmotion: p.secondaryEmotion,
          intensity: p.intensity,
          domains: p.domains,
          status: p.status,
          checkInDate: p.checkInDate,
        },
        idx,
      );
      proposedNodes.push(nodeDraft);
    });

    // Propose simple transparent links between proposed nodes sharing a domain
    for (let i = 0; i < proposedNodes.length; i += 1) {
      for (let j = i + 1; j < proposedNodes.length; j += 1) {
        const a = proposedNodes[i];
        const b = proposedNodes[j];
        const shared = a.domains.filter((d) => b.domains.includes(d));
        if (shared.length === 0) continue;
        let type = 'supports';
        if (a.status === 'past' && b.status === 'possible') type = 'led_to';
        else if ((a.y < -15 && b.y > 15) || (a.y > 15 && b.y < -15)) type = 'conflicts';
        proposedLinks.push({
          fromRef: a.tempId,
          toRef: b.tempId,
          type,
          reason: `Shares life domain (${shared.join(', ')}) based on what you shared.`,
        });
        if (proposedLinks.length >= 6) break;
      }
      if (proposedLinks.length >= 6) break;
    }
  }

  let reply = '';
  if (proposedNodes.length > 0) {
    reply = `I extracted ${proposedNodes.length} thought${proposedNodes.length === 1 ? '' : 's'}${proposedLinks.length > 0 ? ` and ${proposedLinks.length} suggested link${proposedLinks.length === 1 ? '' : 's'}` : ''} from what you shared. Review them below, uncheck anything that feels off, and click **Add selected to constellation**—you stay in control of every node and feeling.`;
  } else if (allowReadMap && Array.isArray(nodes) && nodes.length > 0) {
    const waiting = nodes.filter((n) => n.status === 'waiting');
    const highest = [...nodes].sort((a, b) => b.intensity - a.intensity)[0];
    reply = `Looking at the ${nodes.length} node${nodes.length === 1 ? '' : 's'} you shared, your strongest recorded intensity right now is "${highest.title}" (${highest.emotion}, ${highest.intensity}/10)${waiting.length > 0 ? `, and ${waiting.length} plan${waiting.length === 1 ? ' is' : 's are'} waiting for a check-in` : ''}. (Demo mode is active—connect Claude, ChatGPT, or Gemini via **Connect Model** for deeper conversation, or paste a summary with **Fill my map** enabled.)`;
  } else {
    reply =
      'I am running in local Demo mode right now. You can paste a summary of what your other AI knows about you (with **Fill my map** enabled) to test auto-populating your constellation, or click **Connect Model** above to link Claude, ChatGPT, Gemini, or a local Ollama model.';
  }

  return { reply, proposedNodes, proposedLinks };
}

export async function chatWithConstellation({
  messages,
  nodes = [],
  links = [],
  allowReadMap = false,
  allowFillMap = false,
  today,
  config,
}) {
  if (config.provider === 'demo') {
    return buildDemoChatResponse({ messages, nodes, allowReadMap, allowFillMap, today });
  }

  const mapDigest =
    allowReadMap && Array.isArray(nodes)
      ? JSON.stringify({
          nodes: nodes.slice(0, 60).map((n) => ({
            id: n.id,
            title: n.title,
            x: n.x,
            y: n.y,
            emotion: n.emotion,
            secondaryEmotion: n.secondaryEmotion || null,
            intensity: n.intensity,
            domains: n.domains,
            status: n.status,
            note: (n.note || '').slice(0, 140),
          })),
          links: (links || []).slice(0, 80).map((l) => ({
            fromId: l.fromId,
            toId: l.toId,
            type: l.type,
            reason: (l.reason || '').slice(0, 100),
          })),
        })
      : null;

  const systemParts = [
    `You are a calm, thoughtful reflection companion inside Memory Constellation (today: ${today || new Date().toISOString().slice(0, 10)}).`,
    `Safety & ethics rules:`,
    `- This is not therapy, diagnosis, or financial advice.`,
    `- Never decide for the user or predict outcomes as certain.`,
    `- Be honest: you only know what is explicitly in the conversation or the shared map below. Never pretend to remember facts the user didn't provide.`,
    `- Cite recorded node titles when referencing the user's map.`,
  ];

  if (mapDigest) {
    systemParts.push(`\nThe user granted READ access to their current Memory Constellation map:\n${mapDigest}`);
  } else {
    systemParts.push(`\nThe user has NOT shared their existing map in this message.`);
  }

  if (allowFillMap) {
    systemParts.push(
      `\nThe user granted FILL access so you can propose structured nodes & links for their approval.`,
      `Return ONLY valid JSON (no markdown fences, no "color" field) matching this exact schema:`,
      `{
  "reply": "helpful conversational reply referencing what you extracted or asking 1 short clarifying question",
  "proposedNodes": [
    {
      "tempId": "tmp_1",
      "title": "short 3-7 word title",
      "note": "concise factual context from user message",
      "x": number (-100 long past to 0 now to +100 distant future),
      "y": number (-100 harmful to 0 neutral to +100 beneficial),
      "emotion": "joy" | "sadness" | "anger" | "anxiety" | "calm",
      "secondaryEmotion": "joy" | "sadness" | "anger" | "anxiety" | "calm" | null,
      "intensity": number (1 to 10),
      "domains": array of 1+ from ["Finance", "Work/Study", "Family", "Friends"],
      "status": "past" | "present" | "possible",
      "checkInDate": "YYYY-MM-DD" | null
    }
  ],
  "proposedLinks": [
    { "fromRef": "existing node id or tmp_id", "toRef": "existing node id or tmp_id", "type": "supports" | "conflicts" | "led_to", "reason": "short reason" }
  ]
}`,
      `Only propose nodes grounded in facts the user actually shared. If there is nothing concrete to add, return empty arrays.`,
    );
  } else {
    systemParts.push(
      `\nThe user has NOT enabled Fill access, so reply naturally in plain conversational text (do not propose JSON nodes).`,
    );
  }

  const systemPrompt = systemParts.join('\n');
  const trimmedMessages = (messages || [])
    .filter((m) => (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .slice(-14)
    .map((m) => ({ role: m.role, content: m.content.trim() }));

  let text = '';
  if (config.provider === 'gemini') {
    const contents = trimmedMessages.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));
    text = await callGemini(config, systemPrompt, contents, { json: allowFillMap });
  } else if (config.provider === 'openai' || config.provider === 'compatible') {
    text = await callOpenAICompatible(config, systemPrompt, trimmedMessages, { json: allowFillMap });
  } else if (config.provider === 'anthropic') {
    text = await callAnthropic(config, systemPrompt, trimmedMessages);
  } else {
    throw new Error('Unsupported AI provider.');
  }

  if (!allowFillMap) {
    return { reply: text.trim(), proposedNodes: [], proposedLinks: [] };
  }

  try {
    const parsed = extractJsonObject(text);
    const reply =
      typeof parsed?.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : 'I reviewed what you shared and prepared suggested nodes below.';
    const proposedNodes = Array.isArray(parsed?.proposedNodes)
      ? parsed.proposedNodes.slice(0, 10).map((n, i) => sanitizeProposedNode(n, i))
      : [];
    const proposedLinks = sanitizeProposedLinks(parsed?.proposedLinks);
    return { reply, proposedNodes, proposedLinks };
  } catch {
    return { reply: text.trim(), proposedNodes: [], proposedLinks: [] };
  }
}
