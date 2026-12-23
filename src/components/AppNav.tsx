'use client';
// Bottom tab bar on mobile, side rail on desktop (PLAN.md §9).
import Link from 'next/link';
import { usePathname } from 'next/navigation';

const TABS = [
  { href: '/', label: 'Home', icon: '⌂' },
  { href: '/dashboard/', label: 'Progress', icon: '▦' },
  { href: '/workout/', label: 'Workout', icon: '◷' },
  { href: '/practice/', label: 'Practice', icon: '◎' },
  { href: '/assessment/', label: 'Assessment', icon: '▤' },
  { href: '/settings/', label: 'Settings', icon: '⚙' },
] as const;

export function AppNav() {
  const path = usePathname() ?? '/';
  const norm = path.endsWith('/') ? path : `${path}/`;
  return (
    <nav aria-label="Main" className="app-nav">
      <span className="app-nav-brand" aria-hidden>
        BF
      </span>
      {TABS.map((t) => {
        const active = t.href === '/' ? norm === '/' : norm.startsWith(t.href);
        return (
          <Link key={t.href} href={t.href} className="app-nav-link" aria-current={active ? 'page' : undefined}>
            <span aria-hidden className="text-lg leading-none">
              {t.icon}
            </span>
            <span>{t.label}</span>
          </Link>
        );
      })}
    </nav>
  );
}
