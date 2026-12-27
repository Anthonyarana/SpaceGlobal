// R2B T338: cliente de /reviews (organizations-api-r2b.yaml).
import {
  type ReviewDetail,
  reviewDetailSchema,
  type ReviewList,
  reviewListSchema,
  type ReviewSummary,
  reviewSummarySchema,
  type VerificationStatus,
} from '@spaceglobal/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ApiError, request } from '@/features/account/api';
import { ORGANIZATIONS_API } from '@/features/companies/api';

const KEY = ['organizations', 'reviews'] as const;
const retry = (count: number, error: ApiError) => error.status >= 500 && count < 2;
const get = <T>(path: string, parse: (data: unknown) => T) => request(path, parse, {}, ORGANIZATIONS_API);

export function useReviews(status: VerificationStatus, page: number) {
  return useQuery<ReviewList, ApiError>({
    queryKey: [...KEY, 'list', status, page],
    queryFn: () => get(`/reviews?status=${status}&page=${page}`, (d) => reviewListSchema.parse(d)),
    gcTime: 0,
    retry,
  });
}

export function useReview(companyId: string) {
  return useQuery<ReviewDetail, ApiError>({
    queryKey: [...KEY, 'detail', companyId],
    queryFn: () => get(`/reviews/${encodeURIComponent(companyId)}`, (d) => reviewDetailSchema.parse(d)),
    // Cada vez que se abre se pide de nuevo: las acciones se hacen sobre lo que se vio al abrir.
    gcTime: 0,
    retry,
  });
}

export function useReviewSummary(enabled: boolean) {
  return useQuery<ReviewSummary, ApiError>({
    queryKey: [...KEY, 'summary'],
    queryFn: () => get('/reviews/summary', (d) => reviewSummarySchema.parse(d)),
    enabled,
    gcTime: 0,
    retry,
  });
}

/** Revisar un documento, terminar o decidir. La respuesta es cómo quedó el negocio. */
export function useReviewAction(companyId: string) {
  const client = useQueryClient();
  return useMutation<ReviewDetail, ApiError, { path: string; body: object }>({
    mutationFn: ({ path, body }) =>
      request(
        `/reviews/${encodeURIComponent(companyId)}${path}`,
        (d) => reviewDetailSchema.parse(d),
        { method: 'POST', body: JSON.stringify(body) },
        ORGANIZATIONS_API,
      ),
    onSuccess: (data) => client.setQueryData([...KEY, 'detail', companyId], data),
  });
}

export const reviewDocumentUrl = (companyId: string, documentId: string) =>
  `${ORGANIZATIONS_API}/reviews/${encodeURIComponent(companyId)}/documents/${encodeURIComponent(documentId)}`;
