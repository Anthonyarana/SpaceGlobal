// R2B T330: documentos para verificar un negocio y constancia del aviso de privacidad (spec 003, FR-015 a FR-019).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { companyDocumentsSchema, type CompanyDocuments, type DocumentType } from '@spaceglobal/contracts';
import { type ApiError, consentsQueryKey, request, useMe } from '@/features/account/api';
import { ORGANIZATIONS_API } from './api';

const companyPath = (id: string) => `/companies/${encodeURIComponent(id)}`;
const documentsKey = (userId: string, id: string) => ['companies', userId, id, 'documents'] as const;
const parse = (data: unknown) => companyDocumentsSchema.parse(data);

/** Dirección del archivo. La marca solo sirve para que la imagen se vuelva a pedir al reemplazarla. */
export const documentUrl = (companyId: string, type: DocumentType, uploadedAt: string) =>
  `${ORGANIZATIONS_API}${companyPath(companyId)}/documents/${type}?v=${Date.parse(uploadedAt)}`;

export function useDocuments(companyId: string) {
  const userId = useMe().data?.id ?? '';
  return useQuery<CompanyDocuments, ApiError>({
    queryKey: documentsKey(userId, companyId),
    queryFn: () => request(`${companyPath(companyId)}/documents`, parse, {}, ORGANIZATIONS_API),
    enabled: userId !== '',
  });
}

export function useUploadDocument(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  return useMutation<CompanyDocuments, ApiError, { type: DocumentType; file: File }>({
    // El archivo va como cuerpo, sin su nombre: el servidor decide el tipo por el contenido.
    mutationFn: ({ type, file }) =>
      request(
        `${companyPath(companyId)}/documents/${type}`,
        parse,
        { method: 'PUT', body: file, headers: { 'Content-Type': 'application/octet-stream' } },
        ORGANIZATIONS_API,
      ),
    onSuccess: (data) => queryClient.setQueryData(documentsKey(userId, companyId), data),
    // Si falló, puede que el estado hubiera cambiado.
    onError: () => queryClient.invalidateQueries({ queryKey: documentsKey(userId, companyId) }),
  });
}

export function useSubmitDocuments(companyId: string) {
  const queryClient = useQueryClient();
  const userId = useMe().data?.id ?? '';
  return useMutation<CompanyDocuments, ApiError, number>({
    mutationFn: (version) =>
      request(
        `${companyPath(companyId)}/verification/submit`,
        parse,
        { method: 'POST', body: JSON.stringify({ version }) },
        ORGANIZATIONS_API,
      ),
    // El estado cambia en la lista, en el negocio y en el historial.
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['companies', userId] }),
  });
}

export function useAcknowledgePrivacy() {
  const queryClient = useQueryClient();
  return useMutation<unknown, ApiError, string>({
    mutationFn: (privacyDocumentId) =>
      request('/me/privacy-notice', () => undefined, {
        method: 'POST',
        body: JSON.stringify({ privacyDocumentId }),
      }),
    onSettled: async () => {
      await queryClient.invalidateQueries({ queryKey: consentsQueryKey });
      await queryClient.invalidateQueries({ queryKey: ['identity', 'legal-documents'] });
    },
  });
}
