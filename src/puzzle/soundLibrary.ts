// Generated list of the CC0 game sounds in public/sounds/puzzle (both packs by Kenney, kenney.nl).
// id = "<pack>/<name>"; the picker page and sound.ts use it.
export const SOUND_PACKS = {
  interface: { label: 'Interface Sounds', ext: 'ogg', names: ['back_001','back_002','back_003','back_004','bong_001','click_001','click_002','click_003','click_004','click_005','close_001','close_002','close_003','close_004','confirmation_001','confirmation_002','confirmation_003','confirmation_004','drop_001','drop_002','drop_003','drop_004','error_001','error_002','error_003','error_004','error_005','error_006','error_007','error_008','glass_001','glass_002','glass_003','glass_004','glass_005','glass_006','glitch_001','glitch_002','glitch_003','glitch_004','maximize_001','maximize_002','maximize_003','maximize_004','maximize_005','maximize_006','maximize_007','maximize_008','maximize_009','minimize_001','minimize_002','minimize_003','minimize_004','minimize_005','minimize_006','minimize_007','minimize_008','minimize_009','open_001','open_002','open_003','open_004','pluck_001','pluck_002','question_001','question_002','question_003','question_004','scratch_001','scratch_002','scratch_003','scratch_004','scratch_005','scroll_001','scroll_002','scroll_003','scroll_004','scroll_005','select_001','select_002','select_003','select_004','select_005','select_006','select_007','select_008','switch_001','switch_002','switch_003','switch_004','switch_005','switch_006','switch_007','tick_001','tick_002','tick_004','toggle_001','toggle_002','toggle_003','toggle_004'] },
  ui: { label: 'UI Clicks & Switches', ext: 'wav', names: ['click1','click2','click3','click4','click5','mouseclick1','mouserelease1','rollover1','rollover2','rollover3','rollover4','rollover5','rollover6','switch1','switch2','switch3','switch4','switch5','switch6','switch7','switch8','switch9','switch10','switch11','switch12','switch13','switch14','switch15','switch16','switch17','switch18','switch19','switch20','switch21','switch22','switch23','switch24','switch25','switch26','switch27','switch28','switch29','switch30','switch31','switch32','switch33','switch34','switch35','switch36','switch37','switch38'] },
} as const;

export type SoundPack = keyof typeof SOUND_PACKS;

export function soundUrl(id: string) {
  const [pack, name] = id.split('/') as [SoundPack, string];
  const p = SOUND_PACKS[pack];
  return p ? `/sounds/puzzle/${pack}/${name}.${p.ext}` : '';
}

export function isLibrarySound(id: string | undefined): id is string {
  if (!id) return false;
  const [pack, name] = id.split('/') as [SoundPack, string];
  return !!SOUND_PACKS[pack] && (SOUND_PACKS[pack].names as readonly string[]).includes(name);
}

/** Every sound, grouped by the word before the number (click, drop, switch...). */
export function soundGroups(): { pack: SoundPack; label: string; groups: [string, string[]][] }[] {
  return (Object.keys(SOUND_PACKS) as SoundPack[]).map(pack => {
    const m = new Map<string, string[]>();
    for (const n of SOUND_PACKS[pack].names) {
      const g = n.replace(/[_-]?\d+$/, '');
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(`${pack}/${n}`);
    }
    return { pack, label: SOUND_PACKS[pack].label, groups: [...m.entries()] };
  });
}
