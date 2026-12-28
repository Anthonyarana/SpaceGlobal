// R2B T320: /interno/cuentas (FR-008, FR-009, FR-011, FR-014, FR-031). El servidor decide: a quien no tiene el permiso
// le responde 404 y aquí se ve "página no encontrada". El enlace de activación vive solo en esta pantalla, hasta que
// se cierra: no se guarda en el navegador ni se puede volver a pedir.
import { zodResolver } from '@hookform/resolvers/zod';
import {
  type ActivationLink,
  createStaffSchema,
  DEACTIVATION_REASONS,
  type DeactivationReason,
  type InternalRole,
  type StaffAccount,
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
import { useStaff, useStaffChange } from './accounts-api';
import { Alert } from './alert';
import { useRoles } from './roles-api';

type Shown = ActivationLink & { name: string };
/** Tras una acción: el enlace nuevo, si lo hay, o de quién es la cuenta cuyo enlace dejó de servir. */
type Outcome = { shown?: Shown | undefined; annulled?: string };
type Action = 'roles' | 'link' | 'deactivate' | 'reactivate';

function useFailure() {
  const { t } = useTranslation('staff');
  return (error: ApiError) => {
    switch (error.code) {
      case 'EMAIL_ALREADY_REGISTERED':
        return t('accounts.errors.emailTaken');
      case 'OWN_ACCOUNT':
        return t('accounts.errors.own');
      case 'ACCOUNT_DEACTIVATED':
        return t('accounts.errors.deactivated');
      case 'ROLE_UNAVAILABLE':
        return t('accounts.errors.roleUnavailable');
      default:
        return t('accounts.errors.unavailable');
    }
  };
}

function LinkNotice({ shown, onClose }: { shown: Shown; onClose: () => void }) {
  const { t } = useTranslation('staff');
  const ref = useRef<HTMLHeadingElement>(null);
  const [copied, setCopied] = useState<boolean | null>(null);
  useEffect(() => ref.current?.focus(), [shown.link]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shown.link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };

  return (
    <section aria-labelledby="link-title" className="grid gap-3 rounded-xl border-2 border-primary bg-soft p-5">
      <h2 id="link-title" ref={ref} tabIndex={-1} className="text-lg font-semibold break-words outline-none">
        {t('accounts.link.title', { name: shown.name })}
      </h2>
      <p className="text-sm">{t('accounts.link.once')}</p>
      <label htmlFor="activation-link" className="text-[15px] font-semibold">
        {t('accounts.link.label')}
      </label>
      <input
        id="activation-link"
        readOnly
        value={shown.link}
        onFocus={(event) => event.currentTarget.select()}
        className="h-[54px] w-full rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
      />
      <div className="flex flex-wrap gap-3">
        <Button type="button" onClick={() => void copy()}>
          {t('accounts.link.copy')}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('accounts.link.done')}
        </Button>
      </div>
      <p role="status" className="text-sm font-medium empty:hidden">
        {copied === null ? '' : copied ? t('accounts.link.copied') : t('accounts.link.copyFailed')}
      </p>
    </section>
  );
}

const isActive = (roles: InternalRole[], code: string) => roles.some((role) => role.active && role.code === code);

/** Los roles salen de la base. Uno desactivado solo aparece en la cuenta que ya lo tiene, para poder quitárselo. */
function RoleBoxes({
  prefix,
  roles,
  held = [],
  inputs,
}: {
  prefix: string;
  roles: InternalRole[];
  held?: readonly string[];
  inputs: (role: string) => React.ComponentProps<'input'>;
}) {
  const { t } = useTranslation('staff');
  return (
    <>
      {roles
        .filter((role) => role.active || held.includes(role.code))
        .map((role) => (
          <div key={role.code} className="flex min-h-11 items-center gap-3">
            <input
              id={`${prefix}-${role.code}`}
              type="checkbox"
              value={role.code}
              className="size-6 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2"
              {...inputs(role.code)}
            />
            <label htmlFor={`${prefix}-${role.code}`}>
              {role.active ? role.name : t('accounts.inactiveRole', { name: role.name })}
            </label>
          </div>
        ))}
    </>
  );
}

