// R4 T530: «Mis reservas», el detalle y el horario que la persona tiene guardado. Todo va con la persona en la clave: al
// cambiar de cuenta no se ve lo de otra.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  type Booking,
  type BookingDetail,
  bookingDetailSchema,
  type BookingList,
  type BookingListName,
  bookingListSchema,
  type CurrentBooking,
  currentBookingSchema,
} from '@spaceglobal/contracts';
import { type ApiError, request, useMe } from '@/features/account/api';
import { retry } from '@/features/catalog/api';
import { RESERVATIONS_API } from '@/features/catalog/reservations-api';

export const bookingsKey = (userId: string) => ['bookings', userId] as const;
export const currentKey = (userId: string) => [...bookingsKey(userId), 'current'] as const;

/** Con cuándo llegó cada una: «Ver más» no atrasa la cuenta de las que ya estaban. */
export type ReadBooking = Booking & { readAt: number };
type Page = Omit<BookingList, 'items'> & { items: ReadBooking[] };

export function useBookings(when: BookingListName, companyId = '') {
  const userId = useMe().data?.id ?? '';
  return useInfiniteQuery<Page, ApiError, Omit<Page, 'nextCursor'>, unknown[], string>({
    queryKey: [...bookingsKey(userId), 'list', when, companyId],
    enabled: userId !== '',
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({
        when,
        ...(companyId ? { companyId } : {}),
        ...(pageParam ? { cursor: pageParam } : {}),
      });
      const read = (d: unknown): Page => {
        const { items, ...rest } = bookingListSchema.parse(d);
        const readAt = Date.now();
        return { ...rest, items: items.map((booking) => ({ ...booking, readAt })) };
      };
      return request(`/bookings?${query.toString()}`, read, {}, RESERVATIONS_API);
    },
    getNextPageParam: (last) => last.nextCursor,
    select: ({ pages }) => ({
      items: pages.flatMap((page) => page.items),
      ...(pages.some((page) => page.businessUnavailable) ? { businessUnavailable: true as const } : {}),
    }),
    retry,
  });
}

export function useBooking(bookingId: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<BookingDetail, ApiError>({
    queryKey: [...bookingsKey(userId), 'detail', bookingId],
    enabled: userId !== '',
    queryFn: () =>
      request(
        `/bookings/${encodeURIComponent(bookingId)}`,
        (d) => bookingDetailSchema.parse(d),
        {},
        RESERVATIONS_API,
      ),
    retry,
  });
}

/** El horario guardado, para avisarlo en la ficha también después de recargar o en otro navegador. */
export function useCurrentBooking() {
  const me = useMe().data;
  const userId = me && me.accountType !== 'INTERNAL' ? me.id : '';
  return useQuery<CurrentBooking, ApiError>({
    queryKey: currentKey(userId),
    enabled: userId !== '',
    queryFn: () => request('/bookings/current', (d) => currentBookingSchema.parse(d), {}, RESERVATIONS_API),
    retry,
  });
}
