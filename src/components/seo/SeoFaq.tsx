import { ChevronDown } from 'lucide-react';
import type { SeoFaq as Faq } from '@/lib/seo';

/**
 * "Questions" list at the bottom of a page, from src/data/seo.json. Uses
 * <details> so the answers are in the page (search engines read them) but
 * stay folded until someone opens one.
 */
export default function SeoFaq({ items, title = 'Questions' }: { items: Faq[]; title?: string }) {
  if (!items.length) return null;
  return (
    <section className="max-w-3xl mx-auto px-5 sm:px-8 pb-16 sm:pb-24" aria-labelledby="seo-faq">
      <h2 id="seo-faq" className="scroll-mt-24 font-display text-2xl font-bold text-white mb-4">{title}</h2>
      <div className="space-y-2">
        {items.map((item) => (
          <details key={item.q} className="group glass rounded-2xl overflow-hidden">
            <summary className="flex items-center justify-between gap-4 px-6 py-4 cursor-pointer list-none [&::-webkit-details-marker]:hidden">
              <span className="font-medium text-white group-hover:text-green-400 transition-colors">{item.q}</span>
              <ChevronDown className="w-5 h-5 flex-shrink-0 text-gray-400 transition-transform duration-300 group-open:rotate-180" />
            </summary>
            <p className="px-6 pb-5 text-gray-400 text-sm leading-relaxed">{item.a}</p>
          </details>
        ))}
      </div>
    </section>
  );
}
