// R2B T353: /interno/roles (spec 003, US7). El servidor decide: a quien no tiene el permiso le responde 404 y aquí se ve
// "página no encontrada". Los permisos se eligen por acción; los de cuentas y roles no se pueden dar (FR-035).
import { zodResolver } from '@hookform/resolvers/zod';
import {
  ASSIGNABLE_PERMISSIONS,
  type CreateRole,
  createRoleSchema,
  type InternalRole,
  ROLE_LEVELS,
} from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { TextField } from '@/components/forms/text-field';
import { NotFoundPage } from '@/components/layout/not-found-page';
import { Button } from '@/components/ui/button';
import { PrivatePageSkeleton } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { Alert } from './alert';
import { useRoleChange, useRoles } from './roles-api';

type Open = 'edit' | 'deactivate' | 'reactivate';
const CONTROL =
  'w-full rounded-lg border border-input bg-background px-3 text-base focus-visible:outline-2 focus-visible:outline-offset-2';

function useFailure() {
  const { t } = useTranslation('staff');
  return (error: ApiError) => {
    switch (error.code) {
      case 'ROLE_NAME_TAKEN':
        return t('roles.errors.nameTaken');
      case 'ROLE_CHANGED':
        return t('roles.errors.changed');
      case 'ROLE_PROTECTED':
        return t('roles.errors.protected');
      default:
        return t('accounts.errors.unavailable');
    }
  };
}

const same = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Crear (sin `role`) o cambiar un rol. */
function RoleForm({
  role,
  onCancel,
  onSaved,
  onStale,
}: {
  role?: InternalRole;
  onCancel: () => void;
  onSaved: (name: string) => void;
  onStale: () => void;
}) {
  const { t } = useTranslation('staff');
  const change = useRoleChange();
  const failure = useFailure();
  // La versión con la que se abrió: si la lista se actualiza debajo, guardar no debe pisar el cambio de otra persona.
  const [openedVersion] = useState(role?.version ?? 1);
  const {
    register,
    control,
    handleSubmit,
    setFocus,
    formState: { errors, isSubmitting },
  } = useForm<CreateRole>({
    resolver: zodResolver(createRoleSchema),
    defaultValues: role
      ? {
          name: role.name,
          description: role.description,
          level: role.level,
          permissions: ASSIGNABLE_PERMISSIONS.filter((p) => role.permissions.includes(p)),
        }
      : { name: '', description: '', permissions: [] },
  });
  useEffect(() => setFocus('name'), [setFocus]);
  const chosen = useWatch({ control, name: 'permissions' });
  const prefix = role?.id ?? 'new';
  // Antes de guardar, a cuántas personas afecta (US7).
  const affects = role && role.people > 0 && Array.isArray(chosen) && !same(chosen, role.permissions);

  return (
    <form
      noValidate
      aria-label={role ? `${t('roles.action.edit')}: ${role.name}` : t('roles.create.title')}
      className={role ? 'grid gap-4 rounded-lg bg-soft p-4' : 'grid gap-4 rounded-xl border bg-background p-5'}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
      }}
      onSubmit={(event) =>
        void handleSubmit(async (body) => {
          try {
            await change.mutateAsync(
              role
                ? { kind: 'update', id: role.id, body: { ...body, version: openedVersion } }
                : { kind: 'create', body },
            );
            onSaved(body.name);
          } catch (error) {
            // El resto de los mensajes se muestra abajo.
            if ((error as ApiError).code === 'ROLE_CHANGED') onStale();
          }
        })(event)
      }
    >
      {role ? null : <h2 className="text-lg font-semibold">{t('roles.create.title')}</h2>}
      <TextField
        id={`${prefix}-name`}
        label={t('roles.field.name')}
        autoComplete="off"
        maxLength={60}
        required
        error={errors.name ? t('roles.errors.name') : undefined}
        {...register('name')}
      />
      <TextField
        id={`${prefix}-description`}
        label={t('roles.field.description')}
        autoComplete="off"
        maxLength={200}
        error={errors.description ? t('roles.errors.description') : undefined}
        {...register('description')}
      />
      <div className="grid gap-1.5">
        <label htmlFor={`${prefix}-level`} className="text-sm font-medium">
          {t('roles.field.level')}
        </label>
        <select
          id={`${prefix}-level`}
          aria-invalid={errors.level ? true : undefined}
          aria-describedby={errors.level ? `${prefix}-level-error` : undefined}
          className={`h-12 ${CONTROL}`}
          defaultValue={role?.level ?? ''}
          {...register('level')}
        >
          <option value="">{t('roles.field.chooseLevel')}</option>
          {ROLE_LEVELS.map((level) => (
            <option key={level} value={level}>
              {t(`roles.level.${level}`)}
            </option>
          ))}
        </select>
        {errors.level ? (
          <p id={`${prefix}-level-error`} className="text-sm font-medium text-destructive">
            {t('roles.errors.level')}
          </p>
        ) : null}
      </div>
      <fieldset className="grid gap-1" aria-describedby={errors.permissions ? `${prefix}-permissions-error` : undefined}>
        <legend className="mb-1 text-sm font-medium">{t('roles.field.permissions')}</legend>
        {ASSIGNABLE_PERMISSIONS.map((code) => (
          <div key={code} className="flex min-h-11 items-center gap-3">
            <input
              id={`${prefix}-${code}`}
              type="checkbox"
              value={code}
              className="size-6 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2"
              {...register('permissions')}
            />
            <label htmlFor={`${prefix}-${code}`}>{t(`roles.permission.${code}`)}</label>
          </div>
        ))}
        {errors.permissions ? (
          <p id={`${prefix}-permissions-error`} className="text-sm font-medium text-destructive">
            {t('roles.errors.permissions')}
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">{t('roles.reserved')}</p>
      </fieldset>
      {affects ? (
        <p role="status" className="rounded-md border border-primary bg-background p-3 text-sm font-medium">
          {t('roles.affects', { count: role.people })}
        </p>
      ) : null}
      <Alert>{change.error && change.error.code !== 'ROLE_CHANGED' ? failure(change.error) : null}</Alert>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting} aria-disabled={isSubmitting}>
          {isSubmitting ? t('accounts.sending') : t(role ? 'roles.save' : 'roles.create.submit')}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('accounts.cancel')}
        </Button>
      </div>
    </form>
  );
}

