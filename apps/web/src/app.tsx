import { useTranslation } from 'react-i18next';
import { Link, Outlet, createBrowserRouter } from 'react-router';
import { Button } from '@/components/ui/button';
import { AccountPage } from '@/features/account/account-page';
import { LoginPage } from '@/features/account/login-page';
import { RegisterPage } from '@/features/account/register-page';
import { RequireSession } from '@/features/account/require-session';

function Layout() {
  const { t } = useTranslation();
  return (
    <>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4">
        {t('app.skipToContent')}
      </a>
      <header className="border-b px-4 py-3">
        <Link to="/" className="font-semibold">
          {t('app.name')}
        </Link>
      </header>
      <main id="main" className="mx-auto max-w-3xl px-4 py-8">
        <Outlet />
      </main>
    </>
  );
}

export function HomePage() {
  const { t } = useTranslation();
  return (
    <section aria-labelledby="home-title">
      <h1 id="home-title" className="text-2xl font-bold">
        {t('home.title')}
      </h1>
      <p className="mt-2 text-muted-foreground">{t('home.subtitle')}</p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button asChild>
          <Link to="/registro">{t('home.createAccount')}</Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/entrar">{t('home.login')}</Link>
        </Button>
      </div>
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
      { path: 'registro', element: <RegisterPage /> },
      { path: 'entrar', element: <LoginPage /> },
      // Rutas privadas (FR-014): sin sesión vigente llevan a /entrar y, al entrar, vuelven aquí.
      {
        element: (
          <RequireSession>
            <Outlet />
          </RequireSession>
        ),
        children: [{ path: 'cuenta', element: <AccountPage /> }],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routes);
