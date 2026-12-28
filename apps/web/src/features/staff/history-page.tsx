// R2B T342: /interno/historial (spec 003, US5). El servidor decide: sin el permiso responde 404 y aquí se ve "página no
// encontrada". Los filtros van en la dirección: son códigos, fechas y un identificador, ningún dato personal.
import {
  ACTIVITY_PAGE_SIZE,
  type ActivityEntry,
  IDENTITY_ACTIONS,
  ROLE_LEVELS,
  STAFF_ORGANIZATION_ACTIONS,
  VIEW_ACTIONS,
} from '@spaceglobal/contracts';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useSearchParams } from 'react-router';
import { NotFoundPage } from '@/components/layout/not-found-page';
import { Button } from '@/components/ui/button';
import { PrivatePageSkeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/account/api';
import { type LocationValue, LocationFields, useLocationNames } from '@/features/location/location-fields';
import { cn } from '@/lib/utils';
import { BackLink } from '@/components/ui/back-link';
import { type HistoryTab, useHistory } from './history-api';
import { isDay, startOfDay } from './history-dates';
import { actionText, permissionsText, reasonText } from './history-text';

const TABS: readonly HistoryTab[] = ['cuentas', 'negocios'];
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ROLE = /^[A-Z][A-Z0-9_]{0,19}$/;
const PLACE = /^[A-Z0-9]{1,8}$/;
const FIELD =
  'h-[54px] w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base font-normal focus-visible:outline-2 focus-visible:outline-offset-2';

/**
 * Una fecha que se puede escribir con el teclado. Mientras se teclea el año, el navegador entrega "0002", "0020"…: eso
 * se guarda aquí y solo se consulta con la fecha completa (cada consulta queda registrada).
 */
function DayField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  const [draft, setDraft] = useState(value);
  const [applied, setApplied] = useState(value);
  if (value !== applied) {
    setApplied(value);
    setDraft(value);
  }
  return (
    <label className="grid gap-1.5 text-[15px] font-semibold">
      {label}
      <input
        type="date"
        min="2000-01-01"
        max="2099-12-31"
        value={draft}
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          if (next === '' || isDay(next)) onChange(next);
        }}
        className={FIELD}
      />
    </label>
  );
}

function Entry({ entry, tab, when }: { entry: ActivityEntry; tab: HistoryTab; when: string }) {
  const { t } = useTranslation('staff');
  const { placeName } = useLocationNames();
  const reason = reasonText(t, entry.reason);
  const details = [
    { label: t('history.who'), value: entry.person ?? t(tab === 'cuentas' ? 'history.server' : 'history.unknownPerson') },
    { label: t('history.about'), value: entry.subject },
    { label: t('history.place'), value: entry.place ? placeName(entry.place) : null },
    { label: t('history.role'), value: entry.role },
    { label: t('history.detail'), value: reason },
    { label: t('history.added'), value: permissionsText(t, entry.added) },
    { label: t('history.removed'), value: permissionsText(t, entry.removed) },
  ].filter((d) => d.value);
  return (
    <li className="grid gap-2 rounded-xl border bg-background p-5">
      <h2 className="font-semibold break-words">{actionText(t, entry.action)}</h2>
      <p className="text-sm text-muted-foreground">
        <time dateTime={entry.occurredAt}>{when}</time>
      </p>
      <dl className="grid gap-1 text-sm">
        {details.map((d) => (
          <div key={d.label} className="break-words">
            <dt className="inline font-medium">{d.label}: </dt>
            <dd className="inline">{d.value}</dd>
          </div>
        ))}
      </dl>
    </li>
  );
}

