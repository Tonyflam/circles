'use client';

import { Marble } from '@worldcoin/mini-apps-ui-kit-react';
import type { ReactNode } from 'react';

/** SVG circular progress with centered content. */
export const ProgressRing = ({
  progress,
  size = 120,
  stroke = 9,
  trackClass = 'text-black/10',
  barClass = 'text-white',
  children,
}: {
  /** 0..1 */
  progress: number;
  size?: number;
  stroke?: number;
  trackClass?: string;
  barClass?: string;
  children?: ReactNode;
}) => {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.min(1, Math.max(0, progress));
  return (
    <div
      className="relative inline-flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          className={`stroke-current ${trackClass}`}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          strokeWidth={stroke}
          fill="none"
          strokeLinecap="round"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped)}
          className={`stroke-current ${barClass}`}
          style={{ transition: 'stroke-dashoffset 0.6s ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        {children}
      </div>
    </div>
  );
};

/** Overlapping member avatars with a +N overflow chip. */
export const AvatarStack = ({
  urls,
  total,
  size = 28,
  max = 5,
}: {
  urls: (string | undefined)[];
  /** total member count (>= urls.length) for the +N chip */
  total?: number;
  size?: number;
  max?: number;
}) => {
  const shown = urls.slice(0, max);
  const extra = (total ?? urls.length) - shown.length;
  return (
    <div className="flex items-center">
      {shown.map((src, i) => (
        <div
          key={i}
          className="overflow-hidden rounded-full ring-2 ring-white"
          style={{
            width: size,
            height: size,
            marginLeft: i === 0 ? 0 : -size / 3.2,
          }}
        >
          <Marble src={src} className="h-full w-full" />
        </div>
      ))}
      {extra > 0 && (
        <div
          className="flex items-center justify-center rounded-full bg-gray-900 text-[10px] font-bold text-white ring-2 ring-white"
          style={{
            width: size,
            height: size,
            marginLeft: shown.length ? -size / 3.2 : 0,
          }}
        >
          +{extra}
        </div>
      )}
    </div>
  );
};

const CONFETTI_COLORS = [
  '#34d399',
  '#fbbf24',
  '#60a5fa',
  '#f472b6',
  '#a78bfa',
];

/** Lightweight CSS confetti strip (for completed circles / payouts). */
export const Confetti = () => (
  <div
    className="confetti pointer-events-none absolute inset-x-0 top-0 h-24 overflow-hidden"
    aria-hidden
  >
    {Array.from({ length: 14 }).map((_, i) => (
      <i
        key={i}
        style={{
          left: `${(i * 7.3 + 4) % 100}%`,
          background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
          animationDelay: `${(i % 7) * 0.23}s`,
          animationDuration: `${1.6 + (i % 5) * 0.18}s`,
        }}
      />
    ))}
  </div>
);
