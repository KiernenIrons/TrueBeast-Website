import { useState } from 'react';
import { Snowflake } from 'lucide-react';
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

const THEME_FEATURES: Feature[] = [
  {
    key: 'snow',
    label: 'Snow',
    description: 'Snow falls gently over the site and settles on headings, images and cards.',
    icon: <Snowflake className="w-5 h-5" />,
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
        <p className="text-gray-400 text-sm mt-1">Turn site-wide features on and off. Changes show for everyone instantly.</p>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">{error}</div>
      )}

      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-gray-500">Themes</h3>
        {THEME_FEATURES.map((f) => {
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
    </div>
  );
}
