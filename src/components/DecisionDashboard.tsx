import { useMemo, useState } from 'react';
import { AlertTriangle, Compass, Layers, Lightbulb, Link2, Scale, ShieldAlert } from 'lucide-react';
import { DOMAIN_META, LINK_META } from '../constants/taxonomy';
import type { LinkType, MemoryLink, MemoryNode } from '../types/constellation';
import {
  computeClusters,
  computeInsights,
  computeLifeBalance,
} from '../utils/analytics';
import { CrisisBanner } from './CrisisBanner';

interface DecisionDashboardProps {
  visibleNodes: MemoryNode[];
  allNodes: MemoryNode[];
  links: MemoryLink[];
  selectedNodeId: string | null;
  selectedClusterId: string | null;
  onSelectNode: (nodeId: string) => void;
  onSelectCluster: (clusterId: string | null) => void;
  onAddLink: (link: Omit<MemoryLink, 'id'>) => void;
}

export function DecisionDashboard({
  visibleNodes,
  allNodes,
  links,
  selectedNodeId,
  selectedClusterId,
  onSelectNode,
  onSelectCluster,
  onAddLink,
}: DecisionDashboardProps) {
  const [fromId, setFromId] = useState(allNodes[0]?.id ?? '');
  const [toId, setToId] = useState(allNodes[1]?.id ?? '');
  const [linkType, setLinkType] = useState<LinkType>('supports');
  const [linkReason, setLinkReason] = useState('');
  const [showLinkForm, setShowLinkForm] = useState(false);

  const balance = useMemo(() => computeLifeBalance(visibleNodes), [visibleNodes]);
  const clusters = useMemo(() => computeClusters(visibleNodes, links), [visibleNodes, links]);

  const activeCluster = useMemo(
    () => (selectedClusterId ? clusters.find((c) => c.id === selectedClusterId) ?? null : null),
    [clusters, selectedClusterId],
  );
  const activeNode = useMemo(
    () => (selectedNodeId ? allNodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [allNodes, selectedNodeId],
  );

  const insight = useMemo(() => {
    if (activeCluster) {
      return computeInsights({ type: 'cluster', cluster: activeCluster }, allNodes, links);
    }
    if (activeNode) {
      return computeInsights({ type: 'node', node: activeNode }, allNodes, links);
    }
    if (clusters.length > 0) {
      return computeInsights({ type: 'cluster', cluster: clusters[0] }, allNodes, links);
    }
    if (visibleNodes.length > 0) {
      return computeInsights({ type: 'node', node: visibleNodes[0] }, allNodes, links);
    }
    return null;
  }, [activeCluster, activeNode, clusters, visibleNodes, allNodes, links]);

  const handleCreateLink = () => {
    if (!fromId || !toId || fromId === toId) return;
    onAddLink({ fromId, toId, type: linkType, reason: linkReason.trim() });
    setLinkReason('');
    setShowLinkForm(false);
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <div className="disclaimer-bar">
        <ShieldAlert size={14} color="#94a3b8" style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
        <span>
          Reflection aid only—not therapy or financial advice. Insights come from transparent local rules and
          never decide for you.
        </span>
      </div>

      {/* Life balance meter */}
      <section className="card" aria-label="Life balance meter">
        <div className="card-header">
          <h2 className="card-title">
            <Scale size={15} color="#34d399" aria-hidden="true" />
            Life balance meter
          </h2>
          <span className="section-muted">Total intensity: {balance.totalIntensity}</span>
        </div>
        <p className="section-muted" style={{ marginBottom: 10 }}>
          Share of active intensity across visible nodes. Multi-domain nodes split intensity equally.
        </p>

        <div className="balance-list">
          {balance.entries.map((entry) => (
            <div key={entry.domain} className="balance-row">
              <div className="row-between" style={{ fontSize: 12 }}>
                <span style={{ fontWeight: 600 }}>{entry.domain}</span>
                <span style={{ color: '#cbd5e1' }}>
                  {entry.percentage}% <span className="section-muted">({entry.intensity} pts · {entry.nodeCount})</span>
                </span>
              </div>
              <div className="balance-track" role="progressbar" aria-valuenow={entry.percentage} aria-valuemin={0} aria-valuemax={100} aria-label={`${entry.domain} share`}>
                <div
                  className="balance-fill"
                  style={{
                    width: `${entry.percentage}%`,
                    backgroundColor: DOMAIN_META[entry.domain].color,
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Cluster view + manual linking */}
      <section className="card" aria-label="Cluster view">
        <div className="card-header">
          <h2 className="card-title">
            <Layers size={15} color="#60a5fa" aria-hidden="true" />
            Clusters ({clusters.length})
          </h2>
          {allNodes.length >= 2 && (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                if (!showLinkForm) {
                  setFromId(allNodes[0]?.id ?? '');
                  setToId(allNodes[1]?.id ?? '');
                }
                setShowLinkForm((s) => !s);
              }}
            >
              <Link2 size={13} aria-hidden="true" />
              {showLinkForm ? 'Close' : 'Add link'}
            </button>
          )}
        </div>

        {showLinkForm && (
          <div style={{ display: 'grid', gap: 6, marginBottom: 10, padding: 10, borderRadius: 8, background: 'rgba(9,14,26,0.7)', border: '1px solid var(--border-subtle)' }}>
            <select className="select" aria-label="From node" value={fromId} onChange={(e) => setFromId(e.target.value)}>
              {allNodes.map((n) => (
                <option key={n.id} value={n.id}>From: {n.title}</option>
              ))}
            </select>
            <select className="select" aria-label="Link relationship" value={linkType} onChange={(e) => setLinkType(e.target.value as LinkType)}>
              <option value="supports">Supports</option>
              <option value="conflicts">Conflicts with</option>
              <option value="led_to">Led to</option>
            </select>
            <select className="select" aria-label="To node" value={toId} onChange={(e) => setToId(e.target.value)}>
              {allNodes.map((n) => (
                <option key={n.id} value={n.id}>To: {n.title}</option>
              ))}
            </select>
            <input
              className="input"
              placeholder="Reason for this link…"
              value={linkReason}
              onChange={(e) => setLinkReason(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={!fromId || !toId || fromId === toId}
              onClick={handleCreateLink}
            >
              Save link
            </button>
          </div>
        )}

        {clusters.length === 0 ? (
          <p className="section-muted">
            No linked clusters visible yet. Open a node or use “Add link” to connect past events and future options.
          </p>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {clusters.map((cluster) => {
              const isSelected = activeCluster?.id === cluster.id;
              return (
                <button
                  key={cluster.id}
                  type="button"
                  className={`cluster-item ${isSelected ? 'selected' : ''} ${cluster.hasConflicts ? 'has-conflict' : ''}`}
                  onClick={() => onSelectCluster(isSelected ? null : cluster.id)}
                >
                  <div className="row-between">
                    <strong style={{ fontSize: 13 }}>{cluster.label}</strong>
                    {cluster.hasConflicts ? (
                      <span className="tag tag-conflict">
                        <AlertTriangle size={11} aria-hidden="true" />
                        {cluster.conflictLinks.length} conflict{cluster.conflictLinks.length === 1 ? '' : 's'}
                      </span>
                    ) : (
                      <span className="tag">{cluster.nodes.length} nodes</span>
                    )}
                  </div>
                  <div className="section-muted" style={{ fontSize: 11.5 }}>
                    {cluster.nodes.map((n) => n.title).join(' · ')}
                  </div>
                  <div className="row-inline">
                    {(['supports', 'conflicts', 'led_to'] as const).map((t) => {
                      const count = cluster.links.filter((l) => l.type === t).length;
                      if (count === 0) return null;
                      const label =
                        t === 'conflicts'
                          ? count === 1 ? 'conflict' : 'conflicts'
                          : t === 'supports'
                            ? count === 1 ? 'support' : 'supports'
                            : 'led to';
                      return (
                        <span key={t} className="tag" style={{ borderColor: LINK_META[t].color }}>
                          {count} {label}
                        </span>
                      );
                    })}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>

      {/* Decision insight */}
      <section className="card" aria-label="Decision insight">
        <div className="card-header">
          <h2 className="card-title">
            <Lightbulb size={15} color="#fbbf24" aria-hidden="true" />
            Decision insight
          </h2>
          {insight && (
            <span className="tag">
              {insight.targetType === 'cluster' ? 'Cluster' : 'Node'}
            </span>
          )}
        </div>

        {!insight && (
          <div className="section-muted" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Compass size={14} aria-hidden="true" />
            Select or capture a thought to see transparent trade-offs and a small next step.
          </div>
        )}

        {insight?.safetyStop && <CrisisBanner />}

        {insight && !insight.safetyStop && (
          <div style={{ display: 'grid', gap: 10 }}>
            <div>
              <strong style={{ fontSize: 13.5 }}>{insight.title}</strong>
              <div className="row-inline" style={{ marginTop: 4 }}>
                <span className="section-muted" style={{ fontSize: 11 }}>Based on:</span>
                {insight.citedNodes.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className="cite-btn"
                    onClick={() => onSelectNode(c.id)}
                  >
                    {c.title}
                  </button>
                ))}
              </div>
            </div>

            {/* Clearly separated: Recorded */}
            <div className="insight-block">
              <h3 className="insight-heading">What you recorded</h3>
              <ul className="insight-list">
                {insight.recorded.map((item, i) => (
                  <li key={i}>
                    {item.text}{' '}
                    {item.citations.map((c) => (
                      <button key={c.id} type="button" className="cite-btn" onClick={() => onSelectNode(c.id)}>
                        {c.title}
                      </button>
                    ))}
                  </li>
                ))}
              </ul>
            </div>

            {/* Clearly separated: Inferred */}
            <div className="insight-block">
              <h3 className="insight-heading">Inferred trade-offs (rule-based)</h3>
              <ul className="insight-list">
                {insight.inferred.tradeOffs.map((item, i) => (
                  <li key={i}>
                    {item.text}{' '}
                    {item.citations.map((c) => (
                      <button key={c.id} type="button" className="cite-btn" onClick={() => onSelectNode(c.id)}>
                        {c.title}
                      </button>
                    ))}
                  </li>
                ))}
              </ul>
            </div>

            <div className="insight-block">
              <h3 className="insight-heading">Related past experiences</h3>
              <ul className="insight-list">
                {insight.inferred.relatedPast.map((item, i) => (
                  <li key={i}>
                    {item.text}{' '}
                    {item.citations.map((c) => (
                      <button key={c.id} type="button" className="cite-btn" onClick={() => onSelectNode(c.id)}>
                        {c.title}
                      </button>
                    ))}
                  </li>
                ))}
              </ul>
            </div>

            <div className="insight-block">
              <h3 className="insight-heading">What is still unknown</h3>
              <ul className="insight-list">
                {insight.inferred.unknowns.map((item, i) => (
                  <li key={i}>{item.text}</li>
                ))}
              </ul>
            </div>

            <div className="insight-block">
              <h3 className="insight-heading">One small next step (yours to choose)</h3>
              <p style={{ margin: 0, fontSize: 13, color: '#e2e8f0' }}>
                {insight.inferred.nextStep.text}
              </p>
              <div className="row-inline">
                {insight.inferred.nextStep.citations.map((c) => (
                  <button key={c.id} type="button" className="cite-btn" onClick={() => onSelectNode(c.id)}>
                    {c.title}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
