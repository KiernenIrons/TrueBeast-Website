import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, ImageOff, ImagePlus, Loader2, X } from 'lucide-react';
import { MAX_TICKET_IMAGES, imageNames, ticketImageUrl, type TicketImagesState } from '@/lib/ticketImages';

/** Add pictures: button, drag and drop, or paste (put `state.onPaste` on the form). */
export function TicketImagePicker({ state, disabled }: { state: TicketImagesState; disabled?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const full = state.items.length >= MAX_TICKET_IMAGES;

  return (
    <div
      onDragOver={(e) => { e.preventDefault(); if (!disabled) setOver(true); }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        if (!disabled) void state.add(Array.from(e.dataTransfer.files));
      }}
      className={`rounded-xl border border-dashed p-3 transition-colors ${over ? 'border-green-500 bg-green-500/10' : 'border-white/15'}`}
    >
      <div className="flex flex-wrap items-center gap-3">
        {state.items.map((item, i) => (
          <div key={item.key} className="relative">
            <img src={item.preview} alt={`Picture ${i + 1} to send`} className="w-20 h-20 rounded-lg object-cover border border-white/10" />
            <button
              type="button"
              disabled={disabled}
              onClick={() => state.remove(item.key)}
              aria-label={`Remove picture ${i + 1}`}
              className="absolute -top-2 -right-2 w-6 h-6 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-50"
              style={{ background: '#160d18', color: '#fff', border: '1px solid rgba(255,255,255,.35)' }}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ))}
        {!full && (
          <button
            type="button"
            disabled={disabled || state.adding}
            onClick={() => input.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white/5 hover:bg-white/10 text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
          >
            {state.adding ? <Loader2 className="w-4 h-4 animate-spin" /> : <ImagePlus className="w-4 h-4 text-green-400" />}
            {state.items.length ? 'Add more' : 'Add pictures'}
          </button>
        )}
        <span className="text-xs text-gray-500">
          {state.items.length ? `${state.items.length} of ${MAX_TICKET_IMAGES}` : `Up to ${MAX_TICKET_IMAGES}. You can also drop or paste them here.`}
        </span>
      </div>
      <input
        ref={input}
        type="file"
        accept="image/*"
        multiple
        hidden
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          e.target.value = '';
          void state.add(files);
        }}
      />
      {state.error && <p role="alert" className="text-sm text-red-400 mt-3">{state.error}</p>}
    </div>
  );
}

function Thumb({ src, label, onOpen }: { src: string; label: string; onOpen: () => void }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="w-28 h-28 rounded-lg border border-white/10 flex flex-col items-center justify-center gap-1 text-gray-500 text-xs">
        <ImageOff className="w-5 h-5" />
        Not available
      </div>
    );
  }
  return (
    <button type="button" onClick={onOpen} aria-label={label} className="cursor-pointer rounded-lg overflow-hidden border border-white/10 hover:border-green-500/60 transition-colors">
      <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} className="w-28 h-28 object-cover block" />
    </button>
  );
}

/** The pictures on a sent message, opening full size on click. */
export function TicketImageGrid({ ticketId, images, className = 'mt-3' }: { ticketId: string; images: unknown; className?: string }) {
  const names = imageNames(images);
  const [open, setOpen] = useState<number | null>(null);
  const count = names.length;

  useEffect(() => {
    if (open === null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(null);
      if (e.key === 'ArrowRight') setOpen((i) => (i === null ? i : (i + 1) % count));
      if (e.key === 'ArrowLeft') setOpen((i) => (i === null ? i : (i + count - 1) % count));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, count]);

  if (!count) return null;
  const round = 'fixed w-11 h-11 rounded-full flex items-center justify-center cursor-pointer';
  const roundStyle = { background: 'rgba(0,0,0,.6)', color: '#fff', border: '1px solid rgba(255,255,255,.3)' };

  return (
    <>
      <div className={`flex flex-wrap gap-2 ${className}`}>
        {names.map((n, i) => (
          <Thumb key={n} src={ticketImageUrl(ticketId, n)} label={`Open picture ${i + 1} of ${count}`} onOpen={() => setOpen(i)} />
        ))}
      </div>
      {open !== null && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Picture ${open + 1} of ${count}`}
          onClick={() => setOpen(null)}
          className="fixed inset-0 overflow-auto flex p-4"
          style={{ background: 'rgba(0,0,0,.88)', zIndex: 1000 }}
        >
          <a href={ticketImageUrl(ticketId, names[open])} target="_blank" rel="noopener noreferrer" title="Open full size in a new tab" onClick={(e) => e.stopPropagation()} className="m-auto">
            <img src={ticketImageUrl(ticketId, names[open])} alt={`Picture ${open + 1} of ${count}`} style={{ maxWidth: '100%', maxHeight: 'calc(100vh - 32px)' }} />
          </a>
          <button type="button" autoFocus aria-label="Close" onClick={() => setOpen(null)} className={`${round} top-4 right-4`} style={roundStyle}><X className="w-5 h-5" /></button>
          {count > 1 && (
            <>
              <button type="button" aria-label="Previous picture" onClick={(e) => { e.stopPropagation(); setOpen((open + count - 1) % count); }} className={`${round} left-4 top-1/2`} style={roundStyle}><ChevronLeft className="w-5 h-5" /></button>
              <button type="button" aria-label="Next picture" onClick={(e) => { e.stopPropagation(); setOpen((open + 1) % count); }} className={`${round} right-4 top-1/2`} style={roundStyle}><ChevronRight className="w-5 h-5" /></button>
            </>
          )}
        </div>,
        document.body,
      )}
    </>
  );
}
