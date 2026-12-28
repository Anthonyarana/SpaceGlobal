// R2B T344: /interno/clientes (spec 003, US6). Se busca por correo exacto. El servidor decide: una cuenta interna
// responde como si no existiera.
import { zodResolver } from '@hookform/resolvers/zod';
import {
  BLOCK_REASONS,
  type BlockReason,
  type Customer,
  type SearchCustomer,
  searchCustomerSchema,
} from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { fieldMessage, zodCodeMap } from '@/components/forms/form-errors';
import { TextField } from '@/components/forms/text-field';
import { NotFoundPage } from '@/components/layout/not-found-page';
import { Button } from '@/components/ui/button';
import { PrivatePageSkeleton } from '@/components/ui/skeleton';
import { type ApiError, useMe } from '@/features/account/api';
import { Badge } from '@/components/ui/badge';
import { BackLink } from '@/components/ui/back-link';
import { Alert } from './alert';
import { useCustomerChange, useCustomerCompanies, useCustomerSearch } from './customers-api';

function Account({
  customer,
  createdAt,
  onChanged,
  onConflict,
}: {
  customer: Customer;
  createdAt: string;
  onChanged: (next: Customer) => void;
  onConflict: () => void;
}) {
  const { t } = useTranslation('staff');
  const companies = useCustomerCompanies(customer.id);
  const change = useCustomerChange();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState<BlockReason | ''>('');
  const [missing, setMissing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const form = useRef<HTMLFormElement>(null);
  const blocked = customer.status === 'BLOCKED';
  useEffect(() => {
    if (open) form.current?.querySelector<HTMLElement>('select, button')?.focus();
  }, [open]);
  const close = () => {
    setOpen(false);
    change.reset();
    trigger.current?.focus();
  };

  const submit = async () => {
    if (!blocked && !reason) {
      setMissing(true);
      return;
    }
    try {
      // La versión es la de la cuenta que se está viendo: si otra persona la cambió, no se pisa.
      const next = await change.mutateAsync({
        id: customer.id,
        version: customer.version,
        ...(blocked ? {} : { reason: reason as BlockReason }),
      });
      setOpen(false);
      setReason('');
      onChanged(next);
      trigger.current?.focus();
    } catch (error) {
      if ((error as ApiError).code !== 'VERSION_CONFLICT') return;
      // Se vuelve a buscar para ver cómo quedó. La confirmación se cierra: si la otra persona ya la bloqueó, el mismo
      // botón pasaría a decir "Sí, desbloquear" y un segundo clic desharía su bloqueo.
      setOpen(false);
      trigger.current?.focus();
      onConflict();
    }
  };
  const verb = blocked ? 'unblock' : 'block';
  const failure = (error: ApiError) => {
    if (error.code === 'VERSION_CONFLICT') return t('customers.changed');
    if (error.status === 401 || error.status === 404) return t('reviews.errors.session');
    return t('accounts.errors.unavailable');
  };

  return (
    <article aria-labelledby="customer-name" className="grid gap-3 rounded-xl border bg-background p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h2 id="customer-name" className="min-w-0 text-lg font-semibold break-words">
          {customer.fullName}
        </h2>
        <Badge tone={customer.status === 'ACTIVE' ? 'ok' : 'bad'}>
          {t(`customers.status.${customer.status}`)}
        </Badge>
      </div>
      <dl className="grid gap-1 text-sm">
        <div>
          <dt className="inline font-medium">{t('customers.createdAt')}: </dt>
          <dd className="inline">{createdAt}</dd>
        </div>
        <div>
          <dt className="inline font-medium">{t('customers.companies')}: </dt>
          <dd className="inline">
            {companies.data ?? t(companies.isError ? 'customers.companiesUnavailable' : 'customers.companiesLoading')}
          </dd>
        </div>
      </dl>
      <Button
        ref={trigger}
        type="button"
        variant="outline"
        size="sm"
        className="justify-self-start"
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
      >
        {t(`customers.action.${verb}`)}
      </Button>
      {open ? (
        <form
          ref={form}
          noValidate
          aria-label={t(`customers.action.${verb}`)}
          className="grid gap-3 rounded-lg bg-soft p-4"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') close();
          }}
        >
          <p className="text-sm">{t(`customers.confirm.${verb}`)}</p>
          {blocked ? null : (
            <div className="grid gap-1.5">
              <label htmlFor="block-reason" className="text-[15px] font-semibold">
                {t('accounts.reason')}
              </label>
              <select
                id="block-reason"
                value={reason}
                aria-invalid={missing && !reason ? true : undefined}
                aria-describedby={missing && !reason ? 'block-reason-missing' : undefined}
                onChange={(event) => setReason(event.target.value as BlockReason | '')}
                className="h-[54px] w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
              >
                <option value="">{t('accounts.chooseReason')}</option>
                {BLOCK_REASONS.map((code) => (
                  <option key={code} value={code}>
                    {t(`history.reason.${code}`)}
                  </option>
                ))}
              </select>
              {missing && !reason ? (
                <p id="block-reason-missing" role="alert" className="text-sm font-medium text-destructive">
                  {t('accounts.errors.noReason')}
                </p>
              ) : null}
            </div>
          )}
          <div className="flex flex-wrap gap-3">
            <Button type="submit" disabled={change.isPending} aria-disabled={change.isPending}>
              {change.isPending ? t('accounts.sending') : t(`customers.submit.${verb}`)}
            </Button>
            <Button type="button" variant="outline" onClick={close}>
              {t('accounts.cancel')}
            </Button>
          </div>
        </form>
      ) : null}
      <Alert>{change.error ? failure(change.error) : null}</Alert>
    </article>
  );
}

