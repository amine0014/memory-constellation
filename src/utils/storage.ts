import { DOMAIN_LIST, normalizeEmotion } from '../constants/taxonomy';
import type { Answer, Domain, LinkType, MemoryLink, MemoryNode, NodeStatus } from '../types/constellation';
import { repairAndParseJsonCandidates } from './localExtractor';

export const STORAGE_KEY = 'memory-constellation:v1';

export interface StoredState {
  version: 1;
  nodes: MemoryNode[];
  links: MemoryLink[];
}

const VALID_STATUSES: NodeStatus[] = ['past', 'present', 'possible', 'waiting', 'dropped'];
const VALID_LINK_TYPES: LinkType[] = ['supports', 'conflicts', 'led_to'];

function clamp(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sanitizeDomains(raw: unknown): Domain[] {
  if (!Array.isArray(raw)) return ['Work/Study'];
  const valid = raw.filter((d): d is Domain => typeof d === 'string' && DOMAIN_LIST.includes(d as Domain));
  const unique = [...new Set(valid)];
  return unique.length > 0 ? unique : ['Work/Study'];
}

function sanitizeAnswers(raw: unknown): Answer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object')
    .map((item) => ({
      question: typeof item.question === 'string' ? item.question : '',
      reply: typeof item.reply === 'string' ? item.reply : '',
      date: typeof item.date === 'string' ? item.date : new Date().toISOString().slice(0, 10),
    }))
    .filter((a) => a.question || a.reply);
}

/**
 * Strips any accidental `color` key so color is always derived from emotion.
 */
export function stripColorField(node: MemoryNode): MemoryNode {
  const clean: MemoryNode = {
    id: node.id,
    title: node.title,
    note: node.note,
    x: node.x,
    y: node.y,
    emotion: node.emotion,
    secondaryEmotion: node.secondaryEmotion ?? null,
    intensity: node.intensity,
    domains: [...node.domains],
    status: node.status,
    checkInDate: node.checkInDate ?? null,
    answers: node.answers.map((a) => ({ ...a })),
    createdAt: node.createdAt,
    updatedAt: node.updatedAt,
  };
  if (node.isSample) {
    clean.isSample = true;
  }
  return clean;
}

export function loadState(): StoredState {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { version: 1, nodes: [], links: [] };
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return { version: 1, nodes: [], links: [] };
    const result = parseImport(raw);
    if (!result.ok) {
      return { version: 1, nodes: [], links: [] };
    }
    return { version: 1, nodes: result.nodes, links: result.links };
  } catch {
    return { version: 1, nodes: [], links: [] };
  }
}

export function saveState(nodes: MemoryNode[], links: MemoryLink[]): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const payload = serializeExport(nodes, links);
  window.localStorage.setItem(STORAGE_KEY, payload);
}

export function serializeExport(nodes: MemoryNode[], links: MemoryLink[]): string {
  const data = {
    app: 'Memory Constellation',
    version: 1,
    exportedAt: new Date().toISOString(),
    nodes: nodes.map(stripColorField),
    links: links.map((l) => {
      const clean: MemoryLink = {
        id: l.id,
        fromId: l.fromId,
        toId: l.toId,
        type: l.type,
        reason: l.reason,
      };
      if (l.isSample) clean.isSample = true;
      return clean;
    }),
  };
  return JSON.stringify(data, null, 2);
}

export type ParseImportResult =
  | { ok: true; nodes: MemoryNode[]; links: MemoryLink[]; warnings: string[] }
  | { ok: false; error: string };

