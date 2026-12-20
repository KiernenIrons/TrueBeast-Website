import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Wrench, ArrowRight, ExternalLink, FlaskConical } from 'lucide-react';
import PageLayout from '@/components/layout/PageLayout';
import { useToolkit, DEFAULT_CATEGORIES } from '@/lib/toolkit';
import { builtWithEdits } from '@/lib/builtTools';

// ---------------------------------------------------------------------------
// Both lists are edited in Admin → Tools (src/lib/toolkit.ts, src/lib/builtTools.ts).
// ---------------------------------------------------------------------------

const CATEGORY_EMOJI: Record<string, string> = {
  Gaming: '🎮',
  Streaming: '🎥',
  'PC & Hardware': '🖥️',
  Utilities: '🛠️',
  Creative: '🎨',
};

export default function Tools() {
  const [activeFilter, setActiveFilter] = useState('All');
  const { data } = useToolkit();

  const built = useMemo(() => builtWithEdits(data).filter((t) => !t.hidden), [data]);
  const recommended = useMemo(() => data.recommended.filter((t) => !t.hidden), [data]);
  // The usual categories, plus any new ones the admin typed in, minus ones nothing uses.
  const categories = useMemo(() => {
    const used = new Set(recommended.map((t) => t.category));
    const extra = [...used].filter((c) => c && !DEFAULT_CATEGORIES.includes(c));
    return ['All', ...DEFAULT_CATEGORIES.filter((c) => used.has(c)), ...extra];
  }, [recommended]);

  const filteredTools = recommended.filter((t) => activeFilter === 'All' || t.category === activeFilter);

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
          {built.length > 0 && (
            <div className="mb-20">
              <div className="flex items-center gap-3 mb-8">
                <div className="h-px flex-1 bg-white/5" />
                <span className="text-xs font-bold tracking-widest text-purple-400 uppercase">
                  Built by Kiernen
                </span>
                <div className="h-px flex-1 bg-white/5" />
              </div>

              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {built.map((tool) => {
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
          )}

          {/* Recommended by Kiernen */}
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
              {categories.map((cat) => (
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
                {filteredTools.map((tool) => (
                  <a
                    key={tool.id}
                    href={tool.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="glass glass-hover rounded-2xl p-6 flex flex-col gap-4 border border-white/5 group"
                  >
                    <div className="flex items-start justify-between gap-3">
                      {tool.image ? (
                        <img src={tool.image} alt="" loading="lazy" className="w-11 h-11 rounded-xl object-contain" />
                      ) : (
                        <span className="text-3xl">{tool.emoji}</span>
                      )}
                      {tool.category && (
                        <span className="text-[10px] font-bold tracking-wider px-2.5 py-1 rounded-full bg-green-500/10 text-green-400 uppercase">
                          {tool.category}
                        </span>
                      )}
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
