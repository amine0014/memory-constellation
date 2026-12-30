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

export const MEMORY_EXPORT_PROMPT = `Please summarize everything you know about me that would help map my thoughts and decisions:
- Important past turning points or lessons (and how they felt)
- What I am currently working on or experiencing
- My upcoming plans, goals, or ideas I am weighing
- Any ongoing worries, trade-offs, or tensions between priorities
- Keep each item as one short bullet point, grouped under Finance, Work/Study, Family, or Friends.
Do not guess or invent facts—only list what I have actually told you.`;

function clamp(num: number, min: number, max: number): number {
  if (!Number.isFinite(num)) return 0;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function classifySingleLine(line: string, index: number, total: number, today: Date): ProposedNodeDraft {
  const lower = line.toLowerCase();
  const words = line.replace(/\s+/g, ' ').trim().split(' ').slice(0, 7).join(' ');
  const title = line.length > words.length ? `${words.replace(/[,.;:]+$/, '')}…` : words || 'New thought';

  // Time (X) & status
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

  // Spread nodes slightly along X if several entries share the same region
  const spread = total > 1 ? ((index % 3) - 1) * 10 : 0;
  x = clamp(x + spread, -100, 100);

  // Impact (Y)
  const posHits = (lower.match(/\b(great|better|happy|excited|grow|learn|freedom|save|saved|proud|helpful|good|calm|relief|opportunity|focus|dream|love|support|enjoy|thriving|steady|progress|marathon|rest)\b/g) || []).length;
  const negHits = (lower.match(/\b(hurt|bad|worse|burnout|burned|drain|toxic|debt|broke|stress|stressed|risk|scared|worry|worried|regret|lost|angry|frustrated|fight|conflict|exhausted|stuck|fear|lower\s+income|anxious)\b/g) || []).length;
  let y = 0;
  if (posHits > negHits) y = Math.min(85, 25 + (posHits - negHits) * 18);
  else if (negHits > posHits) y = Math.max(-85, -25 - (negHits - posHits) * 18);
  else if (posHits > 0 && negHits > 0) y = 12;

  // Emotion & secondary emotion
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

  // Intensity (1 to 10)
  let intensity = 5;
  if (/\b(very|extremely|huge|massive|terrified|exhausted|obsessed|quit|life-changing|deeply)\b/.test(lower) || /!/.test(line)) {
    intensity = 8;
  } else if (/\b(really|pretty|strongly|stressed|anxious|excited|burnout|big|major|worried)\b/.test(lower)) {
    intensity = 7;
  } else if (/\b(small|minor|slightly|tiny|casual|quick|little)\b/.test(lower)) {
    intensity = 3;
  }

  // Domains
  const domains: Domain[] = [];
  if (/\b(money|budget|salary|pay|rent|debt|savings|save|saved|invest|finance|financial|runway|cost|income|buy|afford)\b/.test(lower)) {
    domains.push('Finance');
  }
  if (/\b(job|work|career|boss|app|startup|project|study|school|exam|degree|college|client|business|office|agency|focus|learn|course|freelance)\b/.test(lower)) {
    domains.push('Work/Study');
  }
  if (/\b(family|mom|dad|mother|father|sister|brother|partner|spouse|wife|husband|kid|child|parent|home)\b/.test(lower)) {
    domains.push('Family');
  }
  if (/\b(friend|friends|dinner|party|social|hangout|crew|buddy|roommate|community|travel)\b/.test(lower)) {
    domains.push('Friends');
  }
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
 * Pure client-side extractor for static builds (e.g. GitHub Pages with no Node server running).
 * Keeps 100% of pasted text local in the browser and always omits any stored `color` field.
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
      : 'Paste a few bullet points or short sentences about your past events, current work, goals, or worries so I can extract them locally into your constellation.';

  return { safetyStop: false, reply, proposedNodes, proposedLinks };
}
