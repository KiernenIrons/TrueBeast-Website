import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Wrench,
  ArrowRight,
  ExternalLink,
  MessageSquare,
  RefreshCw,
  QrCode,
  Radio,
  Grid3X3,
  FileText,
  FlaskConical,
  CalendarDays,
  ArrowRightLeft,
  Download,
} from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { SITE_CONFIG } from '@/config';

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const BUILT_TOOLS = [
  {
    id: 'file-converter',
    name: 'File Converter',
    description: 'Convert video, audio, images, documents, spreadsheets, ebooks, archives and fonts.',
    icon: ArrowRightLeft,
    color: 'text-green-400',
    bg: 'bg-green-500/10',
    border: 'border-green-500/20',
    to: '/tools/file-converter',
    tag: 'Files',
  },
  {
    id: 'youtube-downloader',
    name: 'YouTube Downloader',
    description: 'Save YouTube videos as MP4 up to 4K, or just the audio as MP3. No ads.',
    icon: Download,
    color: 'text-red-400',
    bg: 'bg-red-500/10',
    border: 'border-red-500/20',
    to: '/tools/youtube-downloader',
    tag: 'Video',
  },
  {
    id: 'meet',
    name: 'Meet',
    description: 'Find a time that works for everyone. Share a link, drag over when you are free.',
    icon: CalendarDays,
    color: 'text-emerald-400',
    bg: 'bg-emerald-500/10',
    border: 'border-emerald-500/20',
    to: '/meet',
    tag: 'Scheduling',
  },
  {
    id: 'ripple',
    name: 'Ripple',
    description: 'Write once, post everywhere - Discord, Telegram, and Bluesky at once.',
    icon: Radio,
    color: 'text-violet-400',
    bg: 'bg-violet-500/10',
    border: 'border-violet-500/20',
    to: '/tools/ripple',
    tag: 'Broadcasting',
  },
  {
    id: 'socials-rotator',
    name: 'Socials Rotator',
    description: 'Animated OBS overlay that cycles through your social media handles.',
    icon: RefreshCw,
    color: 'text-pink-400',
    bg: 'bg-pink-500/10',
    border: 'border-pink-500/20',
    to: '/tools/socials-rotator',
    tag: 'OBS Overlay',
  },
  {
    id: 'qr-generator',
    name: 'QR Generator',
    description: 'Create fully customized QR codes with your own colors, shapes, and logo.',
    icon: QrCode,
    color: 'text-green-400',
    bg: 'bg-green-500/10',
    border: 'border-green-500/20',
    to: '/tools/qr-generator',
    tag: 'Design',
  },
  {
    id: 'multichat',
    name: 'MultiChat',
    description: 'Combine Twitch, Kick, and YouTube chat into one OBS overlay or dock.',
    icon: MessageSquare,
    color: 'text-purple-400',
    bg: 'bg-purple-500/10',
    border: 'border-purple-500/20',
    to: '/tools/multichat',
    tag: 'OBS Overlay',
    beta: true,
  },
  {
    id: 'deck',
    name: 'TrueBeast Deck',
    description: 'Turn your phone, tablet or any browser into a Stream Deck: OBS, Twitch, mic, music and more. Scan a code and go.',
    icon: Grid3X3,
    color: 'text-blue-400',
    bg: 'bg-blue-500/10',
    border: 'border-blue-500/20',
    to: '/deck',
    tag: 'Streaming',
  },
  {
    id: 'resume-builder',
    name: 'Resume Builder',
    description: 'Build a polished resume in minutes and export it as a PDF. Free forever.',
    icon: FileText,
    color: 'text-amber-400',
    bg: 'bg-amber-500/10',
    border: 'border-amber-500/20',
    to: '/tools/resume-builder',
    tag: 'Productivity',
    beta: true,
  },
];

const CATEGORY_FILTERS = ['All', 'Gaming', 'Streaming', 'PC & Hardware', 'Utilities', 'Creative'];

const CATEGORY_EMOJI: Record<string, string> = {
  Gaming: '🎮',
  Streaming: '🎥',
  'PC & Hardware': '🖥️',
  Utilities: '🛠️',
  Creative: '🎨',
};

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------

