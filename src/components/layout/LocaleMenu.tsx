import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Check, Languages, Coins } from 'lucide-react';
import { CURRENCIES, LANGUAGES, currencyDef, flagUrl, setCurrency, setLanguage, useLocale } from '@/lib/locale';

// ---------------------------------------------------------------------------
// Flag button in the top bar (right of Subscribe): pick a language and a
// currency. See src/lib/locale.ts for how each one works.
// ---------------------------------------------------------------------------

function Flag({ code, className = 'w-5 h-[15px]' }: { code: string; className?: string }) {
  return <img src={flagUrl(code)} alt="" aria-hidden className={`${className} rounded-[3px] object-cover shrink-0 shadow-sm`} loading="lazy" />;
}

export default function LocaleMenu() {
  const { lang, currency, market } = useLocale();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const cur = currencyDef(currency);
  const language = LANGUAGES.find((l) => l.code === lang) ?? LANGUAGES[0];

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey); };
  }, [open]);

  return (
    <div ref={box} className="relative notranslate" translate="no">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Language and currency: ${language.name}, ${cur.code}`}
        className="flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-sm font-medium text-gray-200 hover:text-white hover:bg-white/10 transition-colors"
      >
        <Flag code={lang === 'en' ? cur.flag : language.flag} />
        <span className="hidden sm:inline text-xs font-semibold">{cur.code}</span>
        <ChevronDown className={`w-3.5 h-3.5 opacity-60 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div role="dialog" aria-label="Language and currency"
          className="nav-dropdown absolute right-0 top-full mt-1 w-[19rem] max-w-[calc(100vw-2rem)] rounded-xl p-3 z-50 flex flex-col gap-3">
          <div>
            <p className="flex items-center gap-1.5 px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
              <Languages className="w-3.5 h-3.5" /> Language
            </p>
            <div className="grid grid-cols-2 gap-1 max-h-56 overflow-y-auto pr-0.5">
              {LANGUAGES.map((l) => (
                <button key={l.code} type="button" onClick={() => setLanguage(l.code)}
                  className={`flex items-center gap-2 rounded-lg px-2 py-2 text-sm text-left transition-colors ${l.code === lang ? 'bg-white/10 text-white' : 'text-gray-300 hover:bg-white/5 hover:text-white'}`}>
                  <Flag code={l.flag} className="w-[18px] h-[13px]" />
                  <span className="truncate flex-1">{l.name}</span>
                  {l.code === lang && <Check className="w-3.5 h-3.5 text-orange-400" />}
                </button>
              ))}
            </div>
            {lang !== 'en' && <p className="px-1 pt-1.5 text-[11px] text-gray-500">Translated automatically by Google, so some wording may be off.</p>}
          </div>

          <div className="border-t border-white/10 pt-3">
            <label htmlFor="tb-currency" className="flex items-center gap-1.5 px-1 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
              <Coins className="w-3.5 h-3.5" /> Currency
            </label>
            <div className="flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5">
              <Flag code={cur.flag} />
              <select id="tb-currency" value={currency} onChange={(e) => setCurrency(e.target.value)}
                className="flex-1 bg-transparent py-2 text-sm text-white focus:outline-none cursor-pointer">
                {CURRENCIES.map((c) => <option key={c.code} value={c.code} className="bg-gray-900">{c.code} · {c.name}</option>)}
              </select>
            </div>
            <p className="px-1 pt-1.5 text-[11px] leading-relaxed text-gray-500">
              {market || currency === 'EUR'
                ? 'Prices and checkout are in this currency.'
                : 'Prices are converted for you (≈). Checkout is in euro and your bank converts it.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
