import { useState } from 'react';
import { Check, Loader2, Lock, ShieldCheck, SkipForward, Sparkles } from 'lucide-react';
import {
  DOMAIN_LIST,
  EMOTION_LIST,
  EMOTION_META,
  deriveStatusFromX,
  describeImpactCoordinate,
  describeTimeCoordinate,
} from '../constants/taxonomy';
import { requestAiAnalyze, requestAiRefine } from '../services/aiClient';
import type {
  AIProposal,
  AIStatus,
  Answer,
  CrisisGuidance,
  Domain,
  Emotion,
  MemoryNode,
  NodeStatus,
} from '../types/constellation';
import { addDaysFromDate, getTodayIso } from '../utils/checkin';
import { CRISIS_GUIDANCE, detectCrisisText } from '../utils/safety';
import { CrisisBanner } from './CrisisBanner';
import { NodePreviewSvg } from './NodePreviewSvg';

interface CapturePanelProps {
  aiStatus: AIStatus;
  sessionConsent: boolean;
  onGrantSessionConsent: () => void;
  onSaveNode: (node: MemoryNode) => void;
  onCancel?: () => void;
}

interface DraftState {
  title: string;
  note: string;
  x: number;
  y: number;
  emotion: Emotion;
  secondaryEmotion: Emotion | null;
  intensity: number;
  domains: Domain[];
  status: NodeStatus;
  checkInDate: string;
}

function createInitialDraft(): DraftState {
  return {
    title: '',
    note: '',
    x: 0,
    y: 0,
    emotion: 'calm',
    secondaryEmotion: null,
    intensity: 5,
    domains: ['Work/Study'],
    status: 'present',
    checkInDate: '',
  };
}

