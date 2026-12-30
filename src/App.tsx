import { useEffect, useMemo, useRef, useState } from 'react';
import { LayoutDashboard, MessageSquare, Plus, X } from 'lucide-react';
import { AIChatPanel } from './components/AIChatPanel';
import { CapturePanel } from './components/CapturePanel';
import { CheckInModal } from './components/CheckInModal';
import { Constellation3DGraph } from './components/Constellation3DGraph';
import type { ViewMode } from './components/Constellation3DGraph';
import { DecisionDashboard } from './components/DecisionDashboard';
import { FilterBar } from './components/FilterBar';
import { HeaderBar } from './components/HeaderBar';
import type { DrawerTab } from './components/HeaderBar';
import { NodeInspector } from './components/NodeInspector';
import { PrivacyDataModal } from './components/PrivacyDataModal';
import { WelcomeAiModal } from './components/WelcomeAiModal';
import { createSampleData } from './data/sampleData';
import { fetchAiStatus } from './services/aiClient';
import type {
  AIStatus,
  ChatMessage,
  MapFilters,
  MemoryLink,
  MemoryNode,
  ProposedLinkDraft,
  ProposedNodeDraft,
} from './types/constellation';
import { DEFAULT_FILTERS, computeClusters, filterNodes } from './utils/analytics';
import { isOverdue, markOverdueAsWaiting } from './utils/checkin';
import { loadState, saveState } from './utils/storage';

const INITIAL_AI_STATUS: AIStatus = {
  available: false,
  provider: 'none',
  model: null,
  reason: 'Checking local AI server…',
};

const ONBOARDED_KEY = 'memory-constellation:onboarded:v1';

function readHasOnboarded(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    return window.localStorage.getItem(ONBOARDED_KEY) === '1';
  } catch {
    return false;
  }
}

