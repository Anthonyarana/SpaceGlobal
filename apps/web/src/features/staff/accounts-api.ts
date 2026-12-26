// R2B T320: cliente de /staff (identity-api-r2b.yaml).
import {
  type ActivationLink,
  activationLinkSchema,
  type CreateStaff,
  type DeactivationReason,
  type StaffList,
  staffListSchema,
} from '@spaceglobal/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ApiError, request } from '@/features/account/api';
import { ROLES_KEY } from './roles-api';

const STAFF_KEY = ['identity', 'staff'] as const;

/** Cada consulta queda registrada en el servidor: no se repite sola al volver a la pestaña. */
export function useStaff() {
  return useQuery<StaffList, ApiError>({
    queryKey: STAFF_KEY,
    queryFn: () => request('/staff', (d) => staffListSchema.parse(d)),
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: (count, error) => error.status >= 500 && count < 2,
  });
}

export type StaffChange =
  | { kind: 'create'; body: CreateStaff }
  | { kind: 'roles'; id: string; roles: string[] }
  | { kind: 'link'; id: string }
  | { kind: 'deactivate'; id: string; reason: DeactivationReason }
  | { kind: 'reactivate'; id: string };

const link = (d: unknown) => {
  // Crear devuelve además el identificador; aquí solo interesa el enlace.
  const { link: value, expiresAt } = d as ActivationLink;
  return activationLinkSchema.parse({ link: value, expiresAt });
};
const nothing = () => null;

function send(change: StaffChange): Promise<ActivationLink | null> {
  const post = (body?: object) => ({ method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) });
  switch (change.kind) {
    case 'create':
      return request('/staff', link, post(change.body));
    case 'link':
      return request(`/staff/${change.id}/activation-link`, link, post());
    case 'roles':
      return request(`/staff/${change.id}/roles`, nothing, {
        method: 'PUT',
        body: JSON.stringify({ roles: change.roles }),
      });
    case 'deactivate':
      return request(`/staff/${change.id}/deactivate`, nothing, post({ reason: change.reason }));
    case 'reactivate':
      return request(`/staff/${change.id}/reactivate`, nothing, post());
  }
}

/** El enlace que devuelve no se guarda en la memoria de consultas: lo tiene solo la pantalla que lo muestra. */
export function useStaffChange() {
  const client = useQueryClient();
  return useMutation<ActivationLink | null, ApiError, StaffChange>({
    mutationFn: send,
    gcTime: 0,
    // También tras un fallo: la lista puede haber cambiado, o quien mira puede haber perdido el permiso.
    onSettled: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: STAFF_KEY }),
        client.invalidateQueries({ queryKey: ROLES_KEY }),
      ]),
  });
}
