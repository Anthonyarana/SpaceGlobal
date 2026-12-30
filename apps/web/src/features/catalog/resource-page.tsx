// R3 T420: /negocios/:id/recursos/:recurso ("nuevo" para registrar). Lo cambia quien administra un negocio verificado;
// los demás miembros solo miran. Se guarda sobre la versión que se abrió. Si algo falla o vence la sesión, lo escrito y
// las fotos elegidas siguen ahí.
import {
  altTextSchema,
  CatalogProblemCode,
  hasUnits,
  isService,
  type Resource,
  type ResourceInput,
  resourceSchema,
  type Blocking,
} from '@spaceglobal/contracts';
import { cityLabel, geo } from '@spaceglobal/geo';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { LoadingBlock, SkeletonRows, SkeletonTitle } from '@/components/ui/skeleton';
import type { ApiError } from '@/features/account/api';
import { useCompany, useEstablishments } from '@/features/companies/api';
import { BackLink } from '@/components/ui/back-link';
import { BookedList, blockingOf } from './booked-list';
import { BlocksSection } from './blocks-section';
import { CategoryDrawing } from './category-drawing';
import { InventorySection } from './inventory-section';
import { OfferSection, OfferStatusBadge } from './offer-section';
import { PhotosSection, usePhotoQueue } from './photos-section';
import { UnitsSection } from './units-section';
import { type ResourceProblem, resourceProblem } from './resource-problem';
import { ScheduleSection } from './schedule-section';
import { photoUrl, useCategories, useResource, useResourceActions } from './resources-api';
import {
  changedFields,
  EMPTY_RESOURCE,
  parseResource,
  type ResourceField,
  ResourceFields,
  type ResourceValues,
  toValues,
} from './resource-fields';

const NEW = 'nuevo';
const TITLE = 'text-[26px] leading-[1.15] font-semibold tracking-tight break-words sm:text-[32px]';
const CARD = 'grid gap-4 rounded-xl border bg-background p-4 sm:p-6';

type Done =
  | 'created'
  | 'createdWithoutPhotos'
  | 'createdItem'
  | 'createdItemWithoutPhotos'
  | 'saved'
  | 'uploaded' | 'textSaved' | 'removed' | 'moved';

