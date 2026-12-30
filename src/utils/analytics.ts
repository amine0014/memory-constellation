import { DOMAIN_LIST, EMOTION_META } from '../constants/taxonomy';
import type {
  Domain,
  MapFilters,
  MemoryLink,
  MemoryNode,
} from '../types/constellation';
import { detectCrisisText } from './safety';

export const DEFAULT_FILTERS: MapFilters = {
  domains: [],
  emotions: [],
  time: 'all',
  showDropped: true,
  search: '',
};

export function filterNodes(nodes: MemoryNode[], filters: MapFilters): MemoryNode[] {
  const query = filters.search.trim().toLowerCase();

  return nodes.filter((node) => {
    if (!filters.showDropped && node.status === 'dropped') return false;

    if (filters.domains.length > 0 && !node.domains.some((d) => filters.domains.includes(d))) {
      return false;
    }

    if (filters.emotions.length > 0) {
      const hasPrimary = filters.emotions.includes(node.emotion);
      const hasSecondary = Boolean(node.secondaryEmotion && filters.emotions.includes(node.secondaryEmotion));
      if (!hasPrimary && !hasSecondary) return false;
    }

    if (filters.time === 'past' && !(node.x <= -15 || node.status === 'past')) return false;
    if (filters.time === 'present' && !(Math.abs(node.x) < 15 || node.status === 'present')) return false;
    if (
      filters.time === 'future' &&
      !(node.x >= 15 || node.status === 'possible' || node.status === 'waiting')
    ) {
      return false;
    }

    if (query) {
      const haystack = [
        node.title,
        node.note,
        EMOTION_META[node.emotion].label,
        node.secondaryEmotion ? EMOTION_META[node.secondaryEmotion].label : '',
        node.domains.join(' '),
        node.answers.map((a) => `${a.question} ${a.reply}`).join(' '),
      ]
        .join(' ')
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });
}

export interface DomainBalanceEntry {
  domain: Domain;
  intensity: number;
  percentage: number;
  nodeCount: number;
}

/**
 * Computes each domain's share of total intensity.
 * A node with multiple domains splits its intensity equally among them.
 */
export function computeLifeBalance(nodes: MemoryNode[]): {
  entries: DomainBalanceEntry[];
  totalIntensity: number;
} {
  const totals: Record<Domain, number> = {
    Finance: 0,
    'Work/Study': 0,
    Family: 0,
    Friends: 0,
  };
  const counts: Record<Domain, number> = {
    Finance: 0,
    'Work/Study': 0,
    Family: 0,
    Friends: 0,
  };

  let totalIntensity = 0;

  for (const node of nodes) {
    if (node.status === 'dropped') continue;
    const domains = node.domains.length > 0 ? node.domains : [];
    if (domains.length === 0) continue;
    const share = node.intensity / domains.length;
    totalIntensity += node.intensity;
    for (const d of domains) {
      totals[d] += share;
      counts[d] += 1;
    }
  }

  const entries: DomainBalanceEntry[] = DOMAIN_LIST.map((domain) => ({
    domain,
    intensity: Number(totals[domain].toFixed(2)),
    percentage: totalIntensity > 0 ? Number(((totals[domain] / totalIntensity) * 100).toFixed(1)) : 0,
    nodeCount: counts[domain],
  }));

  return { entries, totalIntensity: Number(totalIntensity.toFixed(2)) };
}

export interface NodeCluster {
  id: string;
  label: string;
  nodeIds: string[];
  nodes: MemoryNode[];
  links: MemoryLink[];
  conflictLinks: MemoryLink[];
  hasConflicts: boolean;
}

/**
 * Groups connected nodes (size >= 2) into clusters via BFS and highlights conflict links.
 */
export function computeClusters(nodes: MemoryNode[], links: MemoryLink[]): NodeCluster[] {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const adj = new Map<string, Set<string>>();

  for (const link of links) {
    if (!nodeMap.has(link.fromId) || !nodeMap.has(link.toId)) continue;
    if (!adj.has(link.fromId)) adj.set(link.fromId, new Set());
    if (!adj.has(link.toId)) adj.set(link.toId, new Set());
    adj.get(link.fromId)!.add(link.toId);
    adj.get(link.toId)!.add(link.fromId);
  }

  const visited = new Set<string>();
  const clusters: NodeCluster[] = [];

  for (const node of nodes) {
    if (visited.has(node.id) || !adj.has(node.id)) continue;

    const queue = [node.id];
    const compIds: string[] = [];
    visited.add(node.id);

    while (queue.length > 0) {
      const current = queue.shift()!;
      compIds.push(current);
      for (const next of adj.get(current) || []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }

    if (compIds.length < 2) continue;

    const compSet = new Set(compIds);
    const compNodes = compIds
      .map((id) => nodeMap.get(id)!)
      .sort((a, b) => b.intensity - a.intensity || a.x - b.x);
    const compLinks = links.filter((l) => compSet.has(l.fromId) && compSet.has(l.toId));
    const conflictLinks = compLinks.filter((l) => l.type === 'conflicts');

    const focal = compNodes[0];
    clusters.push({
      id: `cluster_${compIds.slice().sort().join('_')}`,
      label: focal ? `${focal.title} cluster` : 'Connected cluster',
      nodeIds: compNodes.map((n) => n.id),
      nodes: compNodes,
      links: compLinks,
      conflictLinks,
      hasConflicts: conflictLinks.length > 0,
    });
  }

  // Sort conflict clusters first, then larger clusters
  return clusters.sort((a, b) => {
    if (a.hasConflicts !== b.hasConflicts) return a.hasConflicts ? -1 : 1;
    return b.nodes.length - a.nodes.length;
  });
}

export interface NodeCitation {
  id: string;
  title: string;
}

export interface InsightItem {
  text: string;
  citations: NodeCitation[];
}

export interface DecisionInsight {
  safetyStop: boolean;
  targetType: 'node' | 'cluster';
  title: string;
  citedNodes: NodeCitation[];
  recorded: InsightItem[];
  inferred: {
    tradeOffs: InsightItem[];
    relatedPast: InsightItem[];
    unknowns: InsightItem[];
    nextStep: InsightItem;
  };
}

function cite(node: MemoryNode): NodeCitation {
  return { id: node.id, title: node.title };
}

function uniqueCitations(list: NodeCitation[]): NodeCitation[] {
  const seen = new Set<string>();
  return list.filter((c) => {
    if (seen.has(c.id)) return false;
    seen.add(c.id);
    return true;
  });
}

/**
 * Generates transparent, rule-based decision insights for a node or cluster.
 * Separates recorded facts from inferred observations, cites every source node,
 * never decides for the user, and triggers a safety stop on self-harm/danger text.
 */
export function computeInsights(
  target: { type: 'node'; node: MemoryNode } | { type: 'cluster'; cluster: NodeCluster },
  allNodes: MemoryNode[],
  allLinks: MemoryLink[],
): DecisionInsight {
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));
  const focusNodes = target.type === 'node' ? [target.node] : target.cluster.nodes;
  const focusIdSet = new Set(focusNodes.map((n) => n.id));

  // Safety check across focus nodes & their answers before any insight generation
  const textToCheck = focusNodes
    .map((n) => [n.title, n.note, ...n.answers.map((a) => a.reply)].join('\n'))
    .join('\n');

  if (detectCrisisText(textToCheck).triggered) {
    return {
      safetyStop: true,
      targetType: target.type,
      title: target.type === 'node' ? target.node.title : target.cluster.label,
      citedNodes: focusNodes.map(cite),
      recorded: [],
      inferred: {
        tradeOffs: [],
        relatedPast: [],
        unknowns: [],
        nextStep: { text: '', citations: [] },
      },
    };
  }

  const relevantLinks = allLinks.filter(
    (l) =>
      nodeMap.has(l.fromId) &&
      nodeMap.has(l.toId) &&
      (focusIdSet.has(l.fromId) || focusIdSet.has(l.toId)),
  );

  // 1. What you recorded (strictly facts entered by the user)
  const recorded: InsightItem[] = focusNodes.map((node) => {
    const parts = [
      `Time ${node.x}, impact ${node.y}`,
      `${EMOTION_META[node.emotion].shortLabel}${node.secondaryEmotion ? ` + ${EMOTION_META[node.secondaryEmotion].shortLabel}` : ''} (${node.intensity}/10)`,
      `Domains: ${node.domains.join(', ')}`,
      `Status: ${node.status}`,
    ];
    if (node.checkInDate) parts.push(`Check-in: ${node.checkInDate}`);
    if (node.answers.length > 0) {
      parts.push(`${node.answers.length} saved reflection answer${node.answers.length === 1 ? '' : 's'}`);
    }
    return {
      text: `${parts.join(' · ')}.`,
      citations: [cite(node)],
    };
  });

  // 2. Trade-offs (inferred from links, mixed emotions, multi-domain span, or impact tension)
  const tradeOffs: InsightItem[] = [];
  const conflictLinks = relevantLinks.filter((l) => l.type === 'conflicts');
  const supportLinks = relevantLinks.filter((l) => l.type === 'supports');

  for (const link of conflictLinks) {
    const from = nodeMap.get(link.fromId)!;
    const to = nodeMap.get(link.toId)!;
    tradeOffs.push({
      text: `Recorded conflict between "${from.title}" and "${to.title}"${link.reason ? `: ${link.reason}` : '.'}`,
      citations: [cite(from), cite(to)],
    });
  }

  for (const link of supportLinks) {
    const from = nodeMap.get(link.fromId)!;
    const to = nodeMap.get(link.toId)!;
    tradeOffs.push({
      text: `Supporting link: "${from.title}" reinforces "${to.title}"${link.reason ? ` (${link.reason})` : ''}.`,
      citations: [cite(from), cite(to)],
    });
  }

  for (const node of focusNodes) {
    if (node.secondaryEmotion) {
      tradeOffs.push({
        text: `Mixed feelings show up here (${EMOTION_META[node.emotion].shortLabel} alongside ${EMOTION_META[node.secondaryEmotion].shortLabel}), which often signals competing priorities rather than one clear answer.`,
        citations: [cite(node)],
      });
    } else if (node.y >= 20 && (node.emotion === 'anxiety' || node.emotion === 'sadness' || node.emotion === 'anger')) {
      tradeOffs.push({
        text: `This reads as helpful overall (impact +${node.y}) yet carries ${EMOTION_META[node.emotion].shortLabel.toLowerCase()}, suggesting potential upside paired with emotional friction.`,
        citations: [cite(node)],
      });
    }
    if (node.domains.length > 1) {
      tradeOffs.push({
        text: `Because it spans ${node.domains.join(' and ')}, shifting energy here may affect both areas at once.`,
        citations: [cite(node)],
      });
    }
  }

  if (tradeOffs.length === 0) {
    tradeOffs.push({
      text: 'No explicit conflict or mixed-emotion trade-off is recorded yet. Adding a link to a competing priority could clarify what you might give up.',
      citations: focusNodes.map(cite),
    });
  }

  // 3. Related past experiences (linked past nodes, or domain-overlapping past nodes)
  const relatedPast: InsightItem[] = [];
  const seenPastIds = new Set<string>();

  for (const link of relevantLinks) {
    const otherId = focusIdSet.has(link.fromId) ? link.toId : link.fromId;
    const candidates = [nodeMap.get(link.fromId)!, nodeMap.get(otherId)!];
    for (const candidate of candidates) {
      if ((candidate.status === 'past' || candidate.x <= -15) && !seenPastIds.has(candidate.id)) {
        seenPastIds.add(candidate.id);
        relatedPast.push({
          text: `Linked past experience (${link.type.replace('_', ' ')}): "${candidate.title}" (${EMOTION_META[candidate.emotion].shortLabel}, impact ${candidate.y >= 0 ? '+' : ''}${candidate.y})${link.reason ? ` — ${link.reason}` : '.'}`,
          citations: [cite(candidate)],
        });
      }
    }
  }

  const focusDomains = new Set(focusNodes.flatMap((n) => n.domains));
  for (const other of allNodes) {
    if (seenPastIds.has(other.id) || focusIdSet.has(other.id)) continue;
    if (other.status !== 'past' && other.x > -15) continue;
    const shared = other.domains.filter((d) => focusDomains.has(d));
    if (shared.length > 0) {
      seenPastIds.add(other.id);
      relatedPast.push({
        text: `Same life domain (${shared.join(', ')}): "${other.title}" (${EMOTION_META[other.emotion].shortLabel}, impact ${other.y >= 0 ? '+' : ''}${other.y}). Past context may inform this—without guaranteeing the same outcome.`,
        citations: [cite(other)],
      });
    }
  }

  if (relatedPast.length === 0) {
    relatedPast.push({
      text: 'No past nodes are linked or share the same domain yet. Recording a relevant past event may give helpful perspective.',
      citations: focusNodes.map(cite),
    });
  }

  // 4. What is still unknown
  const unknowns: InsightItem[] = [];
  for (const node of focusNodes) {
    if (!node.note.trim()) {
      unknowns.push({
        text: `"${node.title}" has no detailed note yet—the context or motivation behind it is unrecorded.`,
        citations: [cite(node)],
      });
    }
    if ((node.status === 'possible' || node.status === 'waiting') && !node.checkInDate) {
      unknowns.push({
        text: `"${node.title}" has no check-in date yet, so it is easy for it to linger without a gentle revisit.`,
        citations: [cite(node)],
      });
    }
    if (node.status === 'waiting') {
      unknowns.push({
        text: `"${node.title}" passed its check-in date (${node.checkInDate}) and is waiting on an update about what shifted.`,
        citations: [cite(node)],
      });
    }
    if (node.answers.length === 0) {
      unknowns.push({
        text: `No follow-up reflections (worries, reasons, or people affected) are saved yet for "${node.title}".`,
        citations: [cite(node)],
      });
    }
  }
  if (relevantLinks.length === 0) {
    unknowns.push({
      text: 'No links connect this yet to supporting resources, past lessons, or competing plans.',
      citations: focusNodes.map(cite),
    });
  }

  if (unknowns.length === 0) {
    unknowns.push({
      text: 'Core fields are filled in. Remaining unknowns likely live outside the map (timing, external constraints, or other people’s views).',
      citations: focusNodes.map(cite),
    });
  }

  // 5. One small next step (never deciding for the user!)
  let nextStep: InsightItem;
  const waitingNode = focusNodes.find((n) => n.status === 'waiting');
  const primaryNode = focusNodes[0];

  if (waitingNode) {
    nextStep = {
      text: `Take two minutes to run the gentle check-in on "${waitingNode.title}" and decide whether it is done, still planned, changed, or ready to drop.`,
      citations: [cite(waitingNode)],
    };
  } else if (conflictLinks.length > 0) {
    const firstConflict = conflictLinks[0];
    const from = nodeMap.get(firstConflict.fromId)!;
    const to = nodeMap.get(firstConflict.toId)!;
    nextStep = {
      text: `Write one sentence naming what would ease the tension between "${from.title}" and "${to.title}" before committing either way.`,
      citations: [cite(from), cite(to)],
    };
  } else if (primaryNode && primaryNode.domains.length > 1 && !primaryNode.checkInDate && primaryNode.status === 'possible') {
    nextStep = {
      text: `Pick a low-pressure check-in date for "${primaryNode.title}" and jot down one small reversible test you could try first.`,
      citations: [cite(primaryNode)],
    };
  } else if (primaryNode && primaryNode.answers.length === 0) {
    nextStep = {
      text: `Add one note on "${primaryNode.title}" answering: what is the smallest piece of information that would help you feel clearer about this?`,
      citations: [cite(primaryNode)],
    };
  } else {
    nextStep = {
      text: `Consider one small, reversible action on "${primaryNode.title}"—or consciously set a future check-in date if now is not the right moment.`,
      citations: [cite(primaryNode)],
    };
  }

  const allCited = uniqueCitations([
    ...focusNodes.map(cite),
    ...tradeOffs.flatMap((t) => t.citations),
    ...relatedPast.flatMap((r) => r.citations),
  ]);

  return {
    safetyStop: false,
    targetType: target.type,
    title: target.type === 'node' ? target.node.title : target.cluster.label,
    citedNodes: allCited,
    recorded,
    inferred: {
      tradeOffs,
      relatedPast,
      unknowns,
      nextStep,
    },
  };
}
