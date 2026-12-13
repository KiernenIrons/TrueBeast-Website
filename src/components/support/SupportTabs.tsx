import { Link, useLocation } from 'react-router-dom';

const TABS = [
  { label: 'New Ticket', to: '/tech-support' },
  { label: 'My Tickets', to: '/my-tickets' },
  { label: 'Reviews', to: '/reviews' },
];

/** The tab row shared by the Tech Support pages. */
export default function SupportTabs() {
  const { pathname } = useLocation();
  return (
    <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
      {TABS.map((t) => (
        <Link
          key={t.to}
          to={t.to}
          className={`px-5 py-2.5 rounded-xl text-sm font-medium transition-all ${
            pathname === t.to ? 'glass-strong text-green-400' : 'glass text-gray-400 hover:text-gray-200'
          }`}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
