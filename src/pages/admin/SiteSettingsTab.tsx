import { useEffect, useState } from 'react';
import { Snowflake, Heart, Moon } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { GlassCard } from '@/components/shared/GlassCard';
import { saveSiteSettings, useSiteSettings, type SiteSettingsPatch, type SiteToggle } from '@/lib/siteSettings';
import { allowFxTesting, type SeasonId } from '@/lib/seasons';
import { useSeason } from '@/hooks/useSeason';
import NewYearSettingsPanel, { SeasonSchedule, Toggle } from '@/pages/admin/NewYearSettings';

// Super admin only (the tab is superOnly and firestore.rules only let
// kiernenyt@gmail.com write siteSettings). Changes go live for every visitor
// straight away.

interface Feature {
  key: SiteToggle;
  label: string;
  description: string;
  icon: React.ReactNode;
}

const GROUPS: { season: SeasonId; title: string; features: Feature[] }[] = [
  {
    season: 'christmas',
    title: 'Christmas & winter',
    features: [
      { key: 'snow', label: 'Snow', description: 'Snow falls gently over the site and settles on headings, images and cards.', icon: <Snowflake className="w-5 h-5" /> },
    ],
  },
  {
    season: 'valentine',
    title: "Valentine's Day",
    features: [
      { key: 'hearts', label: 'Hearts', description: 'Hearts float gently up the page.', icon: <Heart className="w-5 h-5" /> },
    ],
  },
  {
    season: 'halloween',
    title: 'Halloween',
    features: [
      { key: 'bats', label: 'Bats', description: 'Bats flap across the page now and then.', icon: <Moon className="w-5 h-5" /> },
    ],
  },
];
export default function SiteSettingsTab() {
  const { user } = useAuth();
  const settings = useSiteSettings();
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const live = useSeason();

  // Lets this browser (and only this one) use the preview links and test panel.
  useEffect(allowFxTesting, []);

  const save = async (patch: SiteSettingsPatch, key = '') => {
    setSaving(key);
    setError(null);
    try {
      await saveSiteSettings(patch, user?.email ?? '');
    } catch (err) {
      const msg = (err as Error).message || '';
      setError(msg.includes('permission')
        ? "Firebase refused the change. Publish the latest firestore.rules (it has the new siteSettings rule)."
        : `Couldn't save: ${msg}`);
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="max-w-3xl space-y-6">
      <div>
        <h2 className="text-xl font-bold font-display text-white">Site settings</h2>
        <p className="text-gray-400 text-sm mt-1">Holiday effects for the whole site. Each holiday turns itself on and off by its dates, and only one runs at a time. Changes show for everyone instantly. Visitors can hide effects for themselves in Account → Preferences.</p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
      )}

      <NewYearSettingsPanel settings={settings} live={live === 'newyear'} save={save} />

      {GROUPS.map((g) => (
      <section key={g.title} className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500">{g.title}</h3>
        <SeasonSchedule id={g.season} seasons={settings.seasons} live={live === g.season} save={save} />
        {g.features.map((f) => {
          const on = settings[f.key];
          return (
            <GlassCard key={f.key} className="p-5 flex items-center gap-4">
              <div className="w-11 h-11 rounded-xl bg-orange-500/10 border border-orange-500/20 flex items-center justify-center text-orange-400 flex-shrink-0">
                {f.icon}
              </div>
              <div className="flex-1 min-w-0">
                <p className="font-semibold text-white">{f.label}</p>
                <p className="text-sm text-gray-400">{f.description}</p>
              </div>
              <Toggle on={on} label={f.label} disabled={saving === f.key} onChange={() => save({ [f.key]: !on }, f.key)} />
            </GlassCard>
          );
        })}
      </section>
      ))}
    </div>
  );
}
