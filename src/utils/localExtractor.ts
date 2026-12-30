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

function clamp(num: number, min: number, max: number, fallback = 0): number {
  const n = Number(num);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function normalizeDomains(raw: unknown): Domain[] {
  if (!Array.isArray(raw)) return ['Work/Study'];
  const mapped: Domain[] = [];
  for (const item of raw) {
    if (typeof item !== 'string') continue;
    const low = item.trim().toLowerCase();
    let match: Domain | null = null;
    if (DOMAIN_LIST.includes(item as Domain)) match = item as Domain;
    else if (low.includes('finance') || low.includes('money') || low.includes('budget')) match = 'Finance';
    else if (low.includes('work') || low.includes('study') || low.includes('job') || low.includes('career')) match = 'Work/Study';
    else if (low.includes('family') || low.includes('partner') || low.includes('parent') || low.includes('home')) match = 'Family';
    else if (low.includes('friend') || low.includes('social')) match = 'Friends';
    if (match && !mapped.includes(match)) mapped.push(match);
  }
  return mapped.length > 0 ? mapped : ['Work/Study'];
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

/**
 * Returns true if the text contains a valid structured Memory Constellation JSON object
 * (bare or wrapped in ```json``` fences) with at least one node.
 */
export function hasStructuredAiJson(rawText: string): boolean {
  return tryParseStructuredJson(rawText) !== null;
}

function tryParseStructuredJson(rawText: string): {
  proposedNodes: ProposedNodeDraft[];
  proposedLinks: ProposedLinkDraft[];
} | null {
  const fenced = rawText.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : rawText.trim();
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end <= start) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate.slice(start, end + 1));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;

  const obj = parsed as Record<string, unknown>;
  const rawNodes = Array.isArray(obj.nodes)
    ? obj.nodes
    : Array.isArray(obj.proposedNodes)
      ? obj.proposedNodes
      : null;
  if (!rawNodes || rawNodes.length === 0) return null;

  const proposedNodes: ProposedNodeDraft[] = [];
  rawNodes.slice(0, 25).forEach((entry, idx) => {
    if (!entry || typeof entry !== 'object') return;
    const n = entry as Record<string, unknown>;
    const tempId =
      typeof n.tempId === 'string' && n.tempId.trim()
        ? n.tempId.trim()
        : typeof n.id === 'string' && n.id.trim()
          ? n.id.trim()
          : `json_tmp_${idx + 1}`;
    const title =
      typeof n.title === 'string' && n.title.trim()
        ? n.title.trim().slice(0, 80)
        : `Thought ${idx + 1}`;
    const note = typeof n.note === 'string' ? n.note.trim().slice(0, 400) : '';
    const x = clamp(n.x as number, -100, 100, 0);
    const y = clamp(n.y as number, -100, 100, 0);
    const emotion = normalizeEmotion(n.emotion, 'calm');
    let secondaryEmotion: Emotion | null = null;
    if (n.secondaryEmotion) {
      const normSec = normalizeEmotion(n.secondaryEmotion, emotion);
      if (normSec !== emotion) secondaryEmotion = normSec;
    }
    const intensity = clamp(n.intensity as number, 1, 10, 5);
    const domains = normalizeDomains(n.domains);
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

  const rawLinks = Array.isArray(obj.links)
    ? obj.links
    : Array.isArray(obj.proposedLinks)
      ? obj.proposedLinks
      : [];
  const proposedLinks: ProposedLinkDraft[] = [];
  for (const entry of rawLinks.slice(0, 40)) {
    if (!entry || typeof entry !== 'object') continue;
    const l = entry as Record<string, unknown>;
    const fromRef =
      typeof l.fromRef === 'string' && l.fromRef.trim()
        ? l.fromRef.trim()
        : typeof l.fromId === 'string' && l.fromId.trim()
          ? l.fromId.trim()
          : '';
    const toRef =
      typeof l.toRef === 'string' && l.toRef.trim()
        ? l.toRef.trim()
        : typeof l.toId === 'string' && l.toId.trim()
          ? l.toId.trim()
          : '';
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
 * Pure client-side extractor supporting both structured ```json``` AI responses
 * (from ChatGPT, Claude, or Gemini) and plain bullet lists / sentences.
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

  // First try structured JSON imported directly from ChatGPT / Claude / Gemini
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
