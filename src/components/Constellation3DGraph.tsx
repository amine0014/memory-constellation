import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, WheelEvent } from 'react';
import {
  Box,
  Compass,
  Layers,
  Plus,
  RotateCcw,
  Settings2,
  Sparkles,
  Tag,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  DOMAIN_LIST,
  DOMAIN_META,
  EMOTION_LIST,
  EMOTION_META,
  LINK_META,
  STATUS_META,
  getEmotionColor,
} from '../constants/taxonomy';
import type { MemoryLink, MemoryNode } from '../types/constellation';
import { FADED_BLACK_HEX, blendHexColor, computeNodeFade } from '../utils/fade';

export type ViewMode = '3d' | '2d';

interface GraphDisplaySettings {
  showAxes: boolean;
  showLinks: boolean;
  showDomainRings: boolean;
  showLabels: boolean;
}

const DISPLAY_STORAGE_KEY = 'memory-constellation:display:v1';

const DEFAULT_DISPLAY_SETTINGS: GraphDisplaySettings = {
  showAxes: true,
  showLinks: true,
  showDomainRings: true,
  showLabels: true,
};

function loadDisplaySettings(): GraphDisplaySettings {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_DISPLAY_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(DISPLAY_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DISPLAY_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<GraphDisplaySettings>;
    return {
      showAxes: typeof parsed.showAxes === 'boolean' ? parsed.showAxes : true,
      showLinks: typeof parsed.showLinks === 'boolean' ? parsed.showLinks : true,
      showDomainRings: typeof parsed.showDomainRings === 'boolean' ? parsed.showDomainRings : true,
      showLabels: typeof parsed.showLabels === 'boolean' ? parsed.showLabels : true,
    };
  } catch {
    return { ...DEFAULT_DISPLAY_SETTINGS };
  }
}

interface Constellation3DGraphProps {
  nodes: MemoryNode[];
  links: MemoryLink[];
  totalNodeCount: number;
  selectedNodeId: string | null;
  highlightedClusterNodeIds: string[];
  viewMode: ViewMode;
  drawerOpen?: boolean;
  onChangeViewMode: (mode: ViewMode) => void;
  onSelectNode: (nodeId: string) => void;
  onClearSelection?: () => void;
  onOpenCapture: () => void;
  onLoadSample: () => void;
}

interface Vec3 {
  x: number;
  y: number;
  z: number;
}

interface ProjectedPoint {
  sx: number;
  sy: number;
  scale: number;
  depth: number;
}

interface CameraState {
  yaw: number;
  pitch: number;
  dist: number;
  panX: number;
  panY: number;
}

const DEFAULT_3D_CAM: CameraState = {
  yaw: -0.46,
  pitch: 0.24,
  dist: 335,
  panX: 0,
  panY: 0,
};

const DEFAULT_2D_CAM: CameraState = {
  yaw: 0,
  pitch: 0,
  dist: 345,
  panX: 0,
  panY: 0,
};

function mapNodeToVec3(node: MemoryNode, mode: ViewMode): Vec3 {
  return {
    x: node.x,
    y: node.y,
    // Intensity (1-10) becomes the Z axis in 3D view; neutral intensity 5 sits at Z = 0 so (0,0,0) is Present
    z: mode === '3d' ? ((node.intensity - 5) / 5) * 68 : 0,
  };
}

