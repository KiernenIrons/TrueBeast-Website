import { useEffect, useState } from 'react';
import { Eye, EyeOff, Check } from 'lucide-react';
import {
  useSettings, setSettings, resetSettings, KEY_ACTIONS, keyLabel,
  type MouseButton, type Modifier, type KeyAction, type PuzzleSettings,
} from '@/puzzle/settings';
import type { PuzzleEngine } from '@/puzzle/engine';
import { Modal, Check2, Seg, Range, SelectBox, Divider, Field, ProfileEditor, fieldCls, primaryBtn, dangerBtn, ghostBtn } from './ui';

type Tab = 'controls' | 'sound' | 'players' | 'a11y' | 'room' | 'perf';
const TABS: [Tab, string][] = [['controls', 'Controls'], ['sound', 'Sound'], ['players', 'Players'], ['a11y', 'Accessibility'], ['room', 'Room'], ['perf', 'Performance']];
const BUTTONS: [MouseButton, string][] = [['left', 'Left Mouse Button'], ['middle', 'Middle Mouse Button'], ['right', 'Right Mouse Button'], ['none', 'Not bound']];
const MODS: [Modifier, string][] = [['shift', 'Shift'], ['ctrl', 'Control'], ['alt', 'Alt'], ['none', 'Not bound']];
const pctTicks = [0, 0.25, 0.5, 0.75, 1];
const pct = (v: number) => `${Math.round(v * 100)}%`;

function upd<K extends keyof PuzzleSettings>(section: K, patch: Partial<PuzzleSettings[K]>) {
  setSettings(s => ({ ...s, [section]: { ...(s[section] as object), ...patch } }));
}

