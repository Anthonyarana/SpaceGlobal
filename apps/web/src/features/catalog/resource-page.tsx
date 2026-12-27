// R3 T420: /negocios/:id/recursos/:recurso ("nuevo" para registrar). Lo cambia quien administra un negocio verificado;
// los demás miembros solo miran. Se guarda sobre la versión que se abrió. Si algo falla o vence la sesión, lo escrito y
// las fotos elegidas siguen ahí.
import { altTextSchema, type Resource, type ResourceInput } from '@spaceglobal/contracts';
import { cityLabel, geo } from '@spaceglobal/geo';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows, SkeletonTitle } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { useCompany, useEstablishments } from '@/features/companies/api';
import { PhotosSection, usePhotoQueue } from './photos-section';
import { type ResourceProblem, resourceProblem } from './resource-problem';
import { photoUrl, useCategories, useResource, useResourceActions } from './resources-api';
import {
  changedFields,
  EMPTY_SPACE,
  parseSpace,
  type SpaceField,
  SpaceFields,
  type SpaceValues,
  toValues,
} from './space-fields';

const NEW = 'nuevo';
const TITLE = 'text-[32px] leading-[1.1] font-bold tracking-tight break-words sm:text-[40px]';
const CARD = 'grid gap-4 rounded-xl border bg-background p-4 sm:p-6';

type Done = 'created' | 'createdWithoutPhotos' | 'saved' | 'uploaded' | 'textSaved' | 'removed' | 'moved';

