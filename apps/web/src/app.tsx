import { lazy, Suspense, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, Outlet, createBrowserRouter, useLocation } from 'react-router';
import { AccountLayout } from '@/components/layout/account-layout';
import { AuthLayout } from '@/components/layout/auth-layout';
import { NotFoundPage } from '@/components/layout/not-found-page';
import { RouteProgress } from '@/components/layout/route-progress';
import { Button } from '@/components/ui/button';
import { PrivatePageSkeleton } from '@/components/ui/skeleton';
import { ActivationPage } from '@/features/staff/activation-page';
import { AccountPage } from '@/features/account/account-page';
import { useMe } from '@/features/account/api';
import { LegalGate } from '@/features/account/legal-gate';
import { LocationPage } from '@/features/account/location-page';
import { LoginPage } from '@/features/account/login-page';
import { RegisterPage } from '@/features/account/register-page';
import { useAccountLinks } from '@/features/account/account-links';
import { HomePage } from '@/features/home/home-page';
import { RedirectIfSession, RequireSession, WELCOME_PATH } from '@/features/account/require-session';
import { TermsPage } from '@/features/account/terms-page';
import { SecurityPage } from '@/features/account/security-page';
import { WelcomePage } from '@/features/account/welcome-page';
import { ResourcePage } from '@/features/catalog/resource-page';
import { ResourcesPage } from '@/features/catalog/resources-page';
import { CompaniesPage } from '@/features/companies/companies-page';
import { CompanyFormPage } from '@/features/companies/company-form-page';
import { CompanyPage } from '@/features/companies/company-page';
import { EstablishmentsPage } from '@/features/companies/establishments-page';
import { TeamPage } from '@/features/companies/team-page';
import { VerificationPage } from '@/features/companies/verification-page';
import { InvitationPage } from '@/features/invitations/invitation-page';

/** Con textos pendientes, en vez de la página se piden. /terminos se puede leer y /entrar recibe a quien sale. */
const WITHOUT_GATE = ['/terminos', '/entrar'];

function Layout() {
  const { t } = useTranslation();
  const links = useAccountLinks();
  const me = useMe();
  const { pathname } = useLocation();
  const pending = me.data?.pendingLegal ?? [];
  const gate = pending.length > 0 && !WITHOUT_GATE.includes(pathname);
  return (
    <div className="flex min-h-dvh flex-col">
      <RouteProgress />
      <a
        href="#main"
        className="sr-only z-20 rounded-md bg-background px-3 py-2 font-medium focus:not-sr-only focus:absolute focus:left-4 focus:top-3"
      >
        {t('app.skipToContent')}
      </a>
      <header className="border-b bg-background">
        <div className="mx-auto flex min-h-16 max-w-7xl flex-wrap items-center justify-between gap-x-1 gap-y-1 px-4 py-2 sm:px-6">
          <Link to="/" translate="no" className="rounded-md text-[15px] font-extrabold tracking-tight whitespace-nowrap sm:text-xl">
            {t('app.name')}
          </Link>
          {links ? (
            <nav aria-label={t('nav.label')}>
              <ul className="flex flex-row-reverse items-center gap-0.5 sm:gap-2">
                {links.map((link) => (
                  <li key={link.to}>
                    <Button
                      asChild
                      size="sm"
                      variant={link.primary ? 'outline' : 'ghost'}
                      className="px-1.5 text-[13px] sm:px-4 sm:text-base"
                    >
                      <Link to={link.to}>{link.label}</Link>
                    </Button>
                  </li>
                ))}
              </ul>
            </nav>
          ) : null}
        </div>
      </header>
      <main id="main" className="flex flex-1 flex-col">
        {gate ? <LegalGate pending={pending} /> : <Outlet />}
      </main>
      <footer className="border-t bg-background">
        <div className="mx-auto max-w-7xl px-4 py-5 text-sm sm:px-6">
          <Link to="/terminos" className="inline-block py-1 text-muted-foreground underline underline-offset-4 hover:text-foreground">
            {t('footer.terms')}
          </Link>
        </div>
      </footer>
    </div>
  );
}

