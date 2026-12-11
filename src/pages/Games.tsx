import { useEffect, useState, type ComponentType } from 'react';
import { Link } from 'react-router-dom';
import { Puzzle, MousePointerClick, Layers, ArrowRight, Gamepad2 } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { PUZZLE_API } from '@/puzzle/api';

interface Game {
  id: string;
  name: string;
  icon: ComponentType<{ size?: number; className?: string; strokeWidth?: number }>;
  description: string;
  url: string;
  tags: string[];
  badge?: string;
  /** Tint for the banner glow */
  tint: string;
}

const GAMES: Game[] = [
  {
    id: 'puzzles',
    name: 'Jigsaw Puzzles',
    icon: Puzzle,
    description: 'Turn any picture into a jigsaw and solve it live with friends. Chat, custom cursors, hard mode and OBS overlays.',
    url: '/games/puzzles',
    tags: ['Multiplayer', 'Co-op'],
    badge: 'New',
    tint: '251,124,55',
  },
  {
    id: 'clout-clicker',
    name: 'Clout Clicker',
    icon: MousePointerClick,
    description: 'Build a content empire from nothing. Buy buildings, unlock upgrades, prestige and climb the global leaderboard.',
    url: '/games/clout-clicker',
    tags: ['Idle', 'Leaderboard'],
    tint: '236,72,153',
  },
  {
    id: 'cards',
    name: 'Trading Cards',
    icon: Layers,
    description: 'Open card packs with channel points live on stream, then browse everyone\'s collection and the leaderboard.',
    url: '/cards',
    tags: ['Live on stream', 'Collectible'],
    tint: '168,85,247',
  },
];

function usePuzzleOnline() {
  const [online, setOnline] = useState<number | null>(null);
  useEffect(() => {
    fetch(`${PUZZLE_API}/api/puzzles`).then(r => r.json()).then(d => setOnline(typeof d.online === 'number' ? d.online : null)).catch(() => {});
  }, []);
  return online;
}

function GameCard({ game, live }: { game: Game; live?: string | null }) {
  const Icon = game.icon;
  return (
    <Link to={game.url} className="group glass rounded-2xl overflow-hidden card-lift flex flex-col">
      <div className="relative h-28 overflow-hidden" style={{ background: `radial-gradient(120% 140% at 0% 0%, rgba(${game.tint},0.35), transparent 60%), rgba(255,255,255,0.02)` }}>
        <Icon size={120} strokeWidth={1.25} className="absolute -right-4 -bottom-6 text-white/[0.07] group-hover:text-white/[0.12] group-hover:scale-105 transition-all duration-500" />
        <div className="absolute left-5 top-5 w-12 h-12 rounded-xl flex items-center justify-center border border-white/10" style={{ background: `rgba(${game.tint},0.18)` }}>
          <Icon size={24} className="text-white" />
        </div>
        <div className="absolute right-4 top-4 flex gap-1.5">
          {live && (
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-black/40 text-white flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 rounded-full bg-red-500 animate-pulse" />{live}
            </span>
          )}
          {game.badge && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-orange-500 text-[#1a0c08]">{game.badge}</span>}
        </div>
      </div>
      <div className="p-5 flex flex-col flex-1">
        <h2 className="font-display text-2xl font-bold text-white">{game.name}</h2>
        <p className="text-sm text-gray-400 leading-relaxed mt-1.5 flex-1">{game.description}</p>
        <div className="flex items-center justify-between mt-4">
          <div className="flex flex-wrap gap-1.5">
            {game.tags.map(t => (
              <span key={t} className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-white/5 border border-white/10 text-gray-300">{t}</span>
            ))}
          </div>
          <span className="text-sm font-semibold text-orange-400 flex items-center gap-1 shrink-0 group-hover:gap-2 transition-all">
            Play <ArrowRight size={16} />
          </span>
        </div>
      </div>
    </Link>
  );
}

export default function Games() {
  const online = usePuzzleOnline();
  return (
    <PageLayout gradientVariant="green" title="Games | TrueBeast" description="Free browser games by TrueBeast: multiplayer jigsaw puzzles, Clout Clicker and live trading cards.">
      <div className="max-w-7xl mx-auto px-5 sm:px-8 py-10 sm:py-14">
        <div className="mb-8">
          <span className="text-green-400 text-sm font-semibold uppercase tracking-widest mb-2 flex items-center gap-2"><Gamepad2 size={16} /> Arcade</span>
          <h1 className="font-display text-4xl sm:text-5xl font-bold text-white">Games</h1>
          <p className="text-gray-400 mt-2">Free games built by TrueBeast. Play right in your browser, no download.</p>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {GAMES.map(g => (
            <GameCard key={g.id} game={g} live={g.id === 'puzzles' && online ? `${online} playing` : null} />
          ))}
        </div>
      </div>
    </PageLayout>
  );
}
