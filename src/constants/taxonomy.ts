import type { Domain, Emotion, LinkType, NodeStatus } from '../types/constellation';

export interface EmotionMeta {
  id: Emotion;
  label: string;
  shortLabel: string;
  color: string;
  description: string;
}

export const EMOTION_LIST: Emotion[] = ['joy', 'sadness', 'anger', 'anxiety', 'calm'];

export const EMOTION_META: Record<Emotion, EmotionMeta> = {
  joy: {
    id: 'joy',
    label: 'Joy / Excitement',
    shortLabel: 'Joy',
    color: '#FFC107',
    description: 'Energy, hope, curiosity, or momentum',
  },
  sadness: {
    id: 'sadness',
    label: 'Sadness / Regret',
    shortLabel: 'Sadness',
    color: '#3B82F6',
    description: 'Loss, heaviness, longing, or hindsight',
  },
  anger: {
    id: 'anger',
    label: 'Anger / Frustration',
    shortLabel: 'Anger',
    color: '#EF4444',
    description: 'Friction, crossed boundaries, or impatience',
  },
  anxiety: {
    id: 'anxiety',
    label: 'Fear / Anxiety',
    shortLabel: 'Anxiety',
    color: '#8B5CF6',
    description: 'Uncertainty, risk, worry, or anticipation',
  },
  calm: {
    id: 'calm',
    label: 'Calm / Clarity',
    shortLabel: 'Calm',
    color: '#10B981',
    description: 'Grounded steadiness, relief, or clear insight',
  },
};

export const DOMAIN_LIST: Domain[] = ['Finance', 'Work/Study', 'Family', 'Friends'];

export interface DomainMeta {
  id: Domain;
  color: string;
  dashArray: string;
  patternLabel: string;
}

export const DOMAIN_META: Record<Domain, DomainMeta> = {
  Finance: {
    id: 'Finance',
    color: '#34D399',
    dashArray: 'none',
    patternLabel: 'Solid ring',
  },
  'Work/Study': {
    id: 'Work/Study',
    color: '#60A5FA',
    dashArray: '9 3.5',
    patternLabel: 'Long dashes',
  },
  Family: {
    id: 'Family',
    color: '#F472B6',
    dashArray: '4 3',
    patternLabel: 'Short dashes',
  },
  Friends: {
    id: 'Friends',
    color: '#FBBF24',
    dashArray: '1.5 3.5',
    patternLabel: 'Dotted ring',
  },
};

export const STATUS_META: Record<NodeStatus, { label: string; description: string }> = {
  past: { label: 'Past', description: 'Something that already happened' },
  present: { label: 'Present', description: 'Unfolding right now' },
  possible: { label: 'Possible', description: 'A future option or active plan' },
  waiting: { label: 'Waiting', description: 'Check-in passed—ready for a gentle revisit' },
  dropped: { label: 'Dropped', description: 'Consciously set aside (a valid choice)' },
};

export const LINK_META: Record<LinkType, { label: string; color: string; dashArray: string }> = {
  supports: { label: 'Supports', color: '#34D399', dashArray: 'none' },
  conflicts: { label: 'Conflicts', color: '#F87171', dashArray: '6 4' },
  led_to: { label: 'Led to', color: '#60A5FA', dashArray: '2 4' },
};

/**
 * Always derive node color from emotion; never store color on a node.
 */
export function getEmotionColor(emotion: Emotion): string {
  return EMOTION_META[emotion]?.color ?? EMOTION_META.calm.color;
}

const EMOTION_ALIASES: Record<string, Emotion> = {
  joy: 'joy',
  excitement: 'joy',
  excited: 'joy',
  happy: 'joy',
  sadness: 'sadness',
  sad: 'sadness',
  regret: 'sadness',
  anger: 'anger',
  angry: 'anger',
  frustration: 'anger',
  frustrated: 'anger',
  anxiety: 'anxiety',
  anxious: 'anxiety',
  fear: 'anxiety',
  worry: 'anxiety',
  worried: 'anxiety',
  calm: 'calm',
  clarity: 'calm',
  peace: 'calm',
};

export function normalizeEmotion(raw: unknown, fallback: Emotion = 'calm'): Emotion {
  if (typeof raw !== 'string') return fallback;
  const key = raw.trim().toLowerCase();
  return EMOTION_ALIASES[key] ?? fallback;
}

export function describeTimeCoordinate(x: number): string {
  if (x <= -60) return 'Long past';
  if (x <= -15) return 'Recent past';
  if (x < 15) return 'Now';
  if (x < 60) return 'Near future';
  return 'Distant future / hypothetical';
}

export function describeImpactCoordinate(y: number): string {
  if (y <= -60) return 'Strongly harmful';
  if (y <= -15) return 'Somewhat harmful';
  if (y < 15) return 'Neutral / mixed';
  if (y < 60) return 'Helpful';
  return 'Strongly beneficial';
}

export function deriveStatusFromX(x: number): NodeStatus {
  if (x <= -15) return 'past';
  if (x >= 15) return 'possible';
  return 'present';
}
