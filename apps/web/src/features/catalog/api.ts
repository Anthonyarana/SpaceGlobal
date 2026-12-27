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

const CATALOG_API = '/api/catalog';
const profilePath = (companyId: string) => `/companies/${encodeURIComponent(companyId)}/profile`;
const retry = (count: number, error: ApiError) => error.status >= 500 && count < 2;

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

/** Guarda el nombre y deja en memoria lo que respondió el servidor. */
export function useRename(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const keep = (profile: Profile) => queryClient.setQueryData(profileKey(userId, companyId), profile);
  const mutation = useMutation<Profile, ApiError, ProfileUpdate>({
    mutationFn: (body) =>
      request(profilePath(companyId), (d) => profileSchema.parse(d), { method: 'PUT', body: JSON.stringify(body) }, CATALOG_API),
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

/** Pone (`photo`) o quita (`null`) el logo, sobre la versión que se abrió. */
export function useLogo(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const key = profileKey(userId, companyId);
  const path = `/companies/${encodeURIComponent(companyId)}/logo`;
  return useMutation<void, ApiError, { photo: Blob | null; version: number }>({
    mutationFn: async ({ photo, version }) => {
      const url = `${path}?version=${version}`;
      if (!photo) {
        await request(url, () => undefined, { method: 'DELETE' }, CATALOG_API);
        await queryClient.invalidateQueries({ queryKey: key });
        return;
      }
      const init = { method: 'PUT', body: photo, headers: { 'Content-Type': photo.type } };
      queryClient.setQueryData(key, await request(url, (d) => profileSchema.parse(d), init, CATALOG_API));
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
