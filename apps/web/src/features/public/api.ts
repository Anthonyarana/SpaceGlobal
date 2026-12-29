// R3 T446: el catálogo sin cuenta. «Ver más» sigue desde el `next` de la parte anterior.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  type PhotoSize,
  type PublicAvailability,
  publicAvailabilitySchema,
  type Quote,
  quoteSchema,
  type PublicList,
  publicListSchema,
  type PublicOffer,
  publicOfferSchema,
  type PublicType,
} from '@spaceglobal/contracts';
import { type ApiError, request } from '@/features/account/api';
import { CATALOG_API, retry } from '@/features/catalog/api';
import { type Filters, toApiQuery } from './search';

export const publicPhotoUrl = (photoId: string, size: PhotoSize = 'list') =>
  `${CATALOG_API}/public/photos/${encodeURIComponent(photoId)}/${size}`;

export function useCatalog(type: PublicType | undefined, filters: Filters) {
  const search = toApiQuery(filters);
  return useInfiniteQuery<PublicList, ApiError, PublicList[], unknown[], string | null>({
    queryKey: ['public', 'offers', type ?? 'all', search],
    initialPageParam: null,
    queryFn: ({ pageParam }) => {
      const query = new URLSearchParams({
        ...(type ? { type } : {}),
        ...search,
        ...(pageParam ? { cursor: pageParam } : {}),
      });
      const path = `/public/offers${query.size > 0 ? `?${query.toString()}` : ''}`;
      return request(path, (d) => publicListSchema.parse(d), {}, CATALOG_API);
    },
    getNextPageParam: (last) => last.next,
    select: (data) => data.pages,
    retry,
  });
}

export function usePublicOffer(offerId: string) {
  return useQuery<PublicOffer, ApiError>({
    queryKey: ['public', 'offer', offerId],
    queryFn: () =>
      request(`/public/offers/${encodeURIComponent(offerId)}`, (d) => publicOfferSchema.parse(d), {}, CATALOG_API),
    retry,
  });
}

/** R4: las medias horas de un día y del siguiente. */
export function useAvailability(offerId: string, date: string, quantity: number | undefined) {
  return useQuery<PublicAvailability, ApiError>({
    queryKey: ['public', 'availability', offerId, date, quantity ?? 1],
    queryFn: () => {
      const query = new URLSearchParams({ date, ...(quantity ? { quantity: String(quantity) } : {}) });
      const path = `/public/offers/${encodeURIComponent(offerId)}/availability?${query.toString()}`;
      return request(path, (d) => publicAvailabilitySchema.parse(d), {}, CATALOG_API);
    },
    retry,
  });
}

/** R4: el total y su desglose; el precio lo calcula el servidor. */
export function useQuote(offerId: string, from: string | null, to: string | null, quantity: number | undefined) {
  return useQuery<Quote, ApiError>({
    queryKey: ['public', 'quote', offerId, from, to, quantity ?? 1],
    enabled: !!from && !!to,
    queryFn: () => {
      const query = new URLSearchParams({ from: from!, to: to!, ...(quantity ? { quantity: String(quantity) } : {}) });
      const path = `/public/offers/${encodeURIComponent(offerId)}/quote?${query.toString()}`;
      return request(path, (d) => quoteSchema.parse(d), {}, CATALOG_API);
    },
    retry,
  });
}
