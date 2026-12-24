// Marco de /registro y /entrar: el formulario y, en pantallas anchas, un panel de marca que acompaña al desplazarse.
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { DayBars } from './day-bars';

export function AuthLayout() {
  const { t } = useTranslation();
  return (
    <div className="grid flex-1 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
      <div className="px-4 py-10 sm:px-8 lg:py-14">
        <Outlet />
      </div>
      <aside className="hidden bg-primary text-primary-foreground lg:block">
        <div className="sticky top-16 flex h-[calc(100dvh-4rem)] max-h-[56rem] flex-col justify-between gap-10 px-12 py-14 xl:px-16">
          <p className="max-w-[16ch] text-4xl leading-tight font-bold tracking-tight">{t('auth.panel')}</p>
          <DayBars className="max-w-xl" />
        </div>
      </aside>
    </div>
  );
}