export default function Tools() {
  const [activeFilter, setActiveFilter] = useState('All');

  const filteredTools = SITE_CONFIG.tools.filter(
    (t) => activeFilter === 'All' || t.category === activeFilter,
  );

  return (
    <PageLayout title="Tools | TrueBeast" gradientVariant="purple">
      <section className="py-10 sm:py-20 lg:py-28">
        <div className="max-w-7xl mx-auto px-5 sm:px-8">

          {/* Hero */}
          <div className="text-center mb-16 space-y-5">
            <div className="inline-flex items-center gap-2 glass rounded-full px-5 py-2.5">
              <Wrench size={16} className="text-purple-400" />
              <span className="text-sm text-gray-300 font-medium">Free Tools</span>
            </div>
            <h1 className="font-display text-4xl sm:text-5xl font-bold">
              The <span className="text-gradient">Toolkit</span>
            </h1>
            <p className="text-gray-400 max-w-[36rem] mx-auto leading-relaxed">
              Tools built and curated by Kiernen. All free, no account required.
            </p>
          </div>

          {/* Built by Kiernen */}
          <div className="mb-20">
            <div className="flex items-center gap-3 mb-8">
              <div className="h-px flex-1 bg-white/5" />
              <span className="text-xs font-bold tracking-widest text-purple-400 uppercase">
                Built by Kiernen
              </span>
              <div className="h-px flex-1 bg-white/5" />
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {BUILT_TOOLS.map((tool) => {
                const Icon = tool.icon;
                return (
                  <Link
                    key={tool.id}
                    to={tool.to}
                    className="glass glass-hover rounded-2xl p-6 flex flex-col gap-4 border border-white/5 group"
                  >
                    <div className="flex items-start justify-between">
                      <div
                        className={`w-11 h-11 rounded-xl ${tool.bg} border ${tool.border} flex items-center justify-center`}
                      >
                        <Icon size={20} className={tool.color} />
                      </div>
                      <div className="flex items-center gap-2">
                        {tool.beta && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold tracking-wider px-2.5 py-1 rounded-full bg-yellow-500/10 text-yellow-400 uppercase">
                            <FlaskConical size={10} />
                            Beta
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-bold tracking-wider px-2.5 py-1 rounded-full ${tool.bg} ${tool.color} uppercase`}
                        >
                          {tool.tag}
                        </span>
                      </div>
                    </div>

                    <div>
                      <h3 className="text-white font-semibold text-lg mb-1">{tool.name}</h3>
                      <p className="text-gray-400 text-sm leading-relaxed">{tool.description}</p>
                    </div>

                    <div
                      className={`inline-flex items-center gap-2 text-sm font-medium mt-auto ${tool.color} group-hover:gap-3 transition-all`}
                    >
                      Open Tool
                      <ArrowRight size={14} />
                    </div>
                  </Link>
                );
              })}
            </div>
          </div>

          {/* Recommended by TrueBeast */}
          <div>
            <div className="flex items-center gap-3 mb-8">
              <div className="h-px flex-1 bg-white/5" />
              <span className="text-xs font-bold tracking-widest text-green-400 uppercase">
                Recommended by Kiernen
              </span>
              <div className="h-px flex-1 bg-white/5" />
            </div>

            {/* Category filter */}
            <div className="flex flex-wrap gap-2 mb-8">
              {CATEGORY_FILTERS.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setActiveFilter(cat)}
                  className={`px-4 py-2 rounded-xl text-sm font-medium transition-all ${
                    activeFilter === cat
                      ? 'glass-strong text-green-400'
                      : 'glass text-gray-400 hover:text-gray-200'
                  }`}
                >
                  {cat !== 'All' && CATEGORY_EMOJI[cat] ? `${CATEGORY_EMOJI[cat]} ` : ''}
                  {cat}
                </button>
              ))}
            </div>

            {filteredTools.length === 0 ? (
              <div className="glass rounded-2xl p-12 text-center text-gray-500 text-sm">
                No tools in this category yet.
              </div>
            ) : (
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {filteredTools.map((tool, i) => (
                  <a
                    key={i}
                    href={tool.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="glass glass-hover rounded-2xl p-6 flex flex-col gap-4 border border-white/5 group"
                  >
                    <div className="flex items-start justify-between">
                      <span className="text-3xl">{tool.emoji}</span>
                      <span className="text-[10px] font-bold tracking-wider px-2.5 py-1 rounded-full bg-green-500/10 text-green-400 uppercase">
                        {tool.category}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-white font-semibold text-lg mb-1">{tool.name}</h3>
                      <p className="text-gray-400 text-sm leading-relaxed">{tool.description}</p>
                    </div>

                    <div className="inline-flex items-center gap-2 text-sm font-medium mt-auto text-green-400 group-hover:gap-3 transition-all">
                      Visit Site
                      <ExternalLink size={14} />
                    </div>
                  </a>
                ))}
              </div>
            )}
          </div>
        </div>
      </section>
    </PageLayout>
  );
}
