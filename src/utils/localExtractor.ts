import { DOMAIN_LIST, normalizeEmotion } from '../constants/taxonomy';
import type {
  Domain,
  Emotion,
  LinkType,
  NodeStatus,
  ProposedLinkDraft,
  ProposedNodeDraft,
} from '../types/constellation';
import { addDaysFromDate, getTodayIso } from './checkin';
import { detectCrisisText } from './safety';

export const MEMORY_EXPORT_PROMPT = `Map what you genuinely know about me into a JSON block for Memory Constellation.
Include my past turning points, current projects/focus, future plans or ideas, ongoing worries, and how they connect.
Do NOT guess or invent facts—only include things I have actually told you. Do NOT include any "color" field.

Return ONLY a \`\`\`json\`\`\` block using this exact schema:
{
  "nodes": [
    {
      "tempId": "n1",
      "title": "Short 3-7 word title",
      "note": "Brief factual context from what I told you",
      "x": 0,
      "y": 0,
      "emotion": "joy | sadness | anger | anxiety | calm",
      "secondaryEmotion": null,
      "intensity": 6,
      "domains": ["Work/Study"],
      "status": "past | present | possible",
      "checkInDate": null
    }
  ],
  "links": [
    {
      "fromRef": "n1",
      "toRef": "n2",
      "type": "supports | conflicts | led_to",
      "reason": "One short sentence explaining the connection"
    }
  ]
}

Rules for coordinates:
- x (time): -100 (long past) to 0 (now) to +100 (distant future / hypothetical)
- y (impact): -100 (harmful) to 0 (neutral) to +100 (beneficial)
- intensity: integer 1 to 10
- domains: one or more from ["Finance", "Work/Study", "Family", "Friends"]
- checkInDate: optional "YYYY-MM-DD" for future/possible plans, otherwise null`;

const VALID_STATUSES: NodeStatus[] = ['past', 'present', 'possible', 'waiting', 'dropped'];
const VALID_LINK_TYPES: LinkType[] = ['supports', 'conflicts', 'led_to'];

function clamp(num: unknown, min: number, max: number, fallback = 0): number {
  const n = Number(num);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeDomains(raw: unknown): Domain[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' && raw.trim() ? raw.split(/[,;&]+/) : [];
  if (list.length === 0) return ['Work/Study'];
  const mapped: Domain[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const trimmed = item.trim();
    const low = trimmed.toLowerCase();
    let match: Domain | null = null;
    if (DOMAIN_LIST.includes(trimmed as Domain)) match = trimmed as Domain;
    else if (low.includes('finance') || low.includes('money') || low.includes('budget')) match = 'Finance';
    else if (low.includes('work') || low.includes('study') || low.includes('job') || low.includes('career')) match = 'Work/Study';
    else if (low.includes('family') || low.includes('partner') || low.includes('parent') || low.includes('home')) match = 'Family';
    else if (low.includes('friend') || low.includes('social')) match = 'Friends';
    if (match && !mapped.includes(match)) mapped.push(match);
  }
  return mapped.length > 0 ? mapped : ['Work/Study'];
}

/**
 * Strips invisible characters, normalizes mobile smart quotes, strips comments
 * outside quoted strings, and removes trailing commas before `}` or `]`.
 */
export function normalizeMessyJsonText(rawText: string): string {
  const cleaned = rawText
    .replace(/^\uFEFF/, '')
    .replace(/[\u200B-\u200D]/g, '')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u201C\u201D\u201E\u201F]/g, '"')
    .replace(/[\u2018\u2019\u201A\u201B]/g, "'");

  // Strip // and /* */ comments only outside JSON string literals
  let out = '';
  let inString = false;
  let escape = false;
  for (let i = 0; i < cleaned.length; i += 1) {
    const ch = cleaned[i];
    const next = cleaned[i + 1];
    if (inString) {
      out += ch;
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      out += ch;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < cleaned.length && cleaned[i] !== '\n') i += 1;
      if (i < cleaned.length) out += '\n';
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < cleaned.length && !(cleaned[i] === '*' && cleaned[i + 1] === '/')) i += 1;
      i += 1;
      continue;
    }
    out += ch;
  }

  // Remove trailing commas before closing brace/bracket
  return out.replace(/,\s*([}\]])/g, '$1').trim();
}

