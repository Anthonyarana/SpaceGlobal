// R2B T312 y T313: activación de una cuenta interna y entrada al panel (identity-api-r2b.yaml).
import {
  type ActivateAccount,
  type ActivationPreview,
  activationPreviewSchema,
  type Panel,
  panelSchema,
} from '@spaceglobal/contracts';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type ApiError, request } from '@/features/account/api';

/** El valor del enlace viaja en el cuerpo y no se usa como clave: `opened` distingue un enlace de otro. */
export function useActivationPreview(token: string | null, opened: number) {
  return useQuery<ActivationPreview, ApiError>({
    queryKey: ['activation-preview', opened],
    queryFn: () =>
      request('/activations/check', (d) => activationPreviewSchema.parse(d), {
        method: 'POST',
        body: JSON.stringify({ token }),
      }),
    enabled: token !== null,
    staleTime: Infinity,
    gcTime: 0,
    retry: false,
  });
}

export function useActivate() {
  return useMutation<void, ApiError, ActivateAccount>({
    mutationFn: (body) => request('/activations', () => undefined, { method: 'POST', body: JSON.stringify(body) }),
    // La contraseña y el enlace no se quedan guardados en la memoria de la consulta.
    gcTime: 0,
  });
}

/** El servidor decide quién entra: 404 para quien no es una cuenta interna. */
export function usePanel() {
  return useQuery<Panel, ApiError>({
    queryKey: ['identity', 'panel'],
    queryFn: () => request('/panel', (d) => panelSchema.parse(d)),
    staleTime: 0,
    gcTime: 0,
    retry: (count, error) => error.status >= 500 && count < 2,
  });
}
