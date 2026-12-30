import { useEffect, useState } from 'react';
import { GlassCard } from '@/components/shared/GlassCard';
import { DEFAULT_SEASONS, SEASONS, type SeasonConfig, type SeasonId, type SeasonMode } from '@/lib/seasons';
import { PARAM_RANGE, PRESETS, type NewYearEffectToggles, type NewYearParams, type Preset } from '@/lib/newYearSettings';
import type { SiteSettings, SiteSettingsPatch } from '@/lib/siteSettings';

// Admin → Site Settings: the schedule row every holiday has, and the New Year
// section (effects, strength, previews).

type Save = (patch: SiteSettingsPatch, key?: string) => void;

export function Toggle({ on, label, disabled, onChange }: { on: boolean; label: string; disabled?: boolean; onChange: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onChange}
      className={`relative w-12 h-7 rounded-full transition-colors flex-shrink-0 cursor-pointer disabled:opacity-60 ${on ? 'bg-orange-500' : 'bg-white/15'}`}
    >
      <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
    </button>
  );
}

function Choice<T extends string>({ value, options, onChange, label }: { value: T | null; options: [T, string][]; onChange: (v: T) => void; label: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-xl border border-white/10 p-1 gap-1">
      {options.map(([v, text]) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          onClick={() => { if (value !== v) onChange(v); }}
          className={`px-3 py-1.5 rounded-lg text-sm font-semibold transition-colors cursor-pointer ${value === v ? 'bg-orange-500 text-[#1a0c08]' : 'text-gray-400 hover:text-white'}`}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const pad = (n: number) => String(n).padStart(2, '0');

function DayPicker({ value, label, onChange }: { value: string; label: string; onChange: (v: string) => void }) {
  const [m, d] = value.split('-').map(Number);
  const cls = 'rounded-lg border border-white/10 bg-white/5 px-2 py-1.5 text-sm text-white [&>option]:text-black';
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="text-sm text-gray-400">{label}</span>
      <select aria-label={`${label} day`} className={cls} value={d} onChange={(e) => onChange(`${pad(m)}-${pad(+e.target.value)}`)}>
        {Array.from({ length: DAYS[m - 1] }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
      </select>
      <select aria-label={`${label} month`} className={cls} value={m} onChange={(e) => onChange(`${pad(+e.target.value)}-${pad(Math.min(d, DAYS[+e.target.value - 1]))}`)}>
        {MONTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
      </select>
    </span>
  );
}

/** By date / on now / off, with the dates. */
export function SeasonSchedule({ id, seasons, live, save }: { id: SeasonId; seasons: SiteSettings['seasons']; live: boolean; save: Save }) {
  const c = seasons[id];
  const setMode = (mode: SeasonMode) => {
    const patch: Partial<Record<SeasonId, Partial<SeasonConfig>>> = { [id]: { mode } };
    // Only one can be forced on at a time.
    if (mode === 'on') for (const s of SEASONS) if (s.id !== id && seasons[s.id].mode === 'on') patch[s.id] = { mode: 'auto' };
    save({ seasons: patch });
  };
  const setDates = (d: Partial<SeasonConfig>) => save({ seasons: { [id]: d } });
  const changed = c.start !== DEFAULT_SEASONS[id].start || c.end !== DEFAULT_SEASONS[id].end;
  return (
    <GlassCard className="p-4 flex flex-wrap items-center gap-x-5 gap-y-3">
      <Choice label="When it runs" value={c.mode} onChange={setMode} options={[['auto', 'By date'], ['on', 'On now'], ['off', 'Off']]} />
      {c.mode === 'auto' && (
        <span className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <DayPicker label="From" value={c.start} onChange={(start) => setDates({ start })} />
          <DayPicker label="Off again on" value={c.end} onChange={(end) => setDates({ end })} />
          {changed && <button type="button" className="text-sm text-orange-400 hover:text-orange-300 cursor-pointer" onClick={() => setDates({ start: DEFAULT_SEASONS[id].start, end: DEFAULT_SEASONS[id].end })}>Usual dates</button>}
        </span>
      )}
      <span className={`ml-auto text-sm font-semibold ${live ? 'text-orange-400' : 'text-gray-500'}`}>
        {live ? 'Running now' : c.mode === 'off' ? 'Off' : 'Not running'}
      </span>
    </GlassCard>
  );
}

const EFFECTS: [keyof NewYearEffectToggles, string, string][] = [
  ['fireworks', 'Fireworks', 'Rockets burst behind the page every few seconds.'],
  ['lighting', 'Firework light', 'Each burst softly lights the background.'],
  ['confetti', 'Falling confetti', 'From fireworks, and a shower now and then.'],
  ['accumulation', 'Confetti piles up', 'It lands on letters, buttons, photos and cards.'],
  ['cursor', 'Brush it off', 'Visitors can sweep confetti away with the mouse.'],
  ['streamers', 'Streamers', 'They fall, catch on corners and hang there.'],
  ['countdown', 'Countdown', 'Above the title on the home page.'],
  ['midnight', 'Midnight celebration', 'An 11 second show, once per visitor.'],
];

const POINTER_EFFECTS: typeof EFFECTS = [
  ['cursorTrail', 'Cursor sparkler', 'Sparks fall from the mouse while it moves.'],
  ['interactive', 'Click explosions', 'Every click sets off a small firework right there.'],
  ['clickConfetti', 'Confetti from clicks', 'Clicks throw confetti that lands on the page.'],
  ['doubleClick', 'Double-click explosion', 'Double-clicking an empty spot sets off a bigger one.'],
  ['holdSparkle', 'Hold for a sparkler', 'Holding the mouse down on an empty spot lights one.'],
  ['sparklers', 'Button sparklers', 'A lit fuse runs round main buttons on hover.'],
];

const PARAMS: [keyof NewYearParams, string][] = [
  ['intensity', 'Overall strength'], ['fireworkRate', 'How often fireworks launch'], ['fireworkSize', 'Firework size'], ['fireworkBrightness', 'Firework brightness'],
  ['confettiRate', 'Amount of confetti'], ['maxConfetti', 'Most confetti in the air'], ['maxSettled', 'Most confetti lying around'], ['confettiSize', 'Confetti size'],
  ['gravity', 'Gravity'], ['wind', 'Wind'], ['cursorForce', 'Brushing strength'], ['streamerRate', 'How often streamers fall'], ['lifetime', 'How long confetti stays'],
];

const POINTER_PARAMS: typeof PARAMS = [
  ['clickSize', 'Click explosion size'], ['clickCount', 'Sparks per click'], ['sparkBrightness', 'Spark brightness'],
  ['sparkLife', 'How long sparks last'], ['trailLength', 'Sparkler trail length'],
];

function Slider({ name, label, value, onSave }: { name: keyof NewYearParams; label: string; value: number; onSave: (v: number) => void }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const [min, max, step] = PARAM_RANGE[name];
  const commit = () => { if (draft !== value) onSave(draft); };
  return (
    <label className="block">
      <span className="flex justify-between text-sm"><span className="text-gray-300">{label}</span><span className="text-white tabular-nums">{name.startsWith('max') ? draft : `${Math.round(draft * 100)}%`}</span></span>
      <input type="range" min={min} max={max} step={step} value={draft} onChange={(e) => setDraft(+e.target.value)} onPointerUp={commit} onKeyUp={commit} onBlur={commit} className="w-full accent-orange-500" />
    </label>
  );
}

export default function NewYearSettingsPanel({ settings, live, save }: { settings: SiteSettings; live: boolean; save: Save }) {
  const ny = settings.newYear;
  const preview = 'btn-secondary !px-3.5 !py-2 !text-sm';
  return (
    <section className="space-y-3">
      <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500">New Year</h3>
      <SeasonSchedule id="newyear" seasons={settings.seasons} live={live} save={save} />

      <GlassCard className="p-5 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-semibold text-white">Strength</p>
            <p className="text-sm text-gray-400">{ny.preset === 'custom' ? 'Using your own slider settings. Pick one to go back.' : 'Slower devices always get less.'}</p>
          </div>
          <Choice<Preset> label="Strength" value={ny.preset === 'custom' ? null : ny.preset} onChange={(preset) => save({ newYear: { preset, params: PRESETS[preset] } })} options={[['subtle', 'Subtle'], ['balanced', 'Balanced'], ['celebration', 'Celebration']]} />
        </div>

        {([['On the page', EFFECTS], ['Mouse and clicks', POINTER_EFFECTS]] as const).map(([title, list]) => (
          <div key={title} className="border-t border-white/10 pt-5 space-y-4">
            <p className="font-semibold text-white">{title}</p>
            <div className="grid sm:grid-cols-2 gap-x-8 gap-y-4">
              {list.map(([k, label, text]) => (
                <div key={k} className="flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-white text-sm">{label}</p>
                    <p className="text-sm text-gray-400">{text}</p>
                  </div>
                  <Toggle on={ny.effects[k]} label={label} onChange={() => save({ newYear: { effects: { [k]: !ny.effects[k] } } })} />
                </div>
              ))}
            </div>
          </div>
        ))}

        <details className="border-t border-white/10 pt-4">
          <summary className="cursor-pointer text-sm font-semibold text-gray-200 hover:text-white">Fine tuning</summary>
          <div className="grid sm:grid-cols-2 gap-x-8 gap-y-4 pt-4">
            {[...PARAMS, ...POINTER_PARAMS].map(([k, label]) => (
              <Slider key={k} name={k} label={label} value={ny.params[k]} onSave={(v) => save({ newYear: { preset: 'custom', params: { ...ny.params, [k]: v } } })} />
            ))}
          </div>
        </details>

        <div className="border-t border-white/10 pt-4 space-y-3">
          <div className="flex flex-wrap gap-2.5">
            <a className={preview} href="/?nyTest=10" target="_blank" rel="noreferrer">Preview midnight</a>
            <a className={preview} href="/?fxtest" target="_blank" rel="noreferrer">Open test panel</a>
            <button type="button" className={preview} onClick={() => save({ newYear: { resetAt: Date.now() } })}>Clear all confetti</button>
          </div>
          <p className="text-sm text-gray-400">Previews open in a new tab and only you see them. Clearing confetti sweeps it off the page for everyone who&apos;s on the site right now.</p>
        </div>
      </GlassCard>
    </section>
  );
}
