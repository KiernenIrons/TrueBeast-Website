// Draws your own custom cursor on a see-through layer above everything in the puzzle room
// (board, chat, panels, modals), and hides the normal mouse pointer while you're in the room.
import { useEffect, useRef } from 'react';
import { cursorDef, drawCursor, PRESS_RING_MS, type PressState, type TrailPoint } from '@/puzzle/cursors';
import { getProfile, getSettings } from '@/puzzle/settings';
import type { PuzzleEngine } from '@/puzzle/engine';

const HIDE_CSS = 'html.tb-own-cursor, html.tb-own-cursor * { cursor: none !important; }';

export default function OwnCursor({ engine }: { engine: PuzzleEngine | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const engineRef = useRef(engine);
  engineRef.current = engine;

  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const ctx = cv.getContext('2d')!;
    const root = document.documentElement;
    const style = document.createElement('style'); style.textContent = HIDE_CSS; document.head.appendChild(style);
    let dpr = 1, raf = 0, dirty = true, inside = false, touch = false;
    const press: PressState = { down: false, at: 0 };
    const down = (e: PointerEvent) => { move(e); if (e.button === 0) { press.down = true; press.at = performance.now(); } };
    const up = () => { if (press.down) { press.down = false; dirty = true; } };
    const pos = { x: -100, y: -100 };
    const trail: TrailPoint[] = [];
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.width = Math.round(window.innerWidth * dpr); cv.height = Math.round(window.innerHeight * dpr);
      dirty = true;
    };
    const move = (e: PointerEvent) => {
      touch = e.pointerType === 'touch';
      pos.x = e.clientX; pos.y = e.clientY; inside = true;
      trail.push({ x: pos.x, y: pos.y, t: performance.now() }); if (trail.length > 14) trail.shift();
      dirty = true;
    };
    const leave = (e: MouseEvent) => { if (!e.relatedTarget) { inside = false; dirty = true; } };
    let lastOn = false, lastKey = '';
    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      const s = getSettings();
      const eng = engineRef.current;
      const on = s.players.showOwnCursor && !touch;
      if (on !== lastOn) { root.classList.toggle('tb-own-cursor', on); lastOn = on; dirty = true; }
      const p = getProfile();
      const def = cursorDef(p.cursor);
      const hidden = !on || !inside || (!!eng?.dragging && s.a11y.hideCursorDrag);
      const key = `${p.cursor}|${p.color}|${hidden}`;
      if (key !== lastKey) { lastKey = key; dirty = true; }
      if (!dirty && !(def.animated && !hidden) && !(t - press.at < PRESS_RING_MS)) return;
      dirty = false;
      // clear in raw canvas pixels: clearing after the dpr transform missed the right/bottom
      // when the browser is zoomed out (dpr < 1) and left a trail of old cursors there
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, cv.width, cv.height);
      if (hidden) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawCursor(ctx, def, pos.x, pos.y, 1, t, p.color, trail, false, press);
    };
    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', down, { passive: true });
    window.addEventListener('pointerup', up, { passive: true });
    window.addEventListener('pointercancel', up, { passive: true });
    window.addEventListener('blur', up);
    document.addEventListener('mouseout', leave);
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerdown', down);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', up);
      document.removeEventListener('mouseout', leave);
      root.classList.remove('tb-own-cursor');
      style.remove();
    };
  }, []);

  return <canvas ref={ref} aria-hidden className="fixed inset-0 w-screen h-screen pointer-events-none z-[1000]" />;
}