function CreateForm({
  roles,
  onCreated,
  onCancel,
}: {
  roles: InternalRole[];
  onCreated: (shown: Shown) => void;
  onCancel: () => void;
}) {
  const { t } = useTranslation('staff');
  const { t: tAccount } = useTranslation('account');
  const change = useStaffChange();
  const failure = useFailure();
  const {
    register,
    handleSubmit,
    setFocus,
    getValues,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<{ fullName: string; email: string; roles: string[] }>({
    resolver: zodResolver(createStaffSchema, { error: zodCodeMap }),
    defaultValues: { fullName: '', email: '', roles: [] },
  });
  useEffect(() => setFocus('fullName'), [setFocus]);
  // Un rol marcado que otra persona desactivó mientras tanto ya no se ve, así que tampoco se envía.
  useEffect(() => {
    setValue(
      'roles',
      getValues('roles').filter((code) => isActive(roles, code)),
    );
  }, [roles, getValues, setValue]);

  return (
    <form
      noValidate
      aria-labelledby="create-title"
      className="grid gap-4 rounded-xl border bg-background p-5"
      onSubmit={(event) =>
        void handleSubmit(async (body) => {
          try {
            const link = await change.mutateAsync({ kind: 'create', body });
            if (link) onCreated({ ...link, name: body.fullName });
          } catch {
            // El mensaje se muestra abajo.
          }
        })(event)
      }
    >
      <h2 id="create-title" className="text-lg font-semibold">
        {t('accounts.create.title')}
      </h2>
      <TextField
        id="fullName"
        label={t('accounts.create.name')}
        autoComplete="off"
        required
        error={errors.fullName ? fieldMessage(tAccount, 'fullName', errors.fullName.message) : undefined}
        {...register('fullName')}
      />
      <TextField
        id="email"
        type="email"
        label={t('accounts.create.email')}
        hint={t('accounts.create.emailHint')}
        autoComplete="off"
        inputMode="email"
        autoCapitalize="off"
        spellCheck={false}
        required
        error={errors.email ? fieldMessage(tAccount, 'email', errors.email.message) : undefined}
        {...register('email')}
      />
      <fieldset className="grid gap-1" aria-describedby={errors.roles ? 'create-roles-error' : undefined}>
        <legend className="mb-1 text-[15px] font-semibold">{t('accounts.roles')}</legend>
        <RoleBoxes prefix="create" roles={roles} inputs={() => register('roles')} />
        {errors.roles ? (
          <p id="create-roles-error" className="text-sm font-medium text-destructive">
            {t('accounts.errors.noRole')}
          </p>
        ) : null}
      </fieldset>
      <Alert>{change.error ? failure(change.error) : null}</Alert>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting} aria-disabled={isSubmitting}>
          {isSubmitting ? t('accounts.sending') : t('accounts.create.submit')}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('accounts.cancel')}
        </Button>
      </div>
    </form>
  );
}

