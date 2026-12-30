export type Emotion = 'joy' | 'sadness' | 'anger' | 'anxiety' | 'calm';

export type Domain = 'Finance' | 'Work/Study' | 'Family' | 'Friends';

export type NodeStatus = 'past' | 'present' | 'possible' | 'waiting' | 'dropped';

export type LinkType = 'supports' | 'conflicts' | 'led_to';

export interface Answer {
  question: string;
  reply: string;
  date: string;
}

/**
 * Core node schema. Note: color is intentionally NOT stored here;
 * it is always derived from `emotion` via `getEmotionColor()`.
 */
export interface MemoryNode {
  id: string;
  title: string;
  note: string;
  /** Time axis: -100 (long past) to 0 (now) to +100 (distant future / hypothetical) */
  x: number;
  /** Impact axis: -100 (harmful) to 0 (neutral) to +100 (beneficial) */
  y: number;
  emotion: Emotion;
  secondaryEmotion?: Emotion | null;
  /** 1 to 10: node size & glow (becomes Z axis in 3D view) */
  intensity: number;
  domains: Domain[];
  status: NodeStatus;
  checkInDate?: string | null;
  answers: Answer[];
  createdAt: string;
  updatedAt: string;
  /** Clearly labels built-in sample nodes so they can be removed cleanly */
  isSample?: boolean;
}

export interface MemoryLink {
  id: string;
  fromId: string;
  toId: string;
  type: LinkType;
  reason: string;
  isSample?: boolean;
}

export type TimeFilter = 'all' | 'past' | 'present' | 'future';

export interface MapFilters {
  domains: Domain[];
  emotions: Emotion[];
  time: TimeFilter;
  showDropped: boolean;
  search: string;
}

export type AIProviderId = 'anthropic' | 'openai' | 'gemini' | 'compatible' | 'demo' | 'none';

export interface AIStatus {
  available: boolean;
  provider: AIProviderId | string;
  model: string | null;
  baseUrl?: string | null;
  hasKey?: boolean;
  maskedKey?: string | null;
  serverOnline?: boolean;
  directBrowser?: boolean;
  reason: string;
}

export interface AIProposal {
  title: string;
  x: number;
  y: number;
  emotion: Emotion;
  secondaryEmotion: Emotion | null;
  intensity: number;
  domains: Domain[];
  status: NodeStatus;
  checkInDate: string | null;
  reasons: {
    time: string;
    impact: string;
    emotion: string;
    domains: string;
  };
  uncertainFields: Array<'time' | 'impact' | 'emotion' | 'domains' | 'intensity'>;
  followUpQuestions: string[];
}

export interface ProposedNodeDraft {
  tempId: string;
  title: string;
  note: string;
  x: number;
  y: number;
  emotion: Emotion;
  secondaryEmotion: Emotion | null;
  intensity: number;
  domains: Domain[];
  status: NodeStatus;
  checkInDate: string | null;
}

export interface ProposedLinkDraft {
  fromRef: string;
  toRef: string;
  type: LinkType;
  reason: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  provider?: string;
  model?: string | null;
  proposedNodes?: ProposedNodeDraft[];
  proposedLinks?: ProposedLinkDraft[];
  applied?: boolean;
  createdAt: string;
}

export interface CrisisGuidance {
  title: string;
  message: string;
  steps: string[];
}

export type CheckInOutcome = 'done' | 'still_planned' | 'changed' | 'dropped';
