import { Link } from 'react-router-dom';
import { SITE_CONFIG } from '@/config';
import { useSeason } from '@/hooks/useSeason';
import { setPref, usePrefs } from '@/lib/prefs';
import { useSiteSettings } from '@/lib/siteSettings';

/** Every page links to the free tools, so search engines see how they connect. */
const FREE_LINKS: [string, string][] = [
  ['/tech-support', 'Free Tech Support'],
  ['/tools/file-converter', 'Free File Converter'],
  ['/tools/youtube-downloader', 'YouTube Downloader'],
  ['/tools/qr-generator', 'QR Code Generator'],
  ['/meet', 'Meeting Scheduler'],
  ['/games/puzzles', 'Jigsaw Puzzles'],
];

/** Turns the holiday effects off (or back on) for this visitor. Same setting as Account → Preferences. */
function EffectsSwitch() {
  const season = useSeason();
  const { snow, hearts, bats } = useSiteSettings();
  const { hideSnow: off } = usePrefs();
  const on = season === 'newyear' || (season === 'christmas' && snow) || (season === 'valentine' && hearts) || (season === 'halloween' && bats);
  if (!on) return null;
  return (
    <button type="button" onClick={() => setPref('hideSnow', !off)} className="text-gray-300 hover:text-white transition-colors underline underline-offset-4 cursor-pointer">
      Turn {off ? 'on' : 'off'} holiday effects
    </button>
  );
}

export default function Footer() {
  const { social } = SITE_CONFIG;
  const links = [
    social.youtube && { label: 'YouTube', url: social.youtube },
    social.discord && { label: 'Discord', url: social.discord },
    social.tiktok && { label: 'TikTok', url: social.tiktok },
    social.twitch && { label: 'Twitch', url: social.twitch },
  ].filter(Boolean) as { label: string; url: string }[];

  return (
    <footer className="mt-auto border-t border-white/[0.08] tb-footer">
      <nav aria-label="Free tools" className="mx-auto max-w-7xl px-5 sm:px-8 pt-6 flex flex-wrap justify-center sm:justify-start gap-x-5 gap-y-2 text-sm">
        {FREE_LINKS.map(([to, label]) => (
          <Link key={to} to={to} className="text-gray-400 hover:text-white transition-colors">{label}</Link>
        ))}
      </nav>
      <div className="mx-auto max-w-7xl px-5 sm:px-8 py-7 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-gray-400">
        <p>&copy; 2026 TrueBeast</p>
        <EffectsSwitch />
        <nav aria-label="Social links" className="flex items-center gap-5">
          {links.map((l) => (
            <a key={l.label} href={l.url} target="_blank" rel="noopener noreferrer" className="text-gray-300 hover:text-white transition-colors">
              {l.label}
            </a>
          ))}
        </nav>
      </div>
    </footer>
  );
}
