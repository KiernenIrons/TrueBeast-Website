// Sound library in public/sounds/puzzle: hand-picked game sounds from Mixkit (mixkit.co), used under the
// Mixkit Sound Effects Free License (fine in games, no credit needed; never offer the files on their own).
// A sound id is "<pack>/<name>", optionally "@<rate>" for a pitched variant.
export const SOUND_PACKS: Record<string, { label: string; credit: string; files: string[]; variants?: Record<string, [string, number][]> }> = {
  clicks: {
    label: "Clicks",
    credit: "Mixkit (mixkit.co), Mixkit Sound Effects Free License",
    files: ["classic_click.mp3","select_click.mp3","check_click.mp3","cool_interface_click.mp3","device_click.mp3","modern_select.mp3","retro_game_click.mp3","clear_mouse_click.mp3","plastic_bubble_click.mp3","gear_lock_tap.mp3","switch_tap.mp3","ball_tap.mp3","light_button.mp3","gaming_lock.mp3","hard_mouse_click.mp3","game_interface.mp3","option_select.mp3"],
  },
  pops: {
    label: "Pops",
    credit: "Mixkit (mixkit.co), Mixkit Sound Effects Free License",
    files: ["hard_pop_click.mp3","dry_pop.mp3","long_pop.mp3","silly_pop_cluster.mp3","egg_pop.mp3","cartoon_bubble_pop.mp3","balloon_pop.mp3","soap_bubble.mp3","message_pop.mp3","bubble_alert.mp3"],
  },
  wins: {
    label: "Little wins",
    credit: "Mixkit (mixkit.co), Mixkit Sound Effects Free License",
    files: ["coin.mp3","small_win.mp3","instant_win.mp3","bonus_earned.mp3","extra_bonus.mp3","win_notification.mp3","melodic_bonus.mp3","space_coin.mp3","quick_tone.mp3","confirmation_tone.mp3","hint_tone.mp3"],
  },
  party: {
    label: "Finish & party",
    credit: "Mixkit (mixkit.co), Mixkit Sound Effects Free License",
    files: ["happy_party_horn.mp3","party_trumpet.mp3","double_party_trumpet.mp3","single_party_trumpet.mp3","squeezy_party_trumpet.mp3","party_trumpet_horn.mp3","happy_crowd_cheer.mp3","party_crowd_cheer.mp3","level_completed.mp3","level_complete.mp3","video_game_win.mp3","achievement_completed.mp3","achievement_bell.mp3","horn_fanfare.mp3"],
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
      const g = '';
      if (!m.has(g)) m.set(g, []);
      m.get(g)!.push(`${pack}/${n}`);
      for (const [, r] of p.variants?.[n] || []) m.get(g)!.push(`${pack}/${n}@${r}`);
    }
    return { pack, label: p.label, credit: p.credit, groups: [...m.entries()] };
  });
}
