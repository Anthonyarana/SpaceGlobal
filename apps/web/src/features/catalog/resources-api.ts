// R3 T420: cliente de recursos y fotos del catálogo. Mismos errores (ApiError) y misma cookie que el resto.
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  categoriesSchema,
  CatalogProblemCode,
  type Category,
  type PhotoSize,
  type PhotoUpdate,
  type Resource,
  type ResourceInput,
  resourceListSchema,
  resourceSchema,
  type ResourceSummary,
  type ResourceUpdate,
  resourcePhotoSchema,
  resourcePhotosSchema,
  type MovementInput,
  type MovementList,
  movementListSchema,
  movementResultSchema,
  type Offer,
  type OfferInput,
  offerSchema,
  unitListSchema,
  unitSchema,
  type UnitList,
  type UnitUpdate,
} from '@spaceglobal/contracts';
import { type ApiError, request, useMe } from '@/features/account/api';
import { CATALOG_API, retry } from './api';
import { reservationKey } from './reservations-api';

const base = (companyId: string) => `/companies/${encodeURIComponent(companyId)}/resources`;
const one = (companyId: string, id: string) => `${base(companyId)}/${encodeURIComponent(id)}`;
const photoPath = (companyId: string, id: string, photoId: string) =>
  `${one(companyId, id)}/photos/${encodeURIComponent(photoId)}`;

export const photoUrl = (companyId: string, resourceId: string, photoId: string, size: PhotoSize = 'list') =>
  `${CATALOG_API}${photoPath(companyId, resourceId, photoId)}/${size}`;

const call = <T>(path: string, parse: (data: unknown) => T, init?: RequestInit) =>
  request(path, parse, init, CATALOG_API);
const send = (method: string, body: unknown): RequestInit => ({
  method,
  body: JSON.stringify(body),
});

const listKey = (userId: string, companyId: string) => ['catalog', userId, companyId, 'resources'] as const;
const oneKey = (userId: string, companyId: string, id: string) => [...listKey(userId, companyId), id] as const;
const unitsKey = (userId: string, companyId: string, id: string) =>
  [...oneKey(userId, companyId, id), 'units'] as const;

const movementsKey = (userId: string, companyId: string, id: string) =>
  [...oneKey(userId, companyId, id), 'movements'] as const;

export function useCategories() {
  return useQuery<Category[], ApiError>({
    queryKey: ['catalog', 'categories'],
    queryFn: () => call('/categories', (d) => categoriesSchema.parse(d).items),
    staleTime: Infinity,
    retry,
  });
}

export function useResources(companyId: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<ResourceSummary[], ApiError>({
    queryKey: listKey(userId, companyId),
    queryFn: () => call(base(companyId), (d) => resourceListSchema.parse(d).items),
    enabled: userId !== '',
    retry,
  });
}

/** Con `id` null (un recurso nuevo) no consulta nada. */
export function useResource(companyId: string, id: string | null) {
  const userId = useMe().data?.id ?? '';
  return useQuery<Resource, ApiError>({
    queryKey: oneKey(userId, companyId, id ?? ''),
    queryFn: () => call(one(companyId, id ?? ''), (d) => resourceSchema.parse(d)),
    enabled: userId !== '' && id !== null,
    retry,
  });
}

export function useUnits(companyId: string, resourceId: string, page: number) {
  const userId = useMe().data?.id ?? '';
  return useQuery<UnitList, ApiError>({
    queryKey: [...unitsKey(userId, companyId, resourceId), page],
    queryFn: () => call(`${one(companyId, resourceId)}/units?page=${page}`, (d) => unitListSchema.parse(d)),
    enabled: userId !== '',
    placeholderData: keepPreviousData,
    retry,
  });
}

/** El historial, que solo pide quien administra (`enabled`). */
export function useMovements(companyId: string, resourceId: string, page: number) {
  const userId = useMe().data?.id ?? '';
  return useQuery<MovementList, ApiError>({
    queryKey: [...movementsKey(userId, companyId, resourceId), page],
    queryFn: () => call(`${one(companyId, resourceId)}/movements?page=${page}`, (d) => movementListSchema.parse(d)),
    enabled: userId !== '',
    placeholderData: keepPreviousData,
    retry,
  });
}

/** Registrar movimientos y quitar notas. Salga bien o no, se vuelven a leer existencias, unidades e historial. */
export function useInventoryActions(companyId: string, resourceId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const movements = `${one(companyId, resourceId)}/movements`;
  const refresh = () => queryClient.invalidateQueries({ queryKey: listKey(userId, companyId) });
  return {
    async register(body: MovementInput) {
      try {
        return await call(movements, (d) => movementResultSchema.parse(d), send('POST', body));
      } finally {
        await refresh();
      }
    },
    async removeNote(movementId: string) {
      await call(`${movements}/${encodeURIComponent(movementId)}/note`, () => undefined, { method: 'DELETE' });
      await queryClient.invalidateQueries({ queryKey: movementsKey(userId, companyId, resourceId) });
    },
  };
}

