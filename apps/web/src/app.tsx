import { useTranslation } from 'react-i18next';
import { Link, Outlet, createBrowserRouter } from 'react-router';
import { AccountLayout } from '@/components/layout/account-layout';
import { AuthLayout } from '@/components/layout/auth-layout';
import { DayBars } from '@/components/layout/day-bars';
import { Button } from '@/components/ui/button';
import { AccountPage } from '@/features/account/account-page';
import { LocationPage } from '@/features/account/location-page';
import { LoginPage } from '@/features/account/login-page';
import { RegisterPage } from '@/features/account/register-page';
import { useMe } from '@/features/account/api';
import { RedirectIfSession, RequireSession } from '@/features/account/require-session';
import { SecurityPage } from '@/features/account/security-page';

/**
 * Enlaces de cuenta según la sesión: con sesión, "Mi cuenta"; sin sesión, crear una cuenta e iniciar sesión.
 * Mientras se consulta la sesión no se muestra ninguno, para no enseñar unos y cambiarlos enseguida.
 */
function useAccountLinks(): Array<{ to: string; label: string; primary: boolean }> | null {
  const { t } = useTranslation();
  const me = useMe();
  if (me.isPending) return null;
  if (me.data) return [{ to: '/cuenta', label: t('nav.myAccount'), primary: true }];
  return [
    { to: '/registro', label: t('home.createAccount'), primary: true },
    { to: '/entrar', label: t('home.login'), primary: false },
  ];
}

function Layout() {
  const { t } = useTranslation();
  const links = useAccountLinks();
  return (
    <div className="flex min-h-dvh flex-col">
      <a
        href="#main"
        className="sr-only z-20 rounded-md bg-background px-3 py-2 font-medium focus:not-sr-only focus:absolute focus:left-4 focus:top-3"
      >
        {t('app.skipToContent')}
      </a>
      <header className="sticky top-0 z-10 flex min-h-16 flex-wrap items-center justify-between gap-x-2 gap-y-2 border-b bg-background px-4 py-2 sm:px-8">
        <Link to="/" className="font-bold tracking-tight text-primary sm:text-lg">
          {t('app.name')}
        </Link>
        {links ? (
          <nav aria-label={t('nav.label')}>
            <ul className="flex flex-row-reverse flex-wrap items-center gap-0.5 sm:gap-3">
              {links.map((link) => (
                <li key={link.to}>
                  <Button asChild size="sm" variant={link.primary ? 'default' : 'ghost'} className="px-2.5 text-[13px] sm:px-3 sm:text-sm">
                    <Link to={link.to}>{link.label}</Link>
                  </Button>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </header>
      <main id="main" className="flex flex-1 flex-col">
        <Outlet />
      </main>
    </div>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  const links = useAccountLinks();
  return (
    <section aria-labelledby="home-title" className="flex flex-1 items-center bg-primary text-primary-foreground">
      <div className="mx-auto grid w-full max-w-6xl items-center gap-12 px-4 py-14 sm:px-8 lg:grid-cols-2 lg:gap-16">
        <div>
          <h1 id="home-title" className="text-4xl leading-tight font-bold tracking-tight sm:text-5xl">
            {t('home.title')}
          </h1>
          <p className="mt-4 max-w-[46ch] text-lg">{t('home.subtitle')}</p>
          {links ? (
            <div className="mt-8 flex flex-wrap gap-3">
              {links.map((link) => (
                <Button key={link.to} asChild size="lg" variant={link.primary ? 'inverse' : 'inverseOutline'}>
                  <Link to={link.to}>{link.label}</Link>
                </Button>
              ))}
            </div>
          ) : null}
        </div>
        <DayBars />
      </div>
    </section>
  );
}

function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="nf-title" className="mx-auto w-full max-w-3xl px-4 py-14">
      <h1 id="nf-title" className="text-2xl font-bold">
        {t('notFound.title')}
      </h1>
      <Button asChild variant="link" className="mt-4 px-0">
        <Link to="/">{t('notFound.back')}</Link>
      </Button>
    </section>
  );
}

export const routes = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <HomePage /> },
      // Con una sesión abierta, registrarse o entrar lleva a /cuenta (o a la página pedida en ?volver=).
      {
        element: <AuthLayout />,
        children: [
          {
            path: 'registro',
            element: (
              <RedirectIfSession>
                <RegisterPage />
              </RedirectIfSession>
            ),
          },
          {
            path: 'entrar',
            element: (
              <RedirectIfSession>
                <LoginPage />
              </RedirectIfSession>
            ),
          },
        ],
      },
      // Rutas privadas (FR-014): sin sesión vigente llevan a /entrar y, al entrar, vuelven aquí.
      {
        element: (
          <RequireSession>
            <AccountLayout />
          </RequireSession>
        ),
        children: [
          { path: 'cuenta', element: <AccountPage /> },
          { path: 'cuenta/seguridad', element: <SecurityPage /> },
          { path: 'cuenta/ubicacion', element: <LocationPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routes);
