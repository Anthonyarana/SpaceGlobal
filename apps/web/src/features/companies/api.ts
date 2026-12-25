// R2 T176: cliente de la API de organizaciones. Mismos errores (ApiError) y misma cookie que la de identidad.
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  companySchema,
  companySummariesSchema,
  type Company,
  type CompanyInput,
  type CompanySummary,
  type CompanyUpdate,
  type Establishment,
  type EstablishmentInput,
  establishmentSchema,
  establishmentsSchema,
  type EstablishmentUpdate,
  type Verification,
  verificationSchema,
} from '@spaceglobal/contracts';
import { type ApiError, request, useMe } from '@/features/account/api';

export const ORGANIZATIONS_API = '/api/organizations';

const call = <T>(path: string, parse: (data: unknown) => T, init?: RequestInit) =>
  request(path, parse, init, ORGANIZATIONS_API);
const parseCompany = (data: unknown) => companySchema.parse(data);

// La clave lleva la cuenta: otra persona en la misma pestaña no ve datos de la anterior.
const keys = {
  list: (userId: string) => ['companies', userId] as const,
  one: (userId: string, id: string) => ['companies', userId, id] as const,
  verification: (userId: string, id: string) => ['companies', userId, id, 'verification'] as const,
};

export function useCompanies() {
  const userId = useMe().data?.id ?? '';
  return useQuery<CompanySummary[], ApiError>({
    queryKey: keys.list(userId),
    queryFn: () => call('/companies', (d) => companySummariesSchema.parse(d)),
    enabled: userId !== '',
  });
}

export function useCompany(id: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<Company, ApiError>({
    queryKey: keys.one(userId, id),
    queryFn: () => call(`/companies/${encodeURIComponent(id)}`, parseCompany),
    enabled: userId !== '',
  });
}

export function useVerification(id: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<Verification, ApiError>({
    queryKey: keys.verification(userId, id),
    queryFn: () => call(`/companies/${encodeURIComponent(id)}/verification`, (d) => verificationSchema.parse(d)),
    enabled: userId !== '',
  });
}

const establishmentsKey = (userId: string, id: string) => ['companies', userId, id, 'establishments'] as const;
const establishmentsPath = (id: string) => `/companies/${encodeURIComponent(id)}/establishments`;

export function useEstablishments(companyId: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<Establishment[], ApiError>({
    queryKey: establishmentsKey(userId, companyId),
    queryFn: () => call(establishmentsPath(companyId), (d) => establishmentsSchema.parse(d)),
    enabled: userId !== '',
  });
}

/** Registrar y corregir (incluye desactivar y reactivar). Al terminar, con éxito o no, se vuelve a leer la lista. */
export function useSaveEstablishment(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  return useMutation<Establishment, ApiError, { id?: string; body: EstablishmentInput | EstablishmentUpdate }>({
    mutationFn: ({ id, body }) =>
      call(
        id ? `${establishmentsPath(companyId)}/${encodeURIComponent(id)}` : establishmentsPath(companyId),
        (d) => establishmentSchema.parse(d),
        { method: id ? 'PATCH' : 'POST', body: JSON.stringify(body) },
      ),
    onSettled: () => queryClient.invalidateQueries({ queryKey: establishmentsKey(userId, companyId) }),
  });
}

export function useRegisterCompany() {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  return useMutation<Company, ApiError, CompanyInput>({
    mutationFn: (body) => call('/companies', parseCompany, { method: 'POST', body: JSON.stringify(body) }),
    onSuccess: async (company) => {
      queryClient.setQueryData(keys.one(userId, company.id), company);
      await queryClient.invalidateQueries({ queryKey: keys.list(userId), exact: true });
    },
  });
}

export function useUpdateCompany(id: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  return useMutation<Company, ApiError, CompanyUpdate>({
    mutationFn: (body) =>
      call(`/companies/${encodeURIComponent(id)}`, parseCompany, { method: 'PATCH', body: JSON.stringify(body) }),
    onSuccess: async (company) => {
      queryClient.setQueryData(keys.one(userId, id), company);
      // Corregir el RUC agrega una entrada al historial.
      await queryClient.invalidateQueries({ queryKey: keys.verification(userId, id) });
      await queryClient.invalidateQueries({ queryKey: keys.list(userId), exact: true });
    },
  });
}
