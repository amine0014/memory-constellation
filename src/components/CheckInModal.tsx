import { useState } from 'react';
import { Calendar, CheckCircle2, Clock, RefreshCw, X } from 'lucide-react';
import { EMOTION_META } from '../constants/taxonomy';
import { requestCheckInQuestion } from '../services/aiClient';
import type { CheckInOutcome, MemoryNode } from '../types/constellation';
import { addDaysFromDate, getTodayIso } from '../utils/checkin';
import { CrisisBanner } from './CrisisBanner';
import { detectCrisisText } from '../utils/safety';

interface CheckInModalProps {
  overdueNodes: MemoryNode[];
  aiAvailable: boolean;
  sessionConsent: boolean;
  onResolve: (node: MemoryNode) => void;
  onClose: () => void;
}

const OUTCOME_OPTIONS: Array<{ id: CheckInOutcome; label: string; desc: string }> = [
  { id: 'done', label: 'Done', desc: 'Move it to past events with a quick reflection.' },
  { id: 'still_planned', label: 'Still planned', desc: 'Keep it open and pick a fresh check-in date.' },
  { id: 'changed', label: 'Changed', desc: 'Update the title or check-in date as things shifted.' },
  { id: 'dropped', label: 'Dropped', desc: 'Let it go cleanly—dropping is a completely valid choice.' },
];

