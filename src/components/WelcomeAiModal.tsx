import { useState } from 'react';
import { Check, Copy, Loader2, Plug, Sparkles, Wand2, X } from 'lucide-react';
import { EMOTION_META, LINK_META, getEmotionColor } from '../constants/taxonomy';
import { sendAiChat, updateAiConfig } from '../services/aiClient';
import type {
  AIProviderId,
  AIStatus,
  ProposedLinkDraft,
  ProposedNodeDraft,
} from '../types/constellation';
import { MEMORY_EXPORT_PROMPT, extractConstellationLocally } from '../utils/localExtractor';
import { detectCrisisText } from '../utils/safety';
import { CrisisBanner } from './CrisisBanner';

const PROVIDER_CARDS: Array<{
  id: AIProviderId;
  label: string;
  defaultModel: string;
  defaultBaseUrl?: string;
  keyPlaceholder: string;
}> = [
  { id: 'anthropic', label: 'Claude', defaultModel: 'claude-3-5-haiku-latest', keyPlaceholder: 'sk-ant-…' },
  { id: 'openai', label: 'ChatGPT', defaultModel: 'gpt-4o-mini', defaultBaseUrl: 'https://api.openai.com/v1', keyPlaceholder: 'sk-…' },
  { id: 'gemini', label: 'Gemini', defaultModel: 'gemini-2.5-flash', keyPlaceholder: 'AIza…' },
  { id: 'compatible', label: 'Custom / Ollama', defaultModel: 'llama3.2', defaultBaseUrl: 'http://localhost:11434/v1', keyPlaceholder: 'Optional for localhost' },
  { id: 'demo', label: 'Instant Browser Mode', defaultModel: 'local-browser', keyPlaceholder: '' },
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
  const localServerOnline =
    aiStatus.available || (aiStatus.provider === 'none' && !aiStatus.reason.toLowerCase().includes('offline') && !aiStatus.reason.toLowerCase().includes('unreachable'));

  const [selectedProvider, setSelectedProvider] = useState<AIProviderId>(
    localServerOnline && aiStatus.provider === 'anthropic'
      ? 'anthropic'
      : localServerOnline && aiStatus.provider === 'openai'
        ? 'openai'
        : localServerOnline && aiStatus.provider === 'gemini'
          ? 'gemini'
          : 'demo',
  );
  const [modelInput, setModelInput] = useState(
    PROVIDER_CARDS.find((p) => p.id === selectedProvider)?.defaultModel || '',
  );
  const [baseUrlInput, setBaseUrlInput] = useState(
    PROVIDER_CARDS.find((p) => p.id === selectedProvider)?.defaultBaseUrl || '',
  );
  const [apiKeyInput, setApiKeyInput] = useState('');
  const [cfgBusy, setCfgBusy] = useState(false);
  const [cfgMessage, setCfgMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [copiedPrompt, setCopiedPrompt] = useState(false);
  const [memoryText, setMemoryText] = useState('');
  const [isGenerating, setIsGenerating] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [crisisTriggered, setCrisisTriggered] = useState(false);

  const [proposedNodes, setProposedNodes] = useState<ProposedNodeDraft[]>([]);
  const [proposedLinks, setProposedLinks] = useState<ProposedLinkDraft[]>([]);
  const [checkedNodes, setCheckedNodes] = useState<Set<string>>(new Set());
  const [checkedLinks, setCheckedLinks] = useState<Set<number>>(new Set());

  const activeMeta = PROVIDER_CARDS.find((p) => p.id === selectedProvider) || PROVIDER_CARDS[0];

  const handleChooseProvider = (id: AIProviderId) => {
    setSelectedProvider(id);
    const meta = PROVIDER_CARDS.find((p) => p.id === id);
    if (meta) {
      setModelInput(meta.defaultModel);
      setBaseUrlInput(meta.defaultBaseUrl || '');
    }
    setApiKeyInput('');
    setCfgMessage(null);
  };

  const handleConnectServerProvider = async () => {
    setCfgBusy(true);
    setCfgMessage(null);
    try {
      const next = await updateAiConfig({
        provider: selectedProvider,
        model: modelInput.trim(),
        apiKey: apiKeyInput.trim() || undefined,
        baseUrl: baseUrlInput.trim() || undefined,
        persistToEnv: false,
      });
      onStatusUpdated(next);
      onGrantSessionConsent();
      setApiKeyInput('');
      setCfgMessage({ type: 'ok', text: `Connected to ${next.provider}${next.model ? ` · ${next.model}` : ''}.` });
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
    try {
      await navigator.clipboard.writeText(MEMORY_EXPORT_PROMPT);
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2000);
    } catch {
      setCopiedPrompt(false);
    }
  };

  const handleGenerate = async () => {
    const trimmed = memoryText.trim();
    if (!trimmed) {
      setGenError('Paste a summary from your AI (or write a few bullets about yourself) first.');
      return;
    }
    if (detectCrisisText(trimmed).triggered) {
      setCrisisTriggered(true);
      return;
    }

    setGenError(null);
    setIsGenerating(true);

    try {
      let nextNodes: ProposedNodeDraft[] = [];
      let nextLinks: ProposedLinkDraft[] = [];

      if (localServerOnline && aiStatus.available && aiStatus.provider !== 'demo' && selectedProvider !== 'demo') {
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
        nextNodes = res.proposedNodes;
        nextLinks = res.proposedLinks;
      } else {
        const local = extractConstellationLocally(trimmed);
        if (local.safetyStop) {
          setCrisisTriggered(true);
          return;
        }
        nextNodes = local.proposedNodes;
        nextLinks = local.proposedLinks;
      }

      if (nextNodes.length === 0) {
        setGenError('Could not find distinct bullets yet. Try adding 2–5 short sentences or bullet points.');
        return;
      }

      setProposedNodes(nextNodes);
      setProposedLinks(nextLinks);
      setCheckedNodes(new Set(nextNodes.map((n) => n.tempId)));
      setCheckedLinks(new Set(nextLinks.map((_, i) => i)));
    } catch {
      // Fall back gracefully to pure browser extraction so onboarding always works
      const local = extractConstellationLocally(trimmed);
      setProposedNodes(local.proposedNodes);
      setProposedLinks(local.proposedLinks);
      setCheckedNodes(new Set(local.proposedNodes.map((n) => n.tempId)));
      setCheckedLinks(new Set(local.proposedLinks.map((_, i) => i)));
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
                Connect the AI that knows you best
              </h2>
            </div>
            <p className="section-muted">
              Link Claude, ChatGPT, Gemini, or a local model — or paste what your AI already knows about
              you so it can build your 3D constellation for your approval.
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
            {/* Step 1: Choose / Connect Model */}
            <div className="card" style={{ display: 'grid', gap: 9 }}>
              <div className="row-between">
                <strong style={{ fontSize: 12.5 }}>
                  <Plug size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} aria-hidden="true" />
                  1. Choose your AI
                </strong>
                <span className="section-muted" style={{ fontSize: 10.5 }}>
                  {localServerOnline ? 'Local proxy ready (keys stay off-browser)' : 'Static mode (100% in-browser)'}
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

              {selectedProvider !== 'demo' && !localServerOnline && (
                <p className="section-muted">
                  To connect live <strong>{activeMeta.label}</strong> API keys safely without exposing them in the
                  browser, run <code>npm run dev</code> locally. On this hosted preview,{' '}
                  <strong>Instant Browser Mode</strong> works right below with zero data leaving your device.
                </p>
              )}

              {selectedProvider !== 'demo' && localServerOnline && (
                <div style={{ display: 'grid', gap: 7 }}>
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
                    <div style={{ flex: 1.4, minWidth: 160 }}>
                      <label className="section-muted" htmlFor="welcome-key">API Key (kept server-side)</label>
                      <input
                        id="welcome-key"
                        type="password"
                        className="input"
                        value={apiKeyInput}
                        onChange={(e) => setApiKeyInput(e.target.value)}
                        placeholder={activeMeta.keyPlaceholder}
                        autoComplete="off"
                      />
                    </div>
                  </div>
                  {(selectedProvider === 'openai' || selectedProvider === 'compatible') && (
                    <div>
                      <label className="section-muted" htmlFor="welcome-url">Base URL</label>
                      <input
                        id="welcome-url"
                        className="input"
                        value={baseUrlInput}
                        onChange={(e) => setBaseUrlInput(e.target.value)}
                        placeholder="http://localhost:11434/v1"
                      />
                    </div>
                  )}
                  <div className="row-inline">
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={cfgBusy}
                      onClick={() => void handleConnectServerProvider()}
                    >
                      {cfgBusy ? <Loader2 size={12} className="spin" /> : <Check size={12} />}
                      Connect {activeMeta.label}
                    </button>
                    {cfgMessage && (
                      <span className={cfgMessage.type === 'ok' ? 'success-text' : 'error-text'}>
                        {cfgMessage.text}
                      </span>
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Step 2: Import what your AI already knows about you */}
            <div className="card" style={{ display: 'grid', gap: 9 }}>
              <div className="row-between">
                <strong style={{ fontSize: 12.5 }}>
                  <Wand2 size={13} style={{ verticalAlign: 'middle', marginRight: 5 }} aria-hidden="true" />
                  2. Fill from what your AI already knows
                </strong>
                <button type="button" className="btn btn-sm" onClick={() => void handleCopyPrompt()}>
                  {copiedPrompt ? <Check size={12} /> : <Copy size={12} />}
                  {copiedPrompt ? 'Copied!' : 'Copy prompt'}
                </button>
              </div>
              <p className="section-muted">
                Copy that prompt into your ChatGPT, Claude, or Gemini chat, then paste its summary below to
                populate your constellation (you review every dot before adding).
              </p>

              <textarea
                className="textarea"
                rows={4}
                value={memoryText}
                onChange={(e) => setMemoryText(e.target.value)}
                placeholder={'- Left my stressful job last year.\n- Building my side project right now and feeling excited.\n- Planning to save 6 months of expenses next year.'}
              />

              {genError && <p className="error-text">{genError}</p>}

              <div className="row-inline">
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={isGenerating || !memoryText.trim()}
                  onClick={() => void handleGenerate()}
                >
                  {isGenerating ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                  Generate my constellation
                </button>
              </div>

              {proposedNodes.length > 0 && (
                <div className="proposal-card">
                  <strong style={{ fontSize: 12 }}>
                    Review proposed nodes ({proposedNodes.length})
                    {proposedLinks.length > 0 ? ` & links (${proposedLinks.length})` : ''}
                  </strong>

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

                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    disabled={checkedNodes.size === 0}
                    onClick={handleConfirmAdd}
                  >
                    <Check size={13} />
                    Add selected &amp; enter 3D graph
                  </button>
                </div>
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