function findBalancedCandidates(text: string): string[] {
  const results: string[] = [];
  let inString = false;
  let escape = false;
  const stack: string[] = [];
  let start = -1;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escape) escape = false;
      else if (ch === '\\') escape = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === '{' || ch === '[') {
      if (stack.length === 0) start = i;
      stack.push(ch);
    } else if (ch === '}' || ch === ']') {
      const open = stack[stack.length - 1];
      if ((open === '{' && ch === '}') || (open === '[' && ch === ']')) {
        stack.pop();
        if (stack.length === 0 && start !== -1) {
          results.push(text.slice(start, i + 1));
          start = -1;
        }
      }
    }
  }
  return results;
}

export function repairAndParseJsonCandidates(rawText: string): unknown[] {
  const candidates: string[] = [];

  // 1. Scan ALL fenced code blocks first (mobile AI replies sometimes contain multiple blocks)
  const fenceRegex = /```(?:json|js|javascript)?\s*([\s\S]*?)```/gi;
  let match: RegExpExecArray | null;
  while ((match = fenceRegex.exec(rawText)) !== null) {
    if (match[1]?.trim()) {
      candidates.push(normalizeMessyJsonText(match[1]));
    }
  }

  // 2. Also include balanced {...} / [...] blocks from the normalized text
  const normalized = normalizeMessyJsonText(rawText);
  candidates.push(normalized);
  for (const bal of findBalancedCandidates(normalized)) {
    candidates.push(bal);
  }

  const parsedValues: unknown[] = [];
  const seen = new Set<string>();
  for (const c of candidates) {
    if (!c || seen.has(c)) continue;
    seen.add(c);
    try {
      parsedValues.push(JSON.parse(c));
    } catch {
      // Keep scanning other candidates
    }
  }
  return parsedValues;
}

/**
 * Reliable clipboard copy helper that works on HTTPS, localhost, mobile browsers,
 * and plain HTTP LAN URLs (where navigator.clipboard may be unavailable).
 */
export async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to legacy textarea copy
    }
  }
  if (typeof document === 'undefined') return false;
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.left = '-9999px';
    area.style.top = '0';
    document.body.appendChild(area);
    area.focus();
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

/**
 * Reads plain text from clipboard in one tap when supported & permitted.
 * Returns null cleanly if blocked or unavailable so the UI can focus the textarea instead.
 */
export async function readTextFromClipboard(): Promise<string | null> {
  if (typeof navigator === 'undefined' || !navigator.clipboard?.readText) {
    return null;
  }
  try {
    const text = await navigator.clipboard.readText();
    return text && text.trim() ? text : null;
  } catch {
    return null;
  }
}

