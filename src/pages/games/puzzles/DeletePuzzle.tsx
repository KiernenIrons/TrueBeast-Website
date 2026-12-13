import { useEffect, useState } from 'react';
import { Trash2, Loader2, X } from 'lucide-react';
import { deletePuzzle } from '@/puzzle/api';

/** "Delete this puzzle?" dialog, used in the room and on Account → Puzzles. */
export default function DeletePuzzleDialog({ id, name, players = 0, token, onDone, onClose }: {
  id: string; name: string; players?: number; token?: () => Promise<string | null>; onDone: () => void; onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [busy, onClose]);
  const go = async () => {
    setBusy(true); setErr('');
    try { await deletePuzzle(id, token ? await token() : null); onDone(); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Couldn\'t delete it. Try again.'); setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm" onMouseDown={e => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <div className="relative w-full max-w-sm rounded-2xl border border-white/10 bg-[#1f1320] p-5 text-[#f1e8ee] shadow-2xl">
        <button type="button" onClick={onClose} disabled={busy} className="absolute top-3 right-3 h-8 w-8 rounded-full hover:bg-white/10 flex items-center justify-center text-[#c5b1bf]" aria-label="Close"><X size={16} /></button>
        <div className="h-11 w-11 rounded-xl bg-rose-500/15 text-rose-400 flex items-center justify-center mb-3"><Trash2 size={20} /></div>
        <h2 className="text-lg font-bold text-white">Delete this puzzle?</h2>
        <p className="text-sm text-[#c5b1bf] mt-1">
          <span className="text-white font-semibold">{name}</span> will be removed for everyone{players > 0 ? `, including the ${players} ${players === 1 ? 'person' : 'people'} playing right now` : ''}. This can't be undone.
        </p>
        {err && <p className="text-sm text-rose-400 mt-3">{err}</p>}
        <div className="flex gap-2 justify-end mt-5">
          <button type="button" onClick={onClose} disabled={busy} className="px-4 py-2 rounded-xl text-sm font-semibold bg-white/[0.07] hover:bg-white/[0.12] text-white">Keep it</button>
          <button type="button" onClick={go} disabled={busy} className="px-4 py-2 rounded-xl text-sm font-bold bg-rose-500 hover:bg-rose-400 text-white flex items-center gap-2">
            {busy ? <Loader2 size={15} className="animate-spin" /> : <Trash2 size={15} />} Delete puzzle
          </button>
        </div>
      </div>
    </div>
  );
}
