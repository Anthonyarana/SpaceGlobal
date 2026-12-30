// R4 T555: lo que le han reservado a un negocio. Todo va con la persona en la clave.
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type ReceivedBooking,
  type ReceivedDetail,
  receivedDetailSchema,
  type ReceivedList,
  receivedListSchema,
  type ReceivedSummary,
  receivedSummarySchema,
} from '@spaceglobal/contracts';
import { useEffect } from 'react';
import { type ApiError, request, useMe } from '@/features/account/api';
import { retry } from '@/features/catalog/api';
import { RESERVATIONS_API } from '@/features/catalog/reservations-api';

const key = (userId: string, companyId: string) => ['received', userId, companyId] as const;
const path = (companyId: string) => `/companies/${encodeURIComponent(companyId)}/received`;

/** Cuántas son nuevas. Se vuelve a preguntar cada vez: otra administradora pudo abrirlas. */
export function useReceivedSummary(companyId: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<ReceivedSummary, ApiError>({
    queryKey: [...key(userId, companyId), 'summary'],
    enabled: userId !== '',
    queryFn: () => request(`${path(companyId)}/summary`, (d) => receivedSummarySchema.parse(d), {}, RESERVATIONS_API),
    refetchOnMount: 'always',
    retry,
  });
}

export function useReceived(companyId: string) {
  const userId = useMe().data?.id ?? '';
  return useInfiniteQuery<ReceivedList, ApiError, ReceivedBooking[], unknown[], string>({
    queryKey: [...key(userId, companyId), 'list'],
    enabled: userId !== '',
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const query = pageParam ? `?cursor=${encodeURIComponent(pageParam)}` : '';
      return request(`${path(companyId)}${query}`, (d) => receivedListSchema.parse(d), {}, RESERVATIONS_API);
    },
    getNextPageParam: (last) => last.nextCursor,
    select: (data) => data.pages.flatMap((page) => page.items),
    refetchOnMount: 'always',
    retry,
  });
}

/** Abrirla la da por vista: después, el número y la marca de la lista se vuelven a pedir. */
export function useReceivedBooking(companyId: string, bookingId: string) {
  const userId = useMe().data?.id ?? '';
  const client = useQueryClient();
  const query = useQuery<ReceivedDetail, ApiError>({
    queryKey: [...key(userId, companyId), 'detail', bookingId],
    enabled: userId !== '',
    queryFn: () =>
      request(
        `${path(companyId)}/${encodeURIComponent(bookingId)}`,
        (d) => receivedDetailSchema.parse(d),
        {},
        RESERVATIONS_API,
      ),
    refetchOnMount: 'always',
    retry,
  });
  const opened = query.data?.id;
  useEffect(() => {
    if (!opened) return;
    for (const what of ['summary', 'list']) {
      void client.invalidateQueries({
        queryKey: [...key(userId, companyId), what],
      });
    }
  }, [opened, client, userId, companyId]);
  return query;
}
