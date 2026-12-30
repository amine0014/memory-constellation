import { useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Loader2,
  Plug,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { EMOTION_META, LINK_META, getEmotionColor } from '../constants/taxonomy';
import { sendAiChat, testAiConnection, updateAiConfig } from '../services/aiClient';
import { KEY_HELP_LINKS, detectProviderFromKey } from '../services/directBrowserAi';
import type {
  AIProviderId,
  AIStatus,
  ProposedLinkDraft,
  ProposedNodeDraft,
} from '../types/constellation';
import {
  MEMORY_EXPORT_PROMPT,
  copyTextToClipboard,
  extractConstellationLocally,
  hasStructuredAiJson,
  parseAiJsonWithDiagnostics,
  readTextFromClipboard,
} from '../utils/localExtractor';
import { detectCrisisText } from '../utils/safety';
import { CrisisBanner } from './CrisisBanner';

const PROVIDER_CARDS: Array<{
  id: AIProviderId;
  label: string;
  defaultModel: string;
  defaultBaseUrl?: string;
  keyPlaceholder: string;
}> = [
  { id: 'gemini', label: 'Gemini', defaultModel: 'gemini-2.5-flash', keyPlaceholder: 'Paste Gemini key (AIza…)' },
  { id: 'openai', label: 'ChatGPT', defaultModel: 'gpt-4o-mini', defaultBaseUrl: 'https://api.openai.com/v1', keyPlaceholder: 'Paste OpenAI key (sk-…)' },
  { id: 'anthropic', label: 'Claude', defaultModel: 'claude-3-5-haiku-latest', keyPlaceholder: 'Paste Claude key (sk-ant-…)' },
  { id: 'compatible', label: 'OpenRouter / Custom', defaultModel: 'openai/gpt-4o-mini', defaultBaseUrl: 'https://openrouter.ai/api/v1', keyPlaceholder: 'Paste key (sk-or-… or optional for Ollama)' },
  { id: 'demo', label: 'Instant Mode', defaultModel: 'local-browser', keyPlaceholder: '' },
];

interface WelcomeAiModalProps {
  aiStatus: AIStatus;
  onStatusUpdated: (next: AIStatus) => void;
  onGrantSessionConsent: () => void;
  onApplyProposals: (nodes: ProposedNodeDraft[], links: ProposedLinkDraft[]) => void;
  onLoadSample: () => void;
  onStartBlank: () => void;
}

export function WelcomeAiModal({
  aiStatus,
  onStatusUpdated,
  onGrantSessionConsent,
  onApplyProposals,
  onLoadSample,
  onStartBlank,
}: WelcomeAiModalProps) {
  const localServerOnline = Boolean(aiStatus.serverOnline);

  const [selectedProvider, setSelectedProvider] = useState<AIProviderId>(
    aiStatus.provider === 'gemini' ||
      aiStatus.provider === 'openai' ||
      aiStatus.provider === 'anthropic' ||
      aiStatus.provider === 'compatible'
      ? (aiStatus.provider as AIProviderId)
      : 'demo',
  );
  const [modelInput, setModelInput] = useState(
    PROVIDER_CARDS.find((p) => p.id === selectedProvider)?.defaultModel || '',
  );
  const [baseUrlInput, setBaseUrlInput] = useState(
    PROVIDER_CARDS.find((p) => p.id === selectedProvider)?.defaultBaseUrl || '',
  );
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [detectedLabel, setDetectedLabel] = useState<string | null>(null);
  const [cfgBusy, setCfgBusy] = useState(false);
  const [cfgMessage, setCfgMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [showApiSection, setShowApiSection] = useState(false);
  const [pasteHint, setPasteHint] = useState<string | null>(null);
  const [memoryText, setMemoryText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [crisisTriggered, setCrisisTriggered] = useState(false);

  const [proposedNodes, setProposedNodes] = useState<ProposedNodeDraft[]>([]);
  const [proposedLinks, setProposedLinks] = useState<ProposedLinkDraft[]>([]);
  const [checkedNodes, setCheckedNodes] = useState<Set<string>>(new Set());
  const [checkedLinks, setCheckedLinks] = useState<Set<number>>(new Set());

  const memoryInputRef = useRef<HTMLTextAreaElement | null>(null);
  const reviewRef = useRef<HTMLDivElement | null>(null);
  const activeMeta = PROVIDER_CARDS.find((p) => p.id === selectedProvider) || PROVIDER_CARDS[0];

  const revealReviewCard = () => {
    memoryInputRef.current?.blur();
    window.setTimeout(() => {
      reviewRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }, 60);
  };

  const applyLocalPreview = (text: string): boolean => {
    const local = extractConstellationLocally(text);
    if (local.safetyStop) {
      setCrisisTriggered(true);
      return true;
    }
    if (local.proposedNodes.length === 0) return false;
    setGenError(null);
    setPasteHint(null);
    setProposedNodes(local.proposedNodes);
    setProposedLinks(local.proposedLinks);
    setCheckedNodes(new Set(local.proposedNodes.map((n) => n.tempId)));
    setCheckedLinks(new Set(local.proposedLinks.map((_, i) => i)));
    revealReviewCard();
    return true;
  };

  const handleChooseProvider = (id: AIProviderId) => {
    setSelectedProvider(id);
    const meta = PROVIDER_CARDS.find((p) => p.id === id);
    if (meta) {
      setModelInput(meta.defaultModel);
      setBaseUrlInput(meta.defaultBaseUrl || '');
    }
    setDetectedLabel(null);
    setCfgMessage(null);
  };

  const handleApiKeyChange = (value: string) => {
    setApiKeyInput(value);
    const detected = detectProviderFromKey(value);
    if (detected) {
      setSelectedProvider(detected.provider);
      setModelInput(detected.model);
      setBaseUrlInput(detected.baseUrl || '');
      setDetectedLabel(`Detected ${detected.label}`);
    } else {
      setDetectedLabel(null);
    }
  };

  const handleConnectAndVerify = async () => {
    setCfgBusy(true);
    setCfgMessage(null);
    try {
      const next = await updateAiConfig({
        provider: selectedProvider === 'demo' ? 'gemini' : selectedProvider,
        model: modelInput.trim(),
        apiKey: apiKeyInput.trim() || undefined,
        baseUrl: baseUrlInput.trim() || undefined,
        persistToEnv: false,
      });
      onStatusUpdated(next);
      onGrantSessionConsent();
      setApiKeyInput('');
      const testRes = await testAiConnection();
      setCfgMessage({
        type: testRes.ok ? 'ok' : 'err',
        text: testRes.ok
          ? `Connected & verified: ${next.provider} (${next.model})`
          : testRes.message,
      });
    } catch (err) {
      setCfgMessage({
        type: 'err',
        text: err instanceof Error ? err.message : 'Could not connect to that model.',
      });
    } finally {
      setCfgBusy(false);
    }
  };

  const handleCopyPrompt = async () => {
    const ok = await copyTextToClipboard(MEMORY_EXPORT_PROMPT);
    setCopiedPrompt(ok);
    if (ok) window.setTimeout(() => setCopiedPrompt(false), 2200);
  };

  const handleOneTapPasteJson = async () => {
    setGenError(null);
    setPasteHint(null);
    const text = await readTextFromClipboard();
    if (!text) {
      memoryInputRef.current?.focus();
      setPasteHint('Long-press or press Ctrl+V inside the box below to paste your AI reply.');
      return;
    }
    setMemoryText(text);
    const ok = applyLocalPreview(text);
    if (!ok) {
      const diag = parseAiJsonWithDiagnostics(text);
      setGenError(diag.ok ? null : diag.reason);
    }
  };

  const handleMemoryPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData?.getData('text');
    if (!pasted) return;
    setGenError(null);
    setPasteHint(null);
    if (hasStructuredAiJson(pasted)) {
      e.preventDefault();
      setMemoryText(pasted);
      applyLocalPreview(pasted);
    }
  };

  const handleMemoryTextChange = (value: string) => {
    setMemoryText(value);
    setGenError(null);
    setPasteHint(null);
    // Auto-import immediately as soon as structured AI JSON is pasted/entered!
    if (hasStructuredAiJson(value)) {
      applyLocalPreview(value);
    }
  };

  const handleGenerate = async () => {
    const trimmed = memoryText.trim();
    if (!trimmed) {
      setGenError('Paste a reply from your AI (or write a few bullets about yourself) first.');
      return;
    }
    if (detectCrisisText(trimmed).triggered) {
      setCrisisTriggered(true);
      return;
    }

    setGenError(null);
    setIsGenerating(true);

    try {
      // Structured JSON parses instantly with zero network call
      if (hasStructuredAiJson(trimmed)) {
        applyLocalPreview(trimmed);
        return;
      }

      if (aiStatus.available && aiStatus.provider !== 'demo' && selectedProvider !== 'demo') {
        const res = await sendAiChat({
          messages: [{ role: 'user', content: trimmed }],
          nodes: [],
          links: [],
          allowReadMap: false,
          allowFillMap: true,
        });
        if (res.safetyStop) {
          setCrisisTriggered(true);
          return;
        }
        if (res.proposedNodes.length > 0) {
          setProposedNodes(res.proposedNodes);
          setProposedLinks(res.proposedLinks);
          setCheckedNodes(new Set(res.proposedNodes.map((n) => n.tempId)));
          setCheckedLinks(new Set(res.proposedLinks.map((_, i) => i)));
          return;
        }
      }

      if (!applyLocalPreview(trimmed)) {
        setGenError('Could not find distinct thoughts yet. Try adding 2–5 short sentences or paste the AI JSON reply.');
      }
    } catch {
      applyLocalPreview(trimmed);
    } finally {
      setIsGenerating(false);
    }
  };

  const handleConfirmAdd = () => {
    const chosenNodes = proposedNodes.filter((n) => checkedNodes.has(n.tempId));
    const chosenLinks = proposedLinks.filter((_, idx) => checkedLinks.has(idx));
    if (chosenNodes.length === 0) return;
    onApplyProposals(chosenNodes, chosenLinks);
  };

  const resolveRefLabel = (ref: string) =>
    proposedNodes.find((n) => n.tempId === ref)?.title ?? ref;

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="welcome-ai-title">
      <div className="modal welcome-modal">
        <div className="modal-header">
          <div>
            <div className="row-inline" style={{ gap: 6, marginBottom: 3 }}>
              <Sparkles size={16} color="#e4e4e7" aria-hidden="true" />
              <h2 className="modal-title" id="welcome-ai-title">
                Fill your constellation from your AI
              </h2>
            </div>
            <p className="section-muted">
              Two taps — no API key required. Or connect a live key below.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onStartBlank} aria-label="Skip setup">
            <X size={18} />
          </button>
        </div>

        {crisisTriggered ? (
          <CrisisBanner onDismiss={() => setCrisisTriggered(false)} />
        ) : (
          <>
            {/* Step 1: Easiest path — Copy prompt → Paste AI JSON */}
            <div className="card" style={{ display: 'grid', gap: 10 }}>
              <strong style={{ fontSize: 13 }}>
                <Wand2 size={14} style={{ verticalAlign: 'middle', marginRight: 5 }} aria-hidden="true" />
                1. Import from ChatGPT, Claude, or Gemini (fastest)
              </strong>

              <div className="easy-two-btns">
                <button type="button" className="btn btn-sm" onClick={() => void handleCopyPrompt()}>
                  {copiedPrompt ? <Check size={14} /> : <Copy size={14} />}
                  {copiedPrompt ? 'Copied prompt!' : '1. Copy prompt'}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleOneTapPasteJson()}
                >
                  <ClipboardPaste size={14} />
                  2. Paste AI JSON
                </button>
              </div>

              <textarea
                ref={memoryInputRef}
                className="textarea"
                rows={3}
                value={memoryText}
                onPaste={handleMemoryPaste}
                onChange={(e) => handleMemoryTextChange(e.target.value)}
                placeholder="Or paste your AI's JSON reply right here (it auto-imports)…"
              />

              {pasteHint && <p className="section-muted" style={{ color: '#fde68a' }}>{pasteHint}</p>}
              {genError && <p className="error-text">{genError}</p>}

              {proposedNodes.length === 0 && memoryText.trim().length > 0 && (
                <div className="row-inline">
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={isGenerating}
                    onClick={() => void handleGenerate()}
                  >
                    {isGenerating ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                    Import pasted text
                  </button>
                </div>
              )}

              {proposedNodes.length > 0 && (
                <div ref={reviewRef} className="proposal-card" style={{ borderColor: 'rgba(34, 197, 94, 0.55)' }}>
                  <div className="row-between">
                    <strong style={{ fontSize: 12.5, color: '#bbf7d0' }}>
                      ✓ Ready to add ({proposedNodes.length} node{proposedNodes.length === 1 ? '' : 's'}
                      {proposedLinks.length > 0 ? `, ${proposedLinks.length} link${proposedLinks.length === 1 ? '' : 's'}` : ''})
                    </strong>
                  </div>

                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={checkedNodes.size === 0}
                    onClick={handleConfirmAdd}
                  >
                    <Check size={13} />
                    Add selected &amp; enter 3D graph
                  </button>

                  {proposedNodes.map((n) => (
                    <label key={n.tempId} className="proposal-row">
                      <input
                        type="checkbox"
                        checked={checkedNodes.has(n.tempId)}
                        onChange={() =>
                          setCheckedNodes((prev) => {
                            const next = new Set(prev);
                            if (next.has(n.tempId)) next.delete(n.tempId);
                            else next.add(n.tempId);
                            return next;
                          })
                        }
                        style={{ marginTop: 2 }}
                      />
                      <div>
                        <div className="row-inline" style={{ gap: 5 }}>
                          <span
                            className="chip-dot"
                            style={{ backgroundColor: getEmotionColor(n.emotion) }}
                            aria-hidden="true"
                          />
                          <strong style={{ fontSize: 12 }}>{n.title}</strong>
                        </div>
                        <div className="section-muted" style={{ fontSize: 10.5 }}>
                          {EMOTION_META[n.emotion].shortLabel} ({n.intensity}/10) · {n.domains.join(', ')} ·{' '}
                          {n.status}
                        </div>
                      </div>
                    </label>
                  ))}

                  {proposedLinks.map((l, idx) => (
                    <label key={idx} className="proposal-row">
                      <input
                        type="checkbox"
                        checked={checkedLinks.has(idx)}
                        onChange={() =>
                          setCheckedLinks((prev) => {
                            const next = new Set(prev);
                            if (next.has(idx)) next.delete(idx);
                            else next.add(idx);
                            return next;
                          })
                        }
                        style={{ marginTop: 2 }}
                      />
                      <span style={{ fontSize: 11.5 }}>
                        <span style={{ color: LINK_META[l.type].color, fontWeight: 600 }}>
                          {LINK_META[l.type].label}:
                        </span>{' '}
                        {resolveRefLabel(l.fromRef)} → {resolveRefLabel(l.toRef)}
                      </span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {/* Step 2: Optional 1-paste live API key connection (collapsed by default for clean mobile UI) */}
            <div className="card" style={{ display: 'grid', gap: 9 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                style={{ justifyContent: 'space-between', padding: '2px 0', width: '100%' }}
                aria-expanded={showApiSection}
                onClick={() => setShowApiSection((s) => !s)}
              >
                <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                  <Plug size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} aria-hidden="true" />
                  Have an API key? Connect Gemini / ChatGPT / Claude
                </span>
                {showApiSection ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
              </button>

              {showApiSection && (
                <>
                  <div className="row-between">
                    <span className="section-muted" style={{ fontSize: 10.5 }}>
                      {localServerOnline ? 'Stored on local server' : 'Session-only in RAM (never saved to storage)'}
                    </span>
                  </div>

                  <div className="pill-grid" role="group" aria-label="Choose AI provider">
                {PROVIDER_CARDS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    className={`chip ${selectedProvider === p.id ? 'active' : ''}`}
                    aria-pressed={selectedProvider === p.id}
                    onClick={() => handleChooseProvider(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'grid', gap: 6 }}>
                <div className="row-between">
                  <label className="section-muted" htmlFor="welcome-key">
                    Paste API key (auto-detects provider)
                  </label>
                  {detectedLabel && <span className="tag tag-support">{detectedLabel}</span>}
                </div>
                <input
                  id="welcome-key"
                  type="password"
                  className="input"
                  value={apiKeyInput}
                  onChange={(e) => handleApiKeyChange(e.target.value)}
                  placeholder={selectedProvider === 'demo' ? 'Paste AIza…, sk-…, sk-ant-…, or sk-or-…' : activeMeta.keyPlaceholder}
                  autoComplete="off"
                />
                <div className="key-help-row">
                  <span>Need a key?</span>
                  {KEY_HELP_LINKS.map((link) => (
                    <a
                      key={link.url}
                      href={link.url}
                      target="_blank"
                      rel="noreferrer"
                      className="key-help-link"
                    >
                      {link.shortLabel} ↗
                    </a>
                  ))}
                </div>
              </div>

              {(apiKeyInput.trim().length > 0 || selectedProvider !== 'demo') && (
                <>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    style={{ justifySelf: 'flex-start', padding: '2px 4px', fontSize: 11 }}
                    onClick={() => setShowAdvanced((s) => !s)}
                  >
                    {showAdvanced ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
                    Advanced (model / URL)
                  </button>

                  {showAdvanced && (
                    <div className="row-inline" style={{ alignItems: 'flex-end' }}>
                      <div style={{ flex: 1, minWidth: 140 }}>
                        <label className="section-muted" htmlFor="welcome-model">Model</label>
                        <input
                          id="welcome-model"
                          className="input"
                          value={modelInput}
                          onChange={(e) => setModelInput(e.target.value)}
                        />
                      </div>
                      {(selectedProvider === 'openai' || selectedProvider === 'compatible') && (
                        <div style={{ flex: 1.3, minWidth: 160 }}>
                          <label className="section-muted" htmlFor="welcome-url">Base URL</label>
                          <input
                            id="welcome-url"
                            className="input"
                            value={baseUrlInput}
                            onChange={(e) => setBaseUrlInput(e.target.value)}
                            placeholder="https://openrouter.ai/api/v1"
                          />
                        </div>
                      )}
                    </div>
                  )}

                  <div className="row-inline">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={cfgBusy || (!apiKeyInput.trim() && selectedProvider !== 'compatible')}
                      onClick={() => void handleConnectAndVerify()}
                    >
                      {cfgBusy ? <Loader2 size={12} className="spin" /> : <Check size={12} />}
                      Connect &amp; verify
                    </button>
                    {cfgMessage && (
                      <span className={cfgMessage.type === 'ok' ? 'success-text' : 'error-text'}>
                        {cfgMessage.text}
                      </span>
                    )}
                  </div>
                </>
              )}
                </>
              )}
            </div>

            <div className="row-between" style={{ paddingTop: 4 }}>
              <button type="button" className="btn btn-ghost btn-sm" onClick={onStartBlank}>
                Start blank
              </button>
              <button type="button" className="btn btn-sm" onClick={onLoadSample}>
                <Sparkles size={13} />
                Try 6 sample nodes
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