/** Los datos tal como están guardados, para quien mira y para comparar tras un choque. */
function Details({ resource, category }: { resource: Resource; category: string }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources' });
  const { space, establishment } = resource;
  const town = establishment ? geo.city(establishment.country, establishment.division, establishment.city) : undefined;
  const rows: Array<[string, string]> = [
    [t('category'), category],
    [
      t('establishment'),
      establishment ? [establishment.name, town ? cityLabel(town).primary : undefined].filter(Boolean).join(', ') : '—',
    ],
    [t('name'), resource.name],
    [t('description'), resource.description],
    [t('capacity'), String(space.capacity)],
    ...(space.areaM2 === undefined ? [] : [[t('area'), String(space.areaM2)] as [string, string]]),
    ...(space.floor === undefined ? [] : [[t('floor'), space.floor] as [string, string]]),
    ...(space.features.length === 0
      ? []
      : [
          [t('features'), space.features.map((f) => [f.name, f.value].filter(Boolean).join(': ')).join('\n')] as [
            string,
            string,
          ],
        ]),
  ];
  return (
    <dl className="rounded-xl border bg-background px-5 py-2 sm:px-6">
      {rows.map(([label, value]) => (
        <div key={label} className="grid gap-1 border-b py-3 last:border-b-0 sm:grid-cols-3 sm:gap-4">
          <dt className="text-sm font-medium text-muted-foreground">{label}</dt>
          <dd className="min-w-0 whitespace-pre-line [overflow-wrap:anywhere] sm:col-span-2">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ResourcePage() {
  const { t } = useTranslation('companies', { keyPrefix: 'resources' });
  const { companyId = '', resourceId: opened = '' } = useParams();
  /** Recién registrado: se sigue con él sin esperar a que cambie la dirección, que puede tardar un momento. */
  const [createdId, setCreatedId] = useState<string | null>(null);
  const resourceId = opened === NEW && createdId ? createdId : opened;
  const navigate = useNavigate();
  const isNew = resourceId === NEW;
  const company = useCompany(companyId);
  const establishments = useEstablishments(companyId);
  const categories = useCategories();
  const query = useResource(companyId, isNew ? null : resourceId);
  const actions = useResourceActions(companyId);
  const queue = usePhotoQueue();
  const resource = isNew ? undefined : query.data;
  /** El id del espacio nuevo: reintentar el registro no crea otro. */
  const [newId] = useState(() => crypto.randomUUID());

  /** Lo que se escribe, y lo que había (con su versión) cuando se abrió. */
  const [form, setForm] = useState<{
    values: SpaceValues;
    opened: SpaceValues;
    version: number;
    id: string;
  } | null>(null);
  const [errors, setErrors] = useState<SpaceField[]>([]);
  const [problem, setProblem] = useState<ResourceProblem | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [position, setPosition] = useState(0);
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const messageRef = useRef<HTMLDivElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const photosRef = useRef<HTMLInputElement>(null);
  /** Cambia con cada aviso, para llevar el foco aunque el texto sea el mismo. */
  const [notice, setNotice] = useState(0);

  // Al abrir, o si cambió en otra ventana: lo que la persona no tocó pasa a lo actual y se conserva lo que escribió.
  // Se ajusta al pintar, no en un efecto: así no se ve un instante el formulario vacío.
  if (resource && !(form?.id === resource.id && form.version === resource.version)) {
    const current = toValues(resource);
    const written = form?.id === resource.id ? changedFields(form.values, form.opened) : [];
    // Si otra persona cambió justo lo que se está escribiendo, se sigue sobre la versión que se abrió: al guardar habrá
    // un aviso de choque. Solo después de verlo se pasa a la nueva.
    const theirs = form ? changedFields(current, form.opened) : [];
    if (conflict || !written.some((key) => theirs.includes(key))) {
      const values = { ...current };
      for (const key of written) Object.assign(values, { [key]: form?.values[key] });
      setForm({ values, opened: current, version: resource.version, id: resource.id });
    }
  }

  useEffect(() => {
    if (notice > 0) messageRef.current?.focus();
  }, [notice]);
  useEffect(() => {
    if (errors[0]) document.getElementById(errors[0])?.focus();
  }, [errors]);
  useEffect(() => {
    if (archiving) questionRef.current?.focus();
  }, [archiving]);

  const title = isNew ? t('newTitle') : (resource?.name ?? t('title'));
  useEffect(() => {
    document.title = `${title} · SpaceGlobal 360`;
  }, [title]);

  const clear = () => {
    setProblem(null);
    setDone(null);
    setConflict(false);
    setErrors([]);
  };
  const fail = (key: ResourceProblem) => {
    setProblem(key);
    setNotice((n) => n + 1);
  };
  const succeed = (key: Done) => {
    setDone(key);
    setNotice((n) => n + 1);
  };
  /** Ejecuta un cambio; dice si salió bien. */
  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    try {
      await work();
      return true;
    } catch (error) {
      fail(resourceProblem(error as ApiError));
      return false;
    } finally {
      setBusy(false);
    }
  };

  /** Sube las elegidas de una en una; cada una sale de la lista solo cuando se guardó. */
  const upload = async (id: string) => {
    if (queue.items.some((p) => !altTextSchema.safeParse(p.altText).success)) {
      fail('altText');
      return false;
    }
    const ok = await run(async () => {
      for (const item of queue.items) {
        await actions.uploadPhoto(id, item.id, item.photo.upload, item.altText.trim());
        queue.remove(item.id);
      }
    });
    await actions.refresh();
    return ok;
  };

  const register = async (input: ResourceInput) => {
    let created: Resource;
    setBusy(true);
    try {
      created = await actions.create.mutateAsync(input);
    } catch (error) {
      fail(resourceProblem(error as ApiError));
      return;
    } finally {
      setBusy(false);
    }
    // Ya existe: reintentar las fotos no lo registra otra vez, y la dirección pasa a la suya.
    setCreatedId(created.id);
    void navigate(`/negocios/${companyId}/recursos/${created.id}`, {
      replace: true,
    });
    if (await upload(created.id)) succeed('created');
    else setDone('createdWithoutPhotos');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form && !isNew) return;
    const values = form?.values ?? EMPTY_SPACE;
    clear();
    const { input, errors: found } = parseSpace(resource?.id ?? newId, values);
    if (!input) {
      setErrors(found);
      return;
    }
    if (isNew) {
      if (queue.items.length === 0) {
        setProblem('needPhoto');
        photosRef.current?.focus();
        return;
      }
      await register(input);
      return;
    }
    if (!resource || !form) return;
    const changed = changedFields(values, form.opened);
    if (changed.length === 0) {
      succeed('saved');
      return;
    }
    const has = (...keys: Array<keyof SpaceValues>) => keys.some((key) => changed.includes(key));
    setBusy(true);
    try {
      const saved = await actions.update.mutateAsync({
        id: resource.id,
        body: {
          version: form.version,
          ...(has('categoryCode') ? { categoryCode: input.categoryCode } : {}),
          ...(has('establishmentId') ? { establishmentId: input.establishmentId } : {}),
          ...(has('name') ? { name: input.name } : {}),
          ...(has('description') ? { description: input.description } : {}),
          ...(has('capacity', 'area', 'floor', 'features') ? { space: input.space } : {}),
        },
      });
      const current = toValues(saved);
      setForm({
        values: current,
        opened: current,
        version: saved.version,
        id: saved.id,
      });
      succeed('saved');
    } catch (error) {
      const apiError = error as ApiError;
      const key = resourceProblem(apiError);
      if (key === 'conflict') setConflict(true);
      fail(key);
    } finally {
      setBusy(false);
    }
  };

  const back = (
    <Link
      to={`/negocios/${companyId}/recursos`}
      className="justify-self-start text-sm font-semibold text-primary underline underline-offset-4"
    >
      {t('back')}
    </Link>
  );

  const loading = company.isPending || (!isNew && query.isPending) || establishments.isPending || categories.isPending;
  if (loading && !form) {
    return (
      <div className="grid gap-6">
        {back}
        <h1 className="sr-only">{t('title')}</h1>
        <LoadingBlock label={t('loading')} className="grid gap-6">
          <SkeletonTitle />
          <SkeletonRows rows={5} />
        </LoadingBlock>
      </div>
    );
  }
  const gone = query.error?.status === 404 || company.error?.status === 404;
  if (gone || !company.data || !establishments.data || !categories.data || (!isNew && !resource)) {
    return (
      <div className="grid justify-items-start gap-3">
        <h1 className={TITLE}>{t('title')}</h1>
        <p role="alert">{t(gone ? 'notFound' : 'unavailable')}</p>
        {back}
      </div>
    );
  }

  const admin = company.data.myRole === 'ADMINISTRATOR';
  const verified = company.data.verificationStatus === 'VERIFIED';
  const canEdit = admin && verified;
  const category = categories.data.find((c) => c.code === resource?.categoryCode)?.name ?? '';
  const values = form?.values ?? EMPTY_SPACE;
  const places = establishments.data
    .filter((e) => e.active || e.id === resource?.establishment?.id)
    .map((e) => ({
      value: e.id,
      label: e.active ? e.name : t('inactiveOption', { name: e.name }),
    }));

  const header = (
    <>
      {back}
      <h1 ref={titleRef} tabIndex={-1} className={`${TITLE} outline-none`}>
        {title}
      </h1>
      {resource ? (
        <p className="flex flex-wrap items-center gap-2">
          <span className="rounded-full bg-soft px-2 py-0.5 text-xs font-medium">{t('draft')}</span>
          {resource.establishment && !resource.establishment.active ? (
            <span className="text-sm text-muted-foreground">{t('inactivePlace')}</span>
          ) : null}
        </p>
      ) : null}
    </>
  );

  if (!canEdit) {
    return (
      <div className="grid gap-6">
        {header}
        <p className="rounded-xl border bg-background p-5">{t(admin ? 'unverified' : 'memberOnly')}</p>
        {resource ? (
          <>
            <Details resource={resource} category={category} />
            <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {resource.photos.map((photo, i) => (
                <li key={photo.id}>
                  <img
                    src={photoUrl(companyId, resource.id, photo.id)}
                    alt={photo.altText || t('photos.alt', { n: i + 1, name: resource.name })}
                    width={photo.width}
                    height={photo.height}
                    className="aspect-[4/3] h-auto w-full rounded-lg border object-cover"
                  />
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
    );
  }

  if (isNew && places.length === 0) {
    return (
      <div className="grid justify-items-start gap-4">
        {header}
        <p className="rounded-xl border bg-background p-5">{t('noPlace')}</p>
        <Button asChild>
          <Link to={`/negocios/${companyId}/establecimientos`}>{t('addPlace')}</Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="grid gap-6">
      {header}
      <div ref={messageRef} tabIndex={-1} className="grid gap-2 outline-none empty:hidden">
        {done ? (
          <p role="status" className="rounded-md bg-soft p-3 text-sm font-medium">
            {done === 'created' || done === 'createdWithoutPhotos' || done === 'saved'
              ? t(done)
              : done === 'moved'
                ? t('photos.moved', { n: position })
                : t(`photos.${done}`)}
          </p>
        ) : null}
        {problem ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {t(`problems.${problem}`)}
          </div>
        ) : null}
      </div>
      {conflict && resource ? (
        <section aria-labelledby="current-title" className="grid gap-2">
          <h2 id="current-title" className="text-lg font-semibold">
            {t('current')}
          </h2>
          <Details resource={resource} category={category} />
        </section>
      ) : null}
      <form id="space-form" noValidate aria-label={title} onSubmit={(e) => void submit(e)} className={CARD}>
        <p id="content-warning" className="rounded-md bg-soft p-3 text-sm">
          {t('warning')}
        </p>
        <SpaceFields
          values={values}
          errors={errors}
          categories={categories.data.filter((c) => c.kind === 'SPACE').map((c) => ({ value: c.code, label: c.name }))}
          establishments={places}
          onChange={(change) =>
            setForm((current) => ({
              values: { ...(current?.values ?? EMPTY_SPACE), ...change },
              opened: current?.opened ?? EMPTY_SPACE,
              version: current?.version ?? 0,
              id: current?.id ?? '',
            }))
          }
        />
        {resource ? (
          <Button type="submit" className="justify-self-start" disabled={busy}>
            {busy ? t('saving') : t('save')}
          </Button>
        ) : null}
      </form>
      <PhotosSection
        companyId={companyId}
        resource={resource}
        name={resource?.name ?? values.name}
        queue={queue}
        busy={busy}
        inputRef={photosRef}
        onChoose={(files) => {
          clear();
          void queue.add(files, resource?.photos.length ?? 0).then((failure) => {
            if (failure) fail(failure);
          });
        }}
        onUpload={() => {
          clear();
          if (resource) void upload(resource.id).then((ok) => ok && succeed('uploaded'));
        }}
        changes={{
          move: async (photoId, to) => {
            clear();
            const ok = await run(async () => {
              await actions.changePhoto(resourceId, photoId, { position: to });
              await actions.refresh();
            });
            if (ok) {
              setPosition(to);
              setDone('moved');
            }
            return ok;
          },
          describe: async (photoId, altText) => {
            clear();
            if (!altTextSchema.safeParse(altText).success) {
              fail('altText');
              return false;
            }
            const ok = await run(async () => {
              await actions.changePhoto(resourceId, photoId, { altText });
              await actions.refresh();
            });
            if (ok) succeed('textSaved');
            return ok;
          },
          remove: async (photoId) => {
            clear();
            const ok = await run(async () => {
              await actions.removePhoto(resourceId, photoId);
              await actions.refresh();
            });
            if (ok) setDone('removed');
            return ok;
          },
        }}
      />
      {resource ? (
        archiving ? (
          <div
            ref={questionRef}
            tabIndex={-1}
            role="group"
            aria-label={t('archiveQuestion')}
            className="grid gap-3 outline-none"
          >
            <p className="text-sm font-medium">{t('archiveQuestion')}</p>
            <div className="flex flex-wrap gap-3">
              <Button
                type="button"
                disabled={busy}
                onClick={() => {
                  clear();
                  void run(async () => {
                    await actions.archive.mutateAsync(resource.id);
                    void navigate(`/negocios/${companyId}/recursos`, {
                      replace: true,
                      state: { archived: true },
                    });
                  });
                }}
              >
                {t('archiveConfirm')}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setArchiving(false);
                  titleRef.current?.focus();
                }}
              >
                {t('cancel')}
              </Button>
            </div>
          </div>
        ) : (
          <Button type="button" variant="outline" className="justify-self-start" onClick={() => setArchiving(true)}>
            {t('archive')}
          </Button>
        )
      ) : (
        // Al final, después de las fotos: registrar envía el formulario de arriba.
        <Button type="submit" form="space-form" className="justify-self-start" disabled={busy || queue.preparing}>
          {busy ? t('saving') : t('submit')}
        </Button>
      )}
    </div>
  );
}
