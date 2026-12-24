// Marco de /registro y /entrar: el formulario y, en pantallas anchas, un panel con un dibujo que acompaña al desplazarse.
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router';
import { Illustration } from '@/components/illustration/illustration';

export function AuthLayout() {
  const { t } = useTranslation();
  const registering = useLocation().pathname === '/registro';
  return (
    <div className="grid flex-1 lg:grid-cols-2">
      <div className="px-4 py-10 sm:px-6 sm:py-14 lg:py-20">
        <Outlet />
      </div>
      <aside className="hidden bg-brand text-brand-foreground lg:block">
        <div className="sticky top-0 flex h-[calc(100dvh-4rem)] max-h-[56rem] flex-col justify-between gap-8 p-12 xl:p-16">
          <p className="max-w-[17ch] text-[40px] leading-[1.08] font-extrabold tracking-tight text-balance">
            {t(registering ? 'auth.register' : 'auth.login')}
          </p>
          <Illustration kind="auditorium" className="min-h-0 flex-1" />
        </div>
      </aside>
    </div>
  );
}
