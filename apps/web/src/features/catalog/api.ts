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

export function useStaffProfile(companyId: string) {
  return useQuery<StaffProfile, ApiError>({
    queryKey: ['catalog', 'staff', companyId],
    queryFn: () =>
      request(`/staff${profilePath(companyId)}`, (d) => staffProfileSchema.parse(d), {}, CATALOG_API),
    gcTime: 0,
    retry,
  });
}
