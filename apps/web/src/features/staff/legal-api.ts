// R2B fase 6B: textos legales del panel (identity-api-r2b.yaml).
import { type LegalTexts, legalTextsSchema, type LegalTextType } from '@spaceglobal/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type ApiError, request } from '@/features/account/api';

const key = ['identity', 'legal-texts'] as const;

export function useLegalTexts() {
  return useQuery<LegalTexts, ApiError>({
    queryKey: key,
    queryFn: () => request('/legal-texts', (d) => legalTextsSchema.parse(d)),
    staleTime: 0,
    retry: (count, error) => error.status >= 500 && count < 2,
  });
}

/** Guardar y publicar. Salga bien o mal, se vuelve a leer lo que hay. */
export function useLegalChange(type: LegalTextType) {
  const queryClient = useQueryClient();
  const settled = () => queryClient.invalidateQueries({ queryKey: key });
  const save = useMutation<{ draftVersion: number }, ApiError, { content: string; draftVersion: number | null }>({
    mutationFn: (body) =>
      request(`/legal-texts/${type}/draft`, (d) => d as { draftVersion: number }, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    onSettled: settled,
  });
  const publish = useMutation<{ version: string }, ApiError, { draftVersion: number }>({
    mutationFn: (body) =>
      request(`/legal-texts/${type}/publish`, (d) => d as { version: string }, {
        method: 'POST',
        body: JSON.stringify(body),
      }),
    onSuccess: () => queryClient.removeQueries({ queryKey: ['identity', 'legal-documents'] }),
    onSettled: settled,
  });
  /** El borrador que hay ahora, después de volver a leer la lista. */
  const latestDraft = () =>
    queryClient.getQueryData<LegalTexts>(key)?.texts.find((text) => text.type === type)?.draft?.version ?? null;
  return { save, publish, latestDraft };
}
