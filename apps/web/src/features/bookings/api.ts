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

export function useBookings(when: BookingListName) {
  const userId = useMe().data?.id ?? '';
  return useInfiniteQuery<BookingList, ApiError, Booking[], unknown[], string>({
    queryKey: [...bookingsKey(userId), 'list', when],
    enabled: userId !== '',
    initialPageParam: '',
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({ when, ...(pageParam ? { cursor: pageParam } : {}) });
      return request(`/bookings?${query.toString()}`, (d) => bookingListSchema.parse(d), {}, RESERVATIONS_API);
    },
    getNextPageParam: (last) => last.nextCursor,
    select: (data) => data.pages.flatMap((page) => page.items),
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
