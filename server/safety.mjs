export const CRISIS_GUIDANCE = {
  title: 'Please pause and reach out for real-world support',
  message:
    'This entry suggests you may be in danger or thinking about hurting yourself. Memory Constellation is a personal reflection tool—not therapy, crisis care, or emergency help—so analysis has been paused.',
  steps: [
    'If you are in immediate danger, contact your local emergency services right away (e.g., 911 in the US/Canada, 112 in the EU, 999 in the UK).',
    'In the US and Canada, call or text 988 to reach the Suicide & Crisis Lifeline (free, confidential, 24/7).',
    'Outside North America, find free, confidential local support at https://findahelpline.com/.',
    'Reach out to a friend, family member, or someone else you trust and let them know you need company right now.',
  ],
};

// Word-boundary patterns tuned to catch self-harm / imminent danger signals
// while avoiding common idioms like "kill time" or "meeting deadline".
const CRISIS_PATTERNS = [
  /\b(?:kill|end|hurt|harm|cut)\s+(?:myself|my\s+life|my\s+own\s+life)\b/i,
  /\b(?:want|going|plan|planning|wanting|thinking)\s+(?:about\s+)?to\s+(?:die|disappear\s+forever|end\s+it\s+all)\b/i,
  /\bsuicid(?:e|al)\b/i,
  /\bself[\s-]?harm\b/i,
  /\bdon'?t\s+want\s+to\s+(?:live|be\s+alive|wake\s+up)\b/i,
  /\bno\s+reason\s+to\s+live\b/i,
  /\boverdos(?:e|ing)\s+on\b/i,
  /\b(?:he|she|they|someone|partner)\s+(?:is|are)?\s*(?:hitting|beating|threatening\s+to\s+kill|going\s+to\s+hurt)\s+me\b/i,
  /\bnot\s+safe\s+(?:at\s+home|right\s+now|tonight)\b/i,
  /\bin\s+immediate\s+danger\b/i,
];

/**
 * Checks raw text for self-harm, suicide, or immediate danger cues.
 * Returns { triggered: boolean } without echoing sensitive text back.
 */
export function detectCrisisText(text) {
  if (typeof text !== 'string' || !text.trim()) {
    return { triggered: false };
  }
  const normalized = text.replace(/\s+/g, ' ').trim();
  const triggered = CRISIS_PATTERNS.some((pattern) => pattern.test(normalized));
  return { triggered };
}
