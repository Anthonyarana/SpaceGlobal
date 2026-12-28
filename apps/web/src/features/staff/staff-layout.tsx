// T451: el marco del panel interno, con el menú de lo que permite el rol. A quien no es personal no se le muestra nada
// de esto: la página responde "no encontrada" (FR-005). El servidor decide siempre; el menú solo evita ofrecer de más.
import { useTranslation } from 'react-i18next';
import { Outlet } from 'react-router';
import { type MenuItem, SideMenu, WithSideMenu } from '@/components/layout/side-menu';
import { usePanel } from './api';

export function StaffLayout() {
  const { t } = useTranslation('staff');
  const permissions = usePanel().data?.permissions;
  const items: MenuItem[] = [{ to: '/interno', label: t('panel.menu.home'), icon: 'home', end: true }];
  if (permissions?.includes('NEGOCIOS_VER'))
    items.push({ to: '/interno/negocios', label: t('panel.section.businesses.title'), icon: 'briefcase' });
  if (permissions?.includes('CLIENTES_BLOQUEAR'))
    items.push({ to: '/interno/clientes', label: t('panel.section.customers.title'), icon: 'person' });
  if (permissions?.includes('CUENTAS_ADMINISTRAR'))
    items.push({ to: '/interno/cuentas', label: t('panel.section.accounts.title'), icon: 'people' });
  if (permissions?.includes('ROLES_ADMINISTRAR'))
    items.push({ to: '/interno/roles', label: t('panel.section.roles.title'), icon: 'key' });
  if (permissions?.includes('HISTORIAL_VER'))
    items.push({ to: '/interno/historial', label: t('panel.section.history.title'), icon: 'list' });
  if (permissions?.includes('TEXTOS_LEGALES_ADMINISTRAR'))
    items.push({ to: '/interno/textos-legales', label: t('panel.section.legal.title'), icon: 'sheet' });
  return (
    <WithSideMenu menu={permissions ? <SideMenu dark label={t('panel.sections')} items={items} /> : null}>
      <Outlet />
    </WithSideMenu>
  );
}