function mapParsedPayload(parsed: unknown): {
  proposedNodes: ProposedNodeDraft[];
  proposedLinks: ProposedLinkDraft[];
} | null {
  if (!parsed || typeof parsed !== 'object') return null;

  let rawNodes: unknown[] | null = null;
  let rawLinks: unknown[] = [];

  if (Array.isArray(parsed)) {
    // Support top-level array format: [ { "title": ... }, ... ]
    rawNodes = parsed;
  } else {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.nodes)) rawNodes = obj.nodes;
    else if (Array.isArray(obj.proposedNodes)) rawNodes = obj.proposedNodes;
    if (Array.isArray(obj.links)) rawLinks = obj.links;
    else if (Array.isArray(obj.proposedLinks)) rawLinks = obj.proposedLinks;
  }

  if (!rawNodes || rawNodes.length === 0) return null;

  const proposedNodes: ProposedNodeDraft[] = [];
  rawNodes.slice(0, 25).forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const n = entry as Record<string, unknown>;
    const rawTitle = n.title ?? n.name ?? n.label;
    if (typeof rawTitle !== 'string' || !rawTitle.trim()) return;

    const tempId =
      typeof n.tempId === 'string' && n.tempId.trim()
        ? n.tempId.trim()
        : typeof n.id === 'string' && n.id.trim()
          ? n.id.trim()
          : `json_tmp_${idx + 1}`;
    const title = rawTitle.trim().slice(0, 80);
    const rawNote = n.note ?? n.description ?? n.summary;
    const note = typeof rawNote === 'string' ? rawNote.trim().slice(0, 400) : '';
    const x = clamp(n.x ?? n.time, -100, 100, 0);
    const y = clamp(n.y ?? n.impact, -100, 100, 0);
    const emotion = normalizeEmotion(n.emotion ?? n.feeling, 'calm');
    let secondaryEmotion: Emotion | null = null;
    if (n.secondaryEmotion) {
      const normSec = normalizeEmotion(n.secondaryEmotion, emotion);
      if (normSec !== emotion) secondaryEmotion = normSec;
    }
    const intensity = clamp(n.intensity ?? n.strength, 1, 10, 5);
    const domains = normalizeDomains(n.domains ?? n.domain);
    const status: NodeStatus =
      typeof n.status === 'string' && VALID_STATUSES.includes(n.status as NodeStatus)
        ? (n.status as NodeStatus)
        : x <= -15
          ? 'past'
          : x >= 15
            ? 'possible'
            : 'present';
    const checkInDate =
      typeof n.checkInDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.checkInDate.trim())
        ? n.checkInDate.trim()
        : null;

    // Color is intentionally never stored on proposed nodes.
    proposedNodes.push({
      tempId,
      title,
      note,
      x,
      y,
      emotion,
      secondaryEmotion,
      intensity,
      domains,
      status,
      checkInDate,
    });
  });

  if (proposedNodes.length === 0) return null;

  const proposedLinks: ProposedLinkDraft[] = [];
  for (const entry of rawLinks.slice(0, 40)) {
    if (!entry || typeof entry !== 'object') continue;
    const l = entry as Record<string, unknown>;
    const rawFrom = l.fromRef ?? l.fromId ?? l.from;
    const rawTo = l.toRef ?? l.toId ?? l.to;
    const fromRef = typeof rawFrom === 'string' ? rawFrom.trim() : '';
    const toRef = typeof rawTo === 'string' ? rawTo.trim() : '';
    if (!fromRef || !toRef || fromRef === toRef) continue;
    const type: LinkType =
      typeof l.type === 'string' && VALID_LINK_TYPES.includes(l.type as LinkType)
        ? (l.type as LinkType)
        : 'supports';
    const reason = typeof l.reason === 'string' ? l.reason.trim().slice(0, 220) : '';
    proposedLinks.push({ fromRef, toRef, type, reason });
  }

  return { proposedNodes, proposedLinks };
}

function tryParseStructuredJson(rawText: string): {
  proposedNodes: ProposedNodeDraft[];
  proposedLinks: ProposedLinkDraft[];
} | null {
  const parsedValues = repairAndParseJsonCandidates(rawText);
  for (const val of parsedValues) {
    const mapped = mapParsedPayload(val);
    if (mapped) return mapped;
  }
  return null;
}

/**
 * Returns true if the text contains a valid structured Memory Constellation JSON object
 * or array (handles smart quotes, comments, trailing commas, and ```json``` fences).
 */
export function hasStructuredAiJson(rawText: string): boolean {
  return tryParseStructuredJson(rawText) !== null;
}

export function parseAiJsonWithDiagnostics(rawText: string):
  | { ok: true; proposedNodes: ProposedNodeDraft[]; proposedLinks: ProposedLinkDraft[] }
  | { ok: false; reason: string } {
  const trimmed = rawText.trim();
  if (!trimmed) return { ok: false, reason: 'Nothing pasted yet.' };
  const result = tryParseStructuredJson(trimmed);
  if (result) return { ok: true, ...result };
  if (trimmed.includes('{') || trimmed.includes('[')) {
    return {
      ok: false,
      reason:
        'That JSON looks incomplete or missing a "nodes" array with "title" fields. Try copying the full reply from your AI again.',
    };
  }
  return {
    ok: false,
    reason: 'No JSON block found yet. Use "1. Copy prompt" in your AI app, or write 2–5 short bullet points.',
  };
}

