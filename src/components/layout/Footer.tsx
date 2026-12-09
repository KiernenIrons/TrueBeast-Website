import { SITE_CONFIG } from '@/config';

export default function Footer() {
  return (
    <footer className="glass rounded-none mt-auto border-t border-white/[0.06]">
      <div className="mx-auto max-w-7xl px-5 sm:px-8 py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-white/50">
        {/* Copyright */}
        <div className="flex items-center gap-3">
          <img src="/assets/logos/tb.png" alt="" width={512} height={512} className="h-8 w-8 object-contain" />
          <p>&copy; 2026 TrueBeast - Built by Kiernen Irons</p>
        </div>

        {/* Links */}
        <div className="flex items-center gap-5">
          {SITE_CONFIG.social.discord && (
            <a
              href={SITE_CONFIG.social.discord}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-white/80"
            >
              Discord
            </a>
          )}
          {SITE_CONFIG.social.youtube && (
            <a
              href={SITE_CONFIG.social.youtube}
              target="_blank"
              rel="noopener noreferrer"
              className="transition-colors hover:text-white/80"
            >
              YouTube
            </a>
          )}
        </div>
      </div>
    </footer>
  );
}