export function HistoryPage() {
  const { t } = useTranslation('staff');
  const me = useMe();
  const [params, setParams] = useSearchParams();
  const tab: HistoryTab = params.get('pestana') === 'negocios' ? 'negocios' : 'cuentas';
  const actions: readonly string[] = tab === 'cuentas' ? IDENTITY_ACTIONS : STAFF_ORGANIZATION_ACTIONS;
  const valid = (name: string, ok: (v: string) => boolean) => {
    const value = params.get(name) ?? '';
    return ok(value) ? value : '';
  };
  const role = valid('cargo', (v) => ROLE.test(v));
  const level = valid('nivel', (v) => (ROLE_LEVELS as readonly string[]).includes(v));
  // La persona se elige dentro de un cargo: así la lista no trae a toda la empresa.
  const person = role || level ? valid('persona', (v) => UUID.test(v)) : '';
  const country = tab === 'negocios' ? valid('pais', (v) => /^[A-Z]{2}$/.test(v)) : '';
  const division = country ? valid('provincia', (v) => PLACE.test(v)) : '';
  const city = division ? valid('ciudad', (v) => PLACE.test(v)) : '';
  const action = valid('accion', (v) => actions.includes(v));
  const views = params.get('consultas') === '1' || VIEW_ACTIONS.includes(action);
  const from = valid('desde', isDay);
  const to = valid('hasta', isDay);
  const page = Math.min(10_000, Math.max(1, Number.parseInt(params.get('pagina') ?? '1', 10) || 1));
  const zone = me.data?.timeZone ?? 'America/Guayaquil';

  const query = new URLSearchParams({
    ...(country ? { country } : {}),
    ...(division ? { division } : {}),
    ...(city ? { city } : {}),
    ...(role ? { role } : level ? { level } : {}),
    ...(person ? { person } : {}),
    ...(views || action ? {} : { onlyChanges: 'true' }),
    ...(action ? { action } : {}),
    ...(from ? { from: startOfDay(from, zone) } : {}),
    ...(to ? { to: startOfDay(to, zone, 1) } : {}),
    page: String(page),
  }).toString();
  // Espera a saber la zona horaria de la persona: si no, las fechas se consultarían dos veces.
  const history = useHistory(tab, query, !me.isPending);

  useEffect(() => {
    document.title = `${t('history.title')} · SpaceGlobal 360`;
  }, [t]);

  if (history.error?.status === 404) return <NotFoundPage />;

  const change = (values: Record<string, string>) => {
    const next = new URLSearchParams(params);
    for (const [name, value] of Object.entries({ pagina: '', ...values })) {
      if (value) next.set(name, value);
      else next.delete(name);
    }
    setParams(next, { replace: true });
  };
  const filter = (name: string, value: string) => change({ [name]: value });
  const place = (next: LocationValue) => change({ pais: next.country, provincia: next.division, ciudad: next.city });
  const format = new Intl.DateTimeFormat(me.data?.locale ?? 'es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: zone,
  });
  const pages = Math.max(1, Math.ceil((history.data?.total ?? 0) / ACTIVITY_PAGE_SIZE));

  return (
    <section
      aria-labelledby="history-title"
      className="mx-auto grid w-full max-w-4xl grid-cols-[minmax(0,1fr)] content-start gap-6 px-4 py-7 sm:px-8 sm:py-9"
    >
      <div className="grid justify-items-start gap-2">
        <BackLink to="/interno">
          {t('accounts.back')}
        </BackLink>
        <h1 id="history-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('history.title')}
        </h1>
        <p className="text-muted-foreground">{t('history.intro')}</p>
      </div>

      <nav aria-label={t('history.tabs.label')} className="flex gap-2">
        {TABS.map((name) => (
          <Button key={name} asChild variant={tab === name ? 'default' : 'outline'}>
            <Link to={`?pestana=${name}`} replace aria-current={tab === name ? 'page' : undefined}>
              {t(`history.tabs.${name}`)}
            </Link>
          </Button>
        ))}
      </nav>

      <div className="grid gap-3 rounded-xl border bg-background p-5 sm:grid-cols-2">
        {tab === 'negocios' ? (
          <div className="grid gap-3 sm:col-span-2">
            <LocationFields filter value={{ country, division, city }} onChange={place} />
          </div>
        ) : null}
        <label className="grid gap-1.5 text-[15px] font-semibold">
          {t('history.filter.position')}
          <select
            value={role ? `cargo:${role}` : level ? `nivel:${level}` : ''}
            onChange={(e) => {
              const [name = '', value = ''] = e.target.value.split(':');
              change({ cargo: '', nivel: '', persona: '', ...(name ? { [name]: value } : {}) });
            }}
            className={FIELD}
          >
            <option value="">{t('history.filter.anyPosition')}</option>
            {ROLE_LEVELS.map((l) => (
              <optgroup key={l} label={t(`roles.level.${l}`)}>
                <option value={`nivel:${l}`}>
                  {t('history.filter.wholeLevel', { level: t(`roles.level.${l}`).toLowerCase() })}
                </option>
                {history.data?.roles
                  .filter((r) => r.level === l)
                  .map((r) => (
                    <option key={r.code} value={`cargo:${r.code}`}>
                      {r.name}
                    </option>
                  ))}
              </optgroup>
            ))}
          </select>
        </label>
        {role || level ? (
          <label className="grid gap-1.5 text-[15px] font-semibold">
            {t('history.filter.person')}
            <select value={person} onChange={(e) => filter('persona', e.target.value)} className={FIELD}>
              <option value="">{t('history.filter.everyone')}</option>
              {history.data?.people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label className={cn('grid gap-1.5 text-[15px] font-semibold', (role || level) && 'sm:col-span-2')}>
          {t('history.filter.action')}
          <select value={action} onChange={(e) => filter('accion', e.target.value)} className={FIELD}>
            <option value="">{t('history.filter.anyAction')}</option>
            {actions.filter((code) => views || !VIEW_ACTIONS.includes(code)).map((code) => (
              <option key={code} value={code}>
                {actionText(t, code)}
              </option>
            ))}
          </select>
        </label>
        <DayField label={t('history.filter.from')} value={from} onChange={(v) => filter('desde', v)} />
        <DayField label={t('history.filter.to')} value={to} onChange={(v) => filter('hasta', v)} />
        <label className="flex min-h-11 items-center gap-3 sm:col-span-2">
          <input
            type="checkbox"
            checked={views}
            onChange={(e) =>
              change({
                consultas: e.target.checked ? '1' : '',
                ...(!e.target.checked && VIEW_ACTIONS.includes(action) ? { accion: '' } : {}),
              })
            }
            className="size-5 shrink-0 accent-primary"
          />
          {t('history.filter.views')}
        </label>
      </div>

      {history.data && !history.isPlaceholderData ? (
        <>
          <p role="status" className="text-sm font-medium">
            {t('history.total', { count: history.data.total })}
          </p>
          <ul className="grid gap-3">
            {history.data.items.map((entry) => (
              <Entry key={entry.id} entry={entry} tab={tab} when={format.format(new Date(entry.occurredAt))} />
            ))}
          </ul>
        </>
      ) : history.isError ? (
        <div role="alert" className="grid justify-items-start gap-3">
          <p>{t('history.unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void history.refetch()}>
            {t('panel.retry')}
          </Button>
        </div>
      ) : (
        <PrivatePageSkeleton label={t('history.loading')} rows={4} />
      )}

      {pages > 1 ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" disabled={page <= 1} onClick={() => filter('pagina', String(page - 1))}>
            {t('reviews.previous')}
          </Button>
          <p className="text-sm">{t('reviews.page', { page, pages })}</p>
          <Button type="button" variant="outline" disabled={page >= pages} onClick={() => filter('pagina', String(page + 1))}>
            {t('reviews.next')}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
