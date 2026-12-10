import { useState } from 'react';
import { Snowflake, Sparkles, Timer, Heart, Moon } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { GlassCard } from '@/components/shared/GlassCard';
import { saveSiteSettings, useSiteSettings, type SiteSettings } from '@/lib/siteSettings';

// Super admin only (the tab is superOnly and firestore.rules only let
// kiernenyt@gmail.com write siteSettings). Changes go live for every visitor
// straight away.

interface Feature {
  key: keyof SiteSettings;
  label: string;
  description: string;
  icon: React.ReactNode;
}

const GROUPS: { title: string; features: Feature[] }[] = [
  {
    title: 'Christmas & winter',
    features: [
      { key: 'snow', label: 'Snow', description: 'Snow falls gently over the site and settles on headings, images and cards.', icon: <Snowflake className="w-5 h-5" /> },
    ],
  },
  {
    title: 'New Year',
    features: [
      { key: 'newYearCountdown', label: 'Countdown', description: 'A countdown strip under the header from December 1. At midnight it says Happy New Year and sets off a fireworks finale. Preview it: add ?nyTest=15 to any page URL.', icon: <Timer className="w-5 h-5" /> },
      { key: 'fireworks', label: 'Fireworks', description: 'Fireworks burst in the background every few seconds.', icon: <Sparkles className="w-5 h-5" /> },
    ],
  },
  {
    title: "Valentine's Day",
    features: [
      { key: 'hearts', label: 'Hearts', description: 'Hearts float gently up the page.', icon: <Heart className="w-5 h-5" /> },
    ],
  },
  {
    title: 'Halloween',
    features: [
      { key: 'bats', label: 'Bats', description: 'Bats flap across the page now and then.', icon: <Moon className="w-5 h-5" /> },
    ],
  },
];
export default function SiteSettingsTab() {
  const { user } = useAuth();
  const settings = useSiteSettings();
  const [saving, setSaving] = useState<keyof SiteSettings | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggle = async (key: keyof SiteSettings) => {
    setSaving(key);
    setError(null);
    try {
      await saveSiteSettings({ [key]: !settings[key] }, user?.email ?? '');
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
        <p className="text-gray-400 text-sm mt-1">Turn site-wide holiday effects on and off. Changes show for everyone instantly. Visitors can hide effects for themselves in Account → Preferences.</p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
      )}

      {GROUPS.map((g) => (
      <section key={g.title} className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500">{g.title}</h3>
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
              <button
                type="button"
                role="switch"
                aria-checked={on}
                aria-label={f.label}
                disabled={saving === f.key}
                onClick={() => toggle(f.key)}
                className={`relative w-12 h-7 rounded-full transition-colors flex-shrink-0 cursor-pointer disabled:opacity-60 ${on ? 'bg-orange-500' : 'bg-white/15'}`}
              >
                <span className={`absolute top-1 left-1 w-5 h-5 rounded-full bg-white shadow transition-transform ${on ? 'translate-x-5' : ''}`} />
              </button>
            </GlassCard>
          );
        })}
      </section>
      ))}
    </div>
  );
}
