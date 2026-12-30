// New Year effect settings (Admin → Site Settings → New Year), stored in
// `siteSettings/public.newYear`. Everything has a default, so an empty doc works.

export type Preset = 'subtle' | 'balanced' | 'celebration';

export interface NewYearEffectToggles {
  fireworks: boolean; confetti: boolean; accumulation: boolean; cursor: boolean; streamers: boolean;
  lighting: boolean; countdown: boolean; midnight: boolean;
  /** interactive = click explosions, sparklers = the fuse round a hovered button. */
  interactive: boolean; doubleClick: boolean; clickConfetti: boolean; holdSparkle: boolean; cursorTrail: boolean; sparklers: boolean;
}

/** Multipliers (1 = normal), except the two particle maximums. */
export interface NewYearParams {
  intensity: number; fireworkRate: number; fireworkSize: number; fireworkBrightness: number;
  confettiRate: number; maxConfetti: number; maxSettled: number; confettiSize: number;
  gravity: number; wind: number; cursorForce: number; streamerRate: number; lifetime: number;
  clickSize: number; clickCount: number; sparkBrightness: number; sparkLife: number; trailLength: number;
}

export interface NewYearSettings {
  /** 'custom' once a slider has been moved. */
  preset: Preset | 'custom';
  effects: NewYearEffectToggles;
  params: NewYearParams;
  /** Changing this clears the confetti lying around for everyone who's on the site. */
  resetAt: number;
}

const BALANCED: NewYearParams = {
  intensity: 1, fireworkRate: 1, fireworkSize: 1, fireworkBrightness: 1,
  confettiRate: 1, maxConfetti: 200, maxSettled: 500, confettiSize: 1,
  gravity: 1, wind: 1, cursorForce: 1, streamerRate: 1, lifetime: 1,
  clickSize: 1, clickCount: 1, sparkBrightness: 1, sparkLife: 1, trailLength: 1,
};

export const PRESETS: Record<Preset, NewYearParams> = {
  subtle: { ...BALANCED, intensity: 0.6, fireworkRate: 0.6, fireworkSize: 0.8, fireworkBrightness: 0.75, confettiRate: 0.5, maxConfetti: 90, maxSettled: 220, streamerRate: 0.4, clickSize: 0.8, clickCount: 0.6, sparkBrightness: 0.8, trailLength: 0.7 },
  balanced: BALANCED,
  celebration: { ...BALANCED, intensity: 1.25, fireworkRate: 1.5, fireworkSize: 1.25, fireworkBrightness: 1.1, confettiRate: 1.7, maxConfetti: 280, maxSettled: 650, streamerRate: 1.6, clickSize: 1.2, clickCount: 1.4, trailLength: 1.3 },
};

/** Slider limits; saved values are clamped to these too. */
export const PARAM_RANGE: Record<keyof NewYearParams, [min: number, max: number, step: number]> = {
  intensity: [0.2, 1.5, 0.05], fireworkRate: [0.2, 2.5, 0.1], fireworkSize: [0.5, 1.6, 0.05], fireworkBrightness: [0.3, 1.3, 0.05],
  confettiRate: [0, 2.5, 0.1], maxConfetti: [20, 350, 10], maxSettled: [0, 800, 10], confettiSize: [0.6, 1.6, 0.05],
  gravity: [0.4, 2, 0.05], wind: [0, 3, 0.1], cursorForce: [0, 2.5, 0.1], streamerRate: [0, 3, 0.1], lifetime: [0.3, 2, 0.1],
  clickSize: [0.5, 2, 0.05], clickCount: [0.2, 2, 0.1], sparkBrightness: [0.3, 1.5, 0.05], sparkLife: [0.4, 2, 0.1], trailLength: [0.3, 2.5, 0.1],
};

export const DEFAULT_NEW_YEAR: NewYearSettings = {
  preset: 'balanced',
  effects: {
    fireworks: true, confetti: true, accumulation: true, cursor: true, streamers: true,
    lighting: true, countdown: true, midnight: true,
    interactive: true, doubleClick: true, clickConfetti: true, holdSparkle: true, cursorTrail: true, sparklers: true,
  },
  params: BALANCED,
  resetAt: 0,
};

/** Whatever is in the database → valid settings. */
export function readNewYear(raw: unknown): NewYearSettings {
  const d = (raw && typeof raw === 'object' ? raw : {}) as Partial<NewYearSettings>;
  const effects = { ...DEFAULT_NEW_YEAR.effects };
  for (const k of Object.keys(effects) as (keyof NewYearEffectToggles)[]) {
    if (typeof d.effects?.[k] === 'boolean') effects[k] = d.effects[k];
  }
  const preset = d.preset === 'custom' || (d.preset && d.preset in PRESETS) ? d.preset : 'balanced';
  // Sliders added since it was last saved follow the chosen preset.
  const params = { ...(preset === 'custom' ? BALANCED : PRESETS[preset]) };
  for (const k of Object.keys(params) as (keyof NewYearParams)[]) {
    const v = d.params?.[k];
    if (typeof v === 'number' && Number.isFinite(v)) params[k] = Math.min(PARAM_RANGE[k][1], Math.max(PARAM_RANGE[k][0], v));
  }
  return { preset, effects, params, resetAt: typeof d.resetAt === 'number' ? d.resetAt : 0 };
}