/** Desactivar o reactivar, con confirmación. */
function StateForm({
  role,
  action,
  onCancel,
  onSaved,
  onStale,
}: {
  role: InternalRole;
  action: 'deactivate' | 'reactivate';
  onCancel: () => void;
  onSaved: (message: string) => void;
  onStale: () => void;
}) {
  const { t } = useTranslation('staff');
  const change = useRoleChange();
  const failure = useFailure();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => ref.current?.querySelector<HTMLElement>('button')?.focus(), []);

  const submit = async () => {
    try {
      await change.mutateAsync({ kind: action, id: role.id, version: role.version });
      onSaved(t(`roles.done.${action}`, { name: role.name }));
    } catch (error) {
      if ((error as ApiError).code === 'ROLE_CHANGED') onStale();
    }
  };

  return (
    <form
      ref={ref}
      noValidate
      aria-label={`${t(`roles.action.${action}`)}: ${role.name}`}
      className="grid gap-3 rounded-lg bg-soft p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
      }}
    >
      <p className="text-sm">{t(`roles.confirm.${action}`)}</p>
      {action === 'deactivate' && role.people > 0 ? (
        <p className="text-sm font-medium">{t('roles.confirm.keep', { count: role.people })}</p>
      ) : null}
      <Alert>{change.error ? failure(change.error) : null}</Alert>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={change.isPending} aria-disabled={change.isPending}>
          {change.isPending ? t('accounts.sending') : t(`roles.submit.${action}`)}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          {t('accounts.cancel')}
        </Button>
      </div>
    </form>
  );
}