function projectPoint(
  p: Vec3,
  cam: CameraState,
  width: number,
  height: number,
  fov: number,
): ProjectedPoint {
  const cosY = Math.cos(cam.yaw);
  const sinY = Math.sin(cam.yaw);
  const cosP = Math.cos(cam.pitch);
  const sinP = Math.sin(cam.pitch);

  // Rotate around Y (yaw)
  const rx = p.x * cosY + p.z * sinY;
  const rz1 = -p.x * sinY + p.z * cosY;

  // Rotate around X (pitch)
  const ry = p.y * cosP - rz1 * sinP;
  const rz = p.y * sinP + rz1 * cosP;

  const depth = cam.dist - rz;
  const safeDepth = Math.max(40, depth);
  const scale = fov / safeDepth;

  return {
    sx: width / 2 + cam.panX + rx * scale,
    sy: height / 2 + cam.panY - ry * scale, // +Y (Beneficial) is UP
    scale,
    depth,
  };
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.slice(0, 2), 16) || 255;
  const g = parseInt(clean.slice(2, 4), 16) || 255;
  const b = parseInt(clean.slice(4, 6), 16) || 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function Constellation3DGraph({
  nodes,
  links,
  totalNodeCount,
  selectedNodeId,
  highlightedClusterNodeIds,
  viewMode,
  drawerOpen = false,
  onChangeViewMode,
  onSelectNode,
  onClearSelection,
  onOpenCapture,
  onLoadSample,
}: Constellation3DGraphProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [focusedNodeId, setFocusedNodeId] = useState<string | null>(null);
  const [touchPreviewId, setTouchPreviewId] = useState<string | null>(null);
  const [displaySettings, setDisplaySettings] = useState<GraphDisplaySettings>(loadDisplaySettings);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);

  useEffect(() => {
    try {
      window.localStorage.setItem(DISPLAY_STORAGE_KEY, JSON.stringify(displaySettings));
    } catch {
      // Ignore storage quota errors gracefully
    }
  }, [displaySettings]);

  const updateDisplaySetting = <K extends keyof GraphDisplaySettings>(
    key: K,
    value: GraphDisplaySettings[K],
  ) => {
    setDisplaySettings((prev) => ({ ...prev, [key]: value }));
  };

  const [hoverScreenPos, setHoverScreenPos] = useState<{ x: number; y: number } | null>(null);
  const [anchorPositions, setAnchorPositions] = useState<Array<{ id: string; x: number; y: number; r: number }>>([]);

  // Camera refs for smooth 60fps damped animation without React re-renders per frame
  const camRef = useRef<CameraState>({ ...DEFAULT_3D_CAM });
  const targetCamRef = useRef<CameraState>({ ...DEFAULT_3D_CAM });
  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchRef = useRef<{ dist: number; midX: number; midY: number } | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    mode: 'orbit' | 'pan';
    moved: boolean;
  } | null>(null);

  // Projected hit-test cache updated every frame
  const projectedNodesRef = useRef<Array<{ node: MemoryNode; pt: ProjectedPoint; radius: number }>>([]);
  // Smooth per-node expansion factor t in [0, 1] (small dot at rest, full orb when hovered/selected)
  const nodeExpandRef = useRef<Map<string, number>>(new Map());

  // Sync latest React props into refs for the animation loop
  const stateRef = useRef({
    nodes,
    links,
    selectedNodeId,
    highlightedClusterNodeIds,
    viewMode,
    hoveredNodeId,
    focusedNodeId,
    displaySettings,
  });
  stateRef.current = {
    nodes,
    links,
    selectedNodeId,
    highlightedClusterNodeIds,
    viewMode,
    hoveredNodeId,
    focusedNodeId,
    displaySettings,
  };

  // Smoothly snap camera angle when switching between 3D and 2D
  useEffect(() => {
    if (viewMode === '2d') {
      targetCamRef.current = { ...DEFAULT_2D_CAM, dist: targetCamRef.current.dist };
    } else {
      targetCamRef.current = {
        ...DEFAULT_3D_CAM,
        dist: targetCamRef.current.dist,
      };
    }
  }, [viewMode]);

  const activeSpotlightId = hoveredNodeId ?? focusedNodeId ?? selectedNodeId;
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const hoveredNode = hoveredNodeId ? nodeMap.get(hoveredNodeId) ?? null : null;

  // Main high-DPI Canvas 3D render loop
  useEffect(() => {
    let rafId = 0;
    let frameCount = 0;

    const render = () => {
      rafId = window.requestAnimationFrame(render);
      const canvas = canvasRef.current;
      const container = containerRef.current;
      if (!canvas || !container) return;

      const width = container.clientWidth;
      const height = container.clientHeight;
      if (width <= 0 || height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
        canvas.width = Math.round(width * dpr);
        canvas.height = Math.round(height * dpr);
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Damped camera interpolation
      const cam = camRef.current;
      const target = targetCamRef.current;
      const ease = 0.14;
      cam.yaw += (target.yaw - cam.yaw) * ease;
      cam.pitch += (target.pitch - cam.pitch) * ease;
      cam.dist += (target.dist - cam.dist) * ease;
      cam.panX += (target.panX - cam.panX) * ease;
      cam.panY += (target.panY - cam.panY) * ease;

      const {
        nodes: curNodes,
        links: curLinks,
        selectedNodeId: curSelected,
        highlightedClusterNodeIds: curClusterIds,
        viewMode: curMode,
        hoveredNodeId: curHovered,
        focusedNodeId: curFocused,
        displaySettings: curDisplay,
      } = stateRef.current;
      const curShowLabels = curDisplay.showLabels;

      const fov = Math.min(width, height) * 1.18;

      ctx.save();
      ctx.scale(dpr, dpr);

      // Matte Obsidian charcoal background vignette (matching user's reference screenshot)
      const bg = ctx.createRadialGradient(
        width / 2 + cam.panX * 0.25,
        height / 2 + cam.panY * 0.25,
        20,
        width / 2,
        height / 2,
        Math.max(width, height) * 0.75,
      );
      bg.addColorStop(0, '#1f1f24');
      bg.addColorStop(0.55, '#18181b');
      bg.addColorStop(1, '#111114');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, width, height);

      // Compute spotlight neighborhood for hovered/focused/cluster selection
      const spotlightId = curHovered ?? curFocused ?? curSelected;
      const clusterSet = new Set(curClusterIds);
      const neighborSet = new Set<string>();
      const visibleMap = new Map(curNodes.map((n) => [n.id, n]));
      const visibleLinks = curLinks.filter((l) => visibleMap.has(l.fromId) && visibleMap.has(l.toId));

      if (spotlightId && visibleMap.has(spotlightId)) {
        neighborSet.add(spotlightId);
        for (const l of visibleLinks) {
          if (l.fromId === spotlightId) neighborSet.add(l.toId);
          if (l.toId === spotlightId) neighborSet.add(l.fromId);
        }
      }

      const hasSpotlight = neighborSet.size > 0 || clusterSet.size > 0;
      const isNodeBright = (id: string) => {
        if (clusterSet.size > 0) return clusterSet.has(id);
        if (neighborSet.size > 0) return neighborSet.has(id);
        return true;
      };

      // Subtle reference axes & crisp RGB 3D origin gizmo (matching Obsidian 3D Graph)
      const placedLabelBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
      const boxesOverlap = (
        a: { x1: number; y1: number; x2: number; y2: number },
        b: { x1: number; y1: number; x2: number; y2: number },
      ) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
      const canPlaceBox = (box: { x1: number; y1: number; x2: number; y2: number }) =>
        !placedLabelBoxes.some((existing) => boxesOverlap(box, existing));

      // Fade small gizmo text captions when zoomed far out so axes stay clean
      const gizmoTextAlpha = Math.max(0, Math.min(1, (470 - cam.dist) / 110));

      if (curDisplay.showAxes) {
        const drawLine3D = (a: Vec3, b: Vec3, color: string, lineWidth = 1, dash: number[] = []) => {
          const pa = projectPoint(a, cam, width, height, fov);
          const pb = projectPoint(b, cam, width, height, fov);
          ctx.save();
          ctx.beginPath();
          if (dash.length) ctx.setLineDash(dash);
          ctx.moveTo(pa.sx, pa.sy);
          ctx.lineTo(pb.sx, pb.sy);
          ctx.strokeStyle = color;
          ctx.lineWidth = lineWidth;
          ctx.stroke();
          ctx.restore();
          return { pa, pb };
        };

        // Faint full axis span hairlines
        drawLine3D({ x: -110, y: 0, z: 0 }, { x: 110, y: 0, z: 0 }, 'rgba(255,255,255,0.065)', 1);
        drawLine3D({ x: 0, y: -110, z: 0 }, { x: 0, y: 110, z: 0 }, 'rgba(255,255,255,0.065)', 1);
        if (curMode === '3d') {
          drawLine3D({ x: 0, y: 0, z: -85 }, { x: 0, y: 0, z: 85 }, 'rgba(255,255,255,0.05)', 1, [3, 4]);
        }

        // Crisp colored origin gizmo arrows (+X Red Future, +Y Green Impact, +Z Blue Intensity)
        const gizmoLen = 34;
        const drawGizmoAxis = (dir: Vec3, color: string, label: string) => {
          const { pa, pb } = drawLine3D({ x: 0, y: 0, z: 0 }, dir, color, 2.2);
          const angle = Math.atan2(pb.sy - pa.sy, pb.sx - pa.sx);
          const head = 6.5;
          ctx.save();
          ctx.beginPath();
          ctx.moveTo(pb.sx, pb.sy);
          ctx.lineTo(pb.sx - head * Math.cos(angle - 0.45), pb.sy - head * Math.sin(angle - 0.45));
          ctx.lineTo(pb.sx - head * Math.cos(angle + 0.45), pb.sy - head * Math.sin(angle + 0.45));
          ctx.closePath();
          ctx.fillStyle = color;
          ctx.fill();
          if (gizmoTextAlpha > 0.08) {
            ctx.font = '600 10px Inter, sans-serif';
            const lx = pb.sx + Math.cos(angle) * 6;
            const ly = pb.sy + Math.sin(angle) * 6 + 3;
            const tw = ctx.measureText(label).width;
            const box = { x1: lx - 3, y1: ly - 10, x2: lx + tw + 3, y2: ly + 3 };
            if (canPlaceBox(box)) {
              ctx.fillStyle = hexToRgba(color, 0.9 * gizmoTextAlpha);
              ctx.fillText(label, lx, ly);
              placedLabelBoxes.push(box);
            }
          }
          ctx.restore();
        };

        drawGizmoAxis({ x: gizmoLen, y: 0, z: 0 }, '#ef4444', 'Future +X');
        drawGizmoAxis({ x: 0, y: gizmoLen, z: 0 }, '#22c55e', 'Impact +Y');
        if (curMode === '3d') {
          drawGizmoAxis({ x: 0, y: 0, z: gizmoLen }, '#3b82f6', 'Intensity +Z');
        }

        // Present origin beacon at literal (0, 0, 0)
        const originPt = projectPoint({ x: 0, y: 0, z: 0 }, cam, width, height, fov);
        ctx.save();
        ctx.beginPath();
        ctx.arc(originPt.sx, originPt.sy, 7.5, 0, Math.PI * 2);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.32)';
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(originPt.sx, originPt.sy, 2.8, 0, Math.PI * 2);
        ctx.fillStyle = '#ffffff';
        ctx.shadowColor = '#ffffff';
        ctx.shadowBlur = 8;
        ctx.fill();
        ctx.shadowBlur = 0;
        if (gizmoTextAlpha > 0.08) {
          ctx.font = '600 9.5px Inter, sans-serif';
          const originLabel = 'Present (0,0,0)';
          const tw = ctx.measureText(originLabel).width;
          const ox = originPt.sx;
          const oy = originPt.sy - 11;
          const box = { x1: ox - tw / 2 - 4, y1: oy - 10, x2: ox + tw / 2 + 4, y2: oy + 3 };
          if (canPlaceBox(box)) {
            ctx.fillStyle = `rgba(244, 244, 245, ${0.82 * gizmoTextAlpha})`;
            ctx.textAlign = 'center';
            ctx.fillText(originLabel, ox, oy);
            placedLabelBoxes.push(box);
          }
        }
        ctx.restore();

        // Tiny faint axis-end captions
        if (gizmoTextAlpha > 0.15) {
          const pastTip = projectPoint({ x: -116, y: 0, z: 0 }, cam, width, height, fov);
          const futTip = projectPoint({ x: 116, y: 0, z: 0 }, cam, width, height, fov);
          const harmTip = projectPoint({ x: 0, y: -114, z: 0 }, cam, width, height, fov);
          const benTip = projectPoint({ x: 0, y: 114, z: 0 }, cam, width, height, fov);
          ctx.save();
          ctx.font = '500 10px Inter, sans-serif';
          ctx.fillStyle = `rgba(161, 161, 170, ${0.5 * gizmoTextAlpha})`;
          ctx.textAlign = 'center';
          ctx.fillText('−100 Past', pastTip.sx, pastTip.sy - 6);
          ctx.fillText('+100 Future', futTip.sx, futTip.sy - 6);
          ctx.fillText('−100 Harmful', harmTip.sx, harmTip.sy + 12);
          ctx.fillText('+100 Beneficial', benTip.sx, benTip.sy - 6);
          ctx.restore();
        }
      }

      // 3. Project all visible nodes once with smooth per-node size expansion
      const expandMap = nodeExpandRef.current;
      const projectedMap = new Map<string, { node: MemoryNode; pt: ProjectedPoint; radius: number; expand: number }>();
      for (const node of curNodes) {
        const pt = projectPoint(mapNodeToVec3(node, curMode), cam, width, height, fov);
        const isPrimaryActive =
          curSelected === node.id || curHovered === node.id || curFocused === node.id;
        const isNeighbor = neighborSet.has(node.id) && !isPrimaryActive;
        const targetExpand = isPrimaryActive ? 1 : isNeighbor ? 0.18 : 0;
        const prevExpand = expandMap.get(node.id) ?? 0;
        const expand = prevExpand + (targetExpand - prevExpand) * 0.18;
        expandMap.set(node.id, expand);

        const baseR = Math.max(3, (2.2 + node.intensity * 0.42) * pt.scale * 0.46);
        const expandedR = Math.max(12, (6.0 + node.intensity * 1.15) * pt.scale * 0.52);
        const radius = baseR + (expandedR - baseR) * expand;
        projectedMap.set(node.id, { node, pt, radius, expand });
      }

      // 4. Draw connecting edges (vivid glow when spotlighted, subtle otherwise)
      if (curDisplay.showLinks) {
        for (const link of visibleLinks) {
          const from = projectedMap.get(link.fromId);
          const to = projectedMap.get(link.toId);
          if (!from || !to) continue;

          const isEdgeActive =
            (clusterSet.size > 0 && clusterSet.has(link.fromId) && clusterSet.has(link.toId)) ||
            (spotlightId !== null && (link.fromId === spotlightId || link.toId === spotlightId));

          const meta = LINK_META[link.type];
          const edgeColor =
            link.type === 'conflicts'
              ? '#ef4444'
              : link.type === 'supports'
                ? '#22c55e'
                : '#3b82f6';

          ctx.save();
          ctx.beginPath();
          if (meta.dashArray !== 'none') {
            ctx.setLineDash(link.type === 'conflicts' ? [6, 4] : [3, 4]);
          }
          ctx.moveTo(from.pt.sx, from.pt.sy);
          ctx.lineTo(to.pt.sx, to.pt.sy);

          if (isEdgeActive) {
            ctx.strokeStyle = hexToRgba(edgeColor, 0.92);
            ctx.lineWidth = link.type === 'conflicts' ? 2.4 : 1.9;
            ctx.shadowColor = edgeColor;
            ctx.shadowBlur = 10;
          } else {
            ctx.strokeStyle = hexToRgba(edgeColor, hasSpotlight ? 0.1 : 0.36);
            ctx.lineWidth = 1.2;
          }
          ctx.stroke();

          // Directional arrowhead near target node
          const dx = to.pt.sx - from.pt.sx;
          const dy = to.pt.sy - from.pt.sy;
          const dist = Math.hypot(dx, dy);
          if (dist > to.radius + 14) {
            const angle = Math.atan2(dy, dx);
            const ax = to.pt.sx - Math.cos(angle) * (to.radius + 6);
            const ay = to.pt.sy - Math.sin(angle) * (to.radius + 6);
            const head = isEdgeActive ? 7 : 5;
            ctx.setLineDash([]);
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(ax - head * Math.cos(angle - 0.42), ay - head * Math.sin(angle - 0.42));
            ctx.lineTo(ax - head * Math.cos(angle + 0.42), ay - head * Math.sin(angle + 0.42));
            ctx.closePath();
            ctx.fillStyle = hexToRgba(edgeColor, isEdgeActive ? 0.96 : hasSpotlight ? 0.1 : 0.45);
            ctx.fill();
          }
          ctx.restore();
        }
      }

      // 5. Sort nodes back-to-front (painter's algorithm)
      const sorted = Array.from(projectedMap.values()).sort((a, b) => b.pt.depth - a.pt.depth);
      projectedNodesRef.current = sorted;

      const labelCandidates: Array<{
        node: MemoryNode;
        pt: ProjectedPoint;
        outerR: number;
        alphaBase: number;
        labelAlpha: number;
        fade: number;
        rawColor: string;
        isSelected: boolean;
        priority: number;
      }> = [];

      for (const item of sorted) {
        const { node, pt, radius, expand } = item;
        const fadeInfo = computeNodeFade(node);
        const fade = fadeInfo.factor;
        const rawColor = getEmotionColor(node.emotion);
        const color = blendHexColor(rawColor, FADED_BLACK_HEX, fade);
        const secRawColor =
          node.secondaryEmotion && node.secondaryEmotion !== node.emotion
            ? getEmotionColor(node.secondaryEmotion)
            : null;
        const secColor = secRawColor ? blendHexColor(secRawColor, FADED_BLACK_HEX, fade) : null;
        const bright = isNodeBright(node.id);
        const isHovered = curHovered === node.id || curFocused === node.id;
        const isSelected = curSelected === node.id;
        // Keep faded/dropped orbs opaque enough so their darkened black color reads unmistakably
        const alphaBase = bright ? (node.status === 'dropped' ? 0.88 : 1) : 0.22;

        const ringStart = 2.2 + expand * 2.0;
        const ringGap = 2.0 + expand * 2.2;
        const outerR = curDisplay.showDomainRings
          ? radius + ringStart + node.domains.length * ringGap
          : radius + 3.5;

        ctx.save();
        ctx.globalAlpha = alphaBase;

        // Soft glowing outer halo fades away as a node darkens toward black
        const glowStrength = Math.max(0.08, 1 - fade * 0.92);
        const haloMult = 1.9 + expand * 1.3;
        const haloR = radius * haloMult;
        const halo = ctx.createRadialGradient(pt.sx, pt.sy, radius * 0.2, pt.sx, pt.sy, haloR);
        halo.addColorStop(0, hexToRgba(color, (0.28 + expand * 0.36) * glowStrength));
        halo.addColorStop(0.55, hexToRgba(color, (0.08 + expand * 0.14) * glowStrength));
        halo.addColorStop(1, hexToRgba(color, 0));
        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, haloR, 0, Math.PI * 2);
        ctx.fillStyle = halo;
        ctx.fill();

        // Concentric thin domain rings (exact count = node.domains.length, subtle at rest, full when expanded)
        if (curDisplay.showDomainRings) {
          node.domains.forEach((domain, idx) => {
            const dMeta = DOMAIN_META[domain];
            const ringR = radius + ringStart + idx * ringGap;
            ctx.save();
            ctx.beginPath();
            if (dMeta.dashArray !== 'none') {
              ctx.setLineDash(dMeta.dashArray.split(' ').map((n) => Number(n) * (0.45 + expand * 0.25)));
            }
            ctx.arc(pt.sx, pt.sy, ringR, 0, Math.PI * 2);
            const ringColor = fade >= 0.6 ? blendHexColor(dMeta.color, '#52525b', fade * 0.65) : dMeta.color;
            ctx.strokeStyle = hexToRgba(ringColor, bright ? 0.42 + expand * 0.42 : 0.2);
            ctx.lineWidth = 0.9 + expand * 0.7;
            ctx.stroke();
            ctx.restore();
          });
        }

        // Waiting amber pulse halo
        if (node.status === 'waiting') {
          const pulseR = outerR + 1.5;
          ctx.save();
          ctx.beginPath();
          ctx.setLineDash([2.5, 2.5]);
          ctx.arc(pt.sx, pt.sy, pulseR, 0, Math.PI * 2);
          ctx.strokeStyle = fade >= 0.75 ? '#71717a' : '#f59e0b';
          ctx.lineWidth = 1.15 + expand * 0.5;
          ctx.stroke();
          ctx.restore();
        }

        // Core luminous sphere (specular highlight & glow extinguish as fade → 1)
        const orbGrad = ctx.createRadialGradient(
          pt.sx - radius * 0.3,
          pt.sy - radius * 0.3,
          radius * 0.1,
          pt.sx,
          pt.sy,
          radius,
        );
        const specColor = blendHexColor('#ffffff', '#27272a', fade * 0.9);
        orbGrad.addColorStop(0, specColor);
        orbGrad.addColorStop(0.28, color);
        orbGrad.addColorStop(1, secColor || color);

        ctx.beginPath();
        ctx.arc(pt.sx, pt.sy, radius, 0, Math.PI * 2);
        ctx.fillStyle = orbGrad;
        if (bright && fade < 0.85) {
          ctx.shadowColor = color;
          ctx.shadowBlur = (6 + expand * 16) * glowStrength;
        }
        ctx.fill();
        ctx.shadowBlur = 0;

        // Subtle cool-zinc rim stroke so darkened/black orbs remain crisp on the obsidian canvas
        if (fade >= 0.4) {
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, radius, 0, Math.PI * 2);
          ctx.strokeStyle = `rgba(161, 161, 170, ${Math.min(0.5, 0.25 + fade * 0.25)})`;
          ctx.lineWidth = 1;
          ctx.stroke();
        }

        // Secondary emotion crisp arc (more prominent when expanded)
        if (secColor) {
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, radius * 0.68, -Math.PI * 0.45, Math.PI * 0.45);
          ctx.strokeStyle = secColor;
          ctx.lineWidth = 1.1 + expand * 1.2;
          ctx.lineCap = 'round';
          ctx.stroke();
        }

        // Selected / hovered crisp white outline
        if (isSelected || isHovered) {
          ctx.beginPath();
          ctx.arc(pt.sx, pt.sy, radius + 2.5, 0, Math.PI * 2);
          ctx.strokeStyle = '#ffffff';
          ctx.lineWidth = isHovered ? 1.8 : 1.4;
          ctx.stroke();
        }

        ctx.restore();

        // Distance-based label fade: ONLY the single selected node overrides distance fade when zoomed out
        const distAlpha = Math.max(0, Math.min(1, (285 - pt.depth) / 65));
        const labelAlpha = isSelected
          ? 0.98
          : curShowLabels
            ? distAlpha
            : 0;

        if (!isHovered && bright && labelAlpha > 0.04) {
          labelCandidates.push({
            node,
            pt,
            outerR,
            alphaBase,
            labelAlpha,
            fade,
            rawColor,
            isSelected,
            priority: isSelected ? 10000 : (1000 - pt.depth) + node.intensity * 8,
          });
        }
      }

      // Draw non-overlapping labels in priority order (selected node always wins)
      labelCandidates.sort((a, b) => b.priority - a.priority);
      const nodeLabelBoxes: Array<{ x1: number; y1: number; x2: number; y2: number }> = [...placedLabelBoxes];
      for (const c of labelCandidates) {
        const labelY = c.pt.sy + c.outerR + 12;
        const shortTitle = c.node.title.length > 24 ? `${c.node.title.slice(0, 22)}…` : c.node.title;
        const statusSuffix =
          c.node.status === 'dropped'
            ? ' · dropped'
            : c.node.status === 'waiting'
              ? ' · waiting'
              : c.node.isSample
                ? ' · sample'
                : '';
        const emoText = `${EMOTION_META[c.node.emotion].shortLabel}${statusSuffix}`;

        ctx.save();
        ctx.font = '600 11px Inter, sans-serif';
        const titleW = ctx.measureText(shortTitle).width;
        ctx.font = '600 9.5px Inter, sans-serif';
        const emoW = ctx.measureText(emoText).width;
        const halfW = Math.max(titleW, emoW) / 2 + 5;
        const box = { x1: c.pt.sx - halfW, y1: labelY - 10, x2: c.pt.sx + halfW, y2: labelY + 15 };

        // Selected node always renders cleanly; lower-priority labels skip if overlapping
        if (!c.isSelected && nodeLabelBoxes.some((existing) => boxesOverlap(box, existing))) {
          ctx.restore();
          continue;
        }
        nodeLabelBoxes.push(box);

        ctx.globalAlpha = c.alphaBase * c.labelAlpha;
        ctx.textAlign = 'center';
        ctx.font = '600 11px Inter, sans-serif';
        ctx.lineWidth = 3.2;
        ctx.strokeStyle = 'rgba(14, 14, 17, 0.94)';
        ctx.strokeText(shortTitle, c.pt.sx, labelY);
        ctx.fillStyle = c.fade >= 0.6 ? 'rgba(161, 161, 170, 0.9)' : 'rgba(244, 244, 245, 0.94)';
        ctx.fillText(shortTitle, c.pt.sx, labelY);

        ctx.font = '600 9.5px Inter, sans-serif';
        ctx.strokeText(emoText, c.pt.sx, labelY + 11.5);
        ctx.fillStyle = c.fade >= 0.65 ? '#a1a1aa' : c.rawColor;
        ctx.fillText(emoText, c.pt.sx, labelY + 11.5);
        ctx.restore();
      }

      ctx.restore();

      // Update React hover pill coordinates & accessible focus anchors periodically (lightweight)
      frameCount += 1;
      if (frameCount % 3 === 0) {
        if (curHovered) {
          const entry = projectedMap.get(curHovered);
          if (entry) {
            setHoverScreenPos({ x: entry.pt.sx, y: entry.pt.sy + entry.radius + entry.node.domains.length * 3 });
          } else {
            setHoverScreenPos(null);
          }
        } else {
          setHoverScreenPos(null);
        }

        setAnchorPositions(
          curNodes.map((n) => {
            const entry = projectedMap.get(n.id);
            return entry
              ? { id: n.id, x: entry.pt.sx, y: entry.pt.sy, r: entry.radius }
              : { id: n.id, x: -100, y: -100, r: 0 };
          }),
        );
      }
    };

    rafId = window.requestAnimationFrame(render);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const hitTestNode = (clientX: number, clientY: number, isTouch = false): MemoryNode | null => {
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    // Check front-most orbs first (reverse of back-to-front draw order)
    const items = projectedNodesRef.current;
    for (let i = items.length - 1; i >= 0; i -= 1) {
      const { node, pt, radius } = items[i];
      const hitR = isTouch ? Math.max(24, radius + 12) : Math.max(14, radius + 6);
      if (Math.hypot(mx - pt.sx, my - pt.sy) <= hitR) {
        return node;
      }
    }
    return null;
  };

  const getPinchMetrics = () => {
    const pts = Array.from(activePointersRef.current.values());
    if (pts.length < 2) return null;
    const [a, b] = pts;
    return {
      dist: Math.max(1, Math.hypot(b.x - a.x, b.y - a.y)),
      midX: (a.x + b.x) / 2,
      midY: (a.y + b.y) / 2,
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    e.currentTarget.setPointerCapture(e.pointerId);

    if (activePointersRef.current.size === 2) {
      // Transition cleanly into two-finger pinch-zoom + pan
      pinchRef.current = getPinchMetrics();
      if (dragRef.current) dragRef.current.moved = true;
      return;
    }

    const isPan = e.button === 2 || e.shiftKey || viewMode === '2d';
    dragRef.current = {
      pointerId: e.pointerId,
      pointerType: e.pointerType || 'mouse',
      startX: e.clientX,
      startY: e.clientY,
      lastX: e.clientX,
      lastY: e.clientY,
      mode: isPan ? 'pan' : 'orbit',
      moved: false,
    };
  };

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (activePointersRef.current.has(e.pointerId)) {
      activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    }

    // Two-finger pinch-zoom + two-finger pan
    if (activePointersRef.current.size >= 2) {
      const next = getPinchMetrics();
      const prev = pinchRef.current;
      if (next && prev) {
        const ratio = prev.dist / next.dist;
        targetCamRef.current.dist = Math.max(145, Math.min(680, targetCamRef.current.dist * ratio));
        targetCamRef.current.panX += next.midX - prev.midX;
        targetCamRef.current.panY += next.midY - prev.midY;
        pinchRef.current = next;
      }
      if (dragRef.current) dragRef.current.moved = true;
      return;
    }

    if (dragRef.current && dragRef.current.pointerId === e.pointerId) {
      const d = dragRef.current;
      const dx = e.clientX - d.lastX;
      const dy = e.clientY - d.lastY;
      d.lastX = e.clientX;
      d.lastY = e.clientY;
      const threshold = d.pointerType === 'touch' ? 8 : 4;
      if (Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > threshold) {
        d.moved = true;
      }

      if (d.mode === 'pan') {
        targetCamRef.current.panX += dx;
        targetCamRef.current.panY += dy;
      } else {
        targetCamRef.current.yaw += dx * 0.0075;
        targetCamRef.current.pitch = Math.max(
          -1.25,
          Math.min(1.25, targetCamRef.current.pitch + dy * 0.0075),
        );
      }
      return;
    }

    if (e.pointerType !== 'touch') {
      const hit = hitTestNode(e.clientX, e.clientY, false);
      setHoveredNodeId(hit?.id ?? null);
      setTouchPreviewId(null);
      if (canvasRef.current) {
        canvasRef.current.style.cursor = hit ? 'pointer' : 'grab';
      }
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    const wasMultiTouch = activePointersRef.current.size >= 2;
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchRef.current = null;
    }

    const d = dragRef.current;
    if (d && d.pointerId === e.pointerId) {
      dragRef.current = null;
      if (!d.moved && !wasMultiTouch) {
        const isTouch = d.pointerType === 'touch';
        const hit = hitTestNode(e.clientX, e.clientY, isTouch);
        if (isTouch) {
          if (hit) {
            if (touchPreviewId === hit.id) {
              // Second tap on previewed dot opens the editor
              setTouchPreviewId(null);
              setHoveredNodeId(null);
              onSelectNode(hit.id);
            } else {
              // First tap spotlights & previews the dot before editing
              setTouchPreviewId(hit.id);
              setHoveredNodeId(hit.id);
            }
          } else {
            setTouchPreviewId(null);
            setHoveredNodeId(null);
            onClearSelection?.();
          }
        } else if (hit) {
          onSelectNode(hit.id);
        } else {
          onClearSelection?.();
        }
      }
    }
  };

  const handlePointerCancelOrLeave = (e: PointerEvent<HTMLCanvasElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (activePointersRef.current.size < 2) {
      pinchRef.current = null;
    }
    if (dragRef.current?.pointerId === e.pointerId) {
      dragRef.current = null;
    }
    if (e.pointerType !== 'touch' && !touchPreviewId) {
      setHoveredNodeId(null);
    }
  };

  const handleWheel = (e: WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 0.9 : 1.11;
    targetCamRef.current.dist = Math.max(145, Math.min(680, targetCamRef.current.dist * factor));
  };

  const zoomBy = (factor: number) => {
    targetCamRef.current.dist = Math.max(145, Math.min(680, targetCamRef.current.dist * factor));
  };

  const resetCamera = () => {
    targetCamRef.current = viewMode === '2d' ? { ...DEFAULT_2D_CAM } : { ...DEFAULT_3D_CAM };
  };

  const handleAnchorKeyDown = (e: KeyboardEvent<HTMLButtonElement>, nodeId: string) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelectNode(nodeId);
    }
  };

  return (
    <div ref={containerRef} className="graph-stage">
      <canvas
        ref={canvasRef}
        className="graph-canvas"
        aria-label={`Interactive ${viewMode.toUpperCase()} Memory Constellation graph with ${nodes.length} visible thoughts`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancelOrLeave}
        onPointerLeave={handlePointerCancelOrLeave}
        onWheel={handleWheel}
        onContextMenu={(e) => e.preventDefault()}
      />

      {/* Keyboard-accessible transparent node focus anchors */}
      <div className="graph-a11y-layer" role="group" aria-label="Thoughts on graph">
        {nodes.map((node) => {
          const pos = anchorPositions.find((a) => a.id === node.id);
          return (
            <button
              key={node.id}
              type="button"
              className="graph-node-anchor"
              data-node-id={node.id}
              style={{
                left: pos ? `${pos.x}px` : '-100px',
                top: pos ? `${pos.y}px` : '-100px',
                width: pos ? `${Math.max(24, pos.r * 2 + 6)}px` : '24px',
                height: pos ? `${Math.max(24, pos.r * 2 + 6)}px` : '24px',
              }}
              aria-label={`${node.title}${node.isSample ? ' (Sample)' : ''}. ${EMOTION_META[node.emotion].label}. Intensity ${node.intensity} of 10. Domains: ${node.domains.join(', ')}. Status: ${STATUS_META[node.status].label}. Time ${node.x}, Impact ${node.y}. Press Enter to edit.`}
              onFocus={() => setFocusedNodeId(node.id)}
              onBlur={() => setFocusedNodeId(null)}
              onClick={() => onSelectNode(node.id)}
              onKeyDown={(e) => handleAnchorKeyDown(e, node.id)}
            />
          );
        })}
      </div>

      {/* Obsidian-style floating hover pill label */}
      {hoveredNode && hoverScreenPos && (() => {
        const hoverFade = computeNodeFade(hoveredNode);
        const dotColor = blendHexColor(getEmotionColor(hoveredNode.emotion), FADED_BLACK_HEX, hoverFade.factor);
        return (
          <div
            className={`graph-hover-pill ${touchPreviewId === hoveredNode.id ? 'interactive' : ''}`}
            role="status"
            aria-live="polite"
            style={{
              left: `${Math.max(115, Math.min((containerRef.current?.clientWidth || 800) - 115, hoverScreenPos.x))}px`,
              top: `${Math.max(12, Math.min((containerRef.current?.clientHeight || 600) - 120, hoverScreenPos.y))}px`,
            }}
          >
            <div className="graph-hover-pill-title">
              <span
                className="chip-dot"
                style={{
                  backgroundColor: dotColor,
                  border: hoverFade.factor >= 0.45 ? '1px solid #a1a1aa' : undefined,
                }}
                aria-hidden="true"
              />
              <span>{hoveredNode.title}</span>
              {hoveredNode.isSample && <span className="tag tag-sample">Sample</span>}
            </div>
            <div className="graph-hover-pill-meta">
              <span style={{ color: hoverFade.factor >= 0.65 ? '#a1a1aa' : getEmotionColor(hoveredNode.emotion), fontWeight: 600 }}>
                {EMOTION_META[hoveredNode.emotion].shortLabel}
                {hoveredNode.secondaryEmotion ? ` + ${EMOTION_META[hoveredNode.secondaryEmotion].shortLabel}` : ''}
              </span>
              <span>· {hoveredNode.intensity}/10</span>
              <span>· {hoveredNode.domains.join(', ')}</span>
            </div>
            {hoverFade.reason && (
              <div className="graph-hover-pill-meta" style={{ color: '#d4d4d8', marginTop: 3 }}>
                <span>{hoverFade.reason}</span>
              </div>
            )}
            {hoveredNode.note && <p className="graph-hover-pill-note">{hoveredNode.note}</p>}
            {touchPreviewId === hoveredNode.id && (
              <div className="row-inline" style={{ marginTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => {
                    const id = hoveredNode.id;
                    setTouchPreviewId(null);
                    setHoveredNodeId(null);
                    onSelectNode(id);
                  }}
                >
                  Edit thought
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => {
                    setTouchPreviewId(null);
                    setHoveredNodeId(null);
                  }}
                >
                  Close
                </button>
              </div>
            )}
          </div>
        );
      })()}

      {/* Subtle empty state (hidden when a drawer is open so it never overlaps) */}
      {totalNodeCount === 0 && !drawerOpen && (
        <div className="graph-empty-overlay">
          <div className="graph-empty-card">
            <Compass size={26} color="#a1a1aa" aria-hidden="true" style={{ marginBottom: 6 }} />
            <h2>Your constellation is quiet</h2>
            <p>
              Capture a raw thought or load six clearly labeled sample nodes to explore the interactive 3D graph.
            </p>
            <div className="row-inline" style={{ justifyContent: 'center' }}>
              <button type="button" className="btn btn-primary" onClick={onOpenCapture}>
                <Plus size={14} aria-hidden="true" />
                Capture thought
              </button>
              <button type="button" className="btn" onClick={onLoadSample}>
                <Sparkles size={14} aria-hidden="true" />
                Load sample (6)
              </button>
            </div>
          </div>
        </div>
      )}

      {totalNodeCount > 0 && nodes.length === 0 && (
        <div className="graph-empty-overlay">
          <div className="graph-empty-card">
            <h2>No matching thoughts</h2>
            <p>Clear or adjust your filters to bring nodes back into view.</p>
          </div>
        </div>
      )}

      {/* Subtle controls hint */}
      <div className="graph-hint" aria-hidden="true">
        {viewMode === '3d'
          ? 'Drag to orbit · Shift+drag to pan · Scroll to zoom · Click orb to inspect'
          : 'Drag to pan · Scroll to zoom · Click orb to inspect'}
        {activeSpotlightId ? ' · Spotlight active' : ''}
      </div>

      {/* Display Settings popover */}
      {settingsOpen && (
        <div className="legend-popover" role="region" aria-label="Graph display settings">
          <div className="row-between">
            <strong style={{ fontSize: 12, color: '#ececf1' }}>Display Settings</strong>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setSettingsOpen(false)}
              aria-label="Close display settings"
            >
              <X size={14} />
            </button>
          </div>
          <div style={{ display: 'grid', gap: 6 }}>
            <label className="display-toggle-row">
              <input
                type="checkbox"
                checked={displaySettings.showAxes}
                onChange={(e) => updateDisplaySetting('showAxes', e.target.checked)}
              />
              <span>XYZ axes &amp; axis labels</span>
            </label>
            <label className="display-toggle-row">
              <input
                type="checkbox"
                checked={displaySettings.showLinks}
                onChange={(e) => updateDisplaySetting('showLinks', e.target.checked)}
              />
              <span>Links &amp; arrows</span>
            </label>
            <label className="display-toggle-row">
              <input
                type="checkbox"
                checked={displaySettings.showDomainRings}
                onChange={(e) => updateDisplaySetting('showDomainRings', e.target.checked)}
              />
              <span>Domain rings</span>
            </label>
            <label className="display-toggle-row">
              <input
                type="checkbox"
                checked={displaySettings.showLabels}
                onChange={(e) => updateDisplaySetting('showLabels', e.target.checked)}
              />
              <span>Node labels (when zoomed in)</span>
            </label>
          </div>
          <div style={{ paddingTop: 6, borderTop: '1px solid var(--border-subtle)' }}>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setDisplaySettings({ ...DEFAULT_DISPLAY_SETTINGS })}
            >
              <RotateCcw size={12} aria-hidden="true" />
              Reset defaults
            </button>
          </div>
        </div>
      )}

      {/* Collapsible Legend popover */}
      {legendOpen && (
        <div className="legend-popover" role="region" aria-label="Graph legend">
          <div className="row-between">
            <strong style={{ fontSize: 12, color: '#ececf1' }}>Legend</strong>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setLegendOpen(false)}
              aria-label="Close legend"
            >
              <X size={14} />
            </button>
          </div>
          <div>
            <div className="legend-section-title">Emotions (color + name)</div>
            <div className="legend-row">
              {EMOTION_LIST.map((emo) => (
                <span key={emo} className="legend-item">
                  <span className="chip-dot" style={{ backgroundColor: EMOTION_META[emo].color }} />
                  {EMOTION_META[emo].shortLabel}
                </span>
              ))}
            </div>
          </div>
          <div>
            <div className="legend-section-title">Domain rings (color + pattern)</div>
            <div className="legend-row">
              {DOMAIN_LIST.map((d) => (
                <span key={d} className="legend-item">
                  <svg width="18" height="8" aria-hidden="true">
                    <line
                      x1="1"
                      y1="4"
                      x2="17"
                      y2="4"
                      stroke={DOMAIN_META[d].color}
                      strokeWidth="2.2"
                      strokeDasharray={DOMAIN_META[d].dashArray === 'none' ? undefined : DOMAIN_META[d].dashArray}
                    />
                  </svg>
                  {d}
                </span>
              ))}
            </div>
          </div>
          <div>
            <div className="legend-section-title">Links & 3D Axes</div>
            <div className="legend-row">
              {(['supports', 'conflicts', 'led_to'] as const).map((t) => (
                <span key={t} className="legend-item">
                  <span
                    className="chip-dot"
                    style={{
                      backgroundColor:
                        t === 'conflicts' ? '#ef4444' : t === 'supports' ? '#22c55e' : '#3b82f6',
                    }}
                  />
                  {LINK_META[t].label}
                </span>
              ))}
            </div>
            <p className="section-muted" style={{ marginTop: 6 }}>
              Origin (0, 0, 0) = Present · Red +X = Future · Green +Y = Impact · Blue +Z = Intensity (1–10)
            </p>
            <p className="section-muted" style={{ marginTop: 4 }}>
              Unfinished, forgotten, or dropped ideas darken toward black over time.
            </p>
          </div>
        </div>
      )}

      {/* Minimal bottom-right floating control dock */}
      <div className="graph-dock" role="toolbar" aria-label="Graph view controls">
        <button
          type="button"
          className={`btn btn-sm ${viewMode === '3d' ? 'active' : ''}`}
          onClick={() => onChangeViewMode(viewMode === '3d' ? '2d' : '3d')}
          title={viewMode === '3d' ? 'Switch to flat 2D view' : 'Switch to 3D graph'}
        >
          <Box size={14} aria-hidden="true" />
          <span>{viewMode === '3d' ? '3D' : '2D'}</span>
        </button>

        <button
          type="button"
          className={`btn btn-sm ${displaySettings.showLabels ? 'active' : ''}`}
          onClick={() => updateDisplaySetting('showLabels', !displaySettings.showLabels)}
          aria-pressed={displaySettings.showLabels}
          aria-label="Toggle labels"
          title="Toggle labels (auto-hide when zoomed out)"
        >
          <Tag size={14} aria-hidden="true" />
          <span className="dock-label">Labels</span>
        </button>

        <span className="dock-divider" aria-hidden="true" />

        <button type="button" className="btn btn-sm" onClick={() => zoomBy(0.84)} aria-label="Zoom in" title="Zoom in">
          <ZoomIn size={14} />
        </button>
        <button type="button" className="btn btn-sm" onClick={() => zoomBy(1.2)} aria-label="Zoom out" title="Zoom out">
          <ZoomOut size={14} />
        </button>
        <button type="button" className="btn btn-sm" onClick={resetCamera} aria-label="Reset camera" title="Reset camera">
          <RotateCcw size={14} />
        </button>

        <span className="dock-divider" aria-hidden="true" />

        <button
          type="button"
          className={`btn btn-sm ${settingsOpen ? 'active' : ''}`}
          onClick={() => {
            setSettingsOpen((o) => !o);
            setLegendOpen(false);
          }}
          aria-expanded={settingsOpen}
          aria-label="Display settings"
          title="Display settings"
        >
          <Settings2 size={14} aria-hidden="true" />
          <span className="dock-label">Display</span>
        </button>

        <button
          type="button"
          className={`btn btn-sm ${legendOpen ? 'active' : ''}`}
          onClick={() => {
            setLegendOpen((o) => !o);
            setSettingsOpen(false);
          }}
          aria-expanded={legendOpen}
          aria-label="Toggle legend"
          title="Toggle legend"
        >
          <Layers size={14} aria-hidden="true" />
          <span className="dock-label">Legend</span>
        </button>
      </div>
    </div>
  );
}
