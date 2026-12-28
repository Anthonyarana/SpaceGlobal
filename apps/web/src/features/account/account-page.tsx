// T049, T071: pantalla /cuenta (historias 1 y 4; FR-018, FR-019, FR-026, FR-028, FR-029).
// - Muestra los datos propios y los consentimientos, cada uno con su versión y su fecha en la zona horaria de la
//   persona (escenario 1).
// - "Corregir mis datos" abre un formulario con nombre, teléfono, idioma y zona horaria (escenario 2). Se envían solo
//   los campos que cambiaron y la versión que se leyó al abrirlo. Si otra ventana guardó antes (409), se avisa, se
//   muestran los datos actuales y se conserva lo escrito; guardar otra vez ya es una decisión informada.
// - El correo y la contraseña se cambian en /cuenta/seguridad, porque exigen la contraseña actual (FR-020).
// - Es una ruta privada: sin sesión, RequireSession lleva a /entrar (T057). Desde aquí se cierra la sesión (T056).
import { zodResolver } from '@hookform/resolvers/zod';
import { type Consent, fullNameSchema, localeSchema, type Me, timeZoneSchema, type UpdateMe } from '@spaceglobal/contracts';
import { geo, cityLabel } from '@spaceglobal/geo';
import { useEffect, useRef, useState } from 'react';
import { type FieldPath, useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { ScrollX } from '@/components/ui/scroll-x';
import { Initials } from '@/components/ui/initials';
import { LoadingBlock, Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { useLocationNames } from '@/features/location/location-fields';
import { type ApiError, useConsents, useMe, useUpdateMe } from './api';
import { fieldMessage, zodCodeMap } from '@/components/forms/form-errors';
import { LogoutButton } from './login-page';
import { TextField } from '@/components/forms/text-field';
import { Badge } from '@/components/ui/badge';

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1 border-b py-3.5 last:border-b-0 sm:grid-cols-3 sm:gap-4">
      <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
      <dd className="min-w-0 [overflow-wrap:anywhere] sm:col-span-2">{children}</dd>
    </div>
  );
}

// El formulario usa los mismos esquemas que el servidor (research.md §2). El teléfono vacío equivale a quitarlo.
const formSchema = z.object({
  fullName: fullNameSchema,
  phone: z
    .string()
    .transform((v) => v.replace(/[\s-]/g, ''))
    .pipe(z.union([z.literal(''), z.string().regex(/^\+[1-9]\d{7,14}$/)])),
  locale: localeSchema,
  timeZone: timeZoneSchema,
});
type FormInput = z.input<typeof formSchema>;
type FormOutput = z.output<typeof formSchema>;
type FieldName = FieldPath<FormInput>;
const FORM_FIELDS: readonly FieldName[] = ['fullName', 'phone', 'locale', 'timeZone'];

const toForm = (me: Me): FormInput => ({
  fullName: me.fullName,
  phone: me.phone ?? '',
  locale: me.locale,
  timeZone: me.timeZone,
});

/** Los valores corregibles tal como los guarda el servidor (el teléfono vacío es null). */
type Editable = Required<Omit<UpdateMe, 'version'>>;
const editable = (me: Me): Editable => ({ fullName: me.fullName, phone: me.phone, locale: me.locale, timeZone: me.timeZone });
const fromForm = (data: FormOutput): Editable => ({ ...data, phone: data.phone === '' ? null : data.phone });

/**
 * Lo que la persona modificó respecto de los valores con que se abrió el formulario. Se compara con eso, y no con
 * los datos actuales: si otra ventana guardó entre medias, lo que aquí no se tocó no se reenvía ni se revierte.
 */
function touched(opened: Editable, data: FormOutput): Partial<Editable> {
  const values = fromForm(data);
  return Object.fromEntries(FORM_FIELDS.filter((f) => values[f] !== opened[f]).map((f) => [f, values[f]]));
}

