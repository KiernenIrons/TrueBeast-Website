// First step of the create page: pick a theme. Big cover tiles grouped into holidays (soonest first, with the
// next one featured), photos and fun & art, so choosing what the puzzle is about feels like a real decision.
import { ArrowRight, Shuffle } from 'lucide-react';
import { seasonal, type Theme, type Pic } from '@/puzzle/themes';

const when = (days: number) => (days <= 0 ? 'today!' : days === 1 ? 'tomorrow' : `in ${days} days`);

function Tile({ theme, onPick, chip, filter, cover: coverPic }: { theme: Theme; onPick: (k: string) => void; chip?: string; filter?: string; cover?: Pic }) {
  const cover = coverPic || theme.pics[0];
  return (
    <button type="button" onClick={() => onPick(theme.key)}
      className="group relative rounded-2xl overflow-hidden aspect-[4/3] text-left bg-white/5 ring-1 ring-white/10 transition-all duration-200 hover:-translate-y-0.5 hover:ring-2 focus-visible:ring-2 outline-none"
      style={{ ['--tw-ring-color' as string]: theme.accent + 'aa', boxShadow: `0 10px 30px -18px ${theme.accent}` }}>
      <img src={cover?.thumb} alt="" loading="lazy" className="absolute inset-0 w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" style={filter ? { filter } : undefined} />
      <span className="absolute inset-0" style={{ background: `linear-gradient(to top, ${theme.accent}e6 0%, ${theme.accent}55 38%, transparent 70%)` }} />
      <span className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent" />
      <span className="absolute top-2 left-2 h-9 w-9 rounded-xl bg-black/35 backdrop-blur-sm flex items-center justify-center text-xl">{theme.emoji}</span>
      {chip && <span className="absolute top-2 right-2 rounded-full bg-black/45 backdrop-blur-sm px-2 py-0.5 text-[11px] font-semibold text-white">{chip}</span>}
      <span className="absolute bottom-0 inset-x-0 p-3">
        <span className="block font-bold text-white text-[15px] leading-tight drop-shadow">{theme.label}</span>
        <span className="block text-[11px] text-white/80">{theme.pics.length} pictures</span>
      </span>
    </button>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="mt-6 first:mt-0">
      <div className="flex items-baseline gap-2 mb-2.5">
        <h3 className="font-display uppercase tracking-wide text-lg text-white">{title}</h3>
        {hint && <span className="text-xs text-gray-400">{hint}</span>}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-2.5">{children}</div>
    </div>
  );
}

export default function ThemePicker({ themes, total, onPick, onSurprise, filter }: { themes: Theme[]; total: number; onPick: (key: string) => void; onSurprise: () => void; filter?: string }) {
  const { list, featured } = seasonal(themes);
  const photos = themes.filter(t => t.group === 'photos'), fun = themes.filter(t => t.group === 'fun');
  const everything = themes.find(t => t.group === 'photos')?.pics[0] || themes[0]?.pics[0];
  const f = featured?.theme;
  return (
    <div>
      <div className="flex items-end justify-between gap-3 mb-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.18em] text-orange-400">Step 1</div>
          <h2 className="font-display uppercase text-2xl sm:text-3xl text-white leading-none mt-1">Pick a theme</h2>
          <p className="text-sm text-gray-400 mt-1.5">What's your puzzle going to be? {total} pictures to choose from.</p>
        </div>
        <button type="button" onClick={onSurprise} className="btn-secondary !py-2 !px-3 shrink-0"><Shuffle size={16} /> Surprise me</button>
      </div>

      {f && featured && (
        <button type="button" onClick={() => onPick(f.key)}
          className="group relative w-full rounded-2xl overflow-hidden text-left mb-6 ring-1 ring-white/10 hover:ring-2 transition-all"
          style={{ ['--tw-ring-color' as string]: f.accent, background: `linear-gradient(120deg, ${f.accent}40, rgba(27,16,25,0.9) 55%)`, boxShadow: `0 18px 50px -24px ${f.accent}` }}>
          <div className="flex flex-col sm:flex-row items-stretch">
            <div className="p-5 sm:p-6 flex-1 min-w-0">
              <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold text-[#1a0c08]" style={{ background: f.accent }}>
                {f.emoji} {f.label} is {when(featured.days)}
              </span>
              <div className="font-display uppercase text-2xl sm:text-3xl text-white mt-3 leading-none">Get festive</div>
              <p className="text-sm text-gray-200 mt-2 max-w-sm">{f.blurb} {f.pics.length} pictures, ready to puzzle.</p>
              <span className="inline-flex items-center gap-1.5 mt-4 text-sm font-semibold text-white group-hover:gap-2.5 transition-all">See the {f.label} pictures <ArrowRight size={16} /></span>
            </div>
            <div className="grid grid-cols-3 gap-1.5 p-3 sm:w-[55%] shrink-0">
              {f.pics.slice(0, 3).map((p, i) => (
                <img key={p.key} src={p.thumb} alt="" className={`w-full h-28 sm:h-40 object-cover rounded-xl transition-transform duration-500 ${i === 1 ? 'sm:translate-y-3 group-hover:translate-y-0' : 'group-hover:-translate-y-1'}`} style={filter ? { filter } : undefined} />
              ))}
            </div>
          </div>
        </button>
      )}

      {list.length > 0 && <Section title="Holidays" hint="Soonest first">
        {list.map(({ theme, days }) => <Tile key={theme.key} theme={theme} onPick={onPick} chip={days <= 60 ? when(days) : undefined} filter={filter} />)}
      </Section>}
      {fun.length > 0 && <Section title="Fun & art" hint="Cartoons, drawings and art">
        {fun.map(t => <Tile key={t.key} theme={t} onPick={onPick} filter={filter} />)}
      </Section>}
      <Section title="Photos">
        {photos.map(t => <Tile key={t.key} theme={t} onPick={onPick} filter={filter} />)}
        <Tile theme={{ key: 'all', label: 'Everything', emoji: '✨', blurb: '', group: 'photos', accent: '#fb7c37', holiday: null, pics: Array(total) }} onPick={onPick} filter={filter} cover={everything} />
      </Section>
    </div>
  );
}
