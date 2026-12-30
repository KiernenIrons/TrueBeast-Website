import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { useTheme } from '@/hooks/useTheme';
import { usePrefs } from '@/lib/prefs';
import { useSiteSettings } from '@/lib/siteSettings';
import { fxNow, fxPolicy, fxTest, isRobot, midnightOf, yearFor } from '@/lib/seasons';
import { Engine, SHOW_SECONDS } from './engine';
import FxTestPanel from './FxTestPanel';

// ---------------------------------------------------------------------------
// New Year effects (Admin → Site Settings → New Year), rendered by PageLayout
// while the New Year season is on. The drawing is in engine.ts; this file
// decides whether it runs here at all, and runs the midnight celebration.
// ---------------------------------------------------------------------------

const SEEN_KEY = 'tb-ny-celebrated';     // the year whose midnight show this browser has had
const WELCOME_KEY = 'tb-ny-welcomed';    // same, for the small "you missed it" one
const get = (k: string) => { try { return localStorage.getItem(k); } catch { return null; } };
const put = (k: string, v: number) => { if (!fxTest.active) try { localStorage.setItem(k, String(v)); } catch { /* private mode */ } };

// Kept outside the component: each page has its own PageLayout, and changing
// page in the middle of the show must carry on, not start again.
const year = yearFor(new Date(fxNow()));
const wasHereBefore = fxNow() < midnightOf(year);
let showStart = 0;
let welcomed = false;

function useReducedMotion() {
  const q = '(prefers-reduced-motion: reduce)';
  const [on, set] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const m = window.matchMedia(q), f = () => set(m.matches);
    m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return on;
}

const layer = { position: 'fixed', top: 0, left: 0, pointerEvents: 'none' } as const;

export default function NewYearEffects() {
  const { isLight: light } = useTheme();
  const { newYear: settings } = useSiteSettings();
  const { hideSnow: hidden, reduceEffects } = usePrefs();
  const still = useReducedMotion() || reduceEffects;
  const policy = fxPolicy(useLocation().pathname);
  const allowed = !hidden && !isRobot && policy !== 'off';
  const run = allowed && !still;
  const config = { settings, light, calm: policy === 'calm' ? 0.35 : 1 };

  const back = useRef<HTMLCanvasElement>(null);
  const front = useRef<HTMLCanvasElement>(null);
  const nav = useRef<HTMLCanvasElement>(null);
  const [engine, setEngine] = useState<Engine | null>(null);
  const configRef = useRef(config);
  configRef.current = config;

  useEffect(() => {
    const root = back.current?.parentElement;
    if (!run || !root || !front.current || !nav.current) return;
    const e = new Engine({ back: back.current!, front: front.current, nav: nav.current }, root, configRef.current);
    if (fxTest.active || import.meta.env.DEV) (window as unknown as { __tbFx?: Engine }).__tbFx = e;
    setEngine(e);
    return () => { e.destroy(); setEngine(null); };
  }, [run]);

  useEffect(() => { engine?.configure(configRef.current); }, [engine, settings, light, policy]);

  // Midnight. Waits for the tab to be in view, so nobody misses it in the background.
  const [message, setMessage] = useState(false);
  const midnight = settings.effects.midnight;
  useEffect(() => {
    if (!allowed || !midnight || (run && !engine)) return;
    const elapsed = () => (Date.now() - showStart) / 1000;
    let hide = 0;
    const play = (from: number) => {
      engine?.show(from);
      setMessage(true);
      window.clearTimeout(hide);
      hide = window.setTimeout(() => setMessage(false), Math.max(0, SHOW_SECONDS - from) * 1000);
    };
    if (showStart && elapsed() < SHOW_SECONDS) play(elapsed());

    const check = () => {
      if (document.hidden || showStart || fxNow() < midnightOf(year)) return;
      if (wasHereBefore && (fxTest.active || get(SEEN_KEY) !== String(year))) {
        showStart = Date.now();
        put(SEEN_KEY, year); put(WELCOME_KEY, year);
        play(0);
      } else if (!welcomed) {
        welcomed = true;
        if (fxTest.active || (get(WELCOME_KEY) !== String(year) && get(SEEN_KEY) !== String(year))) { put(WELCOME_KEY, year); engine?.welcome(); }
      }
    };
    check();
    const id = window.setInterval(check, 200);
    return () => { window.clearInterval(id); window.clearTimeout(hide); setMessage(false); };
  }, [engine, allowed, midnight, run]);

  if (!allowed) return null;
  return (
    <>
      {run && (
        <>
          {/* Behind the content: PageLayout isolates its box, so -1 is above the page's background and below everything else. */}
          <canvas ref={back} aria-hidden data-fx="back" style={{ ...layer, zIndex: -1 }} />
          <canvas ref={front} aria-hidden data-fx="front" style={{ ...layer, zIndex: 40 }} />
          <canvas ref={nav} aria-hidden data-fx="nav" style={{ ...layer, zIndex: 51 }} />
        </>
      )}
      {message && (
        <div className="tb-ny-message" data-still={still || undefined} data-fx-ignore aria-hidden>
          <p className="font-display font-extrabold">Happy New Year <span>{year}</span></p>
        </div>
      )}
      {fxTest.panel && engine && <FxTestPanel engine={engine} year={year} />}
    </>
  );
}