/** Confirmación de una acción sobre una cuenta. El foco entra al abrirse y Escape la cierra. */
function ActionForm({
  account,
  roles: allRoles,
  action,
  onClose,
  onDone,
}: {
  account: StaffAccount;
  roles: InternalRole[];
  action: Action;
  onClose: () => void;
  onDone: (message: string, outcome: Outcome) => void;
}) {
  const { t } = useTranslation('staff');
  const change = useStaffChange();
  const failure = useFailure();
  const [roles, setRoles] = useState<string[]>(() => account.roles);
  const [reason, setReason] = useState<DeactivationReason | ''>('');
  const [missing, setMissing] = useState(false);
  // Un rol marcado que otra persona desactivó mientras tanto ya no se ve, así que tampoco se envía.
  const chosen = roles.filter((code) => account.roles.includes(code) || isActive(allRoles, code));
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>('input, select, button')?.focus(), []);
  const id = account.id;
  const name = account.fullName;

  const submit = async () => {
    if ((action === 'roles' && chosen.length === 0) || (action === 'deactivate' && !reason)) {
      setMissing(true);
      return;
    }
    try {
      const link = await change.mutateAsync(
        action === 'roles'
          ? { kind: action, id, roles: chosen }
          : action === 'deactivate'
            ? { kind: action, id, reason: reason as DeactivationReason }
            : { kind: action, id },
      );
      onDone(t(`accounts.done.${action}`, { name }), {
        shown: link ? { ...link, name } : undefined,
        ...(action === 'deactivate' ? { annulled: name } : {}),
      });
    } catch {
      // El mensaje se muestra abajo.
    }
  };

  return (
    <form
      ref={ref}
      noValidate
      aria-label={`${t(`accounts.action.${action}`)}: ${name}`}
      className="grid gap-3 rounded-lg bg-soft p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onClose();
      }}
    >
      {action === 'roles' ? (
        <fieldset className="grid gap-1" aria-describedby={missing && roles.length === 0 ? `${id}-missing` : undefined}>
          <legend className="mb-1 text-[15px] font-semibold">{t('accounts.roles')}</legend>
          <RoleBoxes
            prefix={id}
            roles={allRoles}
            held={account.roles}
            inputs={(role) => ({
              checked: roles.includes(role),
              onChange: (event) =>
                setRoles((now) => (event.target.checked ? [...now, role] : now.filter((r) => r !== role))),
            })}
          />
          {missing && roles.length === 0 ? (
            <p id={`${id}-missing`} role="alert" className="text-sm font-medium text-destructive">
              {t('accounts.errors.noRole')}
            </p>
          ) : null}
        </fieldset>
      ) : action === 'deactivate' ? (
        <div className="grid gap-1.5">
          <p className="text-sm">{t('accounts.confirm.deactivate')}</p>
          <label htmlFor={`${id}-reason`} className="text-[15px] font-semibold">
            {t('accounts.reason')}
          </label>
          <select
            id={`${id}-reason`}
            value={reason}
            aria-invalid={missing && !reason ? true : undefined}
            aria-describedby={missing && !reason ? `${id}-missing` : undefined}
            onChange={(event) => setReason(event.target.value as DeactivationReason | '')}
            className="h-[54px] w-full rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <option value="">{t('accounts.chooseReason')}</option>
            {DEACTIVATION_REASONS.map((code) => (
              <option key={code} value={code}>
                {t(`accounts.reasons.${code}`)}
              </option>
            ))}
          </select>
          {missing && !reason ? (
            <p id={`${id}-missing`} role="alert" className="text-sm font-medium text-destructive">
              {t('accounts.errors.noReason')}
            </p>
          ) : null}
        </div>
      ) : (
        <p className="text-sm">{t(`accounts.confirm.${action}`)}</p>
      )}
      <Alert>{change.error ? failure(change.error) : null}</Alert>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={change.isPending} aria-disabled={change.isPending}>
          {change.isPending ? t('accounts.sending') : t(`accounts.submit.${action}`)}
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          {t('accounts.cancel')}
        </Button>
      </div>
    </form>
  );
}

function Account({
  account,
  roles: allRoles,
  formatDate,
  onDone,
}: {
  account: StaffAccount;
  roles: InternalRole[];
  formatDate: (iso: string) => string;
  onDone: (message: string, outcome: Outcome) => void;
}) {
  const { t } = useTranslation('staff');
  const [open, setOpen] = useState<Action | null>(null);
  const triggers = useRef<Partial<Record<Action, HTMLButtonElement | null>>>({});
  const actions: Action[] = account.status === 'DEACTIVATED' ? ['roles', 'reactivate'] : ['roles', 'link', 'deactivate'];
  const close = () => {
    const from = open;
    setOpen(null);
    if (from) triggers.current[from]?.focus();
  };
  const roles = allRoles
    .filter((r) => account.roles.includes(r.code))
    .map((r) => (r.active ? r.name : t('accounts.inactiveRole', { name: r.name })));
  const titleId = `account-${account.id}`;

  return (
    <li aria-labelledby={titleId} className="grid gap-3 rounded-xl border bg-background p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="text-lg font-semibold break-words">
            {account.fullName}
          </h3>
          <p className="text-sm break-all text-muted-foreground">{account.email}</p>
        </div>
        <Badge tone={account.status === 'ACTIVE' ? 'ok' : 'neutral'}>{t(`accounts.status.${account.status}`)}</Badge>
      </div>
      <dl className="grid gap-1 text-sm">
        <div>
          <dt className="inline font-medium">{t('accounts.roles')}: </dt>
          <dd className="inline">{roles.join(', ') || t('accounts.noRoles')}</dd>
        </div>
        <div>
          <dt className="inline font-medium">{t('accounts.lastAccess')}: </dt>
          <dd className="inline">{account.lastAccessAt ? formatDate(account.lastAccessAt) : t('accounts.never')}</dd>
        </div>
      </dl>
      {account.self ? (
        <p className="text-sm text-muted-foreground">{t('accounts.self')}</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {actions.map((action) => (
            <Button
              key={action}
              ref={(element) => {
                triggers.current[action] = element;
              }}
              type="button"
              variant="outline"
              size="sm"
              aria-expanded={open === action}
              aria-label={`${t(`accounts.action.${action}`)}: ${account.fullName}`}
              onClick={() => (open === action ? close() : setOpen(action))}
            >
              {t(`accounts.action.${action}`)}
            </Button>
          ))}
        </div>
      )}
      {open ? (
        <ActionForm
          key={open}
          account={account}
          roles={allRoles}
          action={open}
          onClose={close}
          onDone={(message, outcome) => {
            setOpen(null);
            onDone(message, outcome);
          }}
        />
      ) : null}
    </li>
  );
}

