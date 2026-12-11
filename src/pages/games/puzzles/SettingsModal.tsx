import { useEffect, useState } from 'react';
import { Eye, EyeOff, Check, Mouse, Volume2, UserRound, Accessibility, DoorOpen, Gauge, Play } from 'lucide-react';
import type { ReactNode } from 'react';
import { playSound, type PuzzleSound } from '@/puzzle/sound';
import {
  useSettings, setSettings, resetSettings, KEY_ACTIONS, keyLabel,
  type MouseButton, type Modifier, type KeyAction, type PuzzleSettings,
} from '@/puzzle/settings';
import type { PuzzleEngine } from '@/puzzle/engine';
import { Modal, Check2, Seg, Range, SelectBox, Divider, Field, Card, ProfileEditor, fieldCls, primaryBtn, dangerBtn, ghostBtn } from './ui';

type Tab = 'controls' | 'sound' | 'players' | 'a11y' | 'room' | 'perf';
const TABS: [Tab, string, string, ReactNode][] = [
  ['players', 'You & others', 'Name, cursor, other players', <UserRound size={17} />],
  ['controls', 'Controls', 'Mouse, keys, touch', <Mouse size={17} />],
  ['sound', 'Sound', 'Clicks and chat', <Volume2 size={17} />],
  ['a11y', 'Comfort', 'Finding pieces, motion', <Accessibility size={17} />],
  ['room', 'Table', 'Host settings', <DoorOpen size={17} />],
  ['perf', 'Graphics', 'Speed and quality', <Gauge size={17} />],
];
const BUTTONS: [MouseButton, string][] = [['left', 'Left click'], ['middle', 'Middle click (wheel)'], ['right', 'Right click'], ['none', 'Off']];
const MODS: [Modifier, string][] = [['shift', 'Shift'], ['ctrl', 'Ctrl'], ['alt', 'Alt'], ['none', 'Off']];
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
      <div className="text-xs font-semibold text-[#c5b1bf] mb-1">{label}</div>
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

function ControlsTab({ engine }: { engine: PuzzleEngine | null }) {
  const s = useSettings();
  const [sub, setSub] = useState<'mk' | 'touch'>('mk');
  const c = s.controls;
  return (
    <div>
      <Seg value={sub} options={[['mk', 'Mouse & keys'], ['touch', 'Phone & tablet']]} onChange={setSub} />
      {sub === 'mk' ? (
        <div className="mt-4">
          <Card>
            <Check2 checked={c.toggleMode} onChange={v => upd('controls', { toggleMode: v })} label="Click to grab" hint="Click once to pick a piece up and again to put it down, so you never have to hold a button." />
            <Check2 checked={c.moveOnEdge} onChange={v => upd('controls', { moveOnEdge: v })} label="Edge scrolling" hint="Carry a piece to the side of the screen and the table slides along with you." />
          </Card>
          <Divider>Buttons</Divider>
          <div className="grid sm:grid-cols-2 gap-x-4">
            <Field label="Pan the table"><SelectBox value={c.panButton} options={BUTTONS} onChange={v => upd('controls', { panButton: v })} /></Field>
            <Field label="Grab pieces"><SelectBox value={c.pickButton} options={BUTTONS} onChange={v => upd('controls', { pickButton: v })} /></Field>
            <Field label="Turn pieces" hint="Hard mode only. Click without moving to turn a quarter."><SelectBox value={c.rotateButton} options={BUTTONS} onChange={v => upd('controls', { rotateButton: v })} /></Field>
            <Field label="Pocket pieces" hint={`Carry up to ${engine?.pocketMax ?? 5}. Hold the button to sweep up several.`}><SelectBox value={c.pocketButton} options={BUTTONS} onChange={v => upd('controls', { pocketButton: v })} /></Field>
          </div>
          <Field label="Scroll zoom speed">
            <Range value={c.zoomSpeed} min={0.25} max={2.5} step={0.05} onChange={v => upd('controls', { zoomSpeed: v })} ticks={[0.25, 1, 1.75, 2.5]} format={v => `${v}×`} />
          </Field>
          <Divider>Hold keys</Divider>
          <div className="grid sm:grid-cols-3 gap-x-4">
            <Field label="Drop onto pieces" hint="Put a pocket piece down even over other pieces."><SelectBox value={c.pocketDropMod} options={MODS} onChange={v => upd('controls', { pocketDropMod: v })} /></Field>
            <Field label="Speed boost" hint="Faster panning with the keyboard."><SelectBox value={c.fasterMod} options={MODS} onChange={v => upd('controls', { fasterMod: v })} /></Field>
            <Field label="Skip the check" hint="Sort or scatter hotkeys run straight away."><SelectBox value={c.forceMod} options={MODS} onChange={v => upd('controls', { forceMod: v })} /></Field>
          </div>
          <Divider>Keys</Divider>
          <p className="text-xs text-[#a6909f] mb-3">Click a box and press a key. Esc or right-click clears it.</p>
          <Card className="!py-3 mb-3">
            <div className="tb-display text-[13px] tracking-[0.12em] text-[#fb7c37] mb-2">Getting around</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{KEY_ACTIONS.movement.map(([a, l]) => <KeyField key={a} action={a} label={l} />)}</div>
          </Card>
          <Card className="!py-3">
            <div className="tb-display text-[13px] tracking-[0.12em] text-[#fb7c37] mb-2">Actions</div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">{KEY_ACTIONS.actions.map(([a, l]) => <KeyField key={a} action={a} label={l} />)}</div>
          </Card>
          <div className="mt-4 flex justify-end"><button type="button" className={ghostBtn} onClick={() => resetSettings('controls')}>Back to defaults</button></div>
        </div>
      ) : (
        <div className="mt-4">
          <Card>
            <Check2 checked={s.touch.dragPiecesOneFinger} onChange={v => upd('touch', { dragPiecesOneFinger: v })} label="One finger moves pieces" hint="Off: one finger always pans the table instead." />
            <Check2 checked={s.touch.doubleTapRotate} onChange={v => upd('touch', { doubleTapRotate: v })} label="Double-tap to turn" hint="Hard mode only." />
            <Check2 checked={s.touch.longPressPocket} onChange={v => upd('touch', { longPressPocket: v })} label="Press and hold to pocket" hint="Hold a piece for half a second to carry it, then tap open table to put pieces down one at a time." />
          </Card>
          <p className="mt-3 text-xs text-[#a6909f]">Pinch to zoom. Drag open table, or use two fingers, to pan.</p>
        </div>
      )}
    </div>
  );
}

