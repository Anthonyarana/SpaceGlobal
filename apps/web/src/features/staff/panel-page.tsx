// R2B T313 y T354: /interno (FR-005, FR-038). El servidor decide quién entra: a quien no es una cuenta interna le responde 404 y aquí
// se ve "página no encontrada". Las secciones se muestran según los permisos; sus pantallas llegan en las fases
// siguientes. Se descarga solo al entrar (app.tsx).
import type { Permission } from '@spaceglobal/contracts';
import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { NotFoundPage } from '@/components/layout/not-found-page';
import { Button } from '@/components/ui/button';
import { PrivatePageSkeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/account/api';
import { LogoutButton } from '@/features/account/login-page';
import { ChangePasswordForm } from '@/features/account/security-page';
import { usePanel } from './api';

const SECTIONS = [
  { key: 'accounts', permission: 'CUENTAS_ADMINISTRAR', to: '/interno/cuentas' },
  { key: 'roles', permission: 'ROLES_ADMINISTRAR', to: '/interno/roles' },
  { key: 'legal', permission: 'TEXTOS_LEGALES_ADMINISTRAR', to: '/interno/textos-legales' },
  { key: 'customers', permission: 'CLIENTES_BLOQUEAR' },
  { key: 'history', permission: 'HISTORIAL_VER' },
  { key: 'businesses', permission: 'NEGOCIOS_VER' },
] as const satisfies readonly { key: string; permission: Permission; to?: string }[];

function Title() {
  const { t } = useTranslation('staff');
  useEffect(() => {
    document.title = `${t('panel.title')} · SpaceGlobal 360`;
  }, [t]);
  return (
    <h1 id="panel-title" className="text-[32px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">
      {t('panel.title')}
    </h1>
  );
}

export function PanelPage() {
  const { t } = useTranslation('staff');
  const panel = usePanel();
  const me = useMe();

  if (panel.error?.status === 404) return <NotFoundPage />;
  if (panel.isError) {
    return (
      <div role="alert" className="mx-auto grid w-full max-w-3xl justify-items-start gap-3 px-4 py-14">
        <p>{t('panel.unavailable')}</p>
        <Button type="button" variant="outline" onClick={() => void panel.refetch()}>
          {t('panel.retry')}
        </Button>
      </div>
    );
  }
  if (!panel.data) return <PrivatePageSkeleton label={t('panel.loading')} rows={5} />;

  const { roles, permissions, activeAccounts } = panel.data;
  const names = roles.map((r) => r.name);
  const sections = SECTIONS.filter((s) => permissions.includes(s.permission));

  return (
    <section aria-labelledby="panel-title" className="mx-auto grid w-full max-w-3xl content-start gap-8 px-4 py-10 sm:px-6 sm:py-14">
      <div className="grid gap-2">
        <Title />
        <p className="text-muted-foreground">{t('panel.intro')}</p>
        {me.data ? <p className="text-sm break-words">{me.data.fullName}</p> : null}
        {names.length > 0 ? (
          <p className="text-sm">
            {t('panel.yourRoles')}: <strong>{names.join(', ')}</strong>
          </p>
        ) : (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {t('panel.noRoles')}
          </p>
        )}
      </div>

      {sections.length > 0 ? (
        <ul aria-label={t('panel.sections')} className="grid gap-3 sm:grid-cols-2">
          {sections.map((section) => (
            <li key={section.key} className="grid content-start gap-2 rounded-xl border bg-background p-5">
              <h2 className="text-lg font-semibold">{t(`panel.section.${section.key}.title`)}</h2>
              <p className="text-sm text-muted-foreground">{t(`panel.section.${section.key}.text`)}</p>
              {section.key === 'accounts' && activeAccounts !== null ? (
                <p className="text-sm font-medium">{t('panel.activeAccounts', { count: activeAccounts })}</p>
              ) : null}
              {'to' in section ? (
                <Button asChild variant="outline" size="sm" className="justify-self-start">
                  <Link to={section.to}>{t(`panel.section.${section.key}.open`)}</Link>
                </Button>
              ) : (
                <p className="justify-self-start rounded-md bg-soft px-2 py-1 text-sm font-medium">{t('panel.soon')}</p>
              )}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="grid gap-4">
        <h2 className="text-lg font-semibold">{t('panel.account')}</h2>
        <ChangePasswordForm />
        <LogoutButton />
      </div>
    </section>
  );
}
