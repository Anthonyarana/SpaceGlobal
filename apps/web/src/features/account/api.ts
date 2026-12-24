// T047: cliente de la API de identidad. La sesión viaja en una cookie HttpOnly que JavaScript no puede leer
// (research.md §5); el navegador la envía sola porque la web y la API comparten dirección (research.md §11).
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CreateAccount,
  legalDocumentsSchema,
  type LegalDocument,
  type Login,
  type Me,
  meSchema,
  type Problem,
  problemSchema,
} from '@spaceglobal/contracts';

export const API_BASE = '/api/identity';

/** Error de la API con su problema RFC 9457, o un problema genérico si la respuesta no lo traía. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly problem: Problem | null,
    readonly retryAfterSeconds: number | null,
  ) {
    super(problem?.code ?? `HTTP_${status}`);
    this.name = 'ApiError';
  }

  get code(): string {
    return this.problem?.code ?? (this.status === 0 ? 'NETWORK_ERROR' : `HTTP_${this.status}`);
  }
}

async function request<T>(path: string, parse: (data: unknown) => T, init: RequestInit = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      credentials: 'same-origin',
      ...init,
      headers: { Accept: 'application/json', ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...init.headers },
    });
  } catch {
    // Sin conexión con el servicio: se trata como "no disponible".
    throw new ApiError(0, null, null);
  }
  if (!response.ok) {
    let problem: Problem | null;
    try {
      const parsed = problemSchema.safeParse(await response.json());
      problem = parsed.success ? parsed.data : null;
    } catch {
      problem = null;
    }
    const retry = Number(response.headers.get('Retry-After'));
    throw new ApiError(response.status, problem, Number.isFinite(retry) && retry > 0 ? retry : null);
  }
  return parse(response.status === 204 ? undefined : await response.json());
}

export const identityApi = {
  legalDocuments: () => request('/legal-documents', (d) => legalDocumentsSchema.parse(d)),
  createAccount: (body: CreateAccount) =>
    request('/accounts', (d) => meSchema.parse(d), { method: 'POST', body: JSON.stringify(body) }),
  me: () => request('/me', (d) => meSchema.parse(d)),
  login: (body: Login) => request('/sessions', (d) => meSchema.parse(d), { method: 'POST', body: JSON.stringify(body) }),
  logout: () => request('/sessions/current', () => undefined, { method: 'DELETE' }),
};

export const meQueryKey = ['identity', 'me'] as const;

export function useLegalDocuments() {
  return useQuery<LegalDocument[], ApiError>({
    queryKey: ['identity', 'legal-documents'],
    queryFn: identityApi.legalDocuments,
    staleTime: 5 * 60_000,
  });
}

export function useMe() {
  return useQuery<Me, ApiError>({
    queryKey: meQueryKey,
    queryFn: identityApi.me,
    // Sin sesión no tiene sentido reintentar.
    retry: (count, error) => error.status >= 500 && count < 2,
  });
}

export function useCreateAccount() {
  const queryClient = useQueryClient();
  return useMutation<Me, ApiError, CreateAccount>({
    mutationFn: identityApi.createAccount,
    onSuccess: (me) => queryClient.setQueryData(meQueryKey, me),
  });
}

export function useLogin() {
  const queryClient = useQueryClient();
  return useMutation<Me, ApiError, Login>({
    mutationFn: identityApi.login,
    onSuccess: (me) => queryClient.setQueryData(meQueryKey, me),
  });
}

/**
 * Cierra la sesión actual. Si el servidor ya no la reconocía (401), el resultado es el mismo: no hay sesión.
 * En ambos casos se olvidan todos los datos de la persona guardados en la página.
 */
export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation<void, ApiError, void>({
    mutationFn: async () => {
      try {
        await identityApi.logout();
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error;
      }
    },
    onSuccess: () => queryClient.removeQueries({ queryKey: ['identity', 'me'] }),
  });
}