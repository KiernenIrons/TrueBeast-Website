// Generated: the sound library in public/sounds/puzzle (all free to use; credits per pack).
// A sound id is "<pack>/<name>", optionally "@<rate>" for a pitched variant (e.g. a higher party horn).
export const SOUND_PACKS: Record<string, { label: string; credit: string; files: string[]; variants?: Record<string, [string, number][]> }> = {
  party: {
    label: "Celebration",
    credit: "Party blower: public domain (Wikimedia Commons). Kazoo: NoiseCollector, CC BY 3.0. Others CC0 (OpenGameArt).",
    files: ["party_horn.ogg","kazoo.wav","pop1.ogg","pop2.ogg","pop3.ogg","balloon_pop.ogg","fanfare.ogg","win_jingle.wav"],
    variants: { party_horn: [["high", 1.25], ["low", 0.85]], kazoo: [["high", 1.3]] },
  },
  cards: {
    label: "Card snaps",
    credit: "CC0 (OpenGameArt, Cockatrice sounds)",
    files: ["tap.wav","untap.wav","playcard.wav","draw.wav","passturn.wav","shuffle.wav"],
  },
  switches: {
    label: "Clicks & switches",
    credit: "CC0 (OpenGameArt)",
    files: ["click_01.ogg","click_02.ogg","click_03.ogg","click_04.ogg","click_05.ogg","click_06.ogg","click_07.ogg","click_08.ogg","click_09.ogg","click_10.ogg","click_single.wav"],
  },
  clips: {
    label: "Clickety clips",
    credit: "CC0 (OpenGameArt, \"87 Clickety Clips\")",
    files: ["clip_1.wav","clip_2.wav","clip_3.wav","clip_4.wav","clip_8.wav","clip_10.wav","clip_12.wav","clip_15.wav","clip_17.wav","clip_18.wav","clip_19.wav","clip_20.wav","clip_21.wav","clip_24.wav","clip_26.wav","clip_27.wav","clip_28.wav","clip_29.wav","clip_30.wav","clip_31.wav","clip_32.wav","clip_33.wav","clip_34.wav","clip_37.wav","clip_46.wav","clip_48.wav","clip_49.wav","clip_50.wav","clip_51.wav","clip_53.wav","clip_54.wav","clip_55.wav","clip_56.wav","clip_57.wav","clip_60.wav","clip_62.wav","clip_63.wav","clip_64.wav","clip_70.wav","clip_71.wav","clip_72.wav","clip_74.wav","clip_75.wav","clip_77.wav","clip_78.wav","clip_79.wav","clip_80.wav","clip_81.wav","clip_82.wav","clip_83.wav","clip_84.wav","clip_85.wav","clip_86.wav","clip_87.wav"],
  },
  buttons: {
    label: "Button clicks",
    credit: "jalastram, CC BY 3.0 (OpenGameArt)",
    files: ["button_01.mp3","button_03.mp3","button_04.mp3","button_05.mp3","button_12.mp3","button_20.mp3","button_22.mp3","button_25.mp3","button_28.mp3","button_31.mp3","button_32.mp3","button_33.mp3","button_34.mp3","button_35.mp3","button_36.mp3","button_37.mp3","button_38.mp3","button_44.mp3","button_46.mp3","button_47.mp3","button_48.mp3","button_50.mp3","button_55.mp3","button_56.mp3","button_57.mp3","button_67.mp3","button_68.mp3","button_72.mp3","button_73.mp3","button_74.mp3","button_75.mp3","button_77.mp3","button_80.mp3","button_81.mp3","button_89.mp3","button_92.mp3","button_98.mp3","button_99.mp3"],
  },
  interface: {
    label: "Kenney interface",
    credit: "Kenney (kenney.nl), CC0",
    files: ["bong_001.ogg","click_001.ogg","click_002.ogg","click_003.ogg","click_004.ogg","click_005.ogg","confirmation_001.ogg","confirmation_002.ogg","confirmation_003.ogg","confirmation_004.ogg","drop_001.ogg","drop_002.ogg","drop_003.ogg","drop_004.ogg","glass_001.ogg","glass_002.ogg","glass_003.ogg","glass_004.ogg","glass_005.ogg","glass_006.ogg","pluck_001.ogg","pluck_002.ogg","select_001.ogg","select_002.ogg","select_003.ogg","select_004.ogg","select_005.ogg","select_006.ogg","select_007.ogg","select_008.ogg","switch_001.ogg","switch_002.ogg","switch_003.ogg","switch_004.ogg","switch_005.ogg","switch_006.ogg","switch_007.ogg","tick_001.ogg","tick_002.ogg","tick_004.ogg","toggle_001.ogg","toggle_002.ogg","toggle_003.ogg","toggle_004.ogg"],
  },
  ui: {
    label: "Kenney switches",
    credit: "Kenney (kenney.nl), CC0",
    files: ["click1.wav","click2.wav","click3.wav","click4.wav","click5.wav","mouseclick1.wav","mouserelease1.wav","switch1.wav","switch2.wav","switch3.wav","switch4.wav","switch5.wav","switch6.wav","switch7.wav","switch8.wav","switch9.wav","switch10.wav","switch11.wav","switch12.wav","switch13.wav","switch14.wav","switch15.wav","switch16.wav","switch17.wav","switch18.wav","switch19.wav","switch20.wav","switch21.wav","switch22.wav","switch23.wav","switch24.wav","switch25.wav","switch26.wav","switch27.wav","switch28.wav","switch29.wav","switch30.wav","switch31.wav","switch32.wav","switch33.wav","switch34.wav","switch35.wav","switch36.wav","switch37.wav","switch38.wav"],
  },
};

export type SoundPack = keyof typeof SOUND_PACKS;

function parse(id: string) {
  const [base, rate] = id.split('@');
  const [pack, name] = base.split('/');
  const p = SOUND_PACKS[pack];
  const file = p?.files.find(f => f.slice(0, f.lastIndexOf('.')) === name);
  return { pack, name, file, rate: rate ? Number(rate) : 1 };
}

export function soundUrl(id: string) {
  const { pack, file } = parse(id);
  return file ? `/sounds/puzzle/${pack}/${file}` : '';
}
export function soundRate(id: string) { return parse(id).rate || 1; }

export function isLibrarySound(id: string | undefined): id is string {
  if (!id) return false;
  const { pack, name, file, rate } = parse(id);
  if (!file) return false;
  return rate === 1 || !!SOUND_PACKS[pack].variants?.[name]?.some(v => v[1] === rate);
}

export function soundLabel(id: string) {
  if (id === 'synth') return 'Built-in click';
  const { pack, name, rate } = parse(id);
  const v = SOUND_PACKS[pack]?.variants?.[name]?.find(x => x[1] === rate);
  return name.replace(/_/g, ' ') + (v ? ` (${v[0]})` : '');
}

/** Every sound grouped by its name stem (click, switch, pop...), packs in display order. */
export function soundGroups(): { pack: string; label: string; credit: string; groups: [string, string[]][] }[] {
  return Object.entries(SOUND_PACKS).map(([pack, p]) => {
    const m = new Map<string, string[]>();
    for (const f of p.files) {
      const n = f.slice(0, f.lastIndexOf('.'));
      const g = pack === 'party' || pack === 'cards' ? '' : n.replace(/[_.-]?\d+$/, '');
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(`${pack}/${n}`);
      for (const [, r] of p.variants?.[n] || []) m.get(g)!.push(`${pack}/${n}@${r}`);
    }
    return { pack, label: p.label, credit: p.credit, groups: [...m.entries()] };
  });
}