function classifySingleLine(line: string, index: number, total: number, today: Date): ProposedNodeDraft {
  const lower = line.toLowerCase();
  const words = line.replace(/\s+/g, ' ').trim().split(' ').slice(0, 7).join(' ');
  const title = line.length > words.length ? `${words.replace(/[,.;:]+$/, '')}…` : words || 'New thought';

  let x = 0;
  let status: NodeStatus = 'present';
  if (/\b(last\s+year|years?\s+ago|used\s+to|childhood|long\s+ago|graduated)\b/.test(lower)) {
    x = -68;
    status = 'past';
  } else if (/\b(yesterday|last\s+week|last\s+month|happened|finished|ended|missed|regret|completed|saved|built|left\s+my)\b/.test(lower)) {
    x = -34;
    status = 'past';
  } else if (/\b(maybe|thinking\s+about|might|plan\s+to|planning\s+to|considering|want\s+to|should\s+i|could\s+i|next\s+month|next\s+year|someday|quit|move|launch|start|goal|dream|hoping\s+to)\b/.test(lower)) {
    x = /\b(next\s+year|someday|eventually|long[\s-]?term)\b/.test(lower) ? 72 : 46;
    status = 'possible';
  } else if (/\b(today|currently|right\s+now|lately|this\s+week|ongoing|working\s+on|studying|building|learning)\b/.test(lower)) {
    x = 0;
    status = 'present';
  } else {
    x = 18;
    status = 'possible';
  }

  const spread = total > 1 ? ((index % 3) - 1) * 10 : 0;
  x = clamp(x + spread, -100, 100);

  const posHits = (lower.match(/\b(great|better|happy|excited|grow|learn|freedom|save|saved|proud|helpful|good|calm|relief|opportunity|focus|dream|love|support|enjoy|thriving|steady|progress|marathon|rest)\b/g) || []).length;
  const negHits = (lower.match(/\b(hurt|bad|worse|burnout|burned|drain|toxic|debt|broke|stress|stressed|risk|scared|worry|worried|regret|lost|angry|frustrated|fight|conflict|exhausted|stuck|fear|lower\s+income|anxious)\b/g) || []).length;
  let y = 0;
  if (posHits > negHits) y = Math.min(85, 25 + (posHits - negHits) * 18);
  else if (negHits > posHits) y = Math.max(-85, -25 - (negHits - posHits) * 18);
  else if (posHits > 0 && negHits > 0) y = 12;

  const scores: Record<Emotion, number> = {
    joy: (lower.match(/\b(joy|excited|exciting|happy|thrilled|hope|hopeful|proud|love|fun|win|great|enjoy)\b/g) || []).length,
    sadness: (lower.match(/\b(sad|regret|miss|lonely|grief|disappointed|down|lost|burnout|burned)\b/g) || []).length,
    anger: (lower.match(/\b(angry|anger|frustrated|annoyed|mad|unfair|resent|furious|fed\s+up)\b/g) || []).length,
    anxiety: (lower.match(/\b(anxious|anxiety|fear|afraid|scared|worry|worried|nervous|risk|uncertain|stressed|stress|overwhelmed|quit|leap|unsure|lower\s+income)\b/g) || []).length,
    calm: (lower.match(/\b(calm|clear|clarity|peace|peaceful|steady|grounded|relieved|relief|ready|saved|stable|balanced|rest)\b/g) || []).length,
  };
  const ranked = (Object.entries(scores) as Array<[Emotion, number]>).sort((a, b) => b[1] - a[1]);
  const emotion: Emotion = ranked[0][1] > 0 ? ranked[0][0] : 'calm';
  const secondaryEmotion: Emotion | null = ranked[1][1] > 0 ? ranked[1][0] : null;

  let intensity = 5;
  if (/\b(very|extremely|huge|massive|terrified|exhausted|obsessed|quit|life-changing|deeply)\b/.test(lower) || /!/.test(line)) {
    intensity = 8;
  } else if (/\b(really|pretty|strongly|stressed|anxious|excited|burnout|big|major|worried)\b/.test(lower)) {
    intensity = 7;
  } else if (/\b(small|minor|slightly|tiny|casual|quick|little)\b/.test(lower)) {
    intensity = 3;
  }

  const domains: Domain[] = [];
  if (/\b(money|budget|salary|pay|rent|debt|savings|save|saved|invest|finance|financial|runway|cost|income|buy|afford)\b/.test(lower)) domains.push('Finance');
  if (/\b(job|work|career|boss|app|startup|project|study|school|exam|degree|college|client|business|office|agency|focus|learn|course|freelance)\b/.test(lower)) domains.push('Work/Study');
  if (/\b(family|mom|dad|mother|father|sister|brother|partner|spouse|wife|husband|kid|child|parent|home)\b/.test(lower)) domains.push('Family');
  if (/\b(friend|friends|dinner|party|social|hangout|crew|buddy|roommate|community|travel)\b/.test(lower)) domains.push('Friends');
  if (domains.length === 0) domains.push('Work/Study');

  return {
    tempId: `local_tmp_${index + 1}`,
    title: title.slice(0, 80),
    note: line.slice(0, 280),
    x,
    y: clamp(y, -100, 100),
    emotion,
    secondaryEmotion,
    intensity: clamp(intensity, 1, 10),
    domains,
    status,
    checkInDate: status === 'possible' ? addDaysFromDate(today, x >= 60 ? 21 : 14) : null,
  };
}

