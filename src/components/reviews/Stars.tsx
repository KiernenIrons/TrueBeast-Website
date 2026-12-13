import { useState, type KeyboardEvent } from 'react';

// Star ratings from 0 to 5 in half steps.

const POINTS = '12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2';

/** One star, filled 0, 0.5 or 1. */
function Star({ fill, size }: { fill: number; size: number }) {
  return (
    <span className="relative inline-block shrink-0" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" className="absolute inset-0 text-gray-600">
        <polygon points={POINTS} />
      </svg>
      {fill > 0 && (
        <span className="absolute inset-y-0 left-0 overflow-hidden" style={{ width: `${fill * 100}%` }}>
          <svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" className="text-yellow-400">
            <polygon points={POINTS} />
          </svg>
        </span>
      )}
    </span>
  );
}

const fillFor = (value: number, i: number) => Math.max(0, Math.min(1, value - i));

/** Read-only stars, e.g. 4.5 = four and a half. */
export function StarRow({ value, size = 16, className = '' }: { value: number; size?: number; className?: string }) {
  return (
    <span className={`inline-flex gap-0.5 ${className}`} role="img" aria-label={`${value} out of 5 stars`}>
      {[0, 1, 2, 3, 4].map((i) => <Star key={i} fill={fillFor(value, i)} size={size} />)}
    </span>
  );
}

/** Pick a rating: click the left half of a star for a half, the right half for a whole; "0" for none. null = not picked yet. */
export function StarInput({ value, onChange, size = 32 }: { value: number | null; onChange: (v: number) => void; size?: number }) {
  const [hover, setHover] = useState<number | null>(null);
  const shown = hover ?? value ?? 0;

  const onKey = (e: KeyboardEvent) => {
    const cur = value ?? 0;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); onChange(Math.min(5, cur + 0.5)); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); onChange(Math.max(0, cur - 0.5)); }
    if (e.key === 'Home') { e.preventDefault(); onChange(0); }
    if (e.key === 'End') { e.preventDefault(); onChange(5); }
  };

  return (
    <div className="flex flex-wrap items-center gap-3">
      <button
        type="button"
        onClick={() => onChange(0)}
        onMouseEnter={() => setHover(0)}
        onMouseLeave={() => setHover(null)}
        className={`h-9 px-3 rounded-lg text-sm font-semibold border transition-colors ${value === 0 ? 'bg-white/15 border-white/30 text-white' : 'border-white/10 text-gray-400 hover:text-white hover:bg-white/10'}`}
        aria-label="0 stars"
      >
        0
      </button>
      <div
        role="slider"
        tabIndex={0}
        aria-label="Rating"
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={value ?? 0}
        aria-valuetext={value === null ? 'No rating picked' : `${value} out of 5 stars`}
        onKeyDown={onKey}
        onMouseLeave={() => setHover(null)}
        className="flex gap-1 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-green-500/50"
      >
        {[0, 1, 2, 3, 4].map((i) => (
          <span key={i} className="relative transition-transform hover:scale-110" style={{ width: size, height: size }}>
            <Star fill={fillFor(shown, i)} size={size} />
            {[0.5, 1].map((part) => (
              <button
                key={part}
                type="button"
                tabIndex={-1}
                aria-hidden
                onClick={() => onChange(i + part)}
                onMouseEnter={() => setHover(i + part)}
                className={`absolute inset-y-0 w-1/2 cursor-pointer ${part === 0.5 ? 'left-0' : 'right-0'}`}
              />
            ))}
          </span>
        ))}
      </div>
      <span className="text-sm text-gray-400 tabular-nums min-w-[4.5rem]">
        {hover !== null ? `${hover} / 5` : value === null ? 'Tap a star' : `${value} / 5`}
      </span>
    </div>
  );
}
