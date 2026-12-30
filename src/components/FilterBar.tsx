import { RotateCcw, Search, X } from 'lucide-react';
import { DOMAIN_LIST, EMOTION_LIST, EMOTION_META } from '../constants/taxonomy';
import type { Domain, Emotion, MapFilters, TimeFilter } from '../types/constellation';
import { DEFAULT_FILTERS } from '../utils/analytics';

interface FilterBarProps {
  filters: MapFilters;
  totalCount: number;
  visibleCount: number;
  onChange: (next: MapFilters) => void;
  onClose: () => void;
}

const TIME_OPTIONS: Array<{ id: TimeFilter; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'past', label: 'Past' },
  { id: 'present', label: 'Now' },
  { id: 'future', label: 'Future' },
];

export function FilterBar({ filters, totalCount, visibleCount, onChange, onClose }: FilterBarProps) {
  const toggleDomain = (domain: Domain) => {
    const exists = filters.domains.includes(domain);
    onChange({
      ...filters,
      domains: exists ? filters.domains.filter((d) => d !== domain) : [...filters.domains, domain],
    });
  };

  const toggleEmotion = (emotion: Emotion) => {
    const exists = filters.emotions.includes(emotion);
    onChange({
      ...filters,
      emotions: exists ? filters.emotions.filter((e) => e !== emotion) : [...filters.emotions, emotion],
    });
  };

  const isDirty =
    filters.domains.length > 0 ||
    filters.emotions.length > 0 ||
    filters.time !== 'all' ||
    !filters.showDropped ||
    filters.search.trim().length > 0;

  return (
    <section className="filter-popover" aria-label="Graph filters">
      <div className="row-between">
        <strong style={{ fontSize: 12.5 }}>
          Filters <span className="section-muted" style={{ fontWeight: 400 }}>· Showing {visibleCount} of {totalCount}</span>
        </strong>
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Close filters">
          <X size={14} />
        </button>
      </div>

      <div className="filter-search">
        <Search size={13} color="#71717a" aria-hidden="true" />
        <input
          type="search"
          value={filters.search}
          onChange={(e) => onChange({ ...filters, search: e.target.value })}
          placeholder="Search thoughts…"
          aria-label="Search thoughts"
        />
      </div>

      <div className="filter-section" role="group" aria-label="Filter by domain">
        <span className="filter-label">Domain</span>
        <div className="filter-group">
          {DOMAIN_LIST.map((domain) => {
            const active = filters.domains.includes(domain);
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
      </div>

      <div className="filter-section" role="group" aria-label="Filter by emotion">
        <span className="filter-label">Emotion</span>
        <div className="filter-group">
          {EMOTION_LIST.map((emotion) => {
            const meta = EMOTION_META[emotion];
            const active = filters.emotions.includes(emotion);
            return (
              <button
                key={emotion}
                type="button"
                className={`chip ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => toggleEmotion(emotion)}
              >
                <span className="chip-dot" style={{ backgroundColor: meta.color }} aria-hidden="true" />
                <span>{meta.shortLabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="filter-section" role="group" aria-label="Filter by time">
        <span className="filter-label">Time</span>
        <div className="filter-group">
          {TIME_OPTIONS.map((opt) => {
            const active = filters.time === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                className={`chip ${active ? 'active' : ''}`}
                aria-pressed={active}
                onClick={() => onChange({ ...filters, time: opt.id })}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      </div>

      <div className="row-between" style={{ paddingTop: 4, borderTop: '1px solid var(--border-subtle)' }}>
        <label className="row-inline" style={{ fontSize: 12, color: 'var(--text-secondary)', cursor: 'pointer' }}>
          <input
            type="checkbox"
            checked={filters.showDropped}
            onChange={(e) => onChange({ ...filters, showDropped: e.target.checked })}
            style={{ margin: 0 }}
          />
          <span>Show dropped</span>
        </label>

        {isDirty && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => onChange({ ...DEFAULT_FILTERS })}
          >
            <RotateCcw size={12} aria-hidden="true" />
            Reset
          </button>
        )}
      </div>
    </section>
  );
}
