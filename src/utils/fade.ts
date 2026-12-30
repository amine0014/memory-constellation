import { getEmotionColor } from '../constants/taxonomy';
import type { MemoryNode } from '../types/constellation';

export const FADED_BLACK_HEX = '#09090b';

export interface NodeFadeInfo {
  /** 0 = vivid derived emotion color, 1 = completely darkened/black */
  factor: number;
  /** Human-readable explanation so fade state is never communicated by color alone */
  reason: string | null;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(1, value));
}

function parseIsoDayStart(isoDate: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) return null;
  const d = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d.getTime();
}

function daysBetween(earlierMs: number, laterMs: number): number {
  return Math.max(0, Math.floor((laterMs - earlierMs) / (1000 * 60 * 60 * 24)));
}

/**
 * Computes how strongly an unfinished, forgotten, or dropped idea darkens toward black over time.
 * Completed `past` memories and active `present` nodes stay vivid (factor = 0).
 * Color itself is never stored on a node; this factor blends the derived emotion color toward black.
 */
export function computeNodeFade(node: MemoryNode, now: Date = new Date()): NodeFadeInfo {
  const nowMs = now.getTime();

  // Past memories and present moments never fade to black
  if (node.status === 'past' || node.status === 'present') {
    return { factor: 0, reason: null };
  }

  // Dropped ("dead") ideas start strongly darkened and fade to black over 30 days
  if (node.status === 'dropped') {
    const updatedMs = new Date(node.updatedAt || node.createdAt || nowMs).getTime();
    const daysDropped = Number.isNaN(updatedMs) ? 0 : daysBetween(updatedMs, nowMs);
    const factor = clamp01(0.65 + (daysDropped / 30) * 0.35);
    return {
      factor: Number(factor.toFixed(2)),
      reason: factor >= 0.95 ? 'Dropped · darkened' : 'Dropped · faded',
    };
  }

  // Waiting or overdue possible ideas darken steadily as days pass beyond checkInDate
  if (node.checkInDate) {
    const dueMs = parseIsoDayStart(node.checkInDate);
    if (dueMs !== null && nowMs > dueMs) {
      const daysOverdue = daysBetween(dueMs, nowMs);
      if (daysOverdue > 0) {
        const factor = Math.min(0.98, clamp01(0.18 + (daysOverdue / 35) * 0.8));
        return {
          factor: Number(factor.toFixed(2)),
          reason: `Unfinished · ${daysOverdue}d overdue`,
        };
      }
    }
  }

  // Forgotten possible ideas with no check-in date darken gradually after 14 untouched days
  if (node.status === 'possible' && !node.checkInDate) {
    const updatedMs = new Date(node.updatedAt || node.createdAt || nowMs).getTime();
    if (!Number.isNaN(updatedMs)) {
      const daysDormant = daysBetween(updatedMs, nowMs);
      if (daysDormant > 14) {
        const factor = clamp01(((daysDormant - 14) / 60) * 0.92);
        return {
          factor: Number(factor.toFixed(2)),
          reason: `Forgotten · ${daysDormant}d untouched`,
        };
      }
    }
  }

  return { factor: 0, reason: null };
}

export function blendHexColor(hexA: string, hexB: string, t: number): string {
  const ratio = clamp01(t);
  const a = hexA.replace('#', '');
  const b = hexB.replace('#', '');
  const ar = parseInt(a.slice(0, 2), 16) || 0;
  const ag = parseInt(a.slice(2, 4), 16) || 0;
  const ab = parseInt(a.slice(4, 6), 16) || 0;

  const br = parseInt(b.slice(0, 2), 16) || 0;
  const bg = parseInt(b.slice(2, 4), 16) || 0;
  const bb = parseInt(b.slice(4, 6), 16) || 0;

  const r = Math.round(ar + (br - ar) * ratio);
  const g = Math.round(ag + (bg - ag) * ratio);
  const bl = Math.round(ab + (bb - ab) * ratio);

  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${bl.toString(16).padStart(2, '0')}`;
}

export function getDisplayedOrbColor(
  node: MemoryNode,
  now: Date = new Date(),
): { color: string; fade: number; reason: string | null } {
  const base = getEmotionColor(node.emotion);
  const fadeInfo = computeNodeFade(node, now);
  return {
    color: blendHexColor(base, FADED_BLACK_HEX, fadeInfo.factor),
    fade: fadeInfo.factor,
    reason: fadeInfo.reason,
  };
}