function SoundRow({ label, value, onChange, test }: { label: string; value: number; onChange: (v: number) => void; test: PuzzleSound[] }) {
  return (
    <Card className="!py-3">
      <div className="flex items-center gap-3 mb-1.5">
        <span className="text-sm font-semibold flex-1">{label}</span>
        <span className="tb-display text-[#fb7c37] text-base tabular-nums w-11 text-right">{pct(value)}</span>
        <button type="button" title="Play a sample" onClick={() => test.forEach((k, i) => setTimeout(() => playSound(k, label !== 'Other players'), i * 260))}
          className="h-7 w-7 rounded-full bg-white/[0.07] hover:bg-[#fb7c37] hover:text-[#1a0c08] flex items-center justify-center transition-colors"><Play size={12} /></button>
      </div>
      <Range value={value} min={0} max={1} onChange={onChange} />
    </Card>
  );
}

function SoundTab() {
  const s = useSettings();
  return (
    <div className="space-y-2.5">
      <div className="flex items-center gap-3 rounded-2xl border border-[#fb7c37]/30 bg-[#fb7c37]/10 px-4 py-3 mb-1">
        <span className="text-sm flex-1">Want different sounds? Pick a sound for each action and tune it by ear.</span>
        <a href="/games/puzzles/sounds" target="_blank" rel="noreferrer" className={primaryBtn + ' !py-1.5 text-xs shrink-0'}>Choose sounds</a>
      </div>
      <SoundRow label="Your pieces" value={s.sound.pieces} onChange={v => upd('sound', { pieces: v })} test={['snap']} />
      <SoundRow label="Other players" value={s.sound.others} onChange={v => upd('sound', { others: v })} test={['snap']} />
      <SoundRow label="Chat and joins" value={s.sound.chat} onChange={v => upd('sound', { chat: v })} test={['chat']} />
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
      <Divider>Everyone else</Divider>
      <div className="grid sm:grid-cols-2 gap-x-4">
        <Field label="Cursor size">
          <Seg value={p.sizeMode} options={[['auto', 'Scales with zoom'], ['fixed', 'Fixed']]} onChange={v => upd('players', { sizeMode: v })} />
          <div className="mt-2"><Range value={p.size} min={0.5} max={1} onChange={v => upd('players', { size: v })} ticks={[0.5, 0.75, 1]} format={pct} disabled={p.sizeMode === 'auto'} /></div>
        </Field>
        <Field label="Cursor visibility">
          <Seg value={p.opacityMode} options={[['static', 'Always on'], ['dynamic', 'Fade when idle']]} onChange={v => upd('players', { opacityMode: v })} />
          <div className="mt-2"><Range value={p.opacity} min={0} max={1} onChange={v => upd('players', { opacity: v })} ticks={pctTicks} format={pct} /></div>
        </Field>
      </div>
      <Field label="Name tags">
        <Seg value={p.usernames} options={[['always', 'Always'], ['moving', 'While moving'], ['never', 'Never']]} onChange={v => upd('players', { usernames: v })} />
      </Field>
      <Card>
        <Check2 checked={p.chatBubbles} onChange={v => upd('players', { chatBubbles: v })} label="Chat bubbles" hint="New messages pop up next to the sender's cursor." />
        <Check2 checked={p.showOwnCursor} onChange={v => upd('players', { showOwnCursor: v })} label="Show my cursor to me too" hint="Swap your normal mouse pointer for the one everyone else sees." />
      </Card>
    </div>
  );
}