function Search() {
  const { t } = useTranslation('staff');
  const { t: tAccount } = useTranslation('account');
  const me = useMe();
  const search = useCustomerSearch();
  const [customer, setCustomer] = useState<Customer | null | undefined>(undefined);
  const [done, setDone] = useState('');
  const searched = useRef('');
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<SearchCustomer>({
    resolver: zodResolver(searchCustomerSchema, { error: zodCodeMap }),
    defaultValues: { email: '' },
  });

  const find = async (email: string) => {
    searched.current = email;
    try {
      setCustomer((await search.mutateAsync(email)).account);
    } catch {
      setCustomer(undefined);
    }
  };

  if (search.error?.status === 404) return <NotFoundPage />;
  const format = new Intl.DateTimeFormat(me.data?.locale ?? 'es-EC', {
    dateStyle: 'long',
    ...(me.data ? { timeZone: me.data.timeZone } : {}),
  });

  return (
    <section
      aria-labelledby="customers-title"
      className="mx-auto grid w-full max-w-4xl grid-cols-[minmax(0,1fr)] content-start gap-6 px-4 py-7 sm:px-8 sm:py-9"
    >
      <div className="grid justify-items-start gap-2">
        <BackLink to="/interno">
          {t('accounts.back')}
        </BackLink>
        <h1 id="customers-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('customers.title')}
        </h1>
        <p className="text-muted-foreground">{t('customers.intro')}</p>
      </div>

      <form
        noValidate
        role="search"
        className="grid gap-3 rounded-xl border bg-background p-5"
        onSubmit={(event) =>
          void handleSubmit(async ({ email }) => {
            setDone('');
            setCustomer(undefined);
            await find(email);
          })(event)
        }
      >
        <TextField
          id="email"
          type="email"
          label={t('customers.email')}
          hint={t('customers.emailHint')}
          autoComplete="off"
          inputMode="email"
          autoCapitalize="off"
          spellCheck={false}
          required
          error={errors.email ? fieldMessage(tAccount, 'email', errors.email.message) : undefined}
          {...register('email')}
        />
        <Button type="submit" className="justify-self-start" disabled={isSubmitting} aria-disabled={isSubmitting}>
          {isSubmitting ? t('customers.searching') : t('customers.search')}
        </Button>
      </form>

      <Alert>{search.error ? t(search.error.status === 401 ? 'reviews.errors.session' : 'customers.unavailable') : null}</Alert>
      <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium break-words empty:hidden">
        {customer === null ? t('customers.notFound') : done}
      </p>
      {search.isPending && !customer ? <PrivatePageSkeleton label={t('customers.searching')} rows={3} /> : null}
      {customer ? (
        <Account
          key={customer.id}
          customer={customer}
          createdAt={format.format(new Date(customer.createdAt))}
          onChanged={(next) => {
            setCustomer(next);
            setDone(t(`customers.done.${next.status}`, { name: next.fullName }));
          }}
          onConflict={() => {
            setDone('');
            void find(searched.current);
          }}
        />
      ) : null}
    </section>
  );
}

export function CustomersPage() {
  const { t } = useTranslation('staff');
  const me = useMe();
  useEffect(() => {
    document.title = `${t('customers.title')} · SpaceGlobal 360`;
  }, [t]);
  // No hay nada que pedir al abrir: el permiso se mira en la sesión, y el servidor lo exige en cada acción.
  if (me.isPending) return <PrivatePageSkeleton label={t('panel.loading')} rows={3} />;
  if (!me.data?.permissions.includes('CLIENTES_BLOQUEAR')) return <NotFoundPage />;
  return <Search />;
}
