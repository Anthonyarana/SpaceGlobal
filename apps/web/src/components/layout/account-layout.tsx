// Marco de las páginas privadas: fondo celeste y navegación entre las secciones de la cuenta. Una cuenta que todavía
// no elige su país solo puede completar la ubicación (FR-007), así que no se le muestran las demás.
import { useTranslation } from 'react-i18next';
import { NavLink, Outlet } from 'react-router';
import { useMe } from '@/features/account/api';
import { cn } from '@/lib/utils';

const SECTIONS = [
  ['/cuenta', 'accountNav.data'],
  ['/cuenta/ubicacion', 'accountNav.location'],
  ['/cuenta/seguridad', 'accountNav.security'],
  ['/negocios', 'accountNav.businesses'],
] as const;

export function AccountLayout() {
  const { t } = useTranslation();
  const me = useMe();
  return (
    <div className="flex-1 bg-canvas px-4 py-8 sm:py-12">
      <div className="mx-auto grid max-w-4xl gap-8">
        {me.data && !me.data.countryRequired ? (
          <nav aria-label={t('accountNav.label')} className="border-b">
            <ul className="-mb-px flex flex-wrap gap-x-6">
              {SECTIONS.map(([to, label]) => (
                <li key={to}>
                  <NavLink
                    to={to}
                    // "Mis negocios" sigue marcada dentro de un negocio.
                    end={to !== '/negocios'}
                    className={({ isActive }) =>
                      cn(
                        'block border-b-2 border-transparent py-3 font-medium whitespace-nowrap text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2',
                        isActive && 'border-primary text-primary',
                      )
                    }
                  >
                    {t(label)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        <Outlet />
      </div>
    </div>
  );
}