export function CapturePanel({
  aiStatus,
  sessionConsent,
  onGrantSessionConsent,
  onSaveNode,
}: CapturePanelProps) {
  const [rawText, setRawText] = useState('');
  const [draft, setDraft] = useState<DraftState>(createInitialDraft);
  const [lockedFields, setLockedFields] = useState<Set<string>>(new Set());
  const [proposal, setProposal] = useState<AIProposal | null>(null);

  const [showConsentGate, setShowConsentGate] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [crisisGuidance, setCrisisGuidance] = useState<CrisisGuidance | null>(null);
  const [mode, setMode] = useState<'input' | 'review'>('input');

  // Follow-up questions asked one at a time (max 3)
  const [followUpQueue, setFollowUpQueue] = useState<string[]>([]);
  const [currentQIdx, setCurrentQIdx] = useState(0);
  const [currentReply, setCurrentReply] = useState('');
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [usingAi, setUsingAi] = useState(false);

  const markLocked = (field: string) => {
    setLockedFields((prev) => {
      const next = new Set(prev);
      next.add(field);
      return next;
    });
  };

  const updateDraftField = <K extends keyof DraftState>(field: K, value: DraftState[K], lockKey?: string) => {
    setDraft((prev) => {
      const next = { ...prev, [field]: value };
      // Keep status aligned with time axis unless user explicitly locked status
      if (field === 'x' && !lockedFields.has('status')) {
        const numX = value as number;
        const derived = deriveStatusFromX(numX);
        next.status = derived;
        if (derived === 'possible' && !next.checkInDate) {
          next.checkInDate = addDaysFromDate(new Date(), 14);
        }
      }
      return next;
    });
    markLocked(lockKey ?? String(field));
  };

  const toggleDomain = (domain: Domain) => {
    setDraft((prev) => {
      const exists = prev.domains.includes(domain);
      if (exists && prev.domains.length === 1) return prev; // Keep at least one domain
      return {
        ...prev,
        domains: exists ? prev.domains.filter((d) => d !== domain) : [...prev.domains, domain],
      };
    });
    markLocked('domains');
  };

  const applyProposalRespectingLocks = (nextProp: AIProposal, locks: Set<string>) => {
    setProposal(nextProp);
    setDraft((prev) => ({
      title: locks.has('title') ? prev.title : nextProp.title,
      note: prev.note || rawText.trim(),
      x: locks.has('x') ? prev.x : nextProp.x,
      y: locks.has('y') ? prev.y : nextProp.y,
      emotion: locks.has('emotion') ? prev.emotion : nextProp.emotion,
      secondaryEmotion: locks.has('secondaryEmotion') ? prev.secondaryEmotion : nextProp.secondaryEmotion,
      intensity: locks.has('intensity') ? prev.intensity : nextProp.intensity,
      domains: locks.has('domains') ? prev.domains : nextProp.domains,
      status: locks.has('status') ? prev.status : nextProp.status,
      checkInDate: locks.has('checkInDate') ? prev.checkInDate : nextProp.checkInDate ?? '',
    }));
  };

  const runAiAnalyze = async () => {
    setShowConsentGate(false);
    setError(null);
    setIsLoading(true);
    try {
      const res = await requestAiAnalyze(rawText.trim());
      if (res.safetyStop) {
        setCrisisGuidance(res.guidance);
        setIsLoading(false);
        return;
      }
      setUsingAi(true);
      applyProposalRespectingLocks(res.proposal, new Set());
      setDraft((prev) => ({ ...prev, note: rawText.trim() }));
      setFollowUpQueue(res.proposal.followUpQuestions.slice(0, 3));
      setCurrentQIdx(0);
      setAnswers([]);
      setMode('review');
    } catch (err) {
      setError(
        `${err instanceof Error ? err.message : 'AI service unavailable.'} Switching to manual 4-question capture.`,
      );
      startManualCapture();
    } finally {
      setIsLoading(false);
    }
  };

  const startManualCapture = () => {
    const trimmed = rawText.trim();
    if (detectCrisisText(trimmed).triggered) {
      setCrisisGuidance(CRISIS_GUIDANCE);
      return;
    }
    setShowConsentGate(false);
    setUsingAi(false);
    setProposal(null);
    const words = trimmed.split(/\s+/).slice(0, 7).join(' ');
    const suggestedTitle = words ? (trimmed.length > words.length ? `${words}…` : words) : '';
    setDraft({
      ...createInitialDraft(),
      title: suggestedTitle,
      note: trimmed,
    });
    setFollowUpQueue([]);
    setCurrentQIdx(0);
    setMode('review');
  };

  const handleAnalyzeClick = () => {
    setError(null);
    const trimmed = rawText.trim();
    if (!trimmed) {
      setError('Type a short thought, event, or plan first.');
      return;
    }
    // Always run local crisis check BEFORE consent gate or network call
    if (detectCrisisText(trimmed).triggered) {
      setCrisisGuidance(CRISIS_GUIDANCE);
      return;
    }
    if (!aiStatus.available) {
      startManualCapture();
      return;
    }
    if (sessionConsent) {
      void runAiAnalyze();
    } else {
      setShowConsentGate(true);
    }
  };

  const handleFollowUpStep = async (skip: boolean) => {
    const question = followUpQueue[currentQIdx];
    const reply = skip ? '' : currentReply.trim();

    if (reply && detectCrisisText(reply).triggered) {
      setCrisisGuidance(CRISIS_GUIDANCE);
      return;
    }

    const updatedAnswers: Answer[] = skip
      ? answers
      : [...answers, { question, reply, date: getTodayIso() }];

    setAnswers(updatedAnswers);
    setCurrentReply('');
    setCurrentQIdx((idx) => idx + 1);

    // If user answered and AI is active, refine unlocked fields while preserving user locks
    if (!skip && reply && usingAi && proposal) {
      setIsLoading(true);
      try {
        const res = await requestAiRefine({
          rawText: rawText.trim(),
          currentProposal: {
            ...proposal,
            title: draft.title || proposal.title,
            x: draft.x,
            y: draft.y,
            emotion: draft.emotion,
            secondaryEmotion: draft.secondaryEmotion,
            intensity: draft.intensity,
            domains: draft.domains,
            status: draft.status,
            checkInDate: draft.checkInDate || null,
          },
          answers: updatedAnswers,
          lockedFields: [...lockedFields],
        });
        if (res.safetyStop) {
          setCrisisGuidance(res.guidance);
          return;
        }
        applyProposalRespectingLocks(res.proposal, lockedFields);
      } catch {
        // Keep current draft silently if refinement fails
      } finally {
        setIsLoading(false);
      }
    }
  };

  const handleSave = () => {
    setError(null);
    const title = draft.title.trim() || rawText.trim().slice(0, 60);
    if (!title) {
      setError('Give this thought a short title before saving.');
      return;
    }
    if (detectCrisisText(`${title}\n${draft.note}`).triggered) {
      setCrisisGuidance(CRISIS_GUIDANCE);
      return;
    }
    const nowIso = new Date().toISOString();
    const id = `node_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    const newNode: MemoryNode = {
      id,
      title,
      note: draft.note.trim(),
      x: draft.x,
      y: draft.y,
      emotion: draft.emotion,
      secondaryEmotion: draft.secondaryEmotion && draft.secondaryEmotion !== draft.emotion ? draft.secondaryEmotion : null,
      intensity: draft.intensity,
      domains: draft.domains.length > 0 ? draft.domains : ['Work/Study'],
      status: draft.status,
      checkInDate: draft.checkInDate || null,
      answers,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    onSaveNode(newNode);
    // Reset capture flow for the next thought
    setRawText('');
    setDraft(createInitialDraft());
    setLockedFields(new Set());
    setProposal(null);
    setFollowUpQueue([]);
    setCurrentQIdx(0);
    setCurrentReply('');
    setAnswers([]);
    setUsingAi(false);
    setMode('input');
  };

  const resetAll = () => {
    setCrisisGuidance(null);
    setShowConsentGate(false);
    setError(null);
    setMode('input');
    setProposal(null);
    setFollowUpQueue([]);
    setCurrentQIdx(0);
    setCurrentReply('');
    setAnswers([]);
    setLockedFields(new Set());
    setUsingAi(false);
  };

  const activeQuestion =
    mode === 'review' && currentQIdx < followUpQueue.length ? followUpQueue[currentQIdx] : null;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {crisisGuidance && (
        <CrisisBanner guidance={crisisGuidance} onDismiss={() => setCrisisGuidance(null)} />
      )}

      {!crisisGuidance && mode === 'input' && (
        <div className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Sparkles size={15} color="#38bdf8" aria-hidden="true" />
              Capture a thought
            </h2>
            <span className={`tag ${aiStatus.available ? 'tag-support' : ''}`}>
              {aiStatus.available
                ? aiStatus.provider === 'demo'
                  ? 'AI demo ready'
                  : `AI: ${aiStatus.provider}`
                : 'Manual mode'}
            </span>
          </div>

          <div className="field">
            <label className="field-label" htmlFor="raw-capture-input">
              What is on your mind?
            </label>
            <textarea
              id="raw-capture-input"
              className="textarea"
              rows={4}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              placeholder="e.g., I'm thinking about quitting my job next month to focus on my app, excited but worried about savings…"
            />
          </div>

          {!aiStatus.available && (
            <p className="section-muted" style={{ marginBottom: 10 }}>
              {aiStatus.reason}
            </p>
          )}

          {error && <p className="error-text" style={{ marginBottom: 8 }}>{error}</p>}

          {showConsentGate && (
            <div className="consent-box" role="region" aria-label="AI privacy consent" style={{ marginBottom: 10 }}>
              <div className="row-inline" style={{ fontWeight: 600, fontSize: 13 }}>
                <ShieldCheck size={16} color="#38bdf8" aria-hidden="true" />
                Send this entry to the AI helper?
              </div>
              <p className="section-muted" style={{ color: '#cbd5e1' }}>
                Your text will be sent to the configured server-side AI endpoint (
                <strong>{aiStatus.provider}</strong>
                {aiStatus.model ? ` · ${aiStatus.model}` : ''}) to suggest map placement and up to 3 follow-up
                questions. API keys never enter your browser.
              </p>
              <div className="row-inline">
                <button type="button" className="btn btn-primary btn-sm" onClick={() => void runAiAnalyze()}>
                  Allow once
                </button>
                <button
                  type="button"
                  className="btn btn-sm"
                  onClick={() => {
                    onGrantSessionConsent();
                    void runAiAnalyze();
                  }}
                >
                  Allow for this session
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={startManualCapture}>
                  Keep local & fill manually
                </button>
              </div>
            </div>
          )}

          <div className="row-inline">
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleAnalyzeClick}
              disabled={isLoading}
            >
              {isLoading ? (
                <>
                  <Loader2 size={14} className="spin" aria-hidden="true" />
                  Reading…
                </>
              ) : aiStatus.available ? (
                <>
                  <Sparkles size={14} aria-hidden="true" />
                  Propose placement
                </>
              ) : (
                'Continue to 4 questions'
              )}
            </button>
            {aiStatus.available && (
              <button type="button" className="btn btn-ghost" onClick={startManualCapture}>
                Fill manually
              </button>
            )}
          </div>
        </div>
      )}

      {!crisisGuidance && mode === 'review' && (
        <>
          {/* Follow-up question card (one at a time, max 3, skippable) */}
          {activeQuestion && (
            <div className="followup-box" role="region" aria-label="AI follow-up question">
              <div className="row-between">
                <span style={{ fontSize: 11, fontWeight: 700, color: '#ddd6fe', textTransform: 'uppercase' }}>
                  Follow-up {currentQIdx + 1} of {followUpQueue.length}
                </span>
                <span className="section-muted">Optional — skip any</span>
              </div>
              <p style={{ margin: 0, fontSize: 13.5, fontWeight: 600 }}>{activeQuestion}</p>
              <input
                type="text"
                className="input"
                value={currentReply}
                onChange={(e) => setCurrentReply(e.target.value)}
                placeholder="Write a short answer…"
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && currentReply.trim()) {
                    e.preventDefault();
                    void handleFollowUpStep(false);
                  }
                }}
              />
              <div className="row-inline">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!currentReply.trim() || isLoading}
                  onClick={() => void handleFollowUpStep(false)}
                >
                  {isLoading ? <Loader2 size={13} aria-hidden="true" /> : <Check size={13} aria-hidden="true" />}
                  Answer
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  disabled={isLoading}
                  onClick={() => void handleFollowUpStep(true)}
                >
                  <SkipForward size={13} aria-hidden="true" />
                  Skip
                </button>
              </div>
            </div>
          )}

          {/* Live node preview */}
          <div className="preview-card">
            <NodePreviewSvg
              title={draft.title}
              x={draft.x}
              y={draft.y}
              emotion={draft.emotion}
              secondaryEmotion={draft.secondaryEmotion}
              intensity={draft.intensity}
              domains={draft.domains}
              status={draft.status}
            />
            <div style={{ display: 'grid', gap: 4 }}>
              <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '0.06em', color: '#94a3b8' }}>
                Live node preview
              </div>
              <div style={{ fontWeight: 700, fontSize: 14 }}>{draft.title || 'Untitled thought'}</div>
              <div className="row-inline">
                <span className="tag" style={{ borderColor: EMOTION_META[draft.emotion].color }}>
                  {EMOTION_META[draft.emotion].label}
                </span>
                <span className="tag">Intensity {draft.intensity}/10</span>
              </div>
              <div className="section-muted">
                {draft.domains.join(' · ')} · {draft.status}
              </div>
              <div className="section-muted" style={{ fontSize: 11 }}>
                Your edits always win over AI suggestions.
              </div>
            </div>
          </div>

          {/* Editable 4-question form */}
          <div className="card">
            <div className="field">
              <label className="field-label" htmlFor="capture-title">
                <span>Title</span>
                {lockedFields.has('title') && (
                  <span className="tag tag-locked">
                    <Lock size={10} /> Your edit
                  </span>
                )}
              </label>
              <input
                id="capture-title"
                className="input"
                value={draft.title}
                onChange={(e) => updateDraftField('title', e.target.value)}
                placeholder="Short label for this thought"
              />
            </div>

            <div className="field">
              <label className="field-label" htmlFor="capture-note">
                Note
              </label>
              <textarea
                id="capture-note"
                className="textarea"
                rows={2}
                value={draft.note}
                onChange={(e) => setDraft((prev) => ({ ...prev, note: e.target.value }))}
              />
            </div>

            {/* Point 1: Time */}
            <div className="field">
              <label className="field-label" htmlFor="capture-x">
                <span>
                  1. Time: <strong>{draft.x}</strong> ({describeTimeCoordinate(draft.x)})
                </span>
                <span className="row-inline" style={{ gap: 4 }}>
                  {proposal?.uncertainFields.includes('time') && (
                    <span className="tag tag-uncertain">Unsure — please confirm</span>
                  )}
                  {lockedFields.has('x') && (
                    <span className="tag tag-locked">
                      <Lock size={10} /> Kept
                    </span>
                  )}
                </span>
              </label>
              <input
                id="capture-x"
                type="range"
                min={-100}
                max={100}
                value={draft.x}
                className="range-input"
                onChange={(e) => updateDraftField('x', Number(e.target.value))}
              />
              <div className="range-scale">
                <span>−100 Long past</span>
                <span>0 Now</span>
                <span>+100 Distant future</span>
              </div>
              {proposal?.reasons.time && <p className="field-reason">{proposal.reasons.time}</p>}

              <div className="row-between" style={{ marginTop: 6, gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <label className="section-muted" htmlFor="capture-status">Status</label>
                  <select
                    id="capture-status"
                    className="select"
                    value={draft.status}
                    onChange={(e) => updateDraftField('status', e.target.value as NodeStatus)}
                  >
                    <option value="past">Past</option>
                    <option value="present">Present</option>
                    <option value="possible">Possible (plan/idea)</option>
                    <option value="waiting">Waiting</option>
                    <option value="dropped">Dropped</option>
                  </select>
                </div>
                {(draft.status === 'possible' || draft.status === 'waiting') && (
                  <div style={{ flex: 1 }}>
                    <label className="section-muted" htmlFor="capture-checkin">Check-in date</label>
                    <input
                      id="capture-checkin"
                      type="date"
                      className="input"
                      value={draft.checkInDate}
                      onChange={(e) => updateDraftField('checkInDate', e.target.value)}
                    />
                  </div>
                )}
              </div>
            </div>

            {/* Point 2: Impact */}
            <div className="field">
              <label className="field-label" htmlFor="capture-y">
                <span>
                  2. Impact: <strong>{draft.y >= 0 ? `+${draft.y}` : draft.y}</strong> ({describeImpactCoordinate(draft.y)})
                </span>
                <span className="row-inline" style={{ gap: 4 }}>
                  {proposal?.uncertainFields.includes('impact') && (
                    <span className="tag tag-uncertain">Unsure</span>
                  )}
                  {lockedFields.has('y') && (
                    <span className="tag tag-locked">
                      <Lock size={10} /> Kept
                    </span>
                  )}
                </span>
              </label>
              <input
                id="capture-y"
                type="range"
                min={-100}
                max={100}
                value={draft.y}
                className="range-input"
                onChange={(e) => updateDraftField('y', Number(e.target.value))}
              />
              <div className="range-scale">
                <span>−100 Harmful</span>
                <span>0 Neutral</span>
                <span>+100 Beneficial</span>
              </div>
              {proposal?.reasons.impact && <p className="field-reason">{proposal.reasons.impact}</p>}
            </div>

            {/* Point 3: Emotion & Intensity */}
            <div className="field">
              <span className="field-label">
                <span>3. Emotion & intensity ({draft.intensity}/10)</span>
                <span className="row-inline" style={{ gap: 4 }}>
                  {proposal?.uncertainFields.includes('emotion') && (
                    <span className="tag tag-uncertain">Unsure</span>
                  )}
                  {lockedFields.has('emotion') && (
                    <span className="tag tag-locked">
                      <Lock size={10} /> Kept
                    </span>
                  )}
                </span>
              </span>
              <div className="pill-grid" role="group" aria-label="Primary emotion">
                {EMOTION_LIST.map((emo) => {
                  const meta = EMOTION_META[emo];
                  const active = draft.emotion === emo;
                  return (
                    <button
                      key={emo}
                      type="button"
                      className={`emo-btn ${active ? 'active' : ''}`}
                      aria-pressed={active}
                      onClick={() => updateDraftField('emotion', emo)}
                    >
                      <span className="chip-dot" style={{ backgroundColor: meta.color }} aria-hidden="true" />
                      {meta.label}
                    </button>
                  );
                })}
              </div>

              <div className="row-between" style={{ marginTop: 6, gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <label className="section-muted" htmlFor="capture-secondary">Secondary emotion (optional)</label>
                  <select
                    id="capture-secondary"
                    className="select"
                    value={draft.secondaryEmotion ?? ''}
                    onChange={(e) =>
                      updateDraftField(
                        'secondaryEmotion',
                        e.target.value ? (e.target.value as Emotion) : null,
                      )
                    }
                  >
                    <option value="">None</option>
                    {EMOTION_LIST.filter((e) => e !== draft.emotion).map((emo) => (
                      <option key={emo} value={emo}>
                        {EMOTION_META[emo].label}
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ flex: 1 }}>
                  <label className="section-muted" htmlFor="capture-intensity">
                    Strength: <strong>{draft.intensity}</strong> / 10
                  </label>
                  <input
                    id="capture-intensity"
                    type="range"
                    min={1}
                    max={10}
                    value={draft.intensity}
                    className="range-input"
                    onChange={(e) => updateDraftField('intensity', Number(e.target.value))}
                  />
                </div>
              </div>
              {proposal?.reasons.emotion && <p className="field-reason">{proposal.reasons.emotion}</p>}
            </div>

            {/* Point 4: Domains */}
            <div className="field">
              <span className="field-label">
                <span>4. Life domains (pick one or more)</span>
                <span className="row-inline" style={{ gap: 4 }}>
                  {proposal?.uncertainFields.includes('domains') && (
                    <span className="tag tag-uncertain">Unsure</span>
                  )}
                  {lockedFields.has('domains') && (
                    <span className="tag tag-locked">
                      <Lock size={10} /> Kept
                    </span>
                  )}
                </span>
              </span>
              <div className="pill-grid" role="group" aria-label="Life domains">
                {DOMAIN_LIST.map((domain) => {
                  const active = draft.domains.includes(domain);
                  return (
                    <button
                      key={domain}
                      type="button"
                      className={`chip ${active ? 'active' : ''}`}
                      aria-pressed={active}
                      onClick={() => toggleDomain(domain)}
                    >
                      {domain}
                    </button>
                  );
                })}
              </div>
              {proposal?.reasons.domains && <p className="field-reason">{proposal.reasons.domains}</p>}
            </div>

            {answers.length > 0 && (
              <div className="field">
                <span className="field-label">Saved follow-up reflections ({answers.length})</span>
                {answers.map((a, i) => (
                  <div key={i} className="qa-item">
                    <p className="qa-q">{a.question}</p>
                    <p className="qa-a">{a.reply}</p>
                  </div>
                ))}
              </div>
            )}

            {error && <p className="error-text" style={{ marginBottom: 8 }}>{error}</p>}

            <div className="row-between" style={{ marginTop: 10 }}>
              <button type="button" className="btn btn-ghost" onClick={resetAll}>
                Start over
              </button>
              <button type="button" className="btn btn-primary" onClick={handleSave}>
                <Check size={15} aria-hidden="true" />
                Save to map
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
