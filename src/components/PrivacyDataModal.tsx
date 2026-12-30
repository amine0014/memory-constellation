import { useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import { Download, ShieldCheck, Sparkles, Trash2, Upload, X } from 'lucide-react';
import type { AIStatus, MemoryLink, MemoryNode } from '../types/constellation';
import { parseImport, serializeExport } from '../utils/storage';

interface PrivacyDataModalProps {
  nodes: MemoryNode[];
  links: MemoryLink[];
  hasSampleNodes: boolean;
  aiStatus: AIStatus;
  sessionConsent: boolean;
  onToggleSessionConsent: (next: boolean) => void;
  onImport: (nodes: MemoryNode[], links: MemoryLink[]) => void;
  onLoadSample: () => void;
  onRemoveSample: () => void;
  onDeleteAll: () => void;
  onClose: () => void;
}

export function PrivacyDataModal({
  nodes,
  links,
  hasSampleNodes,
  aiStatus,
  sessionConsent,
  onToggleSessionConsent,
  onImport,
  onLoadSample,
  onRemoveSample,
  onDeleteAll,
  onClose,
}: PrivacyDataModalProps) {
  const [importText, setImportText] = useState('');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmWipe, setConfirmWipe] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleExport = () => {
    const json = serializeExport(nodes, links);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `memory-constellation-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setFeedback({ type: 'ok', text: `Exported ${nodes.length} nodes and ${links.length} links.` });
  };

  const applyImportJson = (raw: string) => {
    const result = parseImport(raw);
    if (!result.ok) {
      setFeedback({ type: 'err', text: result.error });
      return;
    }
    onImport(result.nodes, result.links);
    setImportText('');
    setFeedback({
      type: 'ok',
      text: `Imported ${result.nodes.length} nodes and ${result.links.length} links.${result.warnings.length ? ` (${result.warnings.length} skipped)` : ''}`,
    });
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        applyImportJson(reader.result);
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="privacy-title">
      <div className="modal">
        <div className="modal-header">
          <div>
            <h2 className="modal-title" id="privacy-title">Data & Privacy</h2>
            <p className="section-muted">
              Phase 1 stores everything in this browser’s localStorage. No accounts or cloud sync yet.
            </p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close data and privacy">
            <X size={18} />
          </button>
        </div>

        {/* AI consent */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">
              <ShieldCheck size={15} color="#38bdf8" aria-hidden="true" />
              AI Consent & Server Status
            </h3>
            <span className={`tag ${aiStatus.available ? 'tag-support' : ''}`}>
              {aiStatus.available ? aiStatus.provider : 'Offline / Manual'}
            </span>
          </div>
          <p className="section-muted" style={{ marginBottom: 8 }}>{aiStatus.reason}</p>
          <label className="row-inline" style={{ fontSize: 12.5, cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={sessionConsent}
              onChange={(e) => onToggleSessionConsent(e.target.checked)}
            />
            <span>Allow sending captured entries to the AI endpoint for this browser session</span>
          </label>
        </div>

        {/* Export / Import */}
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">Backup & Restore (JSON)</h3>
            <span className="section-muted">{nodes.length} nodes · {links.length} links</span>
          </div>

          <div className="row-inline" style={{ marginBottom: 10 }}>
            <button type="button" className="btn btn-primary btn-sm" onClick={handleExport}>
              <Download size={14} aria-hidden="true" />
              Export JSON
            </button>
            <button type="button" className="btn btn-sm" onClick={() => fileInputRef.current?.click()}>
              <Upload size={14} aria-hidden="true" />
              Import JSON file
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              onChange={handleFileChange}
              style={{ display: 'none' }}
            />
          </div>

          <div className="field">
            <label className="section-muted" htmlFor="import-json-text">Or paste exported JSON to restore</label>
            <textarea
              id="import-json-text"
              className="textarea"
              rows={3}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='{"version": 1, "nodes": [...], "links": [...]}'
            />
          </div>
          <button
            type="button"
            className="btn btn-sm"
            disabled={!importText.trim()}
            onClick={() => applyImportJson(importText)}
          >
            Restore from pasted JSON
          </button>

          {feedback && (
            <p className={feedback.type === 'ok' ? 'success-text' : 'error-text'} style={{ marginTop: 8 }}>
              {feedback.text}
            </p>
          )}
        </div>

        {/* Sample data */}
        <div className="card">
          <div className="row-between">
            <div>
              <strong style={{ fontSize: 13 }}>Sample constellation (6 labeled nodes)</strong>
              <p className="section-muted">Great for exploring links, conflicts, and overdue check-ins.</p>
            </div>
            {hasSampleNodes ? (
              <button type="button" className="btn btn-sm" onClick={onRemoveSample}>
                <Trash2 size={13} aria-hidden="true" />
                Remove samples
              </button>
            ) : (
              <button type="button" className="btn btn-sm" onClick={onLoadSample}>
                <Sparkles size={13} aria-hidden="true" />
                Load samples
              </button>
            )}
          </div>
        </div>

        {/* Delete all */}
        <div className="card card-conflict">
          <div className="row-between">
            <div>
              <strong style={{ fontSize: 13, color: '#fecaca' }}>Delete all local data</strong>
              <p className="section-muted">Permanently clears all nodes and links from this browser.</p>
            </div>
            {confirmWipe ? (
              <div className="row-inline">
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => {
                    onDeleteAll();
                    setConfirmWipe(false);
                    setFeedback({ type: 'ok', text: 'All local data has been deleted.' });
                  }}
                >
                  Confirm delete all
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmWipe(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setConfirmWipe(true)}>
                <Trash2 size={13} aria-hidden="true" />
                Delete all
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