export function CheckInModal({
  overdueNodes,
  aiAvailable,
  sessionConsent,
  onResolve,
  onClose,
}: CheckInModalProps) {
  const [index, setIndex] = useState(0);
  const [step, setStep] = useState<'outcome' | 'reflect'>('outcome');
  const [outcome, setOutcome] = useState<CheckInOutcome | null>(null);
  const [question, setQuestion] = useState('');
  const [reply, setReply] = useState('');
  const [newTitle, setNewTitle] = useState('');
  const [newDate, setNewDate] = useState(() => addDaysFromDate(new Date(), 14));
  const [crisisTriggered, setCrisisTriggered] = useState(false);

  const node = overdueNodes[index];
  if (!node) return null;

  const chooseOutcome = async (choice: CheckInOutcome) => {
    setOutcome(choice);
    setNewTitle(node.title);
    setNewDate(addDaysFromDate(new Date(), 14));

    const localPrompts: Record<CheckInOutcome, string> = {
      done: `Glad you closed this loop on "${node.title}". What helped it move forward, or how does it feel now?`,
      still_planned: `No pressure at all—what got in the way of "${node.title}", or what changed?`,
      changed: `Plans evolve. What shifted about "${node.title}"?`,
      dropped: `Dropping an idea is a valid choice. What made you decide to let "${node.title}" go?`,
    };
    setQuestion(localPrompts[choice]);
    setStep('reflect');

    if (aiAvailable && sessionConsent) {
      const aiQ = await requestCheckInQuestion(node, choice);
      setQuestion(aiQ);
    }
  };

  const commitResolution = (skipReply: boolean) => {
    if (!outcome) return;
    const trimmedReply = skipReply ? '' : reply.trim();
    if (trimmedReply && detectCrisisText(trimmedReply).triggered) {
      setCrisisTriggered(true);
      return;
    }

    const nowIso = new Date().toISOString();
    const todayIso = getTodayIso();

    const updatedAnswers = trimmedReply
      ? [...node.answers, { question, reply: trimmedReply, date: todayIso }]
      : node.answers;

    let nextStatus = node.status;
    let nextX = node.x;
    let nextCheckIn: string | null = node.checkInDate ?? null;

    if (outcome === 'done') {
      nextStatus = 'past';
      nextX = Math.min(-5, node.x > 0 ? -15 : node.x);
      nextCheckIn = null;
    } else if (outcome === 'still_planned') {
      nextStatus = 'possible';
      nextCheckIn = newDate || addDaysFromDate(new Date(), 14);
    } else if (outcome === 'changed') {
      nextStatus = 'possible';
      nextCheckIn = newDate || addDaysFromDate(new Date(), 14);
    } else if (outcome === 'dropped') {
      nextStatus = 'dropped';
      nextCheckIn = null;
    }

    onResolve({
      ...node,
      title: outcome === 'changed' && newTitle.trim() ? newTitle.trim() : node.title,
      x: nextX,
      status: nextStatus,
      checkInDate: nextCheckIn,
      answers: updatedAnswers,
      updatedAt: nowIso,
    });

    setStep('outcome');
    setOutcome(null);
    setReply('');
    if (index + 1 >= overdueNodes.length) {
      onClose();
    } else {
      setIndex(index); // array shrinks after parent updates
    }
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="checkin-title">
      <div className="modal">
        <div className="modal-header">
          <div>
            <div className="row-inline">
              <h2 className="modal-title" id="checkin-title">
                <Clock size={18} color="#fbbf24" style={{ verticalAlign: 'middle', marginRight: 6 }} aria-hidden="true" />
                Gentle check-in
              </h2>
              <span className="tag tag-waiting">
                {overdueNodes.length} waiting
              </span>
            </div>
            <p className="section-muted">
              No guilt or pressure—unfinished plans stay “waiting” until you decide.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Remind me later">
            <X size={18} />
          </button>
        </div>

        {crisisTriggered ? (
          <CrisisBanner onDismiss={() => setCrisisTriggered(false)} />
        ) : (
          <>
            <div className="card">
              <div className="row-between">
                <strong style={{ fontSize: 15 }}>{node.title}</strong>
                {node.isSample && <span className="tag tag-sample">Sample</span>}
              </div>
              <div className="row-inline" style={{ marginTop: 6 }}>
                <span className="tag" style={{ borderColor: EMOTION_META[node.emotion].color }}>
                  {EMOTION_META[node.emotion].label}
                </span>
                <span className="tag">Intensity {node.intensity}/10</span>
                {node.checkInDate && (
                  <span className="tag tag-waiting">
                    <Calendar size={11} aria-hidden="true" />
                    Check-in was {node.checkInDate}
                  </span>
                )}
              </div>
              {node.note && <p className="section-muted" style={{ marginTop: 8 }}>{node.note}</p>}
            </div>

            {step === 'outcome' && (
              <>
                <p style={{ margin: 0, fontWeight: 600 }}>How does this plan look right now?</p>
                <div className="outcome-grid">
                  {OUTCOME_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      className="outcome-btn"
                      onClick={() => void chooseOutcome(opt.id)}
                    >
                      <strong>{opt.label}</strong>
                      <span>{opt.desc}</span>
                    </button>
                  ))}
                </div>
                <div className="row-between">
                  <span className="section-muted">You can revisit anytime from the header badge.</span>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
                    Later
                  </button>
                </div>
              </>
            )}

            {step === 'reflect' && outcome && (
              <div style={{ display: 'grid', gap: 10 }}>
                {outcome === 'changed' && (
                  <div className="field">
                    <label className="field-label" htmlFor="checkin-new-title">Updated title</label>
                    <input
                      id="checkin-new-title"
                      className="input"
                      value={newTitle}
                      onChange={(e) => setNewTitle(e.target.value)}
                    />
                  </div>
                )}

                {(outcome === 'still_planned' || outcome === 'changed') && (
                  <div className="field">
                    <label className="field-label" htmlFor="checkin-new-date">Next check-in date</label>
                    <input
                      id="checkin-new-date"
                      type="date"
                      className="input"
                      value={newDate}
                      onChange={(e) => setNewDate(e.target.value)}
                    />
                  </div>
                )}

                <div className="followup-box">
                  <p style={{ margin: 0, fontWeight: 600, fontSize: 13.5 }}>{question}</p>
                  <textarea
                    className="textarea"
                    rows={2}
                    value={reply}
                    onChange={(e) => setReply(e.target.value)}
                    placeholder="Optional reflection…"
                  />
                </div>

                <div className="row-between">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setStep('outcome')}
                  >
                    <RefreshCw size={13} aria-hidden="true" />
                    Back
                  </button>
                  <div className="row-inline">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm"
                      onClick={() => commitResolution(true)}
                    >
                      Skip note
                    </button>
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => commitResolution(false)}
                    >
                      <CheckCircle2 size={14} aria-hidden="true" />
                      Save update
                    </button>
                  </div>
                </div>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