function EditForm({ me, onDone, refetch }: { me: Me; onDone: (saved: boolean) => void; refetch: () => Promise<Me | null> }) {
  const { t } = useTranslation('account');
  const update = useUpdateMe();
  // La versión que se leyó al abrir el formulario; tras un aviso de cambios, la de los datos actuales.
  const [baseVersion, setBaseVersion] = useState(me.version);
  // Los valores al abrir el formulario. Tras un aviso, los campos no tocados pasan a los valores actuales.
  const opened = useRef<Editable>(editable(me));
  const [problem, setProblem] = useState<'conflict' | 'unavailable' | null>(null);
  const alertRef = useRef<HTMLDivElement>(null);

  const {
    register,
    handleSubmit,
    setError,
    setFocus,
    setValue,
    formState: { errors, isSubmitting },
  } = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(formSchema, { error: zodCodeMap }),
    defaultValues: toForm(me),
    shouldFocusError: true,
  });

  useEffect(() => {
    if (problem) alertRef.current?.focus();
  }, [problem]);

  const message = (field: FieldName) => {
    const error = errors[field];
    return error ? fieldMessage(t, field, error.message) : undefined;
  };

  const onValid = async (data: FormOutput) => {
    setProblem(null);
    const changed = touched(opened.current, data);
    if (Object.keys(changed).length === 0) {
      onDone(false);
      return;
    }
    try {
      await update.mutateAsync({ ...changed, version: baseVersion });
      onDone(true);
    } catch (error) {
      const apiError = error as ApiError;
      if (apiError.code === 'VERSION_CONFLICT') {
        // No se sobrescribe: se cargan los datos actuales y se conserva lo escrito. Los campos que la persona no
        // tocó se actualizan en pantalla, y pasan a ser su valor "al abrir", para no reenviarlos al guardar.
        const current = await refetch();
        if (current) {
          setBaseVersion(current.version);
          const now = editable(current);
          const shown = toForm(current);
          for (const field of FORM_FIELDS) {
            if (field in changed) continue;
            opened.current = { ...opened.current, [field]: now[field] };
            setValue(field, shown[field], { shouldDirty: false, shouldValidate: false });
          }
        }
        setProblem('conflict');
        return;
      }
      const fieldErrors = (apiError.problem?.errors ?? []).filter((e) => FORM_FIELDS.includes(e.field as FieldName));
      if (apiError.code === 'VALIDATION_FAILED' && fieldErrors.length > 0) {
        for (const e of fieldErrors) setError(e.field as FieldName, { type: 'server', message: e.code });
        setFocus(fieldErrors[0]?.field as FieldName);
        return;
      }
      setProblem('unavailable');
    }
  };

  return (
    <form
      aria-labelledby="edit-title"
      noValidate
      onSubmit={(event) => void handleSubmit(onValid)(event)}
      className="grid gap-5 rounded-xl border bg-background p-5 sm:p-6"
    >
      <h2 id="edit-title" className="text-lg font-semibold">
        {t('edit.title')}
      </h2>
      <p className="text-sm text-muted-foreground">{t('edit.intro')}</p>
      <div ref={alertRef} tabIndex={-1} className="outline-none empty:hidden">
        {problem ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {t(problem === 'conflict' ? 'edit.conflict' : 'edit.unavailable')}
          </div>
        ) : null}
      </div>
      <TextField
        id="edit-fullName"
        label={t('edit.fullName')}
        autoComplete="name"
        required
        error={message('fullName')}
        {...register('fullName')}
      />
      <TextField
        id="edit-phone"
        type="tel"
        label={t('edit.phone')}
        hint={t('register.phoneHint')}
        autoComplete="tel"
        inputMode="tel"
        error={message('phone')}
        {...register('phone')}
      />
      <TextField
        id="edit-locale"
        label={t('edit.locale')}
        hint={t('edit.localeHint')}
        autoCapitalize="off"
        spellCheck={false}
        required
        error={message('locale')}
        {...register('locale')}
      />
      <TextField
        id="edit-timeZone"
        label={t('edit.timeZone')}
        hint={t('edit.timeZoneHint')}
        autoCapitalize="off"
        spellCheck={false}
        required
        error={message('timeZone')}
        {...register('timeZone')}
      />
      <div className="flex flex-wrap gap-3">
        <Button type="submit" disabled={isSubmitting} aria-disabled={isSubmitting}>
          {isSubmitting ? t('edit.saving') : t('edit.save')}
        </Button>
        <Button type="button" variant="outline" onClick={() => onDone(false)}>
          {t('edit.cancel')}
        </Button>
      </div>
    </form>
  );
}

function LocationRows({ me }: { me: Me }) {
  const { t } = useTranslation('location');
  const { countryName, divisionLabel } = useLocationNames();
  const { country = '', division, city } = me.location ?? {};
  const found = division ? geo.division(country, division) : undefined;
  const town = division && city ? geo.city(country, division, city) : undefined;
  const label = town ? cityLabel(town) : undefined;
  return (
    <>
      <Row label={t('countryLabel')}>{country ? countryName(country) : t('account.notSet')}</Row>
      <Row label={divisionLabel(country)}>{found?.name ?? t('account.notSet')}</Row>
      <Row label={t('cityLabel')}>
        {label ? [label.primary, label.secondary].filter(Boolean).join(' · ') : t('account.notSet')}
      </Row>
    </>
  );
}

