// Portada. El catálogo llega en R3: hasta entonces el tablero usa datos inventados, y así lo dice, y las categorías
// muestran lo que se podrá alquilar, sin enlaces ni precios.
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Illustration } from '@/components/illustration/illustration';
import type { SceneKind } from '@/components/illustration/scene';
import { Button } from '@/components/ui/button';
import { useAccountLinks } from '@/features/account/account-links';
import { cn } from '@/lib/utils';
import { DayBoard } from './day-board';

const PLACES = ['meetingRoom', 'office', 'auditorium'] as const satisfies readonly SceneKind[];
const RESOURCES = ['technology', 'furniture', 'tools', 'staff', 'logistics'] as const satisfies readonly SceneKind[];
const CONTAINER = 'mx-auto w-full max-w-7xl px-4 sm:px-6';

function Category({ kind, className }: { kind: (typeof PLACES | typeof RESOURCES)[number]; className: string }) {
  const { t } = useTranslation();
  return (
    <li className="min-w-0">
      <Illustration kind={kind} className={cn('overflow-hidden rounded-xl', className)} />
      <p className="mt-3 text-lg leading-snug font-medium">{t(`home.categories.${kind}`)}</p>
    </li>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  const links = useAccountLinks();
  const signedOut = links?.some((link) => link.to === '/registro') ?? false;
  return (
    <>
      <section aria-labelledby="home-title" className="bg-brand text-brand-foreground">
        <div className={cn(CONTAINER, 'pt-10 pb-28 lg:pt-16 lg:pb-36')}>
          <h1
            id="home-title"
            className="max-w-[25ch] text-[40px] leading-[1.06] font-extrabold tracking-[-0.025em] sm:text-[60px] lg:text-[68px]"
          >
            {t('home.title')}
          </h1>
          <div className="mt-6 flex flex-wrap items-end justify-between gap-x-12 gap-y-7">
            <p className="max-w-[46ch] text-lg leading-relaxed text-brand-muted sm:text-xl">{t('home.subtitle')}</p>
            {links ? (
              <div className="flex flex-wrap gap-3">
                {links.map((link) => (
                  <Button key={link.to} asChild size="lg" variant={link.primary ? 'deep' : 'deepOutline'} className="max-sm:px-4">
                    <Link to={link.to}>{link.label}</Link>
                  </Button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </section>

      <div className={cn(CONTAINER, '-mt-20 lg:-mt-24')}>
        <DayBoard />
      </div>

      <section aria-labelledby="places-title" className={cn(CONTAINER, 'pt-20 lg:pt-28')}>
        <h2 id="places-title" className="text-[28px] leading-tight font-semibold tracking-tight sm:text-4xl">
          {t('home.places')}
        </h2>
        <p className="mt-2 text-lg text-muted-foreground">{t('home.catalogSoon')}</p>
        <ul className="mt-7 grid gap-x-5 gap-y-8 sm:grid-cols-3">
          {PLACES.map((kind) => (
            <Category key={kind} kind={kind} className="bg-soft max-sm:aspect-[2/1] sm:aspect-[4/3]" />
          ))}
        </ul>
      </section>
      <section aria-labelledby="resources-title" className={cn(CONTAINER, 'pt-16 pb-20 lg:pb-28')}>
        <h2 id="resources-title" className="text-[28px] leading-tight font-semibold tracking-tight sm:text-4xl">
          {t('home.resources')}
        </h2>
        <ul className="mt-7 grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-3 lg:grid-cols-5">
          {RESOURCES.map((kind) => (
            <Category key={kind} kind={kind} className="aspect-[4/3] bg-canvas" />
          ))}
        </ul>
      </section>

      <section aria-labelledby="offer-title" className="bg-deep text-primary-foreground">
        <div className={cn(CONTAINER, 'grid items-center gap-8 py-14 lg:grid-cols-[1fr_auto] lg:py-20')}>
          <div>
            <h2 id="offer-title" className="max-w-[22ch] text-[32px] leading-[1.08] font-bold tracking-tight sm:text-5xl">
              {t('home.offer.title')}
            </h2>
            <p className="mt-4 text-lg text-deep-muted">{t('home.offer.text')}</p>
          </div>
          {signedOut ? (
            <Button asChild size="lg" variant="brand" className="justify-self-start">
              <Link to="/registro">{t('home.offer.action')}</Link>
            </Button>
          ) : null}
        </div>
      </section>
    </>
  );
}
