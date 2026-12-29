// R3 T436: cliente de horarios y bloqueos. Mismos errores (ApiError) y misma cookie que el resto.
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type BlockInput,
  type BookingSettings,
  bookingSettingsSchema,
  type BlockList,
  blockListSchema,
  blockSchema,
  type Schedule,
  type ScheduleInput,
  scheduleSchema,
} from '@spaceglobal/contracts';
import { type ApiError, request, useMe } from '@/features/account/api';
import { retry } from './api';

export const RESERVATIONS_API = '/api/reservations';
const base = (resourceId: string) => `/resources/${encodeURIComponent(resourceId)}`;

/** Se vuelve a leer todo lo del recurso si se mueve de lugar: cambia su zona. */
export const reservationKey = (userId: string, resourceId: string) => ['reservations', userId, resourceId] as const;

export function useSchedule(resourceId: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<Schedule, ApiError>({
    queryKey: [...reservationKey(userId, resourceId), 'schedule'],
    queryFn: () => request(`${base(resourceId)}/schedule`, (d) => scheduleSchema.parse(d), {}, RESERVATIONS_API),
    enabled: userId !== '',
    retry,
  });
}

export function useSaveSchedule(resourceId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const key = [...reservationKey(userId, resourceId), 'schedule'];
  return {
    async save(body: ScheduleInput) {
      const init = { method: 'PUT', body: JSON.stringify(body) };
      const saved = await request(
        `${base(resourceId)}/schedule`,
        (d) => scheduleSchema.parse(d),
        init,
        RESERVATIONS_API,
      );
      queryClient.setQueryData(key, saved);
      return saved;
    },
    /** Con un 409 llega lo actual. */
    keep: (current: Schedule) => queryClient.setQueryData(key, current),
  };
}

export function useBlocks(resourceId: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<BlockList, ApiError>({
    queryKey: [...reservationKey(userId, resourceId), 'blocks'],
    queryFn: () => request(`${base(resourceId)}/blocks`, (d) => blockListSchema.parse(d), {}, RESERVATIONS_API),
    enabled: userId !== '',
    retry,
  });
}

/** Bloquear y anular. Salga bien o no, se vuelve a leer la lista. */
export function useBlockActions(resourceId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const refresh = () => queryClient.invalidateQueries({ queryKey: [...reservationKey(userId, resourceId), 'blocks'] });
  return {
    async create(body: BlockInput) {
      try {
        const init = { method: 'POST', body: JSON.stringify(body) };
        return await request(`${base(resourceId)}/blocks`, (d) => blockSchema.parse(d), init, RESERVATIONS_API);
      } finally {
        await refresh();
      }
    },
    async cancel(blockId: string) {
      try {
        const path = `${base(resourceId)}/blocks/${encodeURIComponent(blockId)}`;
        await request(path, () => undefined, { method: 'DELETE' }, RESERVATIONS_API);
      } finally {
        await refresh();
      }
    },
  };
}

/** R4: anticipación y tiempo libre, uno por negocio. */
export function useBookingSettings(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const key = ['reservations', userId, 'settings', companyId];
  const path = `/companies/${encodeURIComponent(companyId)}/booking-settings`;
  const parse = (d: unknown) => bookingSettingsSchema.parse(d);
  const query = useQuery<BookingSettings, ApiError>({
    queryKey: key,
    queryFn: () => request(path, parse, {}, RESERVATIONS_API),
    enabled: userId !== '',
    retry,
  });
  return {
    query,
    save: async (body: BookingSettings) => {
      const saved = await request(path, parse, { method: 'PUT', body: JSON.stringify(body) }, RESERVATIONS_API);
      queryClient.setQueryData(key, saved);
      return saved;
    },
  };
}