export function parseImport(jsonText: string): ParseImportResult {
  const candidates = repairAndParseJsonCandidates(jsonText);
  let parsed: unknown = null;
  for (const c of candidates) {
    if (Array.isArray(c)) {
      parsed = c;
      break;
    }
    if (c && typeof c === 'object') {
      const o = c as Record<string, unknown>;
      if (Array.isArray(o.nodes) || Array.isArray(o.proposedNodes)) {
        parsed = c;
        break;
      }
    }
  }

  if (!parsed) {
    return { ok: false, error: 'That text is not valid JSON with a "nodes" list. Please copy the full AI JSON reply again.' };
  }

  const rawNodesList = Array.isArray(parsed)
    ? parsed
    : Array.isArray((parsed as Record<string, unknown>).nodes)
      ? ((parsed as Record<string, unknown>).nodes as unknown[])
      : Array.isArray((parsed as Record<string, unknown>).proposedNodes)
        ? ((parsed as Record<string, unknown>).proposedNodes as unknown[])
        : null;
  if (!rawNodesList) {
    return { ok: false, error: 'Missing required "nodes" array in JSON.' };
  }

  const obj = (!Array.isArray(parsed) ? parsed : {}) as Record<string, unknown>;

  const warnings: string[] = [];
  const nowIso = new Date().toISOString();
  const seenIds = new Set<string>();
  const refToId = new Map<string, string>();
  const nodes: MemoryNode[] = [];

  for (const [idx, rawNode] of rawNodesList.entries()) {
    if (!rawNode || typeof rawNode !== 'object') {
      warnings.push(`Skipped invalid node entry at index ${idx}.`);
      continue;
    }
    const n = rawNode as Record<string, unknown>;
    const rawId =
      typeof n.id === 'string' && n.id.trim()
        ? n.id.trim()
        : typeof n.tempId === 'string' && n.tempId.trim()
          ? n.tempId.trim()
          : '';
    const id = rawId || `node_${idx}_${Date.now()}`;
    if (seenIds.has(id)) {
      warnings.push(`Skipped duplicate node id "${id}".`);
      continue;
    }
    seenIds.add(id);
    if (typeof n.tempId === 'string' && n.tempId.trim()) {
      refToId.set(n.tempId.trim(), id);
    }
    refToId.set(id, id);

    const x = clamp(n.x, -100, 100, 0);
    const y = clamp(n.y, -100, 100, 0);
    const emotion = normalizeEmotion(n.emotion, 'calm');
    let secondaryEmotion = null;
    if (n.secondaryEmotion) {
      const norm = normalizeEmotion(n.secondaryEmotion, emotion);
      if (norm !== emotion) secondaryEmotion = norm;
    }
    const status: NodeStatus =
      typeof n.status === 'string' && VALID_STATUSES.includes(n.status as NodeStatus)
        ? (n.status as NodeStatus)
        : x <= -15
          ? 'past'
          : x >= 15
            ? 'possible'
            : 'present';

    const checkInDate =
      typeof n.checkInDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(n.checkInDate)
        ? n.checkInDate
        : null;

    const node: MemoryNode = {
      id,
      title: typeof n.title === 'string' && n.title.trim() ? n.title.trim() : 'Untitled thought',
      note: typeof n.note === 'string' ? n.note : '',
      x,
      y,
      emotion,
      secondaryEmotion,
      intensity: clamp(n.intensity, 1, 10, 5),
      domains: sanitizeDomains(n.domains),
      status,
      checkInDate,
      answers: sanitizeAnswers(n.answers),
      createdAt: typeof n.createdAt === 'string' ? n.createdAt : nowIso,
      updatedAt: typeof n.updatedAt === 'string' ? n.updatedAt : nowIso,
    };
    if (n.isSample === true) {
      node.isSample = true;
    }
    nodes.push(node);
  }

  const nodeIdSet = new Set(nodes.map((n) => n.id));
  const rawLinks = Array.isArray(obj.links)
    ? obj.links
    : Array.isArray(obj.proposedLinks)
      ? obj.proposedLinks
      : [];
  const links: MemoryLink[] = [];
  const seenLinkIds = new Set<string>();

  for (const [idx, rawLink] of rawLinks.entries()) {
    if (!rawLink || typeof rawLink !== 'object') continue;
    const l = rawLink as Record<string, unknown>;
    const rawFrom =
      typeof l.fromId === 'string' && l.fromId.trim()
        ? l.fromId.trim()
        : typeof l.fromRef === 'string' && l.fromRef.trim()
          ? l.fromRef.trim()
          : typeof l.from === 'string' && l.from.trim()
            ? l.from.trim()
            : '';
    const rawTo =
      typeof l.toId === 'string' && l.toId.trim()
        ? l.toId.trim()
        : typeof l.toRef === 'string' && l.toRef.trim()
          ? l.toRef.trim()
          : typeof l.to === 'string' && l.to.trim()
            ? l.to.trim()
            : '';
    const fromId = refToId.get(rawFrom) || rawFrom;
    const toId = refToId.get(rawTo) || rawTo;
    if (!nodeIdSet.has(fromId) || !nodeIdSet.has(toId) || fromId === toId) {
      warnings.push(`Skipped link at index ${idx} referencing missing or identical nodes.`);
      continue;
    }
    const id = typeof l.id === 'string' && l.id.trim() ? l.id.trim() : `link_${idx}_${Date.now()}`;
    if (seenLinkIds.has(id)) continue;
    seenLinkIds.add(id);

    const type: LinkType =
      typeof l.type === 'string' && VALID_LINK_TYPES.includes(l.type as LinkType)
        ? (l.type as LinkType)
        : 'supports';

    const link: MemoryLink = {
      id,
      fromId,
      toId,
      type,
      reason: typeof l.reason === 'string' ? l.reason : '',
    };
    if (l.isSample === true) {
      link.isSample = true;
    }
    links.push(link);
  }

  return { ok: true, nodes, links, warnings };
}
