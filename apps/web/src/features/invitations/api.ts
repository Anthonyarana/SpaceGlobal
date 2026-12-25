// R2 T213 y T215: invitaciones. El valor del enlace viaja solo en el cuerpo de la petición.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  companySummarySchema,
  type CompanySummary,
  type CreatedInvitation,
  createdInvitationSchema,
  type Invitation,
  type InvitationInput,
  type InvitationPreview,
  invitationPreviewSchema,
  invitationsSchema,
} from '@spaceglobal/contracts';
import { type ApiError, request, useMe } from '@/features/account/api';
import { ORGANIZATIONS_API } from '@/features/companies/api';

const call = <T>(path: string, parse: (data: unknown) => T, init?: RequestInit) =>
  request(path, parse, init, ORGANIZATIONS_API);
const post = <T>(path: string, parse: (data: unknown) => T, body?: object) =>
  call(path, parse, { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) });
const nothing = () => undefined;

/**
 * La clave de la consulta no lleva el valor del enlace: `opened` cambia cada vez que se abre uno. No se repite sola,
 * porque cada consulta cuenta para el límite por origen.
 */
export function useInvitationPreview(token: string | null, opened: number) {
  return useQuery<InvitationPreview, ApiError>({
    queryKey: ['invitation-preview', opened],
    queryFn: () => post('/invitations/preview', (d) => invitationPreviewSchema.parse(d), { token }),
    enabled: token !== null,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function useAcceptInvitation() {
  const queryClient = useQueryClient();
  return useMutation<CompanySummary, ApiError, string>({
    mutationFn: (token) => post('/invitations/accept', (d) => companySummarySchema.parse(d), { token }),
    gcTime: 0,
    onSuccess: () => queryClient.removeQueries({ queryKey: ['companies'] }),
  });
}

export function useRejectInvitation() {
  return useMutation<void, ApiError, string>({
    mutationFn: (token) => post('/invitations/reject', nothing, { token }),
    gcTime: 0,
  });
}

const path = (companyId: string) => `/companies/${encodeURIComponent(companyId)}/invitations`;
// Debajo de la clave del negocio: un cambio en el equipo (que puede cancelar enlaces) también la refresca.
const listKey = (userId: string, companyId: string) => ['companies', userId, companyId, 'invitations'] as const;

export function useInvitations(companyId: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<Invitation[], ApiError>({
    queryKey: listKey(userId, companyId),
    queryFn: () => call(path(companyId), (d) => invitationsSchema.parse(d)),
    enabled: userId !== '',
  });
}

export function useCreateInvitation(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  return useMutation<CreatedInvitation, ApiError, InvitationInput>({
    mutationFn: (body) => post(path(companyId), (d) => createdInvitationSchema.parse(d), body),
    gcTime: 0,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['companies', userId, companyId] }),
  });
}

export function useCancelInvitation(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  return useMutation<void, ApiError, string>({
    mutationFn: (id) => post(`${path(companyId)}/${encodeURIComponent(id)}/cancel`, nothing),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['companies', userId, companyId] }),
  });
}
