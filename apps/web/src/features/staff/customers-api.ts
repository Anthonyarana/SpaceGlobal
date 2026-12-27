// R2B fase 6: cliente de /customers. El correo viaja en el cuerpo, nunca en la dirección ni como clave de consulta.
import {
  type BlockReason,
  type Customer,
  customerCompaniesSchema,
  customerSchema,
  type CustomerSearchResult,
  customerSearchResultSchema,
} from '@spaceglobal/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type ApiError, request } from '@/features/account/api';
import { ORGANIZATIONS_API } from '@/features/companies/api';

const post = (body: object) => ({ method: 'POST', body: JSON.stringify(body) });

export function useCustomerSearch() {
  return useMutation<CustomerSearchResult, ApiError, string>({
    mutationFn: (email) => request('/customers/search', (d) => customerSearchResultSchema.parse(d), post({ email })),
    gcTime: 0,
  });
}

export type CustomerChange = { id: string; version: number } & ({ reason: BlockReason } | { reason?: undefined });

/** Con motivo, bloquea; sin motivo, desbloquea. */
export function useCustomerChange() {
  return useMutation<Customer, ApiError, CustomerChange>({
    mutationFn: ({ id, version, reason }) =>
      request(
        `/customers/${encodeURIComponent(id)}/${reason ? 'block' : 'unblock'}`,
        (d) => customerSchema.parse(d),
        post(reason ? { reason, version } : { version }),
      ),
    gcTime: 0,
  });
}

/** Cuántos negocios tiene: lo sabe svc-organizations. */
export function useCustomerCompanies(userId: string) {
  return useQuery<number, ApiError>({
    queryKey: ['organizations', 'customer-companies', userId],
    queryFn: () =>
      request(
        `/customers/${encodeURIComponent(userId)}/companies`,
        (d) => customerCompaniesSchema.parse(d).companies,
        {},
        ORGANIZATIONS_API,
      ),
    gcTime: 0,
    retry: (count, error) => error.status >= 500 && count < 2,
  });
}
