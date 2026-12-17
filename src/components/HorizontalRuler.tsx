import React from 'react';
import type { PageMargins } from '../storage/db';

interface HorizontalRulerProps {
  margins: PageMargins;
  visible: boolean;
}

const MARGIN_PERCENT: Record<PageMargins, number> = {
  narrow: 4,
  normal: 7,
  wide: 12,
};

export const HorizontalRuler: React.FC<HorizontalRulerProps> = ({ margins, visible }) => {
  if (!visible) return null;

  const pct = MARGIN_PERCENT[margins] ?? 7;
  const ticks = Array.from({ length: 17 }, (_, i) => i);

  return (
    <div
      aria-hidden="true"
      className="hidden md:flex items-center justify-center border-b border-neutral-200 dark:border-neutral-800 bg-[#F4F4F5] dark:bg-[#111111] px-6 py-1 select-none"
    >
      <div className="relative w-full max-w-[760px] h-4 flex items-end justify-between text-[9px] font-mono text-neutral-400 dark:text-neutral-500">
        {/* Left & Right Margin Shading */}
        <div
          style={{ width: `${pct}%` }}
          className="absolute inset-y-0 left-0 bg-neutral-300/45 dark:bg-neutral-700/40 border-r border-indigo-600/70 dark:border-indigo-400/70 pointer-events-none"
        />
        <div
          style={{ width: `${pct}%` }}
          className="absolute inset-y-0 right-0 bg-neutral-300/45 dark:bg-neutral-700/40 border-l border-indigo-600/70 dark:border-indigo-400/70 pointer-events-none"
        />

        {ticks.map((t) => (
          <div key={t} className="relative z-10 flex flex-col items-center">
            {t % 2 === 0 ? (
              <>
                <span className="leading-none mb-0.5 tabular-nums">{t / 2}</span>
                <span className="w-px h-1.5 bg-neutral-400 dark:bg-neutral-600" />
              </>
            ) : (
              <span className="w-px h-1 bg-neutral-300 dark:bg-neutral-700" />
            )}
          </div>
        ))}
      </div>
    </div>
  );
};