function KeyField({ action, label }: { action: KeyAction; label: string }) {
  const s = useSettings();
  const [listening, setListening] = useState(false);
  return (
    <div>
      <div className="text-sm font-semibold mb-1">{label}</div>
      <button
        type="button"
        onClick={() => setListening(true)}
        onBlur={() => setListening(false)}
        onContextMenu={e => { e.preventDefault(); upd('controls', { keys: { ...s.controls.keys, [action]: '' } }); }}
        onKeyDown={e => {
          if (!listening) return;
          e.preventDefault(); e.stopPropagation();
          if (e.key === 'Escape') upd('controls', { keys: { ...s.controls.keys, [action]: '' } });
          else if (!['Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) upd('controls', { keys: { ...s.controls.keys, [action]: e.key.length === 1 ? e.key.toLowerCase() : e.key } });
          setListening(false);
        }}
        className={fieldCls + ' text-left font-mono ' + (listening ? 'border-[#fb7c37] text-[#fb7c37]' : '')}
      >
        {listening ? 'Press a key…' : keyLabel(s.controls.keys[action])}
      </button>
    </div>
  );
}

function ControlsTab() {
  const s = useSettings();
  const [sub, setSub] = useState<'mk' | 'touch'>('mk');
  const c = s.controls;
  return (
    <div>
      <Seg value={sub} options={[['mk', 'Mouse & Keyboard'], ['touch', 'Touchscreen']]} onChange={setSub} />
      {sub === 'mk' ? (
        <div className="mt-3">
          <Check2 checked={c.moveOnEdge} onChange={v => upd('controls', { moveOnEdge: v })} label="Move on edge" hint="Move camera when dragging a piece near edge of the screen." />
          <Check2 checked={c.toggleMode} onChange={v => upd('controls', { toggleMode: v })} label="Toggle mode" hint="When enabled, actions that normally require pressing and holding (e.g., dragging) can instead be performed with a single click or key press." />
          <Divider>Mouse buttons</Divider>
          <Field label="Move around"><SelectBox value={c.panButton} options={BUTTONS} onChange={v => upd('controls', { panButton: v })} /></Field>
          <Field label="Pick a piece"><SelectBox value={c.pickButton} options={BUTTONS} onChange={v => upd('controls', { pickButton: v })} /></Field>
          <Field label="Rotate a piece" hint="Works only in hard mode puzzles. Click a piece without dragging it to turn it."><SelectBox value={c.rotateButton} options={BUTTONS} onChange={v => upd('controls', { rotateButton: v })} /></Field>
          <Field label="Pocket a piece" hint="Max 10 pieces. Put a piece in a pocket by clicking on it with this button and click on empty space to place it. Hold the button down to mass-pick pieces."><SelectBox value={c.pocketButton} options={BUTTONS} onChange={v => upd('controls', { pocketButton: v })} /></Field>
          <Field label="Zoom speed">
            <Range value={c.zoomSpeed} min={0.25} max={2.5} step={0.05} onChange={v => upd('controls', { zoomSpeed: v })} ticks={[0.25, 1, 1.75, 2.5]} format={v => `${v}×`} />
          </Field>
          <Divider>Modifiers</Divider>
          <Field label="Pocket drop mode" hint="Drop a piece from a pocket even when hovering over another piece."><SelectBox value={c.pocketDropMod} options={MODS} onChange={v => upd('controls', { pocketDropMod: v })} /></Field>
          <Field label="Faster movement" hint="Makes movement with hotkeys faster."><SelectBox value={c.fasterMod} options={MODS} onChange={v => upd('controls', { fasterMod: v })} /></Field>
          <Field label="Force organize or shuffle" hint="Organize or shuffle pieces without a confirmation modal when using a hotkey."><SelectBox value={c.forceMod} options={MODS} onChange={v => upd('controls', { forceMod: v })} /></Field>
          <Divider>Hotkeys</Divider>
          <p className="text-sm text-center text-[#d8cde0] mb-3">Click on a field and then press a key to bind it. Escape or right click removes the binding.</p>
          <fieldset className="border border-white/15 rounded-lg p-4 mb-4">
            <legend className="px-1 text-sm">Movement</legend>
            <div className="grid sm:grid-cols-2 gap-3">{KEY_ACTIONS.movement.map(([a, l]) => <KeyField key={a} action={a} label={l} />)}</div>
          </fieldset>
          <fieldset className="border border-white/15 rounded-lg p-4">
            <legend className="px-1 text-sm">Actions</legend>
            <div className="grid sm:grid-cols-2 gap-3">{KEY_ACTIONS.actions.map(([a, l]) => <KeyField key={a} action={a} label={l} />)}</div>
          </fieldset>
          <div className="mt-4 flex justify-end"><button type="button" className={ghostBtn} onClick={() => resetSettings('controls')}>Reset controls</button></div>
        </div>
      ) : (
        <div className="mt-3">
          <Check2 checked={s.touch.dragPiecesOneFinger} onChange={v => upd('touch', { dragPiecesOneFinger: v })} label="Drag pieces with one finger" hint="Turn off to make one finger always move the camera." />
          <Check2 checked={s.touch.doubleTapRotate} onChange={v => upd('touch', { doubleTapRotate: v })} label="Double-tap to rotate" hint="Works only in hard mode puzzles." />
          <Check2 checked={s.touch.longPressPocket} onChange={v => upd('touch', { longPressPocket: v })} label="Long-press to pocket" hint="Hold a piece for half a second to put it in your pocket, then tap empty space to place it." />
          <div className="mt-4 text-sm text-[#a99bb3] space-y-1">
            <p>• Pinch with two fingers to zoom, drag with two fingers to move around.</p>
            <p>• Drag empty space with one finger to move around.</p>
          </div>
        </div>
      )}
    </div>
  );
}

function SoundTab() {
  const s = useSettings();
  return (
    <div>
      <Divider>Volume</Divider>
      <div className="space-y-5">
        <Range label={`Puzzle pieces and party poppers (${pct(s.sound.pieces)})`} value={s.sound.pieces} min={0} max={1} onChange={v => upd('sound', { pieces: v })} ticks={pctTicks} format={pct} />
        <Range label={`Other players connecting pieces (${pct(s.sound.others)})`} value={s.sound.others} min={0} max={1} onChange={v => upd('sound', { others: v })} ticks={pctTicks} format={pct} />
        <Range label={`Player chat messages (${pct(s.sound.chat)})`} value={s.sound.chat} min={0} max={1} onChange={v => upd('sound', { chat: v })} ticks={pctTicks} format={pct} />
      </div>
    </div>
  );
}

function PlayersTab({ engine }: { engine: PuzzleEngine | null }) {
  const s = useSettings();
  const p = s.players;
  return (
    <div>
      <Divider>You</Divider>
      <ProfileEditor onChange={() => engine?.updateProfile()} />
      <Divider>Other players</Divider>
      <Field label="Size" hint="Controls how large are other players' cursors">
        <SelectBox value={p.sizeMode} options={[['auto', 'Automatic — depends on a zoom level'], ['fixed', 'Fixed — always the same']]} onChange={v => upd('players', { sizeMode: v })} />
        <div className="mt-2"><Range value={p.size} min={0.5} max={1} onChange={v => upd('players', { size: v })} ticks={[0.5, 0.75, 1]} format={pct} disabled={p.sizeMode === 'auto'} /></div>
      </Field>
      <Field label="Opacity" hint="Controls how opaque are other players">
        <SelectBox value={p.opacityMode} options={[['static', 'Static — always the same'], ['dynamic', 'Dynamic — fades out when idle']]} onChange={v => upd('players', { opacityMode: v })} />
        <div className="mt-2"><Range value={p.opacity} min={0} max={1} onChange={v => upd('players', { opacity: v })} ticks={pctTicks} format={pct} /></div>
      </Field>
      <Field label="Usernames">
        <SelectBox value={p.usernames} options={[['always', 'Always visible'], ['moving', 'Only while moving'], ['never', 'Hidden']]} onChange={v => upd('players', { usernames: v })} />
      </Field>
      <Check2 checked={p.chatBubbles} onChange={v => upd('players', { chatBubbles: v })} label="Chat bubbles" hint="Show new chat messages above the sender's cursor." />
      <Check2 checked={p.showOwnCursor} onChange={v => upd('players', { showOwnCursor: v })} label="Use my custom cursor on my screen" hint="Replaces your normal mouse pointer with the cursor others see." />
    </div>
  );
}

function A11yTab() {
  const s = useSettings();
  const a = s.a11y;
  const chip = (on: boolean, label: string, key: 'outline' | 'shine' | 'enlarge') => (
    <button type="button" onClick={() => upd('a11y', { [key]: !on })}
      className={`inline-flex items-center gap-1 rounded-lg px-3 py-1 text-sm font-medium ${on ? 'bg-[#fb7c37] text-[#1b1019]' : 'bg-white/[0.06] text-[#d8cde0] border border-white/15'}`}>
      {on && <Check size={14} strokeWidth={3} />}{label}
    </button>
  );
  return (
    <div>
      <fieldset className="border border-white/15 rounded-lg p-4 mb-4">
        <legend className="px-1 text-sm">Highlight</legend>
        <Check2 checked={a.autoHighlight} onChange={v => upd('a11y', { autoHighlight: v })} label="Auto piece highlight" hint="Activates piece highlighting when puzzle is almost done, making it easier to find lost pieces." />
        <div className="text-sm mt-2 mb-1.5">Style</div>
        <div className="flex gap-2 flex-wrap">{chip(a.outline, 'Outline', 'outline')}{chip(a.shine, 'Shine', 'shine')}{chip(a.enlarge, 'Enlarge', 'enlarge')}</div>
      </fieldset>
      <fieldset className="border border-white/15 rounded-lg p-4 mb-3">
        <legend className="px-1 text-sm">Motion</legend>
        <Check2 checked={a.reducedMotion} onChange={v => upd('a11y', { reducedMotion: v })} label="Prefer reduced motion" hint="Disables smooth zoom and all animations." />
        <Check2 checked={a.confetti} onChange={v => upd('a11y', { confetti: v })} label="Confetti" hint="Enables party poppers to celebrate puzzle completion!" />
      </fieldset>
      <Check2 checked={a.hideCursorDrag} onChange={v => upd('a11y', { hideCursorDrag: v })} label="Hide cursor when dragging a piece" />
      <Check2 checked={a.shadows} onChange={v => upd('a11y', { shadows: v })} label="Enable piece shadows" />
      <ul className="mt-3 text-sm text-[#d8cde0] list-disc pl-5">
        <li>If you experience <span className="text-[#fb7c37] font-medium">wrist pain</span>, consider enabling toggle mode in "Controls" tab.</li>
      </ul>
    </div>
  );
}

function RoomTab({ engine, onClose }: { engine: PuzzleEngine | null; onClose: () => void }) {
  const meta = engine?.meta;
  const mod = !!engine?.isMod;
  const [name, setName] = useState(meta?.name || '');
  const [limit, setLimit] = useState(String(meta?.maxPlayers ?? 10));
  const [password, setPassword] = useState(meta?.password || '');
  const [showPw, setShowPw] = useState(false);
  const [regOnly, setRegOnly] = useState(!!meta?.registeredOnly);
  const [mystery, setMystery] = useState(!!meta?.mystery);
  const [visibility, setVisibility] = useState<'public' | 'unlisted' | 'group'>(meta?.visibility || 'public');
  const [saved, setSaved] = useState(false);
  const [confirm, setConfirm] = useState<'restart' | 'delete' | null>(null);
  useEffect(() => { setSaved(false); }, [name, limit, password, regOnly, mystery, visibility]);
  if (!meta) return null;
  if (!mod) {
    return (
      <div className="space-y-2 text-sm">
        <p className="text-[#a99bb3]">Only the puzzle owner can change room settings.</p>
        <div className="grid grid-cols-2 gap-2">
          <Info k="Player limit" v={`${meta.maxPlayers} players`} />
          <Info k="Password" v={meta.hasPassword ? 'Yes' : 'No'} />
          <Info k="Registered only" v={meta.registeredOnly ? 'Yes' : 'No'} />
          <Info k="Mode" v={meta.hard ? 'Hard (rotation)' : 'Normal'} />
          <Info k="Visibility" v={meta.visibility === 'public' ? 'Public' : meta.visibility === 'unlisted' ? 'Link only' : `Group: ${meta.groupName || ''}`} />
          <Info k="Mystery" v={meta.mystery ? 'Yes, no preview' : 'No'} />
        </div>
      </div>
    );
  }
  const save = () => {
    engine!.mod('settings', { s: { name, maxPlayers: Number(limit) || 1, password, registeredOnly: regOnly, mystery, visibility } });
    setSaved(true);
  };
  return (
    <div>
      <Field label="Puzzle name"><input className={fieldCls} value={name} maxLength={60} onChange={e => setName(e.target.value)} /></Field>
      <Field label="Player limit" hint="Minimum 1 player, maximum 30 players">
        <input className={fieldCls} type="number" min={1} max={30} value={limit} onChange={e => setLimit(e.target.value)} />
      </Field>
      <Field label="Room password" hint="Won't be required for those who have already participated.">
        <div className="relative">
          <input className={fieldCls + ' pr-10'} type={showPw ? 'text' : 'password'} value={password} maxLength={40} onChange={e => setPassword(e.target.value)} placeholder="No password" />
          <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-2 top-1/2 -translate-y-1/2 text-[#a99bb3] hover:text-white p-1">{showPw ? <EyeOff size={16} /> : <Eye size={16} />}</button>
        </div>
      </Field>
      <Field label="Who can find it">
        <SelectBox value={visibility} onChange={setVisibility} options={[['public', 'Public — listed in the lobby'], ['unlisted', 'Link only — not listed'], ...(meta.groupId ? [['group', `Group only — ${meta.groupName || 'group members'}`] as ['group', string]] : [])]} />
      </Field>
      <Check2 checked={regOnly} onChange={setRegOnly} label="Allow only registered users" />
      <Check2 checked={mystery} onChange={setMystery} label="Mystery puzzle" hint="Turns off the puzzle preview for everyone." />
      <div className="flex items-center justify-end gap-3 mt-4">
        {saved && <span className="text-sm text-emerald-300">Saved</span>}
        <button type="button" className={primaryBtn} onClick={save}>Save room settings</button>
      </div>
      <Divider>Danger zone</Divider>
      {confirm ? (
        <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-3 text-sm">
          <p className="mb-3">{confirm === 'restart' ? 'Break the puzzle apart and scatter every piece again? Progress and stats reset for everyone.' : 'Delete this puzzle for everyone? This can\'t be undone.'}</p>
          <div className="flex gap-2 justify-end">
            <button type="button" className={ghostBtn} onClick={() => setConfirm(null)}>Cancel</button>
            <button type="button" className={dangerBtn} onClick={() => { engine!.mod(confirm); setConfirm(null); onClose(); }}>{confirm === 'restart' ? 'Restart puzzle' : 'Delete puzzle'}</button>
          </div>
        </div>
      ) : (
        <div className="flex gap-2 flex-wrap">
          <button type="button" className={dangerBtn} onClick={() => setConfirm('restart')}>Restart puzzle</button>
          <button type="button" className={dangerBtn} onClick={() => setConfirm('delete')}>Delete puzzle</button>
        </div>
      )}
    </div>
  );
}

function Info({ k, v }: { k: string; v: string }) {
  return <div className="rounded-lg bg-white/[0.04] border border-white/10 px-3 py-2"><div className="text-xs text-[#a99bb3]">{k}</div><div>{v}</div></div>;
}

function PerfTab() {
  const s = useSettings();
  const p = s.perf;
  return (
    <div>
      <Field label="Prefer distinct shapes" hint={'Disabling distinct shapes makes every piece the same shape, which looks tidier and draws slightly faster. "Automatic" turns them off for puzzles larger than 1,000 pieces.'}>
        <Seg value={p.distinct} options={[['never', 'Never'], ['auto', 'Automatic'], ['always', 'Always']]} onChange={v => upd('perf', { distinct: v })} />
      </Field>
      <Field label="Texture quality" hint={'Lower quality uses less memory, with a small trade-off in sharpness when zoomed in. "Automatic" uses low quality for puzzles over 700 pieces.'}>
        <Seg value={p.quality} options={[['low', 'Low'], ['auto', 'Automatic'], ['high', 'High']]} onChange={v => upd('perf', { quality: v })} />
      </Field>
      <Field label="Frame rate limit" hint="Capping the frame rate saves battery on laptops.">
        <Seg value={p.fpsCap} options={[[0, 'Unlimited'], [60, '60 FPS'], [30, '30 FPS']]} onChange={v => upd('perf', { fpsCap: v })} />
      </Field>
      <Check2 checked={p.lowLatency} onChange={v => upd('perf', { lowLatency: v })} label="Low latency (experimental!)" hint="Removes latency when moving pieces or panning/zooming, but may cause tearing on some screens." />
      <Check2 checked={p.debug} onChange={v => upd('perf', { debug: v })} label="Show debug info" hint="Displays some performance-related data" />
    </div>
  );
}

export default function SettingsModal({ engine, onClose, initialTab = 'controls' }: { engine: PuzzleEngine | null; onClose: () => void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  return (
    <Modal title="Settings" onClose={onClose} width="max-w-2xl">
      <div className="flex gap-1 overflow-x-auto border-b border-white/15 mb-4 -mx-1 px-1">
        {TABS.map(([t, l]) => (
          <button key={t} type="button" onClick={() => setTab(t)}
            className={`px-4 py-2 text-sm whitespace-nowrap border-b-2 -mb-px transition-colors ${tab === t ? 'border-[#fb7c37] text-white' : 'border-transparent text-[#c9bdd2] hover:text-white'}`}>
            {l}
          </button>
        ))}
      </div>
      {tab === 'controls' && <ControlsTab />}
      {tab === 'sound' && <SoundTab />}
      {tab === 'players' && <PlayersTab engine={engine} />}
      {tab === 'a11y' && <A11yTab />}
      {tab === 'room' && <RoomTab engine={engine} onClose={onClose} />}
      {tab === 'perf' && <PerfTab />}
    </Modal>
  );
}
