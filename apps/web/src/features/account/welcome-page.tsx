// R2 T177: /bienvenida, al terminar de crear la cuenta (FR-009; historia 2, escenarios 1 y 2). La respuesta solo
// decide a dónde ir: no se guarda ni limita nada, porque la misma cuenta puede alquilar y ofrecer (FR-016).
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { Illustration } from '@/components/illustration/illustration';
import type { SceneKind } from '@/components/illustration/scene';

function Choice({ to, kind, title, text }: { to: string; kind: SceneKind; title: string; text: string }) {
  return (
    <li>
      <Link
        to={to}
        className="grid h-full content-start gap-3 rounded-xl border bg-background p-4 hover:border-primary focus-visible:outline-2 focus-visible:outline-offset-2 sm:p-5"
      >
        <Illustration kind={kind} className="aspect-[2/1] overflow-hidden rounded-lg bg-soft" />
        <span className="text-xl leading-snug font-semibold">{title}</span>
        <span className="text-muted-foreground">{text}</span>
      </Link>
    </li>
  );
}

export function WelcomePage() {
  const { t } = useTranslation('companies');

  useEffect(() => {
    document.title = `${t('welcome.title')} · SpaceGlobal 360`;
  }, [t]);

  return (
    <div className="flex-1 bg-canvas px-4 py-8 sm:py-14">
      <section aria-labelledby="welcome-title" className="mx-auto grid max-w-3xl gap-7">
        <div className="grid gap-2">
          <h1 id="welcome-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
            {t('welcome.title')}
          </h1>
          <p className="text-muted-foreground">{t('welcome.intro')}</p>
        </div>
        <ul className="grid gap-4 sm:grid-cols-2">
          <Choice to="/cuenta" kind="meetingRoom" title={t('welcome.rent')} text={t('welcome.rentText')} />
          <Choice to="/negocios/nuevo" kind="office" title={t('welcome.offer')} text={t('welcome.offerText')} />
        </ul>
      </section>
    </div>
  );
}
