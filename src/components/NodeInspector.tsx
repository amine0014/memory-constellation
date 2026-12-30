import { useEffect, useState } from 'react';
import { Clock, Lightbulb, Link2, Save, Trash2, X } from 'lucide-react';
import {
  DOMAIN_LIST,
  EMOTION_LIST,
  EMOTION_META,
  LINK_META,
  describeImpactCoordinate,
  describeTimeCoordinate,
} from '../constants/taxonomy';
import type { Domain, Emotion, LinkType, MemoryLink, MemoryNode, NodeStatus } from '../types/constellation';
import { NodePreviewSvg } from './NodePreviewSvg';

interface NodeInspectorProps {
  node: MemoryNode;
  allNodes: MemoryNode[];
  links: MemoryLink[];
  onClose: () => void;
  onUpdate: (updated: MemoryNode) => void;
  onDelete: (nodeId: string) => void;
  onAddLink: (link: Omit<MemoryLink, 'id'>) => void;
  onDeleteLink: (linkId: string) => void;
  onOpenCheckIn: (nodeId: string) => void;
  onViewInsight: (nodeId: string) => void;
}

export function NodeInspector({
  node,
  allNodes,
  links,
  onClose,
  onUpdate,
  onDelete,
  onAddLink,
  onDeleteLink,
  onOpenCheckIn,
  onViewInsight,
}: NodeInspectorProps) {
  const [title, setTitle] = useState(node.title);
  const [note, setNote] = useState(node.note);
  const [x, setX] = useState(node.x);
  const [y, setY] = useState(node.y);
  const [emotion, setEmotion] = useState<Emotion>(node.emotion);
  const [secondaryEmotion, setSecondaryEmotion] = useState<Emotion | null>(node.secondaryEmotion ?? null);
  const [intensity, setIntensity] = useState(node.intensity);
  const [domains, setDomains] = useState<Domain[]>(node.domains);
  const [status, setStatus] = useState<NodeStatus>(node.status);
  const [checkInDate, setCheckInDate] = useState(node.checkInDate ?? '');
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Add link form
  const otherNodes = allNodes.filter((n) => n.id !== node.id);
  const [linkTargetId, setLinkTargetId] = useState(otherNodes[0]?.id ?? '');
  const [linkType, setLinkType] = useState<LinkType>('supports');
  const [linkReason, setLinkReason] = useState('');

  useEffect(() => {
    setTitle(node.title);
    setNote(node.note);
    setX(node.x);
    setY(node.y);
    setEmotion(node.emotion);
    setSecondaryEmotion(node.secondaryEmotion ?? null);
    setIntensity(node.intensity);
    setDomains(node.domains);
    setStatus(node.status);
    setCheckInDate(node.checkInDate ?? '');
    setConfirmDelete(false);
    const others = allNodes.filter((n) => n.id !== node.id);
    if (!others.some((o) => o.id === linkTargetId)) {
      setLinkTargetId(others[0]?.id ?? '');
    }
  }, [node.id, node.updatedAt]);

  const nodeLinks = links.filter((l) => l.fromId === node.id || l.toId === node.id);
  const nodeMap = new Map(allNodes.map((n) => [n.id, n]));

  const toggleDomain = (domain: Domain) => {
    setDomains((prev) => {
      if (prev.includes(domain)) {
        return prev.length === 1 ? prev : prev.filter((d) => d !== domain);
      }
      return [...prev, domain];
    });
  };

  const handleSave = () => {
    onUpdate({
      ...node,
      title: title.trim() || node.title,
      note,
      x,
      y,
      emotion,
      secondaryEmotion: secondaryEmotion && secondaryEmotion !== emotion ? secondaryEmotion : null,
      intensity,
      domains,
      status,
      checkInDate: checkInDate || null,
      updatedAt: new Date().toISOString(),
    });
  };

  const handleAddLink = () => {
    if (!linkTargetId) return;
    onAddLink({
      fromId: node.id,
      toId: linkTargetId,
      type: linkType,
      reason: linkReason.trim(),
    });
    setLinkReason('');
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="inspector-title">
      <div className="modal">
        <div className="modal-header">
          <div>
            <div className="row-inline">
              <h2 className="modal-title" id="inspector-title">Edit thought</h2>
              {node.isSample && <span className="tag tag-sample">Sample</span>}
              {node.status === 'waiting' && <span className="tag tag-waiting">Waiting</span>}
            </div>
            <p className="section-muted">ID: {node.id}</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close editor">
            <X size={18} />
          </button>
        </div>

        <div className="preview-card">
          <NodePreviewSvg
            title={title}
            x={x}
            y={y}
            emotion={emotion}
            secondaryEmotion={secondaryEmotion}
            intensity={intensity}
            domains={domains}
            status={status}
          />
          <div className="row-inline">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onViewInsight(node.id);
                onClose();
              }}
            >
              <Lightbulb size={14} aria-hidden="true" />
              Decision insight
            </button>
            {(node.status === 'possible' || node.status === 'waiting') && (
              <button
                type="button"
                className="btn btn-warning btn-sm"
                onClick={() => {
                  onClose();
                  onOpenCheckIn(node.id);
                }}
              >
                <Clock size={14} aria-hidden="true" />
                Check in
              </button>
            )}
          </div>
        </div>

        <div className="field">
          <label className="field-label" htmlFor="edit-title">Title</label>
          <input id="edit-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="edit-note">Note</label>
          <textarea
            id="edit-note"
            className="textarea"
            rows={2}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="edit-x">
            Time: {x} ({describeTimeCoordinate(x)})
          </label>
          <input
            id="edit-x"
            type="range"
            min={-100}
            max={100}
            value={x}
            className="range-input"
            onChange={(e) => setX(Number(e.target.value))}
          />
        </div>

        <div className="field">
          <label className="field-label" htmlFor="edit-y">
            Impact: {y >= 0 ? `+${y}` : y} ({describeImpactCoordinate(y)})
          </label>
          <input
            id="edit-y"
            type="range"
            min={-100}
            max={100}
            value={y}
            className="range-input"
            onChange={(e) => setY(Number(e.target.value))}
          />
        </div>

        <div className="field">
          <span className="field-label">Primary emotion</span>
          <div className="pill-grid">
            {EMOTION_LIST.map((emo) => (
              <button
                key={emo}
                type="button"
                className={`emo-btn ${emotion === emo ? 'active' : ''}`}
                aria-pressed={emotion === emo}
                onClick={() => setEmotion(emo)}
              >
                <span className="chip-dot" style={{ backgroundColor: EMOTION_META[emo].color }} />
                {EMOTION_META[emo].shortLabel}
              </button>
            ))}
          </div>
        </div>

        <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 150 }}>
            <label className="section-muted" htmlFor="edit-secondary">Secondary emotion</label>
            <select
              id="edit-secondary"
              className="select"
              value={secondaryEmotion ?? ''}
              onChange={(e) => setSecondaryEmotion(e.target.value ? (e.target.value as Emotion) : null)}
            >
              <option value="">None</option>
              {EMOTION_LIST.filter((e) => e !== emotion).map((emo) => (
                <option key={emo} value={emo}>
                  {EMOTION_META[emo].label}
                </option>
              ))}
            </select>
          </div>
          <div style={{ flex: 1, minWidth: 150 }}>
            <label className="section-muted" htmlFor="edit-intensity">
              Intensity: <strong>{intensity}</strong>/10
            </label>
            <input
              id="edit-intensity"
              type="range"
              min={1}
              max={10}
              value={intensity}
              className="range-input"
              onChange={(e) => setIntensity(Number(e.target.value))}
            />
          </div>
        </div>

        <div className="field">
          <span className="field-label">Domains</span>
          <div className="pill-grid">
            {DOMAIN_LIST.map((d) => (
              <button
                key={d}
                type="button"
                className={`chip ${domains.includes(d) ? 'active' : ''}`}
                aria-pressed={domains.includes(d)}
                onClick={() => toggleDomain(d)}
              >
                {d}
              </button>
            ))}
          </div>
        </div>

        <div className="row-between" style={{ gap: 8, flexWrap: 'wrap' }}>
          <div style={{ flex: 1, minWidth: 140 }}>
            <label className="section-muted" htmlFor="edit-status">Status</label>
            <select
              id="edit-status"
              className="select"
              value={status}
              onChange={(e) => setStatus(e.target.value as NodeStatus)}
            >
              <option value="past">Past</option>
              <option value="present">Present</option>
              <option value="possible">Possible</option>
              <option value="waiting">Waiting</option>
              <option value="dropped">Dropped</option>
            </select>
          </div>
          <div style={{ flex: 1, minWidth: 140 }}>
            <label className="section-muted" htmlFor="edit-checkin">Check-in date</label>
            <input
              id="edit-checkin"
              type="date"
              className="input"
              value={checkInDate}
              onChange={(e) => setCheckInDate(e.target.value)}
            />
          </div>
        </div>

        {/* Links section */}
        <div className="insight-block">
          <h3 className="insight-heading">
            <Link2 size={12} style={{ verticalAlign: 'middle', marginRight: 4 }} />
            Connections ({nodeLinks.length})
          </h3>
          {nodeLinks.map((l) => {
            const isOut = l.fromId === node.id;
            const other = nodeMap.get(isOut ? l.toId : l.fromId);
            return (
              <div key={l.id} className="qa-item row-between">
                <div>
                  <span className={`tag ${l.type === 'conflicts' ? 'tag-conflict' : l.type === 'supports' ? 'tag-support' : ''}`}>
                    {isOut ? `${LINK_META[l.type].label} →` : `← ${LINK_META[l.type].label}`}
                  </span>{' '}
                  <strong>{other?.title ?? 'Unknown'}</strong>
                  {l.reason && <p className="qa-q" style={{ marginTop: 3 }}>{l.reason}</p>}
                </div>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label="Remove link"
                  onClick={() => onDeleteLink(l.id)}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            );
          })}

          {otherNodes.length > 0 && (
            <div style={{ display: 'grid', gap: 6, marginTop: 6 }}>
              <div className="row-inline">
                <select
                  className="select"
                  style={{ flex: 1, minWidth: 120 }}
                  aria-label="Link type"
                  value={linkType}
                  onChange={(e) => setLinkType(e.target.value as LinkType)}
                >
                  <option value="supports">Supports</option>
                  <option value="conflicts">Conflicts with</option>
                  <option value="led_to">Led to</option>
                </select>
                <select
                  className="select"
                  style={{ flex: 2, minWidth: 160 }}
                  aria-label="Target node"
                  value={linkTargetId}
                  onChange={(e) => setLinkTargetId(e.target.value)}
                >
                  {otherNodes.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.title}
                    </option>
                  ))}
                </select>
              </div>
              <div className="row-inline">
                <input
                  className="input"
                  style={{ flex: 1 }}
                  value={linkReason}
                  onChange={(e) => setLinkReason(e.target.value)}
                  placeholder="Short reason for this connection…"
                />
                <button type="button" className="btn btn-sm" onClick={handleAddLink}>
                  Add link
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Saved reflections */}
        {node.answers.length > 0 && (
          <div className="insight-block">
            <h3 className="insight-heading">Saved Q&A ({node.answers.length})</h3>
            {node.answers.map((a, i) => (
              <div key={i} className="qa-item">
                <p className="qa-q">
                  {a.question} · <span>{a.date}</span>
                </p>
                <p className="qa-a">{a.reply}</p>
              </div>
            ))}
          </div>
        )}

        {/* Footer actions */}
        <div className="row-between" style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
          {confirmDelete ? (
            <div className="row-inline">
              <span style={{ fontSize: 12, color: '#fecaca' }}>Delete this node?</span>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => {
                  onDelete(node.id);
                  onClose();
                }}
              >
                Confirm delete
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>
                Cancel
              </button>
            </div>
          ) : (
            <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={14} aria-hidden="true" />
              Delete
            </button>
          )}
          <div className="row-inline">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={handleSave}>
              <Save size={14} aria-hidden="true" />
              Save changes
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
