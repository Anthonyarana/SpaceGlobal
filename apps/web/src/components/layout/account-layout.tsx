// Marco de las páginas privadas: el menú de la cuenta o, dentro de un negocio, el de ese negocio (T451). Una cuenta que
// todavía no elige su país solo puede completar la ubicación (FR-007), así que no se le muestra ninguno.
import { useTranslation } from 'react-i18next';
import { Outlet, useLocation } from 'react-router';
import { Initials } from '@/components/ui/initials';
import { useMe } from '@/features/account/api';
import { useCompany } from '@/features/companies/api';
import { type MenuItem, SideMenu, WithSideMenu } from './side-menu';

function AccountMenu() {
  const { t } = useTranslation();
  const items: MenuItem[] = [
    { to: '/cuenta', label: t('accountNav.data'), icon: 'person', end: true },
    { to: '/cuenta/reservas', label: t('accountNav.bookings'), icon: 'sheet' },
    { to: '/cuenta/ubicacion', label: t('accountNav.location'), icon: 'pin' },
    { to: '/cuenta/seguridad', label: t('accountNav.security'), icon: 'lock' },
    { to: '/negocios', label: t('accountNav.businesses'), icon: 'briefcase' },
  ];
  return <SideMenu label={t('accountNav.label')} items={items} />;
}

function CompanyMenu({ companyId }: { companyId: string }) {
  const { t } = useTranslation('companies');
  const company = useCompany(companyId);
  // De otra persona, o no existe: la página lo dice, y el menú vuelve a ser el de la cuenta.
  if (company.error?.status === 404) return <AccountMenu />;
  const base = `/negocios/${companyId}`;
  const name = company.data?.legalName;
  const items: MenuItem[] = [
    { to: base, label: t('menu.details'), icon: 'briefcase', end: true },
    { to: `${base}/verificacion`, label: t('documents.open'), icon: 'shield' },
    { to: `${base}/establecimientos`, label: t('establishments.title'), icon: 'pin' },
    { to: `${base}/equipo`, label: t('team.title'), icon: 'people' },
    { to: `${base}/recursos`, label: t('resources.title'), icon: 'table' },
  ];
  return (
    <SideMenu
      label={t('menu.label')}
      items={items}
      heading={
        <div className="hidden min-h-11 items-center gap-3 px-5 pb-4 lg:flex">
          {name ? (
            <>
              <Initials name={name} className="size-11 bg-deep text-base text-primary-foreground" />
              <span className="line-clamp-2 min-w-0 font-semibold [overflow-wrap:anywhere]">{name}</span>
            </>
          ) : null}
        </div>
      }
    />
  );
}

export function AccountLayout() {
  const me = useMe();
  const { pathname } = useLocation();
  const companyId = /^\/negocios\/(?!nuevo(?:\/|$))([^/]+)/.exec(pathname)?.[1];
  const ready = me.data && !me.data.countryRequired;
  return (
    <WithSideMenu menu={ready ? companyId ? <CompanyMenu companyId={companyId} /> : <AccountMenu /> : null}>
      <div className="flex-1 px-4 py-7 sm:px-8 sm:py-9">
        <div className="mx-auto max-w-4xl">
          <Outlet />
        </div>
      </div>
    </WithSideMenu>
  );
}