function ConsentsTable({ me }: { me: Me }) {
  const { t, i18n } = useTranslation('account');
  const consents = useConsents();

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat(i18n.language, { dateStyle: 'long', timeStyle: 'short', timeZone: me.timeZone }).format(
        new Date(iso),
      );
    } catch {
      return iso;
    }
  };

  if (consents.isPending) {
    return (
      <LoadingBlock label={t('consents.loading')} className="rounded-xl border bg-background p-4 sm:p-6">
        <div className="mb-2 flex h-7 items-center">
          <Skeleton className="h-4 w-44" />
        </div>
        {/* Encabezado y los dos textos legales aceptados al registrarse. */}
        {['w-1/3', 'w-4/5', 'w-3/4'].map((width) => (
          <div key={width} className="flex h-[37px] items-center border-b">
            <Skeleton className={`h-3.5 ${width}`} />
          </div>
        ))}
      </LoadingBlock>
    );
  }
  if (consents.isError) return <p role="alert">{t('consents.unavailable')}</p>;

  return (
    <ScrollX label={t('consents.title')} className="rounded-xl border bg-background p-4 sm:p-6">
      <table className="w-full border-collapse text-left text-sm">
        <caption className="mb-2 text-left text-lg font-semibold">{t('consents.title')}</caption>
        <thead>
          <tr>
            <th scope="col" className="border-b p-2">{t('consents.document')}</th>
            <th scope="col" className="border-b p-2">{t('consents.version')}</th>
            <th scope="col" className="border-b p-2">{t('consents.action')}</th>
            <th scope="col" className="border-b p-2">{t('consents.date')}</th>
          </tr>
        </thead>
        <tbody>
          {consents.data.map((c: Consent) => (
            <tr key={`${c.documentId}-${c.action}-${c.occurredAt}`}>
              <td className="border-b p-2">{t(`consents.type.${c.type}`)}</td>
              <td className="border-b p-2">{c.documentVersion}</td>
              <td className="border-b p-2">{t(`consents.actions.${c.action}`)}</td>
              <td className="border-b p-2">
                <time dateTime={c.occurredAt}>{formatDate(c.occurredAt)}</time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </ScrollX>
  );
}

export function AccountPage() {
  const { t, i18n } = useTranslation('account');
  const me = useMe();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<'saved' | 'unchanged' | null>(null);

  useEffect(() => {
    document.title = `${t('account.title')} · SpaceGlobal 360`;
  }, [t]);

  const languageName = (tag: string) => {
    try {
      return new Intl.DisplayNames([i18n.language], { type: 'language' }).of(tag) ?? tag;
    } catch {
      return tag;
    }
  };

  const refetch = async () => (await me.refetch()).data ?? null;

  let body: React.ReactNode;
  if (me.isPending) {
    body = (
      <LoadingBlock label={t('account.loading')}>
        <SkeletonRows rows={9} />
      </LoadingBlock>
    );
  } else if (me.isError || me.data === null) {
    // Sin sesión no se llega aquí: RequireSession lleva antes a /entrar.
    body = <p role="alert">{t('account.unavailable')}</p>;
  } else {
    const data = me.data;
    body = (
      <>
        <dl className="rounded-xl border bg-background px-5 py-2 sm:px-6">
          <Row label={t('account.fullName')}>{data.fullName}</Row>
          <Row label={t('account.email')}>
            <span className="mr-2">{data.email}</span>
            <Badge tone={data.emailConfirmed ? 'ok' : 'wait'}>
              {data.emailConfirmed ? t('account.emailConfirmed') : t('account.emailUnconfirmed')}
            </Badge>
          </Row>
          <Row label={t('account.phone')}>{data.phone ?? t('account.noPhone')}</Row>
          <Row label={t('account.locale')}>
            {languageName(data.locale)} <span className="text-muted-foreground">({data.locale})</span>
          </Row>
          <Row label={t('account.timeZone')}>{data.timeZone}</Row>
          <LocationRows me={data} />
          <Row label={t('account.roles')}>
            {data.roles.map((r) => t(`account.role.${r}`, { defaultValue: r })).join(', ')}
          </Row>
        </dl>

        {notice ? (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {t(notice === 'saved' ? 'edit.saved' : 'edit.unchanged')}
          </p>
        ) : null}

        {editing ? (
          <EditForm
            me={data}
            refetch={refetch}
            onDone={(saved) => {
              setEditing(false);
              setNotice(saved ? 'saved' : 'unchanged');
            }}
          />
        ) : (
          <div className="flex flex-wrap items-center gap-4">
            <Button
              type="button"
              onClick={() => {
                setNotice(null);
                setEditing(true);
              }}
            >
              {t('edit.open')}
            </Button>
            <Link to="/cuenta/ubicacion" className="text-sm font-semibold text-primary underline underline-offset-4">
              {t('location:account.change')}
            </Link>
            <Link to="/cuenta/seguridad" className="text-sm font-semibold text-primary underline underline-offset-4">
              {t('account.securityLink')}
            </Link>
          </div>
        )}

        <ConsentsTable me={data} />
      </>
    );
  }

  return (
    <section aria-labelledby="account-title" className="grid gap-6">
      <div className="flex items-center gap-4">
        {me.data ? <Initials name={me.data.fullName} className="size-14 text-xl" /> : null}
        <h1 id="account-title" className="text-[26px] leading-[1.15] font-semibold tracking-tight sm:text-[32px]">
          {t('account.title')}
        </h1>
      </div>
      {body}
      {me.data ? <LogoutButton /> : null}
    </section>
  );
}