function RoleCard({
  role,
  onDone,
  onStale,
}: {
  role: InternalRole;
  onDone: (message: string) => void;
  onStale: () => void;
}) {
  const { t } = useTranslation('staff');
  const [open, setOpen] = useState<Open | null>(null);
  const triggers = useRef<Partial<Record<Open, HTMLButtonElement | null>>>({});
  const actions: Open[] = ['edit', role.active ? 'deactivate' : 'reactivate'];
  const titleId = `role-${role.id}`;
  const close = () => {
    const from = open;
    setOpen(null);
    if (from) triggers.current[from]?.focus();
  };
  const saved = (message: string) => {
    setOpen(null);
    onDone(message);
  };
  const stale = () => {
    setOpen(null);
    onStale();
  };

  return (
    <li aria-labelledby={titleId} className="grid gap-3 rounded-xl border bg-background p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={titleId} className="text-lg font-semibold break-words">
            {role.name}
          </h3>
          {role.description ? <p className="text-sm break-words text-muted-foreground">{role.description}</p> : null}
        </div>
        <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-medium">
          {t(role.active ? 'roles.status.active' : 'roles.status.inactive')}
        </span>
      </div>
      <dl className="grid gap-1 text-sm">
        <div>
          <dt className="inline font-medium">{t('roles.field.level')}: </dt>
          <dd className="inline">{t(`roles.level.${role.level}`)}</dd>
        </div>
        <div>
          <dt className="inline font-medium">{t('roles.field.people')}: </dt>
          <dd className="inline">{role.people}</dd>
        </div>
        <div>
          <dt className="font-medium">{t('roles.field.permissions')}:</dt>
          <dd>
            <ul className="list-disc pl-5">
              {role.permissions.map((code) => (
                <li key={code}>{t(`roles.permission.${code}`)}</li>
              ))}
            </ul>
          </dd>
        </div>
      </dl>
      {role.protected ? (
        <p className="text-sm text-muted-foreground">{t('roles.protected')}</p>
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
              aria-label={`${t(`roles.action.${action}`)}: ${role.name}`}
              onClick={() => (open === action ? close() : setOpen(action))}
            >
              {t(`roles.action.${action}`)}
            </Button>
          ))}
        </div>
      )}
      {open === 'edit' ? (
        <RoleForm
          role={role}
          onCancel={close}
          onStale={stale}
          onSaved={(name) => saved(t('roles.done.update', { name }))}
        />
      ) : open ? (
        <StateForm key={open} role={role} action={open} onCancel={close} onStale={stale} onSaved={saved} />
      ) : null}
    </li>
  );
}

export function RolesPage() {
  const { t } = useTranslation('staff');
  const roles = useRoles();
  const [creating, setCreating] = useState(false);
  const [message, setMessage] = useState({ text: '', at: 0 });
  const createButton = useRef<HTMLButtonElement>(null);
  const messageBox = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    document.title = `${t('roles.title')} · SpaceGlobal 360`;
  }, [t]);
  useEffect(() => {
    if (message.text) messageBox.current?.focus();
  }, [message]);
  const say = (text: string) => setMessage((now) => ({ text, at: now.at + 1 }));

  if (roles.error?.status === 404) return <NotFoundPage />;
  if (roles.isError) {
    return (
      <div role="alert" className="mx-auto grid w-full max-w-3xl justify-items-start gap-3 px-4 py-14">
        <p>{t('roles.unavailable')}</p>
        <Button type="button" variant="outline" onClick={() => void roles.refetch()}>
          {t('panel.retry')}
        </Button>
      </div>
    );
  }
  if (!roles.data) return <PrivatePageSkeleton label={t('roles.loading')} rows={5} />;

  return (
    <section
      aria-labelledby="roles-title"
      className="mx-auto grid w-full max-w-3xl content-start gap-6 px-4 py-10 sm:px-6 sm:py-14"
    >
      <div className="grid justify-items-start gap-2">
        <Button asChild variant="link" className="h-auto px-0">
          <Link to="/interno">{t('accounts.back')}</Link>
        </Button>
        <h1 id="roles-title" className="text-[32px] leading-[1.1] font-bold tracking-tight sm:text-[40px]">
          {t('roles.title')}
        </h1>
        <p className="text-muted-foreground">{t('roles.intro')}</p>
      </div>

      <p
        ref={messageBox}
        role="status"
        tabIndex={-1}
        className="rounded-md bg-soft p-3 text-sm font-medium break-words empty:hidden"
      >
        {message.text}
      </p>

      {creating ? (
        <RoleForm
          onCancel={() => {
            setCreating(false);
            requestAnimationFrame(() => createButton.current?.focus());
          }}
          onStale={() => setCreating(false)}
          onSaved={(name) => {
            setCreating(false);
            say(t('roles.done.create', { name }));
          }}
        />
      ) : (
        <Button ref={createButton} type="button" className="justify-self-start" onClick={() => setCreating(true)}>
          {t('roles.create.open')}
        </Button>
      )}

      <div className="grid gap-3">
        <h2 className="text-lg font-semibold">{t('roles.list', { count: roles.data.roles.length })}</h2>
        <ul className="grid gap-3">
          {roles.data.roles.map((role) => (
            <RoleCard key={role.id} role={role} onDone={say} onStale={() => say(t('roles.errors.changed'))} />
          ))}
        </ul>
      </div>
    </section>
  );
}
