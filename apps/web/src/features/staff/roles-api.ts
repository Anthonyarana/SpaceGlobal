// R2B T353: cliente de /roles (identity-api-r2b.yaml).
import { type CreateRole, type InternalRoleList, internalRoleListSchema, type UpdateRole } from '@spaceglobal/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ApiError, request } from '@/features/account/api';

export const ROLES_KEY = ['identity', 'roles'] as const;

export function useRoles() {
  return useQuery<InternalRoleList, ApiError>({
    queryKey: ROLES_KEY,
    queryFn: () => request('/roles', (d) => internalRoleListSchema.parse(d)),
    gcTime: 0,
    retry: (count, error) => error.status >= 500 && count < 2,
  });
}

export type RoleChange =
  | { kind: 'create'; body: CreateRole }
  | { kind: 'update'; id: string; body: UpdateRole }
  | { kind: 'deactivate' | 'reactivate'; id: string; version: number };

const nothing = () => null;

function send(change: RoleChange): Promise<null> {
  const json = (method: string, body: object) => ({ method, body: JSON.stringify(body) });
  switch (change.kind) {
    case 'create':
      return request('/roles', nothing, json('POST', change.body));
    case 'update':
      return request(`/roles/${change.id}`, nothing, json('PATCH', change.body));
    default:
      return request(`/roles/${change.id}/${change.kind}`, nothing, json('POST', { version: change.version }));
  }
}

export function useRoleChange() {
  const client = useQueryClient();
  return useMutation<null, ApiError, RoleChange>({
    mutationFn: send,
    // También tras un fallo: quien llegó segundo tiene que ver los datos actuales.
    onSettled: () => client.invalidateQueries({ queryKey: ROLES_KEY }),
  });
}