function A11yTab() {
  const s = useSettings();
  const a = s.a11y;
  const chip = (on: boolean, label: string, key: 'outline' | 'shine' | 'enlarge') => (
    <button type="button" onClick={() => upd('a11y', { [key]: !on })}
      className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-sm font-semibold transition-all ${on ? 'bg-[#fb7c37] text-[#1a0c08] shadow-[0_0_12px_-2px_rgba(251,124,55,0.7)]' : 'bg-white/[0.06] text-[#c5b1bf] hover:bg-white/10'}`}>
      {on && <Check size={13} strokeWidth={3} />}{label}
    </button>
  );
  return (
    <div>
      <Divider>Finding pieces</Divider>
      <Card className="!pb-3">
        <Check2 checked={a.autoHighlight} onChange={v => upd('a11y', { autoHighlight: v })} label="Auto spotlight" hint="Switches the spotlight on by itself for the last 5 pieces." />
        <div className="text-xs font-semibold text-[#c5b1bf] mt-2 mb-2">Spotlight style</div>
        <div className="flex gap-2 flex-wrap">{chip(a.outline, 'Outline', 'outline')}{chip(a.shine, 'Shimmer', 'shine')}{chip(a.enlarge, 'Bigger', 'enlarge')}</div>
      </Card>
      <Divider>Motion & look</Divider>
      <Card>
        <Check2 checked={a.reducedMotion} onChange={v => upd('a11y', { reducedMotion: v })} label="Reduce motion" hint="No smooth zooming and no animations." />
        <Check2 checked={a.confetti} onChange={v => upd('a11y', { confetti: v })} label="Confetti" hint="A burst of confetti when the last piece goes in." />
        <Check2 checked={a.shadows} onChange={v => upd('a11y', { shadows: v })} label="Piece shadows" />
        <Check2 checked={a.hideCursorDrag} onChange={v => upd('a11y', { hideCursorDrag: v })} label="Hide my pointer while carrying" />
      </Card>
      <p className="mt-3 text-xs text-[#a6909f]">Long session? <span className="text-[#fb7c37] font-semibold">Click to grab</span> under Controls means you never have to hold a button down.</p>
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
        <p className="text-[#a6909f]">Only the host can change these.</p>
        <div className="grid grid-cols-2 gap-2">
          <Info k="Player limit" v={`${meta.maxPlayers} players`} />
          <Info k="Password" v={meta.hasPassword ? 'Yes' : 'No'} />
          <Info k="Accounts only" v={meta.registeredOnly ? 'Yes' : 'No'} />
          <Info k="Mode" v={meta.hard ? 'Hard (pieces turn)' : 'Normal'} />
          <Info k="Visibility" v={meta.visibility === 'public' ? 'Public' : meta.visibility === 'unlisted' ? 'Link only' : `Group: ${meta.groupName || ''}`} />
          <Info k="Mystery" v={meta.mystery ? 'Yes, no picture' : 'No'} />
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
      <div className="grid sm:grid-cols-2 gap-x-4">
      <Field label="Seats" hint="Between 1 and 30 players.">
        <input className={fieldCls} type="number" min={1} max={30} value={limit} onChange={e => setLimit(e.target.value)} />
      </Field>
      <Field label="Password" hint="Anyone who's already played here skips it.">
        <div className="relative">
          <input className={fieldCls + ' pr-10'} type={showPw ? 'text' : 'password'} value={password} maxLength={40} onChange={e => setPassword(e.target.value)} placeholder="No password" />
          <button type="button" onClick={() => setShowPw(!showPw)} className="absolute right-2 top-1/2 -translate-y-1/2 text-[#a99bb3] hover:text-white p-1">{showPw ? <EyeOff size={16} /> : <Eye size={16} />}</button>
        </div>
      </Field>
      </div>
      <Field label="Who can find it">
        <SelectBox value={visibility} onChange={setVisibility} options={[['public', 'Everyone (shown in the lobby)'], ['unlisted', 'Only people with the link'], ...(meta.groupId ? [['group', `Only ${meta.groupName || 'group'} members`] as ['group', string]] : [])]} />
      </Field>
      <Card>
        <Check2 checked={regOnly} onChange={setRegOnly} label="TrueBeast accounts only" hint="Guests can't join. Only signed-in players." />
        <Check2 checked={mystery} onChange={setMystery} label="Mystery puzzle" hint="Nobody gets to see the picture." />
      </Card>
      <div className="flex items-center justify-end gap-3 mt-4">
        {saved && <span className="text-sm text-emerald-300">Saved</span>}
        <button type="button" className={primaryBtn} onClick={save}>Save changes</button>
      </div>
      <Divider>Reset or remove</Divider>
      {confirm ? (
        <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-3 text-sm">
          <p className="mb-3">{confirm === 'restart' ? 'Break it all apart and scatter the pieces again? Progress and scores reset for everyone.' : 'Delete this puzzle for everyone? There\'s no undo.'}</p>
          <div className="flex gap-2 justify-end">
            <button type="button" className={ghostBtn} onClick={() => setConfirm(null)}>Keep it</button>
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
  return <div className="rounded-xl bg-white/[0.04] border border-white/[0.07] px-3 py-2"><div className="text-[11px] font-semibold uppercase tracking-wider text-[#a6909f]">{k}</div><div className="font-medium">{v}</div></div>;
}

function PerfTab() {
  const s = useSettings();
  const p = s.perf;
  return (
    <div>
      <Field label="Piece shapes" hint="Varied shapes are easier to tell apart; uniform ones draw a little faster. Auto goes uniform above 1,000 pieces.">
        <Seg value={p.distinct} options={[['never', 'Uniform'], ['auto', 'Auto'], ['always', 'Varied']]} onChange={v => upd('perf', { distinct: v })} />
      </Field>
      <Field label="Image sharpness" hint="Lower saves memory on huge puzzles. Auto lowers it above 700 pieces.">
        <Seg value={p.quality} options={[['low', 'Lighter'], ['auto', 'Auto'], ['high', 'Sharpest']]} onChange={v => upd('perf', { quality: v })} />
      </Field>
      <Field label="Frame cap" hint="A lower cap saves laptop battery.">
        <Seg value={p.fpsCap} options={[[0, 'No cap'], [60, '60'], [30, '30']]} onChange={v => upd('perf', { fpsCap: v })} />
      </Field>
      <Card>
        <Check2 checked={p.lowLatency} onChange={v => upd('perf', { lowLatency: v })} label="Instant drawing (beta)" hint="Cuts a frame of delay when moving things around. Some screens may tear." />
        <Check2 checked={p.debug} onChange={v => upd('perf', { debug: v })} label="Stats overlay" hint="Shows frame rate and drawing numbers in the corner." />
      </Card>
    </div>
  );
}

export default function SettingsModal({ engine, onClose, initialTab = 'players' }: { engine: PuzzleEngine | null; onClose: () => void; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const cur = TABS.find(t => t[0] === tab)!;
  return (
    <Modal title="Settings" onClose={onClose} width="max-w-3xl" bare>
      <div className="flex flex-col sm:flex-row min-h-0 flex-1 border-t border-white/[0.06]">
        <nav className="flex sm:flex-col gap-1 p-2 sm:p-3 sm:w-56 shrink-0 overflow-x-auto sm:overflow-visible bg-black/20 sm:border-r border-white/[0.06]">
          {TABS.map(([t, l, sub, icon]) => (
            <button key={t} type="button" onClick={() => setTab(t)}
              className={`group flex items-center gap-2.5 rounded-xl px-2.5 py-2 text-left whitespace-nowrap transition-all ${tab === t ? 'bg-[#fb7c37]/15 text-white shadow-[inset_3px_0_0_#fb7c37]' : 'text-[#c5b1bf] hover:bg-white/[0.05] hover:text-white'}`}>
              <span className={`h-8 w-8 shrink-0 rounded-lg flex items-center justify-center ${tab === t ? 'bg-[#fb7c37] text-[#1a0c08]' : 'bg-white/[0.06] text-[#fb7c37]'}`}>{icon}</span>
              <span className="min-w-0">
                <span className="block text-sm font-semibold">{l}</span>
                <span className="hidden sm:block text-[11px] text-[#a6909f] truncate">{sub}</span>
              </span>
            </button>
          ))}
        </nav>
        <div className="flex-1 min-w-0 overflow-y-auto tb-scroll px-5 py-4 max-h-[calc(92vh-64px)]">
          <div className="tb-display text-[26px] text-white mb-3">{cur[1]}</div>
          {tab === 'controls' && <ControlsTab engine={engine} />}
          {tab === 'sound' && <SoundTab />}
          {tab === 'players' && <PlayersTab engine={engine} />}
          {tab === 'a11y' && <A11yTab />}
          {tab === 'room' && <RoomTab engine={engine} onClose={onClose} />}
          {tab === 'perf' && <PerfTab />}
        </div>
      </div>
    </Modal>
  );
}
