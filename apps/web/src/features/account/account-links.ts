import { useTranslation } from 'react-i18next';
import { useMe } from './api';

/**
 * Enlaces de cuenta según la sesión: con sesión, "Mi cuenta"; sin sesión, crear una cuenta e iniciar sesión.
 * Mientras se consulta la sesión no se muestra ninguno, para no enseñar unos y cambiarlos enseguida.
 */
export function useAccountLinks(): Array<{ to: string; label: string; primary: boolean }> | null {
  const { t } = useTranslation();
  const me = useMe();
  if (me.isPending) return null;
  if (me.data?.accountType === 'INTERNAL') return [{ to: '/interno', label: t('nav.panel'), primary: true }];
  if (me.data) return [{ to: '/cuenta', label: t('nav.myAccount'), primary: true }];
  return [
    { to: '/registro', label: t('home.createAccount'), primary: true },
    { to: '/entrar', label: t('home.login'), primary: false },
  ];
}
