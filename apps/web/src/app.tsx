import { useTranslation } from 'react-i18next';
import { Link, Outlet, createBrowserRouter } from 'react-router';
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
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4">
        {t('app.skipToContent')}
      </a>
      <header className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
        <Link to="/" className="font-semibold">
          {t('app.name')}
        </Link>
        {links ? (
          <nav aria-label={t('nav.label')}>
            <ul className="flex flex-wrap gap-4 text-sm">
              {links.map((link) => (
                <li key={link.to}>
                  <Link to={link.to} className="font-medium underline-offset-4 hover:underline">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
      </header>
      <main id="main" className="mx-auto max-w-3xl px-4 py-8">
        <Outlet />
      </main>
    </>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  const links = useAccountLinks();
  return (
    <section aria-labelledby="home-title">
      <h1 id="home-title" className="text-2xl font-bold">
        {t('home.title')}
      </h1>
      <p className="mt-2 text-muted-foreground">{t('home.subtitle')}</p>
      {links ? (
        <div className="mt-6 flex flex-wrap gap-3">
          {links.map((link) => (
            <Button key={link.to} asChild variant={link.primary ? 'default' : 'outline'}>
              <Link to={link.to}>{link.label}</Link>
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

function NotFoundPage() {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="nf-title">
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
      // Rutas privadas (FR-014): sin sesión vigente llevan a /entrar y, al entrar, vuelven aquí.
      {
        element: (
          <RequireSession>
            <Outlet />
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