/** Los datos tal como están guardados, para quien mira y para comparar tras un choque. */
function Details({ resource, category }: { resource: Resource; category: string }) {
  const { t } = useTranslation('companies', { keyPrefix: 'resources' });
  const { space, establishment } = resource;
  const town = establishment ? geo.city(establishment.country, establishment.division, establishment.city) : undefined;
  const isSpace = resource.kind === 'SPACE';
  const rows: Array<[string, string]> = [
    ...(isSpace ? [] : [[t('kind'), t(`kinds.${resource.kind}`)] as [string, string]]),
    [t(isSpace ? 'category' : 'type'), category],
    [
      t('establishment'),
      establishment
        ? [establishment.name, town ? cityLabel(town).primary : undefined].filter(Boolean).join(', ')
        : '—',
    ],
    [t('name'), resource.name],
    [t('description'), resource.description],
  ];
  if (resource.quantity !== undefined) {
    rows.push([t(isService(resource.kind) ? 'simultaneous' : 'quantity'), String(resource.quantity)]);
  }
  if (space) {
    rows.push([t('capacity'), String(space.capacity)]);
    if (space.areaM2 !== undefined) rows.push([t('area'), String(space.areaM2)]);
    if (space.floor !== undefined) rows.push([t('floor'), space.floor]);
    if (space.features.length > 0) {
      rows.push([t('features'), space.features.map((f) => [f.name, f.value].filter(Boolean).join(': ')).join('\n')]);
    }
  }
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
  /** Al registrar algo que no es un espacio, la clase se elige en el formulario. */
  const other = useSearchParams()[0].get('clase') === 'otro';
  const empty: ResourceValues = other ? { ...EMPTY_RESOURCE, kind: '' } : EMPTY_RESOURCE;
  const resource = isNew ? undefined : query.data;
  /** El id del espacio nuevo: reintentar el registro no crea otro. */
  const [newId] = useState(() => crypto.randomUUID());

  /** Lo que se escribe, y lo que había (con su versión) cuando se abrió. */
  const [form, setForm] = useState<{
    values: ResourceValues;
    opened: ResourceValues;
    version: number;
    id: string;
  } | null>(null);
  const [errors, setErrors] = useState<ResourceField[]>([]);
  const [problem, setProblem] = useState<ResourceProblem | null>(null);
  /** Las reservas que estorban al último cambio que se intentó. */
  const [booked, setBooked] = useState<Blocking | null>(null);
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

  const title = isNew ? t(other ? 'newItemTitle' : 'newTitle') : (resource?.name ?? t('title'));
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
      setBooked(blockingOf(error));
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

  /** Ya existe: se sigue con él, y la dirección pasa a la suya. */
  const openCreated = (id: string) => {
    setCreatedId(id);
    void navigate(`/negocios/${companyId}/recursos/${id}`, { replace: true });
  };

  const register = async (input: ResourceInput, values: ResourceValues) => {
    let created: Resource;
    setBusy(true);
    try {
      created = await actions.create.mutateAsync(input);
    } catch (error) {
      const apiError = error as ApiError;
      const current = resourceSchema.safeParse(apiError.problem?.current);
      if (apiError.code !== CatalogProblemCode.ALREADY_REGISTERED || !current.success) {
        fail(resourceProblem(apiError));
        return;
      }
      // Se perdió la respuesta de un intento anterior y después se corrigió la clase o la cantidad: eso no se
      // cambia así. Lo demás que se escribió sigue ahí, para guardarlo.
      const found = current.data;
      const opened = toValues(found);
      const sameKind = found.kind === input.kind;
      setForm({
        values: {
          ...values,
          kind: opened.kind,
          quantity: opened.quantity,
          ...(sameKind ? {} : { categoryCode: opened.categoryCode }),
        },
        opened,
        version: found.version,
        id: found.id,
      });
      openCreated(found.id);
      fail(sameKind ? 'alreadyRegistered' : 'otherKind');
      return;
    } finally {
      setBusy(false);
    }
    openCreated(created.id);
    const space = created.kind === 'SPACE';
    if (await upload(created.id)) succeed(space ? 'created' : 'createdItem');
    else setDone(space ? 'createdWithoutPhotos' : 'createdItemWithoutPhotos');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form && !isNew) return;
    const values = form?.values ?? empty;
    clear();
    // En un equipo o mobiliario ya registrado la cantidad no se envía: con bajas podría ser 0.
    const fixed = resource && hasUnits(resource.kind);
    const { input, errors: found } = parseResource(resource?.id ?? newId, fixed ? { ...values, quantity: '1' } : values);
    if (!input) {
      setErrors(found);
      return;
    }
    if (isNew) {
      if (queue.items.length === 0 && !isService(input.kind)) {
        setProblem('needPhoto');
        photosRef.current?.focus();
        return;
      }
      await register(input, values);
      return;
    }
    if (!resource || !form) return;
    const changed = changedFields(values, form.opened);
    if (changed.length === 0) {
      succeed('saved');
      return;
    }
    const has = (...keys: Array<keyof ResourceValues>) => keys.some((key) => changed.includes(key));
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
          ...(input.kind === 'SPACE' && has('capacity', 'area', 'floor', 'features') ? { space: input.space } : {}),
          ...(input.kind !== 'SPACE' && !fixed && has('quantity') ? { quantity: input.quantity } : {}),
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
      setBooked(blockingOf(error));
      fail(key);
    } finally {
      setBusy(false);
    }
  };

  const back = (
    <BackLink to={`/negocios/${companyId}/recursos`}>
      {t('back')}
    </BackLink>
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
  const values = form?.values ?? empty;
  const kind = resource?.kind ?? values.kind;
  const optionalPhoto = kind !== '' && isService(kind);
  const drawing = resource && resource.kind !== 'SPACE' ? resource.categoryCode : null;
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
          <OfferStatusBadge status={resource.offer?.status ?? 'DRAFT'} />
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
            {drawing && resource.photos.length === 0 ? (
              <CategoryDrawing code={drawing} className="w-full max-w-64" />
            ) : null}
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
            {hasUnits(resource.kind) ? (
              <>
                <InventorySection
                  companyId={companyId}
                  resource={resource}
                  admin={admin}
                  canEdit={false}
                  places={establishments.data}
                />
                <UnitsSection companyId={companyId} resource={resource} canEdit={false} />
              </>
            ) : null}
            <ScheduleSection resourceId={resource.id} canEdit={false} />
            <BlocksSection
              companyId={companyId}
              resourceId={resource.id}
              hasUnits={hasUnits(resource.kind)}
              canEdit={false}
            />
            <OfferSection companyId={companyId} resource={resource} canEdit={false} />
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
            {done === 'created' ||
            done === 'createdWithoutPhotos' ||
            done === 'createdItem' ||
            done === 'createdItemWithoutPhotos' ||
            done === 'saved'
              ? t(done)
              : done === 'moved'
                ? t('photos.moved', { n: position })
                : t(`photos.${done}`)}
          </p>
        ) : null}
        {problem ? (
          <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
            {t(`problems.${problem}`, {
              quantity: resource?.quantity,
              kind: resource ? t(`kinds.${resource.kind}`) : '',
            })}
            {problem === 'booked' && booked ? <BookedList blocking={booked} /> : null}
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
      <form id="resource-form" noValidate aria-label={title} onSubmit={(e) => void submit(e)} className={CARD}>
        <p id="content-warning" className="rounded-md bg-soft p-3 text-sm">
          {t('warning')}
          {optionalPhoto ? ` ${t('warningService')}` : ''}
        </p>
        <ResourceFields
          values={values}
          errors={errors}
          categories={categories.data.filter((c) => c.kind === kind).map((c) => ({ value: c.code, label: c.name }))}
          chooseKind={isNew && other}
          registered={resource !== undefined}
          establishments={places}
          onChange={(change) =>
            setForm((current) => ({
              values: { ...(current?.values ?? empty), ...change },
              opened: current?.opened ?? empty,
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
        optional={optionalPhoto}
        drawing={drawing ?? (isNew && other && values.categoryCode ? values.categoryCode : null)}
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
      {resource && hasUnits(resource.kind) ? (
        <>
          <InventorySection companyId={companyId} resource={resource} admin canEdit places={establishments.data} />
          <UnitsSection companyId={companyId} resource={resource} canEdit />
        </>
      ) : null}
      {resource ? (
        <>
          <ScheduleSection resourceId={resource.id} canEdit />
          <BlocksSection companyId={companyId} resourceId={resource.id} hasUnits={hasUnits(resource.kind)} canEdit />
          {/* Publicar va al final: necesita las fotos y el horario de arriba. */}
          <OfferSection companyId={companyId} resource={resource} canEdit />
        </>
      ) : null}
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
        <Button type="submit" form="resource-form" className="justify-self-start" disabled={busy || queue.preparing}>
          {busy ? t('saving') : t(other ? 'submitItem' : 'submit')}
        </Button>
      )}
    </div>
  );
}
