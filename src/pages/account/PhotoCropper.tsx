import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type WheelEvent } from 'react';
import { Loader2, Minus, Plus, RotateCcw, X } from 'lucide-react';

// ---------------------------------------------------------------------------
// Profile photo cropper: drag to position, slider / scroll wheel / pinch-ish
// buttons to zoom, then save a square 256px JPEG. The picture always covers
// the whole crop area, so there are never empty edges.
// ---------------------------------------------------------------------------

const VIEW = 288;     // px, size of the crop area on screen
const OUT = 256;      // px, size of the saved photo
const MAX_ZOOM = 4;

interface Props {
  file: File;
  saving: boolean;
  onCancel: () => void;
  onSave: (dataUrl: string) => void;
}

export default function PhotoCropper({ file, saving, onCancel, onSave }: Props) {
  const [img, setImg] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState('');
  const [zoom, setZoom] = useState(1);
  const [pos, setPos] = useState({ x: 0, y: 0 }); // image top-left inside the view
  const drag = useRef<{ x: number; y: number; px: number; py: number } | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  // Load the picked file.
  useEffect(() => {
    const url = URL.createObjectURL(file);
    const i = new Image();
    i.onload = () => {
      setImg(i);
      const s = VIEW / Math.min(i.naturalWidth, i.naturalHeight);
      setZoom(1);
      setPos({ x: (VIEW - i.naturalWidth * s) / 2, y: (VIEW - i.naturalHeight * s) / 2 });
    };
    i.onerror = () => setError("That file isn't a picture we can read. Try a JPG or PNG.");
    i.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  // Escape closes; focus the dialog for keyboard nudging.
  useEffect(() => {
    dialogRef.current?.focus();
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape' && !saving) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel, saving]);

  const base = img ? VIEW / Math.min(img.naturalWidth, img.naturalHeight) : 1;
  const scale = base * zoom;
  const dw = img ? img.naturalWidth * scale : VIEW;
  const dh = img ? img.naturalHeight * scale : VIEW;

  const clamp = useCallback(
    (x: number, y: number, w = dw, h = dh) => ({
      x: Math.min(0, Math.max(VIEW - w, x)),
      y: Math.min(0, Math.max(VIEW - h, y)),
    }),
    [dw, dh],
  );

  // Zoom around the centre of the crop area.
  const setZoomAt = (next: number) => {
    if (!img) return;
    const z = Math.min(MAX_ZOOM, Math.max(1, next));
    const ns = base * z;
    const nw = img.naturalWidth * ns, nh = img.naturalHeight * ns;
    const cx = (VIEW / 2 - pos.x) / scale, cy = (VIEW / 2 - pos.y) / scale; // image px at centre
    setZoom(z);
    setPos(clamp(VIEW / 2 - cx * ns, VIEW / 2 - cy * ns, nw, nh));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    drag.current = { x: e.clientX, y: e.clientY, px: pos.x, py: pos.y };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    setPos(clamp(d.px + e.clientX - d.x, d.py + e.clientY - d.y));
  };
  const onPointerUp = () => { drag.current = null; };
  const onWheel = (e: WheelEvent<HTMLDivElement>) => setZoomAt(zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08));
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 20 : 6;
    const moves: Record<string, [number, number]> = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] };
    if (moves[e.key]) { e.preventDefault(); setPos(clamp(pos.x + moves[e.key][0], pos.y + moves[e.key][1])); }
    if (e.key === '+' || e.key === '=') setZoomAt(zoom + 0.15);
    if (e.key === '-') setZoomAt(zoom - 0.15);
  };

  const reset = () => {
    if (!img) return;
    setZoom(1);
    setPos({ x: (VIEW - img.naturalWidth * base) / 2, y: (VIEW - img.naturalHeight * base) / 2 });
  };

  const save = () => {
    if (!img) return;
    const c = document.createElement('canvas');
    c.width = c.height = OUT;
    const ctx = c.getContext('2d');
    if (!ctx) { setError("Your browser couldn't process the picture."); return; }
    const k = OUT / VIEW;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, OUT, OUT);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, pos.x * k, pos.y * k, dw * k, dh * k);
    let q = 0.88;
    let out = c.toDataURL('image/jpeg', q);
    while (out.length > 150_000 && q > 0.4) { q -= 0.12; out = c.toDataURL('image/jpeg', q); }
    onSave(out);
  };

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={() => !saving && onCancel()} aria-hidden />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="crop-title"
        tabIndex={-1}
        className="auth-panel relative w-full max-w-[380px] rounded-2xl p-6 shadow-2xl outline-none"
      >
        <div className="flex items-center justify-between mb-4">
          <h2 id="crop-title" className="font-display text-2xl text-white">Position your photo</h2>
          <button type="button" onClick={onCancel} disabled={saving} aria-label="Close" className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-400 hover:text-white hover:bg-white/10">
            <X className="w-5 h-5" />
          </button>
        </div>

        {error ? (
          <p className="text-sm text-red-400 py-10 text-center">{error}</p>
        ) : (
          <>
            <div
              className="relative mx-auto overflow-hidden rounded-2xl bg-black/40 touch-none select-none cursor-grab active:cursor-grabbing focus:outline-none focus-visible:ring-2 focus-visible:ring-orange-400"
              style={{ width: VIEW, height: VIEW }}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerUp}
              onWheel={onWheel}
              onKeyDown={onKeyDown}
              tabIndex={0}
              aria-label="Photo crop area. Drag or use the arrow keys to move, plus and minus to zoom."
            >
              {img ? (
                <img
                  src={img.src}
                  alt=""
                  draggable={false}
                  className="absolute max-w-none pointer-events-none"
                  style={{ left: pos.x, top: pos.y, width: dw, height: dh }}
                />
              ) : (
                <div className="absolute inset-0 flex items-center justify-center"><Loader2 className="w-6 h-6 animate-spin text-orange-300" /></div>
              )}
              {/* The round avatar used in the header, as a guide. */}
              <div className="absolute inset-0 pointer-events-none rounded-full ring-2 ring-white/70" style={{ boxShadow: '0 0 0 9999px rgba(0,0,0,0.28)' }} />
            </div>
            <p className="text-xs text-gray-400 text-center mt-3">Drag to move · scroll or use the slider to zoom</p>

            <div className="flex items-center gap-3 mt-4">
              <button type="button" onClick={() => setZoomAt(zoom - 0.25)} aria-label="Zoom out" className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-300 hover:text-white hover:bg-white/10">
                <Minus className="w-4 h-4" />
              </button>
              <input
                type="range"
                min={1}
                max={MAX_ZOOM}
                step={0.01}
                value={zoom}
                onChange={(e) => setZoomAt(Number(e.target.value))}
                aria-label="Zoom"
                className="flex-1 accent-orange-500"
              />
              <button type="button" onClick={() => setZoomAt(zoom + 0.25)} aria-label="Zoom in" className="w-9 h-9 rounded-lg flex items-center justify-center text-gray-300 hover:text-white hover:bg-white/10">
                <Plus className="w-4 h-4" />
              </button>
            </div>
          </>
        )}

        <div className="flex items-center gap-3 mt-6">
          <button type="button" onClick={reset} disabled={!img || saving} className="text-sm text-gray-400 hover:text-white inline-flex items-center gap-1.5 mr-auto">
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          <button type="button" onClick={onCancel} disabled={saving} className="btn-secondary !py-2.5 rounded-xl">Cancel</button>
          <button type="button" onClick={save} disabled={!img || saving} className="btn-primary !py-2.5 rounded-xl">
            {saving && <Loader2 className="w-4 h-4 animate-spin" />} Save photo
          </button>
        </div>
      </div>
    </div>
  );
}
