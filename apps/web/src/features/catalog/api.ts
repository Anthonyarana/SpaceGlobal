// R3 T407: cliente de la API del catálogo. Mismos errores (ApiError) y misma cookie que la de identidad.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type Profile,
  profileSchema,
  type ProfileUpdate,
  type StaffProfile,
  staffProfileSchema,
} from '@spaceglobal/contracts';
import { type ApiError, request, useMe } from '@/features/account/api';

export const CATALOG_API = '/api/catalog';
const profilePath = (companyId: string) => `/companies/${encodeURIComponent(companyId)}/profile`;
export const retry = (count: number, error: ApiError) => error.status >= 500 && count < 2;

const profileKey = (userId: string, companyId: string) => ['catalog', userId, companyId, 'profile'] as const;

export function useProfile(companyId: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<Profile, ApiError>({
    queryKey: profileKey(userId, companyId),
    queryFn: () => request(profilePath(companyId), (d) => profileSchema.parse(d), {}, CATALOG_API),
    enabled: userId !== '',
    retry,
  });
}

/**
 * El nombre y el logo comparten la versión. Si al guardar uno solo cambió el otro, no es un choque: se repite sobre la
 * versión actual. `same` dice si lo que se está cambiando sigue como se abrió.
 */
async function onOpened<T>(version: number, same: (current: Profile) => boolean, send: (version: number) => Promise<T>) {
  try {
    return await send(version);
  } catch (error) {
    const current = profileSchema.safeParse((error as ApiError).problem?.current);
    if (!current.success || !same(current.data)) throw error;
    return send(current.data.version);
  }
}

/** Guarda el nombre y deja en memoria lo que respondió el servidor. `opened` es el nombre que había al empezar. */
export function useRename(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const keep = (profile: Profile) => queryClient.setQueryData(profileKey(userId, companyId), profile);
  const mutation = useMutation<Profile, ApiError, ProfileUpdate & { opened: string | null }>({
    mutationFn: ({ publicName, version, opened }) =>
      onOpened(
        version,
        (current) => current.publicName === opened,
        (v) => {
          const init = { method: 'PUT', body: JSON.stringify({ publicName, version: v }) };
          return request(profilePath(companyId), (d) => profileSchema.parse(d), init, CATALOG_API);
        },
      ),
    onSuccess: keep,
    onError: (error) => {
      // Con un 409 llegan los datos actuales.
      const current = profileSchema.safeParse(error.problem?.current);
      if (current.success) keep(current.data);
    },
  });
  return mutation;
}

/** La dirección cambia con cada logo, así el navegador no muestra el anterior. */
export const logoUrl = (companyId: string, logoId: string) =>
  `${CATALOG_API}/companies/${encodeURIComponent(companyId)}/logo/page?v=${logoId}`;

/** Pone (`photo`) o quita (`null`) el logo, sobre la versión que se abrió. `opened` es el logo que había entonces. */
export function useLogo(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const key = profileKey(userId, companyId);
  const path = `/companies/${encodeURIComponent(companyId)}/logo`;
  return useMutation<void, ApiError, { photo: Blob | null; version: number; opened: string | null }>({
    mutationFn: async ({ photo, version, opened }) => {
      const same = (current: Profile) => current.logoId === opened;
      if (!photo) {
        await onOpened(version, same, (v) =>
          request(`${path}?version=${v}`, () => undefined, { method: 'DELETE' }, CATALOG_API),
        );
        await queryClient.invalidateQueries({ queryKey: key });
        return;
      }
      const init = { method: 'PUT', body: photo, headers: { 'Content-Type': photo.type } };
      const saved = await onOpened(version, same, (v) =>
        request(`${path}?version=${v}`, (d) => profileSchema.parse(d), init, CATALOG_API),
      );
      queryClient.setQueryData(key, saved);
    },
    onError: (error) => {
      const current = profileSchema.safeParse(error.problem?.current);
      if (current.success) queryClient.setQueryData(key, current.data);
    },
  });
}

export function useStaffProfile(companyId: string) {
  return useQuery<StaffProfile, ApiError>({
    queryKey: ['catalog', 'staff', companyId],
    queryFn: () =>
      request(`/staff${profilePath(companyId)}`, (d) => staffProfileSchema.parse(d), {}, CATALOG_API),
    gcTime: 0,
    retry,
  });
}