/**
 * Pure client-side extractor supporting messy structured JSON AI replies
 * (from ChatGPT, Claude, or Gemini on mobile/desktop) and plain bullet lists / sentences.
 */
export function extractConstellationLocally(
  rawText: string,
  todayIso: string = getTodayIso(),
): {
  safetyStop: boolean;
  reply: string;
  proposedNodes: ProposedNodeDraft[];
  proposedLinks: ProposedLinkDraft[];
} {
  if (detectCrisisText(rawText).triggered) {
    return {
      safetyStop: true,
      reply: '',
      proposedNodes: [],
      proposedLinks: [],
    };
  }

  const jsonResult = tryParseStructuredJson(rawText);
  if (jsonResult) {
    const { proposedNodes, proposedLinks } = jsonResult;
    return {
      safetyStop: false,
      reply: `Imported structured AI reply: found ${proposedNodes.length} thought${proposedNodes.length === 1 ? '' : 's'}${proposedLinks.length > 0 ? ` and ${proposedLinks.length} link${proposedLinks.length === 1 ? '' : 's'}` : ''}. Review them below, uncheck anything that feels off, and click Add selected to constellation.`,
      proposedNodes,
      proposedLinks,
    };
  }

  const todayDate = /^\d{4}-\d{2}-\d{2}$/.test(todayIso) ? new Date(`${todayIso}T12:00:00`) : new Date();
  const parts = rawText
    .split(/\r?\n+|(?<=[.!?])\s+/)
    .map((s) => s.replace(/^[\s\-*•\d.)]+/, '').trim())
    .filter((s) => s.length >= 10 && !/^(hi|hello|hey|can you|please|what do you|help me|here is|summary)\b/i.test(s))
    .slice(0, 6);

  const proposedNodes = parts.map((line, i) => classifySingleLine(line, i, parts.length, todayDate));

  const proposedLinks: ProposedLinkDraft[] = [];
  for (let i = 0; i < proposedNodes.length; i += 1) {
    for (let j = i + 1; j < proposedNodes.length; j += 1) {
      const a = proposedNodes[i];
      const b = proposedNodes[j];
      const shared = a.domains.filter((d) => b.domains.includes(d));
      if (shared.length === 0) continue;
      let type: LinkType = 'supports';
      if (a.status === 'past' && b.status === 'possible') type = 'led_to';
      else if ((a.y < -15 && b.y > 15) || (a.y > 15 && b.y < -15)) type = 'conflicts';
      proposedLinks.push({
        fromRef: a.tempId,
        toRef: b.tempId,
        type,
        reason: `Shares life domain (${shared.join(', ')}).`,
      });
      if (proposedLinks.length >= 6) break;
    }
    if (proposedLinks.length >= 6) break;
  }

  const reply =
    proposedNodes.length > 0
      ? `Processed locally in your browser: found ${proposedNodes.length} thought${proposedNodes.length === 1 ? '' : 's'}${proposedLinks.length > 0 ? ` and ${proposedLinks.length} suggested link${proposedLinks.length === 1 ? '' : 's'}` : ''}. Uncheck anything you don't want, then add the rest to your 3D graph.`
      : 'Tap Copy prompt above, paste it into ChatGPT / Claude / Gemini, and paste the reply here (JSON or bullet points) to fill your constellation.';

  return { safetyStop: false, reply, proposedNodes, proposedLinks };
}
