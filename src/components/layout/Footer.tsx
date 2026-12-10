import { SITE_CONFIG } from '@/config';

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
      <div className="mx-auto max-w-7xl px-5 sm:px-8 py-7 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-gray-400">
        <p>&copy; 2026 TrueBeast</p>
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
