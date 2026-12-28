// Portada. Arriba, el catálogo con lo publicado. El tablero de abajo usa datos inventados hasta R4, y así lo dice.
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Button } from '@/components/ui/button';
import { useAccountLinks } from '@/features/account/account-links';
import { CatalogSection } from '@/features/public/catalog-section';
import { cn } from '@/lib/utils';
import { DayBoard } from './day-board';

const CONTAINER = 'mx-auto w-full max-w-7xl px-4 sm:px-6';

export function HomePage() {
  const { t } = useTranslation();
  const links = useAccountLinks();
  const signedOut = links?.some((link) => link.to === '/registro') ?? false;
  return (
    <>
      <section aria-labelledby="home-title" className="bg-brand text-brand-foreground">
        <div className={cn(CONTAINER, 'flex flex-wrap items-end justify-between gap-x-12 gap-y-4 py-6 lg:py-8')}>
          <div>
            <h1
              id="home-title"
              className="max-w-[28ch] text-[28px] leading-[1.1] font-extrabold tracking-[-0.02em] sm:text-[40px]"
            >
              {t('home.title')}
            </h1>
            <p className="mt-2 max-w-[60ch] leading-relaxed text-brand-muted sm:text-lg">{t('home.subtitle')}</p>
          </div>
          {links ? (
            <div className="flex flex-wrap gap-3">
              {links.map((link) => (
                <Button key={link.to} asChild variant={link.primary ? 'deep' : 'deepOutline'}>
                  <Link to={link.to}>{link.label}</Link>
                </Button>
              ))}
            </div>
          ) : null}
        </div>
      </section>

      {/* La primera pantalla es el catálogo (docs/design/README.md). El tablero sigue siendo un ejemplo hasta R4. */}
      <CatalogSection />

      <div className={cn(CONTAINER, 'pt-6 pb-20')}>
        <DayBoard />
      </div>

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
