// R3 T446: el catálogo sin cuenta. «Ver más» sigue desde el `next` de la parte anterior.
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  type PhotoSize,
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