export function AccountsPage() {
  const { t } = useTranslation('staff');
  const staff = useStaff();
  const roles = useRoles();
  const me = useMe();
  const [creating, setCreating] = useState(false);
  const [shown, setShown] = useState<Shown | null>(null);
  // `focus`: el foco va al aviso, salvo con un enlace nuevo, que lo pide para sí.
  const [message, setMessage] = useState({ text: '', focus: false });
  const createButton = useRef<HTMLButtonElement>(null);
  const messageBox = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    document.title = `${t('accounts.title')} · SpaceGlobal 360`;
  }, [t]);
  useEffect(() => {
    if (message.focus) messageBox.current?.focus();
  }, [message]);

  if (staff.error?.status === 404) return <NotFoundPage />;
  if (staff.isError || roles.isError) {
    return (
      <div role="alert" className="mx-auto grid w-full max-w-3xl justify-items-start gap-3 px-4 py-14">
        <p>{t('accounts.unavailable')}</p>
        <Button type="button" variant="outline" onClick={() => void Promise.all([staff.refetch(), roles.refetch()])}>
          {t('panel.retry')}
        </Button>
      </div>
    );
  }
  if (!staff.data || !roles.data) return <PrivatePageSkeleton label={t('accounts.loading')} rows={5} />;

  const format = new Intl.DateTimeFormat(me.data?.locale ?? 'es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...(me.data ? { timeZone: me.data.timeZone } : {}),
  });
  // El enlace a la vista no se puede volver a pedir: otra acción no lo quita, salvo que lo deje sin valor.
  const done = (text: string, { shown: link, annulled }: Outcome) => {
    setMessage({ text, focus: !link });
    setShown((current) => link ?? (current?.name === annulled ? null : current));
  };

  return (
    <section
      aria-labelledby="accounts-title"
      className="mx-auto grid w-full max-w-4xl content-start gap-6 px-4 py-7 sm:px-8 sm:py-9"
    >
      <div className="grid justify-items-start gap-2">
        <BackLink to="/interno">{t('accounts.back')}</BackLink>
        <h1 id="accounts-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('accounts.title')}
        </h1>
        <p className="text-muted-foreground">{t('accounts.intro')}</p>
      </div>

      <p
        ref={messageBox}
        role="status"
        tabIndex={-1}
        className="rounded-md bg-soft p-3 text-sm font-medium break-words empty:hidden"
      >
        {message.text}
      </p>
      {shown ? (
        <LinkNotice
          shown={shown}
          onClose={() => {
            setShown(null);
            createButton.current?.focus();
          }}
        />
      ) : null}

      {creating ? (
        <CreateForm
          roles={roles.data.roles}
          onCreated={(link) => {
            setCreating(false);
            done(t('accounts.done.create', { name: link.name }), { shown: link });
          }}
          onCancel={() => {
            setCreating(false);
            requestAnimationFrame(() => createButton.current?.focus());
          }}
        />
      ) : (
        <Button
          ref={createButton}
          type="button"
          className="justify-self-start"
          onClick={() => {
            setMessage({ text: '', focus: false });
            setCreating(true);
          }}
        >
          {t('accounts.create.open')}
        </Button>
      )}

      <div className="grid gap-3">
        <h2 className="text-lg font-semibold">{t('accounts.list', { count: staff.data.accounts.length })}</h2>
        <ul className="grid gap-3">
          {staff.data.accounts.map((account) => (
            <Account roles={roles.data.roles} key={account.id} account={account} formatDate={(iso) => format.format(new Date(iso))} onDone={done} />
          ))}
        </ul>
      </div>
    </section>
  );
}