export default function App() {
  const [nodes, setNodes] = useState<MemoryNode[]>(() => {
    const initial = loadState();
    const { nodes: checked } = markOverdueAsWaiting(initial.nodes);
    return checked;
  });
  const [links, setLinks] = useState<MemoryLink[]>(() => loadState().links);
  const [filters, setFilters] = useState<MapFilters>(DEFAULT_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [viewMode, setViewMode] = useState<ViewMode>('3d');
  const [activeDrawer, setActiveDrawer] = useState<DrawerTab>(null);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);

  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [inspectorNodeId, setInspectorNodeId] = useState<string | null>(null);
  const [selectedClusterId, setSelectedClusterId] = useState<string | null>(null);

  const [showPrivacyModal, setShowPrivacyModal] = useState(false);
  const [showWelcome, setShowWelcome] = useState(() => {
    const initial = loadState();
    return initial.nodes.length === 0 && !readHasOnboarded();
  });
  const [checkInOpen, setCheckInOpen] = useState(false);
  const [checkInFocusId, setCheckInFocusId] = useState<string | null>(null);

  const dismissWelcome = () => {
    setShowWelcome(false);
    try {
      window.localStorage.setItem(ONBOARDED_KEY, '1');
    } catch {
      // Ignore storage errors gracefully
    }
  };

  const [aiStatus, setAiStatus] = useState<AIStatus>(INITIAL_AI_STATUS);
  const [sessionConsent, setSessionConsent] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const autoOpenedCheckInRef = useRef(false);

  const showToast = (msg: string) => {
    setToast(msg);
  };

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [toast]);

  // Persist to localStorage immediately on any node/link change
  useEffect(() => {
    saveState(nodes, links);
  }, [nodes, links]);

  // Read-only AI status check on mount (sends zero user data)
  useEffect(() => {
    let active = true;
    fetchAiStatus().then((status) => {
      if (active) setAiStatus(status);
    });
    return () => {
      active = false;
    };
  }, []);

  const overdueNodes = useMemo(() => nodes.filter((n) => isOverdue(n)), [nodes]);
  const hasSampleNodes = useMemo(() => nodes.some((n) => n.isSample), [nodes]);

  const activeFilterCount =
    filters.domains.length +
    filters.emotions.length +
    (filters.time !== 'all' ? 1 : 0) +
    (!filters.showDropped ? 1 : 0) +
    (filters.search.trim() ? 1 : 0);

  // Surface overdue check-in automatically on load when plans are waiting
  useEffect(() => {
    if (!autoOpenedCheckInRef.current && overdueNodes.length > 0) {
      autoOpenedCheckInRef.current = true;
      setCheckInOpen(true);
    }
  }, [overdueNodes.length]);

  const visibleNodes = useMemo(() => filterNodes(nodes, filters), [nodes, filters]);
  const visibleClusters = useMemo(() => computeClusters(visibleNodes, links), [visibleNodes, links]);

  const highlightedClusterNodeIds = useMemo(() => {
    if (!selectedClusterId) return [];
    const found = visibleClusters.find((c) => c.id === selectedClusterId);
    return found ? found.nodeIds : [];
  }, [selectedClusterId, visibleClusters]);

  const inspectorNode = useMemo(
    () => (inspectorNodeId ? nodes.find((n) => n.id === inspectorNodeId) ?? null : null),
    [nodes, inspectorNodeId],
  );

  const checkInQueue = useMemo(() => {
    if (checkInFocusId) {
      const target = nodes.find((n) => n.id === checkInFocusId);
      return target ? [target] : [];
    }
    return overdueNodes;
  }, [checkInFocusId, nodes, overdueNodes]);

  const handleSaveNewNode = (node: MemoryNode) => {
    const { nodes: checked } = markOverdueAsWaiting([...nodes, node]);
    setNodes(checked);
    setSelectedNodeId(node.id);
    setSelectedClusterId(null);
    setActiveDrawer('dashboard');
    showToast(`Saved "${node.title}" to your constellation.`);
  };

  const handleApplyAiProposals = (
    proposedNodes: ProposedNodeDraft[],
    proposedLinks: ProposedLinkDraft[],
  ) => {
    const nowIso = new Date().toISOString();
    const refToRealId = new Map<string, string>();
    // Allow proposed links to reference existing nodes by id or exact title
    for (const existing of nodes) {
      refToRealId.set(existing.id, existing.id);
      refToRealId.set(existing.title.toLowerCase(), existing.id);
    }

    const createdNodes: MemoryNode[] = proposedNodes.map((draft, idx) => {
      const realId = `node_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`;
      refToRealId.set(draft.tempId, realId);
      refToRealId.set(draft.title.toLowerCase(), realId);
      return {
        id: realId,
        title: draft.title,
        note: draft.note,
        x: draft.x,
        y: draft.y,
        emotion: draft.emotion,
        secondaryEmotion: draft.secondaryEmotion ?? null,
        intensity: draft.intensity,
        domains: draft.domains.length > 0 ? draft.domains : ['Work/Study'],
        status: draft.status,
        checkInDate: draft.checkInDate ?? null,
        answers: [],
        createdAt: nowIso,
        updatedAt: nowIso,
      };
    });

    const { nodes: nextNodes } = markOverdueAsWaiting([...nodes, ...createdNodes]);
    setNodes(nextNodes);

    const createdLinks: MemoryLink[] = [];
    for (const [idx, draft] of proposedLinks.entries()) {
      const fromId = refToRealId.get(draft.fromRef) || refToRealId.get(draft.fromRef.toLowerCase());
      const toId = refToRealId.get(draft.toRef) || refToRealId.get(draft.toRef.toLowerCase());
      if (!fromId || !toId || fromId === toId) continue;
      const exists = [...links, ...createdLinks].some(
        (l) => l.fromId === fromId && l.toId === toId && l.type === draft.type,
      );
      if (exists) continue;
      createdLinks.push({
        id: `link_${Date.now().toString(36)}_${idx}_${Math.random().toString(36).slice(2, 5)}`,
        fromId,
        toId,
        type: draft.type,
        reason: draft.reason,
      });
    }

    if (createdLinks.length > 0) {
      setLinks((prev) => [...prev, ...createdLinks]);
    }

    if (createdNodes.length > 0) {
      setSelectedNodeId(createdNodes[0].id);
    }
    showToast(
      `Added ${createdNodes.length} node${createdNodes.length === 1 ? '' : 's'}${createdLinks.length > 0 ? ` and ${createdLinks.length} link${createdLinks.length === 1 ? '' : 's'}` : ''} to your constellation.`,
    );
  };

  const handleUpdateNode = (updated: MemoryNode) => {
    const nextList = nodes.map((n) => (n.id === updated.id ? updated : n));
    const { nodes: checked } = markOverdueAsWaiting(nextList);
    setNodes(checked);
    setInspectorNodeId(null);
    setSelectedNodeId(updated.id);
    showToast(`Updated "${updated.title}".`);
  };

  const handleDeleteNode = (nodeId: string) => {
    const target = nodes.find((n) => n.id === nodeId);
    setNodes((prev) => prev.filter((n) => n.id !== nodeId));
    setLinks((prev) => prev.filter((l) => l.fromId !== nodeId && l.toId !== nodeId));
    if (selectedNodeId === nodeId) setSelectedNodeId(null);
    if (inspectorNodeId === nodeId) setInspectorNodeId(null);
    if (target) showToast(`Deleted "${target.title}".`);
  };

  const handleAddLink = (link: Omit<MemoryLink, 'id'>) => {
    if (link.fromId === link.toId) return;
    const duplicate = links.some(
      (l) => l.fromId === link.fromId && l.toId === link.toId && l.type === link.type,
    );
    if (duplicate) {
      showToast('That exact link already exists.');
      return;
    }
    const id = `link_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
    setLinks((prev) => [...prev, { ...link, id }]);
    showToast('Link added.');
  };

  const handleDeleteLink = (linkId: string) => {
    setLinks((prev) => prev.filter((l) => l.id !== linkId));
    showToast('Link removed.');
  };

  const handleLoadSample = () => {
    const sample = createSampleData();
    const existingIds = new Set(nodes.map((n) => n.id));
    const mergedNodes = [...nodes, ...sample.nodes.filter((n) => !existingIds.has(n.id))];
    const existingLinkIds = new Set(links.map((l) => l.id));
    const mergedLinks = [...links, ...sample.links.filter((l) => !existingLinkIds.has(l.id))];
    const { nodes: checked, overdueNodes: newlyOverdue } = markOverdueAsWaiting(mergedNodes);
    setNodes(checked);
    setLinks(mergedLinks);
    showToast('Loaded 6 labeled sample nodes.');
    if (newlyOverdue.length > 0) {
      setCheckInFocusId(null);
      setCheckInOpen(true);
    }
  };

  const handleRemoveSample = () => {
    const sampleIds = new Set(nodes.filter((n) => n.isSample).map((n) => n.id));
    setNodes((prev) => prev.filter((n) => !n.isSample));
    setLinks((prev) => prev.filter((l) => !l.isSample && !sampleIds.has(l.fromId) && !sampleIds.has(l.toId)));
    if (selectedNodeId && sampleIds.has(selectedNodeId)) setSelectedNodeId(null);
    if (inspectorNodeId && sampleIds.has(inspectorNodeId)) setInspectorNodeId(null);
    setSelectedClusterId(null);
    showToast('Removed sample nodes.');
  };

  const handleImport = (importedNodes: MemoryNode[], importedLinks: MemoryLink[]) => {
    const { nodes: checked } = markOverdueAsWaiting(importedNodes);
    setNodes(checked);
    setLinks(importedLinks);
    setSelectedNodeId(null);
    setSelectedClusterId(null);
    setInspectorNodeId(null);
    showToast(`Restored ${checked.length} nodes and ${importedLinks.length} links.`);
  };

  const handleDeleteAll = () => {
    setNodes([]);
    setLinks([]);
    setSelectedNodeId(null);
    setSelectedClusterId(null);
    setInspectorNodeId(null);
    setCheckInOpen(false);
    setShowPrivacyModal(false);
    try {
      window.localStorage.removeItem(ONBOARDED_KEY);
    } catch {
      // Ignore storage errors gracefully
    }
    setShowWelcome(true);
    showToast('All local data cleared.');
  };

  const handleResolveCheckIn = (updatedNode: MemoryNode) => {
    setNodes((prev) => prev.map((n) => (n.id === updatedNode.id ? updatedNode : n)));
    showToast(`Check-in saved for "${updatedNode.title}" (${updatedNode.status}).`);
  };

  const handleSelectNodeFromGraph = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setInspectorNodeId(nodeId);
    setSelectedClusterId(null);
  };

  const handleViewInsightForNode = (nodeId: string) => {
    setSelectedNodeId(nodeId);
    setSelectedClusterId(null);
    setActiveDrawer('dashboard');
  };

  return (
    <div className="app-shell">
      <HeaderBar
        viewMode={viewMode}
        overdueCount={overdueNodes.length}
        hasSampleNodes={hasSampleNodes}
        activeFilterCount={activeFilterCount}
        filtersOpen={filtersOpen}
        activeDrawer={activeDrawer}
        onToggleFilters={() => setFiltersOpen((o) => !o)}
        onToggleChat={() => setActiveDrawer((d) => (d === 'chat' ? null : 'chat'))}
        onToggleCapture={() => setActiveDrawer((d) => (d === 'capture' ? null : 'capture'))}
        onToggleDashboard={() => setActiveDrawer((d) => (d === 'dashboard' ? null : 'dashboard'))}
        onOpenCheckIn={() => {
          setCheckInFocusId(null);
          setCheckInOpen(true);
        }}
        onLoadSample={handleLoadSample}
        onRemoveSample={handleRemoveSample}
        onOpenPrivacy={() => setShowPrivacyModal(true)}
      />

      <main className="graph-workspace">
        <Constellation3DGraph
          nodes={visibleNodes}
          links={links}
          totalNodeCount={nodes.length}
          selectedNodeId={selectedNodeId}
          highlightedClusterNodeIds={highlightedClusterNodeIds}
          viewMode={viewMode}
          drawerOpen={activeDrawer !== null}
          onChangeViewMode={setViewMode}
          onSelectNode={handleSelectNodeFromGraph}
          onClearSelection={() => {
            setSelectedNodeId(null);
            setSelectedClusterId(null);
          }}
          onOpenCapture={() => setActiveDrawer('capture')}
          onLoadSample={handleLoadSample}
        />

        {filtersOpen && (
          <FilterBar
            filters={filters}
            totalCount={nodes.length}
            visibleCount={visibleNodes.length}
            onChange={setFilters}
            onClose={() => setFiltersOpen(false)}
          />
        )}

        {activeDrawer && (
          <aside className="floating-drawer" aria-label="AI Chat, Capture, and Decision Dashboard">
            <div className="drawer-header">
              <div className="drawer-tabs" role="tablist" aria-label="Drawer tabs">
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeDrawer === 'chat'}
                  className={`drawer-tab ${activeDrawer === 'chat' ? 'active' : ''}`}
                  onClick={() => setActiveDrawer('chat')}
                >
                  <MessageSquare size={13} aria-hidden="true" />
                  AI Chat
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeDrawer === 'dashboard'}
                  className={`drawer-tab ${activeDrawer === 'dashboard' ? 'active' : ''}`}
                  onClick={() => setActiveDrawer('dashboard')}
                >
                  <LayoutDashboard size={13} aria-hidden="true" />
                  Dashboard
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={activeDrawer === 'capture'}
                  className={`drawer-tab ${activeDrawer === 'capture' ? 'active' : ''}`}
                  onClick={() => setActiveDrawer('capture')}
                >
                  <Plus size={13} aria-hidden="true" />
                  Capture
                </button>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setActiveDrawer(null)}
                aria-label="Close drawer"
              >
                <X size={15} />
              </button>
            </div>

            <div className={`drawer-scroll ${activeDrawer === 'chat' ? 'drawer-scroll-chat' : ''}`}>
              {activeDrawer === 'chat' ? (
                <AIChatPanel
                  aiStatus={aiStatus}
                  sessionConsent={sessionConsent}
                  onGrantSessionConsent={() => setSessionConsent(true)}
                  onStatusUpdated={setAiStatus}
                  nodes={nodes}
                  links={links}
                  messages={chatMessages}
                  onMessagesChange={setChatMessages}
                  onApplyProposals={handleApplyAiProposals}
                />
              ) : activeDrawer === 'capture' ? (
                <CapturePanel
                  aiStatus={aiStatus}
                  sessionConsent={sessionConsent}
                  onGrantSessionConsent={() => setSessionConsent(true)}
                  onSaveNode={handleSaveNewNode}
                />
              ) : (
                <DecisionDashboard
                  visibleNodes={visibleNodes}
                  allNodes={nodes}
                  links={links}
                  selectedNodeId={selectedNodeId}
                  selectedClusterId={selectedClusterId}
                  onSelectNode={(id) => {
                    setSelectedNodeId(id);
                    setInspectorNodeId(id);
                  }}
                  onSelectCluster={setSelectedClusterId}
                  onAddLink={handleAddLink}
                />
              )}
            </div>
          </aside>
        )}
      </main>

      {inspectorNode && (
        <NodeInspector
          node={inspectorNode}
          allNodes={nodes}
          links={links}
          onClose={() => setInspectorNodeId(null)}
          onUpdate={handleUpdateNode}
          onDelete={handleDeleteNode}
          onAddLink={handleAddLink}
          onDeleteLink={handleDeleteLink}
          onOpenCheckIn={(nodeId) => {
            setCheckInFocusId(nodeId);
            setCheckInOpen(true);
          }}
          onViewInsight={handleViewInsightForNode}
        />
      )}

      {checkInOpen && checkInQueue.length > 0 && (
        <CheckInModal
          overdueNodes={checkInQueue}
          aiAvailable={aiStatus.available}
          sessionConsent={sessionConsent}
          onResolve={handleResolveCheckIn}
          onClose={() => {
            setCheckInOpen(false);
            setCheckInFocusId(null);
          }}
        />
      )}

      {showPrivacyModal && (
        <PrivacyDataModal
          nodes={nodes}
          links={links}
          hasSampleNodes={hasSampleNodes}
          aiStatus={aiStatus}
          sessionConsent={sessionConsent}
          onToggleSessionConsent={setSessionConsent}
          onImport={handleImport}
          onLoadSample={handleLoadSample}
          onRemoveSample={handleRemoveSample}
          onDeleteAll={handleDeleteAll}
          onClose={() => setShowPrivacyModal(false)}
        />
      )}

      {showWelcome && (
        <WelcomeAiModal
          aiStatus={aiStatus}
          onStatusUpdated={setAiStatus}
          onGrantSessionConsent={() => setSessionConsent(true)}
          onApplyProposals={(pNodes, pLinks) => {
            handleApplyAiProposals(pNodes, pLinks);
            dismissWelcome();
          }}
          onLoadSample={() => {
            handleLoadSample();
            dismissWelcome();
          }}
          onStartBlank={dismissWelcome}
        />
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          {toast}
        </div>
      )}
    </div>
  );
}
