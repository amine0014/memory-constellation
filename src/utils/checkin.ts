import type { MemoryNode } from '../types/constellation';

export function getTodayIso(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDaysFromDate(date: Date, days: number): string {
  const copy = new Date(date.getTime());
  copy.setDate(copy.getDate() + days);
  return getTodayIso(copy);
}

/**
 * A node is overdue if it is an unfinished plan (`possible` or `waiting`)
 * whose checkInDate is strictly earlier than today.
 * Note: `past`, `present`, and `dropped` nodes are never overdue.
 */
export function isOverdue(node: MemoryNode, todayIso: string = getTodayIso()): boolean {
  if (!node.checkInDate) return false;
  if (node.status !== 'possible' && node.status !== 'waiting') return false;
  return node.checkInDate < todayIso;
}

/**
 * An unfinished plan never becomes a past event by itself:
 * when its check-in date has passed, mark it `waiting`.
 */
export function markOverdueAsWaiting(
  nodes: MemoryNode[],
  todayIso: string = getTodayIso(),
): { nodes: MemoryNode[]; changed: boolean; overdueNodes: MemoryNode[] } {
  let changed = false;
  const nowIso = new Date().toISOString();

  const updated = nodes.map((node) => {
    if (node.status === 'possible' && isOverdue(node, todayIso)) {
      changed = true;
      return {
        ...node,
        status: 'waiting' as const,
        updatedAt: nowIso,
      };
    }
    return node;
  });

  const overdueNodes = updated.filter((node) => isOverdue(node, todayIso));
  return { nodes: updated, changed, overdueNodes };
}
