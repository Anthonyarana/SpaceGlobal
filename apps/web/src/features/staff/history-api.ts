// R2B fase 6: cliente del historial. Cada servicio entrega el suyo: son dos consultas distintas.
import { type ActivityList, activityListSchema } from '@spaceglobal/contracts';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { type ApiError, request } from '@/features/account/api';
import { ORGANIZATIONS_API } from '@/features/companies/api';

export type HistoryTab = 'cuentas' | 'negocios';

/** Cada consulta queda registrada en el servidor: no se repite sola al volver a la pestaña. */
export function useHistory(tab: HistoryTab, query: string, enabled: boolean) {
  return useQuery<ActivityList, ApiError>({
    queryKey: ['history', tab, query],
    queryFn: () => {
      const parse = (d: unknown) => activityListSchema.parse(d);
      return tab === 'cuentas'
        ? request(`/staff-activity?${query}`, parse)
        : request(`/reviews-activity?${query}`, parse, {}, ORGANIZATIONS_API);
    },
    enabled,
    // Mientras llega la lista nueva, los filtros conservan sus opciones.
    placeholderData: keepPreviousData,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: (count, error) => error.status >= 500 && count < 2,
  });
}
