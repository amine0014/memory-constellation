import { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Eye,
  Loader2,
  Plug,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
} from 'lucide-react';
import { EMOTION_META, LINK_META, getEmotionColor } from '../constants/taxonomy';
import { sendAiChat, testAiConnection, updateAiConfig } from '../services/aiClient';
import { KEY_HELP_LINKS, detectProviderFromKey } from '../services/directBrowserAi';
import type {
  AIProviderId,
  AIStatus,
  ChatMessage,
  CrisisGuidance,
  MemoryLink,
  MemoryNode,
  ProposedLinkDraft,
  ProposedNodeDraft,
} from '../types/constellation';
import { detectCrisisText } from '../utils/safety';
import {
  MEMORY_EXPORT_PROMPT,
  copyTextToClipboard,
  extractConstellationLocally,
  hasStructuredAiJson,
  parseAiJsonWithDiagnostics,
  readTextFromClipboard,
} from '../utils/localExtractor';
import { CrisisBanner } from './CrisisBanner';

const PROVIDER_OPTIONS: Array<{
  id: AIProviderId;
  label: string;
  models: string[];
  needsKey: boolean;
  defaultBaseUrl?: string;
  placeholderKey: string;
}> = [
  {
    id: 'anthropic',
    label: 'Claude',
    models: ['claude-3-5-haiku-latest', 'claude-sonnet-4-20250514', 'claude-3-7-sonnet-latest'],
    needsKey: true,
    placeholderKey: 'sk-ant-…',
  },
  {
    id: 'openai',
    label: 'ChatGPT',
    models: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
    needsKey: true,
    defaultBaseUrl: 'https://api.openai.com/v1',
    placeholderKey: 'sk-…',
  },
  {
    id: 'gemini',
    label: 'Gemini',
    models: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    needsKey: true,
    placeholderKey: 'AIza…',
  },
  {
    id: 'compatible',
    label: 'Custom / Ollama',
    models: ['llama3.2', 'qwen2.5:7b', 'openai/gpt-4o-mini'],
    needsKey: false,
    defaultBaseUrl: 'http://localhost:11434/v1',
    placeholderKey: 'Optional for localhost',
  },
  {
    id: 'demo',
    label: 'Demo',
    models: ['local-demo-responder'],
    needsKey: false,
    placeholderKey: '',
  },
];

interface AIChatPanelProps {
  aiStatus: AIStatus;
  sessionConsent: boolean;
  onGrantSessionConsent: () => void;
  onStatusUpdated: (next: AIStatus) => void;
  nodes: MemoryNode[];
  links: MemoryLink[];
  messages: ChatMessage[];
  onMessagesChange: (next: ChatMessage[]) => void;
  onApplyProposals: (nodes: ProposedNodeDraft[], links: ProposedLinkDraft[]) => void;
}

function renderSimpleFormattedText(text: string) {
  const parts = text.split(/(\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={idx}>{part.slice(2, -2)}</strong>
    ) : (
      <span key={idx}>{part}</span>
    ),
  );
}

