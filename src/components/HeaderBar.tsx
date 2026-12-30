import {
  Clock,
  Database,
  LayoutDashboard,
  MessageSquare,
  Plus,
  SlidersHorizontal,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { ViewMode } from './Constellation3DGraph';

export type DrawerTab = 'dashboard' | 'chat' | 'capture' | null;

interface HeaderBarProps {
  viewMode: ViewMode;
  overdueCount: number;
  hasSampleNodes: boolean;
  activeFilterCount: number;
  filtersOpen: boolean;
  activeDrawer: DrawerTab;
  onToggleFilters: () => void;
  onToggleChat: () => void;
  onToggleCapture: () => void;
  onToggleDashboard: () => void;
  onOpenCheckIn: () => void;
  onLoadSample: () => void;
  onRemoveSample: () => void;
  onOpenPrivacy: () => void;
}

export function HeaderBar({
  viewMode,
  overdueCount,
  hasSampleNodes,
  activeFilterCount,
  filtersOpen,
  activeDrawer,
  onToggleFilters,
  onToggleChat,
  onToggleCapture,
  onToggleDashboard,
  onOpenCheckIn,
  onLoadSample,
  onRemoveSample,
  onOpenPrivacy,
}: HeaderBarProps) {
  return (
    <header className="app-header">
      <div className="header-left">
        <button
          type="button"
          className={`btn btn-sm ${filtersOpen ? 'active' : ''}`}
          aria-expanded={filtersOpen}
          onClick={onToggleFilters}
        >
          <SlidersHorizontal size={13} aria-hidden="true" />
          <span>Filters</span>
          {activeFilterCount > 0 && <span className="badge-subtle">{activeFilterCount}</span>}
        </button>

        {overdueCount > 0 && (
          <button
            type="button"
            className="btn btn-warning btn-sm"
            onClick={onOpenCheckIn}
            aria-label={`Open check-in for ${overdueCount} overdue plans`}
          >
            <Clock size={13} aria-hidden="true" />
            <span>Check-in</span>
            <span className="badge-count">{overdueCount}</span>
          </button>
        )}
      </div>

      <div className="header-center">
        <h1 className="brand-title">Memory Constellation</h1>
        <span className="brand-subtitle-pill">
          {viewMode === '3d' ? 'Global 3D Graph' : '2D Coordinate Map'}
        </span>
      </div>

      <div className="header-right">
        <button
          type="button"
          className={`btn btn-sm ${activeDrawer === 'chat' ? 'active' : ''}`}
          onClick={onToggleChat}
        >
          <MessageSquare size={13} aria-hidden="true" />
          <span className="btn-label-desktop">AI Chat</span>
        </button>

        <button
          type="button"
          className={`btn btn-sm ${activeDrawer === 'dashboard' ? 'active' : ''}`}
          onClick={onToggleDashboard}
        >
          <LayoutDashboard size={13} aria-hidden="true" />
          <span className="btn-label-desktop">Dashboard</span>
        </button>

        {hasSampleNodes ? (
          <button
            type="button"
            className="btn btn-sm"
            onClick={onRemoveSample}
            title="Remove the 6 labeled sample nodes"
            aria-label="Remove sample nodes"
          >
            <Trash2 size={13} aria-hidden="true" />
            <span className="btn-label-desktop">Clear samples</span>
          </button>
        ) : (
          <button
            type="button"
            className="btn btn-sm"
            onClick={onLoadSample}
            title="Load 6 clearly labeled sample nodes"
            aria-label="Load sample nodes"
          >
            <Sparkles size={13} aria-hidden="true" />
            <span className="btn-label-desktop">Samples (6)</span>
          </button>
        )}

        <button
          type="button"
          className="btn btn-sm"
          onClick={onOpenPrivacy}
          aria-label="Data and privacy settings"
          title="Data & Privacy"
        >
          <Database size={13} aria-hidden="true" />
          <span className="btn-label-desktop">Data</span>
        </button>

        <button
          type="button"
          className={`btn btn-sm ${activeDrawer === 'capture' ? 'active' : 'btn-primary'}`}
          onClick={onToggleCapture}
        >
          <Plus size={13} aria-hidden="true" />
          <span>Capture</span>
        </button>
      </div>
    </header>
  );
}
