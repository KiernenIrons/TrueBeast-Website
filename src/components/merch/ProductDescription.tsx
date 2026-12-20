import { useMemo, useState } from 'react';
import { Ruler } from 'lucide-react';

// Shopify product descriptions (TapStitch writes them). TapStitch adds a size table with a
// fixed 1024px width and light inline backgrounds, which ran off phones and clashed with the
// dark theme. We pull that table out and draw our own size guide; any other table just loses
// its inline styles and scrolls sideways inside the page.

interface SizeGuide {
  sizes: string[];
  units: string[];                 // e.g. ['inch', 'cm']; [''] when the table has one unit
  rows: { name: string; values: string[][] }[]; // values[sizeIndex][unitIndex]
}

const text = (el: Element | undefined) => (el?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Reads TapStitch's layout: sizes (colspan = number of units), a units row, then one row per measurement. */
function readSizeTable(table: HTMLTableElement): SizeGuide | null {
  const rows = Array.from(table.rows);
  if (rows.length < 2) return null;
  const head = Array.from(rows[0].cells);
  if (head.length < 2 || text(head[0])) return null;
  const span = Math.max(1, Number(head[1].getAttribute('colspan')) || 1);
  if (!head.slice(1).every((c) => (Number(c.getAttribute('colspan')) || 1) === span)) return null;
  const sizes = head.slice(1).map(text);
  let units = [''];
  let first = 1;
  if (span > 1) {
    units = Array.from(rows[1].cells).slice(1, 1 + span).map(text);
    first = 2;
  }
  const body = rows.slice(first).map((r) => {
    const cells = Array.from(r.cells);
    const vals = cells.slice(1).map(text);
    if (!text(cells[0]) || vals.length !== sizes.length * span) return null;
    return { name: text(cells[0]), values: sizes.map((_, i) => vals.slice(i * span, i * span + span)) };
  });
  if (!body.length || body.some((r) => !r)) return null;
  return { sizes, units, rows: body as SizeGuide['rows'] };
}

function prepare(html: string): { html: string; guide: SizeGuide | null } {
  if (typeof DOMParser === 'undefined') return { html, guide: null };
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild as HTMLElement;
  let guide: SizeGuide | null = null;
  for (const table of Array.from(root.querySelectorAll('table'))) {
    const g: SizeGuide | null = guide ? null : readSizeTable(table);
    if (g) { guide = g; table.remove(); continue; }
    for (const el of [table, ...Array.from(table.querySelectorAll('*'))]) { el.removeAttribute('style'); el.removeAttribute('width'); }
    const wrap = doc.createElement('div');
    wrap.className = 'desc-table-wrap';
    table.replaceWith(wrap);
    wrap.appendChild(table);
  }
  // "- Fit: Regular" paragraphs in a row → a proper list.
  for (const p of Array.from(root.querySelectorAll('p'))) {
    const m = /^\s*[-•]\s+(.*)$/s.exec(p.textContent ?? '');
    if (!m || !p.parentNode) continue;
    const prev = p.previousElementSibling;
    const ul = prev?.tagName === 'UL' && prev.hasAttribute('data-dash') ? prev : doc.createElement('ul');
    if (ul !== prev) { ul.setAttribute('data-dash', ''); p.before(ul); }
    const li = doc.createElement('li');
    li.innerHTML = p.innerHTML.replace(/^\s*[-•]\s+/, '');
    ul.appendChild(li);
    p.remove();
  }
  // Empty trailing paragraphs (<p><br></p>).
  for (const p of Array.from(root.querySelectorAll('p'))) if (!text(p) && !p.querySelector('img')) p.remove();
  return { html: root.innerHTML, guide };
}

const UNIT_LABEL: Record<string, string> = { inch: 'Inches', in: 'Inches', cm: 'cm' };
const UNIT_KEY = 'tb-size-unit';

function SizeGuideTable({ guide, selectedSize }: { guide: SizeGuide; selectedSize?: string }) {
  const [unit, setUnit] = useState(() => {
    const saved = (() => { try { return localStorage.getItem(UNIT_KEY); } catch { return null; } })();
    const i = guide.units.findIndex((u) => u.toLowerCase() === (saved ?? 'cm'));
    return i >= 0 ? i : 0;
  });
  const pick = (i: number) => { setUnit(i); try { localStorage.setItem(UNIT_KEY, guide.units[i].toLowerCase()); } catch { /* private mode */ } };
  const unitName = guide.units[unit] ?? '';

  return (
    <div className="mt-6">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
        <h3 className="flex items-center gap-2 text-white font-semibold"><Ruler className="w-4 h-4 text-orange-300" /> Size guide</h3>
        {guide.units.length > 1 && (
          <div className="inline-flex rounded-lg border border-white/10 p-0.5 text-xs" role="group" aria-label="Units">
            {guide.units.map((u, i) => (
              <button key={u} type="button" onClick={() => pick(i)} aria-pressed={i === unit}
                className={`px-3 py-1 rounded-md font-semibold transition-colors ${i === unit ? 'bg-white/10 text-white' : 'text-gray-400 hover:text-white'}`}>
                {UNIT_LABEL[u.toLowerCase()] ?? u}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="overflow-x-auto rounded-xl border border-white/10">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="bg-white/[0.04]">
              <th scope="col" className="text-left font-semibold text-gray-400 text-xs px-3 py-2">{unitName ? (UNIT_LABEL[unitName.toLowerCase()] ?? unitName) : ''}</th>
              {guide.sizes.map((s) => (
                <th key={s} scope="col" className={`font-semibold px-2 py-2 text-center ${s === selectedSize ? 'text-orange-300 bg-orange-500/10' : 'text-white'}`}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {guide.rows.map((r) => (
              <tr key={r.name} className="border-t border-white/10">
                <th scope="row" className="text-left font-normal text-gray-300 px-3 py-2 whitespace-nowrap">{r.name}</th>
                {r.values.map((v, i) => (
                  <td key={i} className={`text-center px-2 py-2 ${guide.sizes[i] === selectedSize ? 'text-white bg-orange-500/10' : 'text-gray-400'}`}>
                    {v[unit] ? Number.isFinite(Number(v[unit])) ? String(Number(v[unit])) : v[unit] : '–'}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500 mt-2">These are the garment's own measurements. Compare them with something you own that fits well.</p>
    </div>
  );
}

export default function ProductDescription({ html, selectedSize }: { html: string; selectedSize?: string }) {
  const { html: body, guide } = useMemo(() => prepare(html), [html]);
  return (
    <div className="border-t border-white/10 pt-6">
      <div
        className="text-gray-400 text-sm leading-relaxed
                   [&_p]:mb-3 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:mb-4 [&_ol]:list-decimal [&_ol]:pl-5 [&_ol]:mb-3
                   [&_li]:mb-1 [&_strong]:text-gray-200 [&_h1]:text-white [&_h2]:text-white [&_h3]:text-white
                   [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold [&_h1]:mb-2 [&_h2]:mb-2 [&_h3]:mb-2 [&_h3]:mt-5
                   [&_.desc-table-wrap]:overflow-x-auto [&_.desc-table-wrap]:my-3 [&_table]:min-w-full
                   [&_td]:border [&_td]:border-white/10 [&_td]:px-2 [&_td]:py-1 [&_td]:whitespace-nowrap
                   [&_th]:border [&_th]:border-white/10 [&_th]:px-2 [&_th]:py-1 [&_th]:text-gray-200 [&_a]:text-green-300 [&_a]:underline"
        dangerouslySetInnerHTML={{ __html: body }}
      />
      {guide && <SizeGuideTable guide={guide} selectedSize={selectedSize} />}
    </div>
  );
}
