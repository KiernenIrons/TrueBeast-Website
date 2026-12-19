import {
  Radio, CircleDot, Scissors, Mic, MicOff, Headphones, HeadphoneOff, Monitor, Gamepad2, Coffee, History, Bookmark, Megaphone,
  MessageSquare, Send, Volume1, Volume2, VolumeX, Play, Pause, SkipForward, SkipBack, Music, Globe, AppWindow, Folder, Keyboard,
  Type, ListOrdered, Zap, Star, Heart, Camera, Video, Image, Bell, Moon, Sun, Lock, Power, Timer, Smile, Trophy, Sparkles, Flame,
  Ghost, Gift, Users, Hash, Clapperboard, Laugh, PartyPopper, Siren, ThumbsUp, Rocket, Crown, Swords, Eye, EyeOff, Square,
  type LucideIcon,
} from 'lucide-react';
import { buttonLive, type DeckButton, type DeckState } from '@/lib/deck';

export const ICONS: Record<string, LucideIcon> = {
  Radio, CircleDot, Scissors, Mic, MicOff, Headphones, HeadphoneOff, Monitor, Gamepad2, Coffee, History, Bookmark, Megaphone,
  MessageSquare, Send, Volume1, Volume2, VolumeX, Play, Pause, SkipForward, SkipBack, Music, Globe, AppWindow, Folder, Keyboard,
  Type, ListOrdered, Zap, Star, Heart, Camera, Video, Image, Bell, Moon, Sun, Lock, Power, Timer, Smile, Trophy, Sparkles, Flame,
  Ghost, Gift, Users, Hash, Clapperboard, Laugh, PartyPopper, Siren, ThumbsUp, Rocket, Crown, Swords, Eye, EyeOff, Square,
};
export const ICON_NAMES = Object.keys(ICONS);
export const DeckIcon = ({ name, ...p }: { name: string; size?: number; className?: string; strokeWidth?: number }) => {
  const I = ICONS[name] || Square;
  return <I {...p} />;
};

/** One button, as it looks on the board. `flash`: 'ok' | 'err' briefly after a press. */
export function DeckKey({ b, state, now, onPress, selected, flash, compact, busy }: {
  b: DeckButton; state: DeckState; now: number; onPress?: () => void; selected?: boolean; flash?: 'ok' | 'err' | null; compact?: boolean; busy?: boolean;
}) {
  const live = buttonLive(b, state, now);
  const icon = b.action.kind === 'mic' && live.on ? 'MicOff' : b.icon;
  const bg = live.red ? '#5a1720' : live.on ? '#3a2213' : b.color;
  const border = selected ? '3px solid #fb7c37' : live.red ? '1px solid #e5383b' : live.on ? '2px solid #fb7c37' : '1px solid rgba(255,255,255,.08)';
  const ink = live.red ? '#ff8a8c' : live.on ? '#fb7c37' : '#f3e9f0';
  return (
    <button
      type="button"
      onClick={onPress}
      aria-label={b.label || 'Button'}
      aria-pressed={live.on || undefined}
      className="deck-key relative w-full aspect-square rounded-[18px] flex flex-col items-center justify-center gap-1.5 p-2 select-none touch-manipulation"
      style={{ background: bg, border, color: '#fff', boxShadow: flash === 'ok' ? '0 0 0 3px rgba(74,222,128,.55)' : flash === 'err' ? '0 0 0 3px rgba(229,56,59,.7)' : undefined }}
    >
      <DeckIcon name={icon} size={compact ? 22 : 32} strokeWidth={1.8} className={busy ? 'opacity-60' : ''} />
      <span className={`${compact ? 'text-[11px]' : 'text-[13px]'} font-semibold leading-tight text-center line-clamp-2 break-words max-w-full`}>{live.label || b.label}</span>
      {live.sub && <span className="text-[10px] leading-none tabular-nums" style={{ color: ink }}>{live.sub}</span>}
    </button>
  );
}

export const DECK_CSS = `
.deck-root .font-display{font-family:var(--font-display);text-transform:uppercase;letter-spacing:.01em}
.deck-key{transition:transform .08s ease, box-shadow .2s ease;cursor:pointer;-webkit-tap-highlight-color:transparent}
.deck-key:active{transform:scale(.94)}
.deck-key:focus-visible{outline:2px solid #fb7c37;outline-offset:2px}
`;
