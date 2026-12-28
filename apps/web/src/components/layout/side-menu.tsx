// T451: el menú de "Mi cuenta", de un negocio y del panel interno. En pantallas anchas va a la izquierda; en el celular
// es una fila que se desliza y deja a la vista la sección actual.
import { type ReactNode, useEffect, useRef } from 'react';
import { NavLink, useLocation } from 'react-router';
import { cn } from '@/lib/utils';

const ICONS = {
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21c0-4.500 3.500-7 8-7s8 2.500 8 7',
  pin: 'M12 21s7-6.200 7-11.500a7 7 0 0 0-14 0C5 14.800 12 21 12 21ZM12 12a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5Z',
  lock: 'M7 11h10a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2ZM8 11V8a4 4 0 0 1 8 0v3',
  briefcase: 'M5 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2ZM9 7V4h6v3M3 13h18',
  shield: 'M12 3 4.500 6v6c0 4.500 3 7.500 7.500 9 4.500-1.500 7.500-4.500 7.500-9V6ZM8.500 12l2.500 2.500 4.500-5',
  people: 'M9 11.500a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7ZM2.500 20c0-3.600 2.900-6 6.500-6s6.500 2.400 6.500 6M16 5a3.500 3.500 0 0 1 0 6.500M18 14.500c2.200.8 3.500 2.700 3.500 5.500',
  table: 'M3 11h18M6 11v7M18 11v7M8 7.500h2M14 7.500h2M9 5v2.500M15 5v2.500',
  home: 'm4 11 8-7 8 7v9h-5v-6H9v6H4Z',
  key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM11 12l8-8M16 7l3 3',
  list: 'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1',
  sheet: 'M6 3h8l4 4v14H6ZM14 3v4h4M9 12h6M9 16h6',
} as const;

export interface MenuItem {
  to: string;
  label: string;
  icon: keyof typeof ICONS;
  /** Solo se marca en esa dirección exacta, no en las que cuelgan de ella. */
  end?: boolean;
}

export function SideMenu({
  label,
  heading,
  items,
  dark = false,
}: {
  label: string;
  heading?: ReactNode;
  items: readonly MenuItem[];
  /** El panel interno, para no confundirlo con lo que ve un cliente. */
  dark?: boolean;
}) {
  const { pathname } = useLocation();
  const rowRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    const row = rowRef.current;
    const current = row?.querySelector<HTMLElement>('[aria-current]');
    // Solo se mueve la fila: scrollIntoView movería también la página.
    if (row && current) row.scrollLeft = current.offsetLeft - row.offsetLeft - 16;
  }, [pathname, items.length]);

  return (
    <nav
      aria-label={label}
      className={cn('border-b lg:border-r lg:border-b-0', dark ? 'border-deep bg-deep text-deep-muted' : 'bg-background')}
    >
      <div className="lg:sticky lg:top-0 lg:py-5">
        {heading}
        <ul ref={rowRef} className="flex gap-1 overflow-x-auto px-3 py-2 [scrollbar-width:none] lg:flex-col lg:px-3.5 lg:py-0">
          {items.map((item) => (
            <li key={item.to} className="shrink-0">
              <NavLink
                to={item.to}
                end={item.end ?? false}
                className={({ isActive }) =>
                  cn(
                    'flex min-h-11 items-center gap-3 rounded-lg px-3.5 font-medium whitespace-nowrap focus-visible:outline-2 focus-visible:-outline-offset-2',
                    dark
                      ? 'outline-background hover:bg-deep-hover hover:text-primary-foreground'
                      : 'text-muted-foreground hover:bg-canvas hover:text-foreground',
                    isActive && (dark ? 'bg-background text-deep hover:bg-background hover:text-deep' : 'bg-menu text-primary hover:bg-menu hover:text-primary'),
                  )
                }
              >
                <svg
                  viewBox="0 0 24 24"
                  className="size-[21px] shrink-0"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d={ICONS[item.icon]} />
                </svg>
                {item.label}
              </NavLink>
            </li>
          ))}
        </ul>
      </div>
    </nav>
  );
}

/** El menú y, a su lado, la página. */
export function WithSideMenu({ menu, children }: { menu: ReactNode; children: ReactNode }) {
  return (
    <div className={cn('flex flex-1 flex-col', menu && 'lg:grid lg:grid-cols-[248px_minmax(0,1fr)]')}>
      {menu}
      <div className="flex min-w-0 flex-1 flex-col">{children}</div>
    </div>
  );
}
