import { DOMAIN_META, EMOTION_META, getEmotionColor } from '../constants/taxonomy';
import type { Domain, Emotion, NodeStatus } from '../types/constellation';
import { FADED_BLACK_HEX, blendHexColor } from '../utils/fade';

interface NodePreviewSvgProps {
  title: string;
  x: number;
  y: number;
  emotion: Emotion;
  secondaryEmotion?: Emotion | null;
  intensity: number;
  domains: Domain[];
  status: NodeStatus;
  fadeFactor?: number;
}

export function NodePreviewSvg({
  title,
  x,
  y,
  emotion,
  secondaryEmotion,
  intensity,
  domains,
  status,
  fadeFactor,
}: NodePreviewSvgProps) {
  const effectiveFade = fadeFactor ?? (status === 'dropped' ? 0.65 : 0);
  const color = blendHexColor(getEmotionColor(emotion), FADED_BLACK_HEX, effectiveFade);
  const rawSec = secondaryEmotion && secondaryEmotion !== emotion ? getEmotionColor(secondaryEmotion) : null;
  const secColor = rawSec ? blendHexColor(rawSec, FADED_BLACK_HEX, effectiveFade) : null;
  const radius = 12 + intensity * 1.6;
  const blur = 4 + intensity * 1.4;
  const miniX = 18 + ((x + 100) / 200) * 84;
  const miniY = 96 - ((y + 100) / 200) * 20;

  return (
    <svg
      viewBox="0 0 120 112"
      width="100%"
      height="108"
      role="img"
      aria-label={`Preview of ${title || 'thought'}: ${EMOTION_META[emotion].label}, intensity ${intensity} of 10, domains ${domains.join(', ')}`}
      style={{ display: 'block' }}
    >
      <defs>
        <filter id="previewGlow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur stdDeviation={blur * 0.45} result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
        <radialGradient id="previewCore" cx="35%" cy="32%" r="72%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
          <stop offset="32%" stopColor={color} stopOpacity="1" />
          <stop offset="100%" stopColor={secColor || color} stopOpacity="0.95" />
        </radialGradient>
      </defs>

      {/* Subtle halo */}
      <circle cx="60" cy="44" r={radius + 8} fill={color} opacity={0.12 + intensity * 0.015} />

      {/* Concentric domain rings */}
      {domains.map((domain, index) => {
        const meta = DOMAIN_META[domain];
        return (
          <circle
            key={domain}
            cx="60"
            cy="44"
            r={radius + 6 + index * 5.5}
            fill="none"
            stroke={meta.color}
            strokeWidth={1.6}
            strokeDasharray={meta.dashArray === 'none' ? undefined : meta.dashArray}
            opacity={0.9}
          />
        );
      })}

      {/* Core glowing orb */}
      <circle
        cx="60"
        cy="44"
        r={radius}
        fill="url(#previewCore)"
        filter="url(#previewGlow)"
        opacity={status === 'dropped' ? 0.42 : 1}
      />

      {/* Secondary emotion crescent indicator */}
      {secColor && (
        <path
          d={`M 60 ${44 - radius * 0.65} A ${radius * 0.65} ${radius * 0.65} 0 0 1 60 ${44 + radius * 0.65}`}
          fill="none"
          stroke={secColor}
          strokeWidth={3}
          strokeLinecap="round"
          opacity={0.92}
        />
      )}

      {/* Emotion label directly below preview (never color alone) */}
      <text
        x="60"
        y="74"
        textAnchor="middle"
        fill="#e2e8f0"
        fontSize="8.5"
        fontWeight="600"
      >
        {EMOTION_META[emotion].shortLabel} · {intensity}/10
      </text>

      {/* Mini coordinate strip */}
      <rect x="18" y="76" width="84" height="20" rx="4" fill="rgba(15,23,42,0.85)" stroke="rgba(148,163,184,0.28)" />
      <line x1="60" y1="76" x2="60" y2="96" stroke="rgba(148,163,184,0.3)" strokeDasharray="2 2" />
      <line x1="18" y1="86" x2="102" y2="86" stroke="rgba(148,163,184,0.3)" strokeDasharray="2 2" />
      <circle cx={miniX} cy={miniY} r="3.2" fill={color} stroke="#fff" strokeWidth="1" />
      <text x="60" y="108" textAnchor="middle" fill="#94a3b8" fontSize="8">
        X {x} · Y {y}
      </text>
    </svg>
  );
}