// R2B (plan.md, "Panel"): el panel interno se descarga solo al entrar en /interno.
const PanelPage = lazy(() => import('@/features/staff/panel-page').then((m) => ({ default: m.PanelPage })));

const AccountsPage = lazy(() => import('@/features/staff/accounts-page').then((m) => ({ default: m.AccountsPage })));
const RolesPage = lazy(() => import('@/features/staff/roles-page').then((m) => ({ default: m.RolesPage })));

const LegalTextsPage = lazy(() =>
  import('@/features/staff/legal-texts-page').then((m) => ({ default: m.LegalTextsPage })),
);

const ReviewsPage = lazy(() => import('@/features/staff/reviews-page').then((m) => ({ default: m.ReviewsPage })));
const ReviewPage = lazy(() => import('@/features/staff/review-page').then((m) => ({ default: m.ReviewPage })));

const HistoryPage = lazy(() => import('@/features/staff/history-page').then((m) => ({ default: m.HistoryPage })));
const CustomersPage = lazy(() =>
  import('@/features/staff/customers-page').then((m) => ({ default: m.CustomersPage })),
);

function Panel({ children }: { children: ReactNode }) {
  const { t } = useTranslation('staff');
  return <Suspense fallback={<PrivatePageSkeleton label={t('panel.loading')} rows={5} />}>{children}</Suspense>;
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
              <RedirectIfSession afterSignUp={WELCOME_PATH}>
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
      {
        path: 'bienvenida',
        element: (
          <RequireSession>
            <WelcomePage />
          </RequireSession>
        ),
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
          { path: 'negocios', element: <CompaniesPage /> },
          { path: 'negocios/nuevo', element: <CompanyFormPage /> },
          { path: 'negocios/:companyId', element: <CompanyPage /> },
          { path: 'negocios/:companyId/establecimientos', element: <EstablishmentsPage /> },
          { path: 'negocios/:companyId/equipo', element: <TeamPage /> },
          { path: 'negocios/:companyId/recursos', element: <ResourcesPage /> },
          { path: 'negocios/:companyId/recursos/:resourceId', element: <ResourcePage /> },
          { path: 'negocios/:companyId/verificacion', element: <VerificationPage /> },
        ],
      },
      { path: 'terminos', element: <TermsPage /> },
      // Pública: se puede abrir sin sesión (FR-040).
      { path: 'invitacion', element: <InvitationPage /> },
      // R2B: la activación se abre con el enlace. El panel no usa RequireSession: a quien no es personal le debe
      // parecer que no existe, sin mandarlo a entrar (FR-005).
      { path: 'activar', element: <ActivationPage /> },
      {
        path: 'interno',
        element: (
          <Panel>
            <PanelPage />
          </Panel>
        ),
      },
      {
        path: 'interno/cuentas',
        element: (
          <Panel>
            <AccountsPage />
          </Panel>
        ),
      },
      {
        path: 'interno/roles',
        element: (
          <Panel>
            <RolesPage />
          </Panel>
        ),
      },
      {
        path: 'interno/textos-legales',
        element: (
          <Panel>
            <LegalTextsPage />
          </Panel>
        ),
      },
      {
        path: 'interno/clientes',
        element: (
          <Panel>
            <CustomersPage />
          </Panel>
        ),
      },
      {
        path: 'interno/historial',
        element: (
          <Panel>
            <HistoryPage />
          </Panel>
        ),
      },
      {
        path: 'interno/negocios',
        element: (
          <Panel>
            <ReviewsPage />
          </Panel>
        ),
      },
      {
        path: 'interno/negocios/:companyId',
        element: (
          <Panel>
            <ReviewPage />
          </Panel>
        ),
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
];

export const createRouter = () => createBrowserRouter(routes);