/** Cambia el código de una unidad y vuelve a leer las unidades del recurso, salga bien o no. */
export function useRenameUnit(companyId: string, resourceId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  return async (unitId: string, body: UnitUpdate) => {
    try {
      return await call(
        `/companies/${encodeURIComponent(companyId)}/units/${encodeURIComponent(unitId)}`,
        (d) => unitSchema.parse(d),
        send('PATCH', body),
      );
    } finally {
      await queryClient.invalidateQueries({ queryKey: unitsKey(userId, companyId, resourceId) });
    }
  };
}

/** Guardar, publicar y pausar. Lo que responde el servidor queda en el recurso; con un choque, lo actual. */
export function useOfferActions(companyId: string, resourceId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const key = oneKey(userId, companyId, resourceId);
  const keep = (offer: Offer) =>
    queryClient.setQueryData<Resource>(key, (resource) => (resource ? { ...resource, offer } : resource));
  const change = async (path: string, init: RequestInit) => {
    try {
      const offer = await call(`${one(companyId, resourceId)}/offer${path}`, (d) => offerSchema.parse(d), init);
      keep(offer);
      // La lista dice el estado de cada recurso.
      void queryClient.invalidateQueries({ queryKey: listKey(userId, companyId), exact: true });
      return offer;
    } catch (error) {
      const current = offerSchema.safeParse((error as ApiError).problem?.current);
      if (current.success) keep(current.data);
      throw error;
    }
  };
  return {
    save: (body: OfferInput) => change('', send('PUT', body)),
    publish: (version: number) => change('/publish', send('POST', { version })),
    pause: () => change('/pause', { method: 'POST' }),
  };
}

export function useResourceActions(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const keep = (resource: Resource) => queryClient.setQueryData(oneKey(userId, companyId, resource.id), resource);
  const refresh = () => queryClient.invalidateQueries({ queryKey: listKey(userId, companyId) });

  const create = useMutation<Resource, ApiError, ResourceInput>({
    mutationFn: (body) => call(base(companyId), (d) => resourceSchema.parse(d), send('POST', body)),
    onSuccess: keep,
    onError: (error) => {
      // Ya se había registrado: llega como quedó.
      if (error.code !== CatalogProblemCode.ALREADY_REGISTERED) return;
      const current = resourceSchema.safeParse(error.problem?.current);
      if (current.success) keep(current.data);
    },
  });
  const update = useMutation<Resource, ApiError, { id: string; body: ResourceUpdate }>({
    mutationFn: ({ id, body }) => call(one(companyId, id), (d) => resourceSchema.parse(d), send('PATCH', body)),
    // Si se movió, sus unidades también: se leen de nuevo antes de mostrar el lugar nuevo.
    onSuccess: async (resource) => {
      await queryClient.invalidateQueries({ queryKey: unitsKey(userId, companyId, resource.id) });
      // Y el traslado queda en el historial.
      void queryClient.invalidateQueries({ queryKey: movementsKey(userId, companyId, resource.id) });
      keep(resource);
      // Si cambió de lugar, cambia la zona en que se leen su horario y sus bloqueos.
      void queryClient.invalidateQueries({ queryKey: reservationKey(userId, resource.id) });
    },
    onError: (error) => {
      // Con un 409 llegan los datos actuales.
      const current = resourceSchema.safeParse(error.problem?.current);
      if (current.success) keep(current.data);
    },
  });
  const archive = useMutation<void, ApiError, string>({
    mutationFn: (id) => call(one(companyId, id), () => undefined, { method: 'DELETE' }),
    // Fuera la lista y el detalle: no se vuelve a pedir lo archivado.
    onSuccess: () => queryClient.removeQueries({ queryKey: listKey(userId, companyId) }),
  });

  return {
    create,
    update,
    archive,
    /** `id` es el de la foto, elegido en el navegador: repetir la subida no la duplica. */
    async uploadPhoto(resourceId: string, id: string, photo: Blob, altText: string) {
      const path = photoPath(companyId, resourceId, id);
      await call(path, (d) => resourcePhotoSchema.parse(d), {
        method: 'PUT',
        body: photo,
        headers: { 'Content-Type': photo.type },
      });
      if (altText) await call(path, (d) => resourcePhotosSchema.parse(d), send('PATCH', { altText }));
    },
    changePhoto: (resourceId: string, id: string, change: PhotoUpdate) =>
      call(photoPath(companyId, resourceId, id), (d) => resourcePhotosSchema.parse(d), send('PATCH', change)),
    /** Si ya no está (se quitó en otra ventana o se perdió la respuesta), es lo que se pedía. */
    removePhoto: (resourceId: string, id: string) =>
      call(photoPath(companyId, resourceId, id), () => undefined, { method: 'DELETE' }).catch((error: ApiError) => {
        if (error.status !== 404) throw error;
      }),
    /** Vuelve a leer el recurso y la lista. */
    refresh,
  };
}