export function AIChatPanel({
  aiStatus,
  sessionConsent,
  onGrantSessionConsent,
  onStatusUpdated,
  nodes,
  links,
  messages,
  onMessagesChange,
  onApplyProposals,
}: AIChatPanelProps) {
  const [showConfig, setShowConfig] = useState(!aiStatus.available);
  const [showMemoryHelper, setShowMemoryHelper] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  // Access toggles (user controls what the model can see & do)
  const [allowReadMap, setAllowReadMap] = useState(true);
  const [allowFillMap, setAllowFillMap] = useState(true);

  // Connection form state
  const initialProvider: AIProviderId =
    aiStatus.provider && ['anthropic', 'openai', 'gemini', 'compatible', 'demo'].includes(aiStatus.provider)
      ? (aiStatus.provider as AIProviderId)
      : 'anthropic';
  const [cfgProvider, setCfgProvider] = useState<AIProviderId>(initialProvider);
  const [cfgModel, setCfgModel] = useState(
    aiStatus.model || PROVIDER_OPTIONS.find((p) => p.id === initialProvider)?.models[0] || '',
  );
  const [cfgBaseUrl, setCfgBaseUrl] = useState(aiStatus.baseUrl || '');
  const [cfgApiKey, setCfgApiKey] = useState('');
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [detectedLabel, setDetectedLabel] = useState<string | null>(null);
  const [persistEnv, setPersistEnv] = useState(false);
  const [cfgBusy, setCfgBusy] = useState(false);
  const [cfgFeedback, setCfgFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Chat state
  const [input, setInput] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const [crisisGuidance, setCrisisGuidance] = useState<CrisisGuidance | null>(null);
  const [pendingConsentText, setPendingConsentText] = useState<string | null>(null);

  // Track which proposed nodes/links are checked per assistant message id
  const [checkedNodes, setCheckedNodes] = useState<Record<string, Set<string>>>({});
  const [checkedLinks, setCheckedLinks] = useState<Record<string, Set<number>>>({});

  const endRef = useRef<HTMLDivElement | null>(null);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);
  const lastAutoImportRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });

  const importJsonIntoChat = (rawText: string): boolean => {
    const nowMs = Date.now();
    if (rawText === lastAutoImportRef.current.text && nowMs - lastAutoImportRef.current.at < 800) {
      return true;
    }
    const local = extractConstellationLocally(rawText);
    if (local.safetyStop) {
      setCrisisGuidance({
        title: 'Please pause and reach out for real-world support',
        message:
          'This text suggests you may be in danger or thinking about hurting yourself. Analysis is paused—please reach out to someone who can help right now.',
        steps: [
          'If you are in immediate danger, call local emergency services (911 US/Canada, 112 EU, 999 UK).',
          'In the US/Canada, call or text 988 (Suicide & Crisis Lifeline, free, 24/7).',
          'Outside North America, find free local support at https://findahelpline.com/.',
          'Reach out to a trusted friend, family member, or loved one.',
        ],
      });
      return true;
    }
    if (local.proposedNodes.length === 0) return false;

    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      content: rawText.length > 260 ? `${rawText.slice(0, 260)}…` : rawText,
      createdAt: new Date().toISOString(),
    };
    const botId = `msg_a_${Date.now() + 1}`;
    const botMsg: ChatMessage = {
      id: botId,
      role: 'assistant',
      content: local.reply,
      provider: 'json-import',
      model: null,
      proposedNodes: local.proposedNodes,
      proposedLinks: local.proposedLinks,
      applied: false,
      createdAt: new Date().toISOString(),
    };
    setCheckedNodes((prev) => ({
      ...prev,
      [botId]: new Set(local.proposedNodes.map((n) => n.tempId)),
    }));
    if (local.proposedLinks.length > 0) {
      setCheckedLinks((prev) => ({
        ...prev,
        [botId]: new Set(local.proposedLinks.map((_, i) => i)),
      }));
    }
    onMessagesChange([...messages, userMsg, botMsg]);
    lastAutoImportRef.current = { text: rawText, at: nowMs };
    setInput('');
    setChatError(null);
    composerRef.current?.blur();
    window.setTimeout(() => {
      endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }, 60);
    return true;
  };

  const handleOneTapPasteJson = async () => {
    setChatError(null);
    const text = await readTextFromClipboard();
    if (!text) {
      composerRef.current?.focus();
      setChatError('Long-press or press Ctrl+V in the message box below to paste your AI JSON.');
      return;
    }
    if (!importJsonIntoChat(text)) {
      const diag = parseAiJsonWithDiagnostics(text);
      setInput(text);
      setChatError(diag.ok ? null : diag.reason);
      composerRef.current?.focus();
    }
  };

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isSending]);

  const activeProviderMeta = PROVIDER_OPTIONS.find((p) => p.id === cfgProvider) || PROVIDER_OPTIONS[0];
  const isExternalProvider = aiStatus.available && aiStatus.provider !== 'demo';

  const selectProvider = (id: AIProviderId) => {
    setCfgProvider(id);
    const meta = PROVIDER_OPTIONS.find((p) => p.id === id);
    if (meta) {
      setCfgModel(meta.models[0] || '');
      setCfgBaseUrl(meta.defaultBaseUrl || '');
    }
    setCfgApiKey('');
    setDetectedLabel(null);
    setCfgFeedback(null);
  };

  const handleApiKeyChange = (value: string) => {
    setCfgApiKey(value);
    const detected = detectProviderFromKey(value);
    if (detected) {
      setCfgProvider(detected.provider);
      setCfgModel(detected.model);
      setCfgBaseUrl(detected.baseUrl || '');
      setDetectedLabel(`Detected ${detected.label}`);
    } else {
      setDetectedLabel(null);
    }
  };

  const handleSaveConfig = async () => {
    setCfgBusy(true);
    setCfgFeedback(null);
    try {
      const nextStatus = await updateAiConfig({
        provider: cfgProvider,
        model: cfgModel.trim(),
        apiKey: cfgApiKey.trim() || undefined,
        baseUrl: cfgBaseUrl.trim() || undefined,
        persistToEnv: Boolean(aiStatus.serverOnline && persistEnv),
      });
      onStatusUpdated(nextStatus);
      if (nextStatus.directBrowser) onGrantSessionConsent();
      setCfgApiKey('');
      setDetectedLabel(null);
      const result = await testAiConnection();
      setCfgFeedback({
        type: result.ok ? 'ok' : 'err',
        text: result.ok
          ? `Connected & verified: ${nextStatus.provider}${nextStatus.model ? ` (${nextStatus.model})` : ''}${nextStatus.serverOnline && persistEnv ? ' · Saved to .env' : ''}.`
          : result.message,
      });
    } catch (err) {
      setCfgFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to save model settings.',
      });
    } finally {
      setCfgBusy(false);
    }
  };

  const handleTestConnection = async () => {
    setCfgBusy(true);
    setCfgFeedback(null);
    try {
      const result = await testAiConnection();
      setCfgFeedback({ type: result.ok ? 'ok' : 'err', text: result.message });
    } finally {
      setCfgBusy(false);
    }
  };

  const handleCopyPrompt = async () => {
    const ok = await copyTextToClipboard(MEMORY_EXPORT_PROMPT);
    setCopiedPrompt(ok);
    if (ok) {
      window.setTimeout(() => setCopiedPrompt(false), 2200);
    }
  };

  const executeSend = async (text: string) => {
    setPendingConsentText(null);
    setChatError(null);
    setIsSending(true);

    const userMsg: ChatMessage = {
      id: `msg_u_${Date.now()}`,
      role: 'user',
      content: text,
      createdAt: new Date().toISOString(),
    };
    const nextHistory = [...messages, userMsg];
    onMessagesChange(nextHistory);
    setInput('');

    try {
      const res = await sendAiChat({
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        nodes,
        links,
        allowReadMap,
        allowFillMap,
      });

      if (res.safetyStop) {
        setCrisisGuidance(res.guidance);
        return;
      }

      const botId = `msg_a_${Date.now()}`;
      const botMsg: ChatMessage = {
        id: botId,
        role: 'assistant',
        content: res.reply,
        provider: res.provider,
        model: res.model,
        proposedNodes: res.proposedNodes,
        proposedLinks: res.proposedLinks,
        applied: false,
        createdAt: new Date().toISOString(),
      };

      if (res.proposedNodes.length > 0) {
        setCheckedNodes((prev) => ({
          ...prev,
          [botId]: new Set(res.proposedNodes.map((n) => n.tempId)),
        }));
      }
      if (res.proposedLinks.length > 0) {
        setCheckedLinks((prev) => ({
          ...prev,
          [botId]: new Set(res.proposedLinks.map((_, i) => i)),
        }));
      }

      onMessagesChange([...nextHistory, botMsg]);
    } catch (err) {
      if (allowFillMap) {
        // Static/GitHub Pages fallback: extract nodes & links completely locally in browser
        const local = extractConstellationLocally(text);
        if (!local.safetyStop) {
          const botId = `msg_a_${Date.now()}`;
          const botMsg: ChatMessage = {
            id: botId,
            role: 'assistant',
            content: local.reply,
            provider: 'browser-local',
            model: null,
            proposedNodes: local.proposedNodes,
            proposedLinks: local.proposedLinks,
            applied: false,
            createdAt: new Date().toISOString(),
          };
          if (local.proposedNodes.length > 0) {
            setCheckedNodes((prev) => ({
              ...prev,
              [botId]: new Set(local.proposedNodes.map((n) => n.tempId)),
            }));
          }
          if (local.proposedLinks.length > 0) {
            setCheckedLinks((prev) => ({
              ...prev,
              [botId]: new Set(local.proposedLinks.map((_, i) => i)),
            }));
          }
          onMessagesChange([...nextHistory, botMsg]);
          return;
        }
      }
      setChatError(err instanceof Error ? err.message : 'Chat request failed.');
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = () => {
    const trimmed = input.trim();
    if (!trimmed || isSending) return;
    setChatError(null);

    if (detectCrisisText(trimmed).triggered) {
      setCrisisGuidance(null);
      // Show crisis stop locally immediately without sending anywhere
      setTimeout(() => {
        setCrisisGuidance({
          title: 'Please pause and reach out for real-world support',
          message:
            'This message suggests you may be in danger or thinking about hurting yourself. Analysis is paused—please reach out to someone who can help right now.',
          steps: [
            'If you are in immediate danger, call local emergency services (911 US/Canada, 112 EU, 999 UK).',
            'In the US/Canada, call or text 988 (Suicide & Crisis Lifeline, free, 24/7).',
            'Outside North America, find free local support at https://findahelpline.com/.',
            'Reach out to a trusted friend, family member, or loved one.',
          ],
        });
      }, 0);
      return;
    }

    if (!aiStatus.available) {
      if (allowFillMap && (aiStatus.reason.toLowerCase().includes('offline') || aiStatus.reason.toLowerCase().includes('unreachable'))) {
        // Static host preview: run pure browser extraction with zero data leaving device
        const userMsg: ChatMessage = {
          id: `msg_u_${Date.now()}`,
          role: 'user',
          content: trimmed,
          createdAt: new Date().toISOString(),
        };
        const local = extractConstellationLocally(trimmed);
        const botId = `msg_a_${Date.now() + 1}`;
        const botMsg: ChatMessage = {
          id: botId,
          role: 'assistant',
          content: local.reply,
          provider: 'browser-local',
          model: null,
          proposedNodes: local.proposedNodes,
          proposedLinks: local.proposedLinks,
          applied: false,
          createdAt: new Date().toISOString(),
        };
        if (local.proposedNodes.length > 0) {
          setCheckedNodes((prev) => ({
            ...prev,
            [botId]: new Set(local.proposedNodes.map((n) => n.tempId)),
          }));
        }
        if (local.proposedLinks.length > 0) {
          setCheckedLinks((prev) => ({
            ...prev,
            [botId]: new Set(local.proposedLinks.map((_, i) => i)),
          }));
        }
        onMessagesChange([...messages, userMsg, botMsg]);
        setInput('');
        return;
      }
      setShowConfig(true);
      setChatError('Connect a model first (Claude, ChatGPT, Gemini, Ollama, or Demo).');
      return;
    }

    if (isExternalProvider && !sessionConsent) {
      setPendingConsentText(trimmed);
      return;
    }

    void executeSend(trimmed);
  };

  const toggleProposedNode = (msgId: string, tempId: string) => {
    setCheckedNodes((prev) => {
      const nextSet = new Set(prev[msgId] || []);
      if (nextSet.has(tempId)) nextSet.delete(tempId);
      else nextSet.add(tempId);
      return { ...prev, [msgId]: nextSet };
    });
  };

  const toggleProposedLink = (msgId: string, idx: number) => {
    setCheckedLinks((prev) => {
      const nextSet = new Set(prev[msgId] || []);
      if (nextSet.has(idx)) nextSet.delete(idx);
      else nextSet.add(idx);
      return { ...prev, [msgId]: nextSet };
    });
  };

  const handleApplyCard = (msg: ChatMessage) => {
    const selectedNodeIds = checkedNodes[msg.id] || new Set<string>();
    const selectedLinkIdxs = checkedLinks[msg.id] || new Set<number>();

    const nodesToAdd = (msg.proposedNodes || []).filter((n) => selectedNodeIds.has(n.tempId));
    const linksToAdd = (msg.proposedLinks || []).filter((_, idx) => selectedLinkIdxs.has(idx));

    if (nodesToAdd.length === 0 && linksToAdd.length === 0) return;

    onApplyProposals(nodesToAdd, linksToAdd);
    onMessagesChange(
      messages.map((m) => (m.id === msg.id ? { ...m, applied: true } : m)),
    );
  };

  const resolveRefLabel = (ref: string, proposedNodes: ProposedNodeDraft[] = []) => {
    const p = proposedNodes.find((n) => n.tempId === ref);
    if (p) return p.title;
    const existing = nodes.find((n) => n.id === ref);
    if (existing) return existing.title;
    return ref;
  };

  return (
    <div className="chat-shell">
      {/* Top model status & Connect toggle */}
      <div className="card" style={{ padding: '9px 11px' }}>
        <div className="row-between">
          <div className="row-inline" style={{ gap: 6, minWidth: 0 }}>
            <span
              className="chip-dot"
              style={{ backgroundColor: aiStatus.available ? '#22c55e' : '#71717a' }}
              aria-hidden="true"
            />
            <span style={{ fontSize: 12, fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              {aiStatus.available
                ? `${aiStatus.provider === 'demo' ? 'Demo' : aiStatus.provider}${aiStatus.model && aiStatus.provider !== 'demo' ? ` · ${aiStatus.model}` : ''}`
                : 'No model connected'}
            </span>
          </div>
          <button
            type="button"
            className={`btn btn-sm ${showConfig ? 'active' : ''}`}
            onClick={() => setShowConfig((o) => !o)}
          >
            <Plug size={12} aria-hidden="true" />
            <span>{showConfig ? 'Hide setup' : 'Connect Model'}</span>
          </button>
        </div>

        {/* Quick 1-tap Copy Prompt & Paste JSON row */}
        <div className="easy-two-btns" style={{ marginTop: 8 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void handleCopyPrompt()}
            title="Copy prompt to paste into ChatGPT, Claude, or Gemini"
          >
            {copiedPrompt ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
            {copiedPrompt ? 'Copied!' : '1. Copy prompt'}
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => void handleOneTapPasteJson()}
            title="Read AI JSON from clipboard and preview nodes immediately"
          >
            <ClipboardPaste size={12} aria-hidden="true" />
            2. Paste AI JSON
          </button>
        </div>

        {/* Permission toggles */}
        <div className="chat-access-row">
          <label className={`chip ${allowReadMap ? 'active' : ''}`} style={{ cursor: 'pointer', fontSize: 11 }}>
            <input
              type="checkbox"
              checked={allowReadMap}
              onChange={(e) => setAllowReadMap(e.target.checked)}
              style={{ margin: 0 }}
            />
            <Eye size={11} aria-hidden="true" />
            Read ({nodes.length})
          </label>
          <label className={`chip ${allowFillMap ? 'active' : ''}`} style={{ cursor: 'pointer', fontSize: 11 }}>
            <input
              type="checkbox"
              checked={allowFillMap}
              onChange={(e) => setAllowFillMap(e.target.checked)}
              style={{ margin: 0 }}
            />
            <Wand2 size={11} aria-hidden="true" />
            Fill map
          </label>
          <button
            type="button"
            className={`btn btn-ghost btn-sm ${showMemoryHelper ? 'active' : ''}`}
            style={{ fontSize: 10.5, marginLeft: 'auto', padding: '2px 6px' }}
            onClick={() => setShowMemoryHelper((s) => !s)}
          >
            <Sparkles size={10} aria-hidden="true" />
            {showMemoryHelper ? 'Hide prompt' : 'Preview prompt'}
          </button>
        </div>
      </div>

      {/* Collapsible Easy Multi-Model Connection Settings */}
      {showConfig && (
        <div className="card" style={{ display: 'grid', gap: 9 }}>
          <div className="row-between">
            <strong style={{ fontSize: 12.5 }}>Connect AI Model</strong>
            <span className="section-muted" style={{ fontSize: 10.5 }}>
              {aiStatus.serverOnline ? 'Keys stay on local server' : 'Session-only in RAM'}
            </span>
          </div>

          <div className="pill-grid" role="group" aria-label="AI provider">
            {PROVIDER_OPTIONS.map((p) => (
              <button
                key={p.id}
                type="button"
                className={`chip ${cfgProvider === p.id ? 'active' : ''}`}
                aria-pressed={cfgProvider === p.id}
                onClick={() => selectProvider(p.id)}
              >
                {p.label}
              </button>
            ))}
          </div>

          {cfgProvider !== 'demo' && (
            <>
              <div className="field" style={{ marginBottom: 0 }}>
                <label className="field-label" htmlFor="cfg-apikey">
                  <span>API Key (auto-detects provider)</span>
                  <span className="row-inline" style={{ gap: 4 }}>
                    {detectedLabel && <span className="tag tag-support">{detectedLabel}</span>}
                    {!detectedLabel && aiStatus.provider === cfgProvider && aiStatus.maskedKey && (
                      <span className="tag tag-support">Saved: {aiStatus.maskedKey}</span>
                    )}
                  </span>
                </label>
                <input
                  id="cfg-apikey"
                  type="password"
                  className="input"
                  value={cfgApiKey}
                  onChange={(e) => handleApiKeyChange(e.target.value)}
                  placeholder={
                    aiStatus.provider === cfgProvider && aiStatus.hasKey
                      ? 'Leave blank to keep saved key'
                      : activeProviderMeta.placeholderKey
                  }
                  autoComplete="off"
                />
                <div className="key-help-row">
                  <span>Get key:</span>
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
                <>
                  <div className="field" style={{ marginBottom: 0 }}>
                    <label className="field-label" htmlFor="cfg-model">Model</label>
                    <input
                      id="cfg-model"
                      list="cfg-model-presets"
                      className="input"
                      value={cfgModel}
                      onChange={(e) => setCfgModel(e.target.value)}
                      placeholder="Enter model name"
                    />
                    <datalist id="cfg-model-presets">
                      {activeProviderMeta.models.map((m) => (
                        <option key={m} value={m} />
                      ))}
                    </datalist>
                  </div>

                  {(cfgProvider === 'openai' || cfgProvider === 'compatible') && (
                    <div className="field" style={{ marginBottom: 0 }}>
                      <label className="field-label" htmlFor="cfg-baseurl">Base URL</label>
                      <input
                        id="cfg-baseurl"
                        className="input"
                        value={cfgBaseUrl}
                        onChange={(e) => setCfgBaseUrl(e.target.value)}
                        placeholder="http://localhost:11434/v1"
                      />
                    </div>
                  )}

                  {aiStatus.serverOnline && (
                    <label className="row-inline" style={{ fontSize: 11.5, color: 'var(--text-secondary)', cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={persistEnv}
                        onChange={(e) => setPersistEnv(e.target.checked)}
                        style={{ margin: 0 }}
                      />
                      Save connection to local <code>.env</code> (gitignored)
                    </label>
                  )}
                </>
              )}
            </>
          )}

          {cfgFeedback && (
            <p className={cfgFeedback.type === 'ok' ? 'success-text' : 'error-text'}>
              {cfgFeedback.text}
            </p>
          )}

          <div className="row-inline">
            <button type="button" className="btn btn-primary btn-sm" disabled={cfgBusy} onClick={() => void handleSaveConfig()}>
              {cfgBusy ? <Loader2 size={12} className="spin" /> : <Check size={12} />}
              Connect &amp; verify
            </button>
            <button type="button" className="btn btn-sm" disabled={cfgBusy} onClick={() => void handleTestConnection()}>
              Test
            </button>
          </div>
        </div>
      )}

      {/* Helper: import what ChatGPT / Claude / Gemini already know about you */}
      {showMemoryHelper && (
        <div className="card" style={{ display: 'grid', gap: 8 }}>
          <strong style={{ fontSize: 12.5 }}>Bring in what your AI knows about you</strong>
          <p className="section-muted">
            API models can’t read your private ChatGPT/Claude web chats directly. Copy this prompt into your
            other AI, then paste its reply in the chat below with <strong>Fill my map</strong> turned on—I’ll
            extract nodes &amp; links for your approval.
          </p>
          <div className="memory-prompt-box">{MEMORY_EXPORT_PROMPT}</div>
          <div className="row-inline">
            <button type="button" className="btn btn-sm" onClick={() => void handleCopyPrompt()}>
              {copiedPrompt ? <Check size={12} /> : <Copy size={12} />}
              {copiedPrompt ? 'Copied prompt!' : 'Copy prompt'}
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShowMemoryHelper(false)}>
              Done
            </button>
          </div>
        </div>
      )}

      {crisisGuidance && (
        <CrisisBanner guidance={crisisGuidance} onDismiss={() => setCrisisGuidance(null)} />
      )}

      {/* Message stream */}
      <div className="chat-messages">
        {messages.length === 0 && (
          <div className="chat-empty" style={{ display: 'grid', gap: 9 }}>
            <div>
              <p style={{ margin: '0 0 4px', fontWeight: 600, color: 'var(--text-primary)' }}>
                Import thoughts from your AI
              </p>
              <p className="section-muted" style={{ lineHeight: 1.5 }}>
                Tap <strong>1. Copy prompt</strong> → paste in ChatGPT / Claude / Gemini → tap{' '}
                <strong>2. Paste AI JSON</strong>.
              </p>
            </div>
            <div className="easy-two-btns">
              <button type="button" className="btn btn-sm" onClick={() => void handleCopyPrompt()}>
                {copiedPrompt ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
                {copiedPrompt ? 'Copied!' : '1. Copy prompt'}
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                onClick={() => void handleOneTapPasteJson()}
              >
                <ClipboardPaste size={13} aria-hidden="true" />
                2. Paste AI JSON
              </button>
            </div>
          </div>
        )}

        {messages.map((msg) => {
          const pNodes = msg.proposedNodes || [];
          const pLinks = msg.proposedLinks || [];
          const hasProposals = pNodes.length > 0 || pLinks.length > 0;
          const selNodes = checkedNodes[msg.id] || new Set<string>();
          const selLinks = checkedLinks[msg.id] || new Set<number>();

          return (
            <div key={msg.id} className={`chat-bubble ${msg.role}`}>
              <div className="chat-bubble-meta">
                <span>
                  {msg.role === 'user'
                    ? 'You'
                    : msg.provider === 'demo'
                      ? 'Demo Assistant'
                      : `${msg.provider || 'AI'}${msg.model ? ` · ${msg.model}` : ''}`}
                </span>
              </div>
              <div style={{ whiteSpace: 'pre-wrap' }}>
                {renderSimpleFormattedText(msg.content)}
              </div>

              {hasProposals && (
                <div className="proposal-card">
                  <div className="row-between">
                    <strong style={{ fontSize: 12 }}>
                      Proposed additions ({pNodes.length} node{pNodes.length === 1 ? '' : 's'}
                      {pLinks.length > 0 ? `, ${pLinks.length} link${pLinks.length === 1 ? '' : 's'}` : ''})
                    </strong>
                    {msg.applied && <span className="tag tag-support">Added ✓</span>}
                  </div>

                  {pNodes.map((n) => (
                    <label key={n.tempId} className="proposal-row">
                      <input
                        type="checkbox"
                        disabled={msg.applied}
                        checked={selNodes.has(n.tempId)}
                        onChange={() => toggleProposedNode(msg.id, n.tempId)}
                        style={{ marginTop: 2 }}
                      />
                      <div style={{ minWidth: 0 }}>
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
                          {n.status} · X {n.x}, Y {n.y}
                        </div>
                      </div>
                    </label>
                  ))}

                  {pLinks.map((l, idx) => (
                    <label key={idx} className="proposal-row">
                      <input
                        type="checkbox"
                        disabled={msg.applied}
                        checked={selLinks.has(idx)}
                        onChange={() => toggleProposedLink(msg.id, idx)}
                        style={{ marginTop: 2 }}
                      />
                      <div style={{ fontSize: 11.5 }}>
                        <span style={{ color: LINK_META[l.type].color, fontWeight: 600 }}>
                          {LINK_META[l.type].label}:
                        </span>{' '}
                        {resolveRefLabel(l.fromRef, pNodes)} → {resolveRefLabel(l.toRef, pNodes)}
                      </div>
                    </label>
                  ))}

                  {!msg.applied && (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={selNodes.size === 0 && selLinks.size === 0}
                      onClick={() => handleApplyCard(msg)}
                    >
                      <Check size={12} aria-hidden="true" />
                      Add selected to constellation
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {isSending && (
          <div className="chat-bubble assistant">
            <span className="row-inline" style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
              <Loader2 size={13} className="spin" aria-hidden="true" />
              Thinking…
            </span>
          </div>
        )}
        <div ref={endRef} />
      </div>

      {/* Inline consent gate before sending to external cloud model */}
      {pendingConsentText && (
        <div className="consent-box" role="region" aria-label="AI chat privacy consent">
          <div className="row-inline" style={{ fontWeight: 600, fontSize: 12.5 }}>
            <ShieldCheck size={15} aria-hidden="true" />
            Send to {aiStatus.provider} ({aiStatus.model})?
          </div>
          <p className="section-muted" style={{ color: 'var(--text-secondary)' }}>
            {allowReadMap
              ? `Includes your message and ${nodes.length} map node${nodes.length === 1 ? '' : 's'}.`
              : 'Includes only your chat message (map reading is off).'}
          </p>
          <div className="row-inline">
            <button type="button" className="btn btn-primary btn-sm" onClick={() => void executeSend(pendingConsentText)}>
              Allow once
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                onGrantSessionConsent();
                void executeSend(pendingConsentText);
              }}
            >
              Allow for session
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPendingConsentText(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {chatError && <p className="error-text">{chatError}</p>}

      {/* Composer */}
      <div className="chat-composer">
        <textarea
          ref={composerRef}
          className="textarea"
          rows={2}
          value={input}
          onPaste={(e) => {
            if (!allowFillMap) return;
            const pasted = e.clipboardData?.getData('text');
            if (pasted && hasStructuredAiJson(pasted)) {
              e.preventDefault();
              importJsonIntoChat(pasted);
            }
          }}
          onChange={(e) => {
            const val = e.target.value;
            if (allowFillMap && hasStructuredAiJson(val)) {
              importJsonIntoChat(val);
              return;
            }
            setInput(val);
          }}
          placeholder="Paste AI JSON here (auto-imports) or type a message…"
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
        />
        <div className="row-between">
          {messages.length > 0 ? (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onMessagesChange([])}
              title="Clear chat history"
            >
              <Trash2 size={12} aria-hidden="true" />
              Clear
            </button>
          ) : (
            <span className="section-muted" style={{ fontSize: 10.5 }}>Enter to send · Shift+Enter newline</span>
          )}
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={!input.trim() || isSending}
            onClick={handleSubmit}
          >
            <Send size={12} aria-hidden="true" />
            Send
          </button>
        </div>
      </div>
    </div>
  );
}
