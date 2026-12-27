// T047: cliente de la API de identidad. La sesión viaja en una cookie HttpOnly que JavaScript no puede leer
// (research.md §5); el navegador la envía sola porque la web y la API comparten dirección (research.md §11).
import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type CreateAccount,
  legalDocumentsSchema,
  type ChangeEmail,
  type ChangePassword,
  type Consent,
  type LegalAcceptance,
  consentsSchema,
  type LegalDocument,
  type Login,
  type Me,
  type UpdateMe,
  type UpdateMyLocation,
  meSchema,
  type Problem,
  problemSchema,
} from '@spaceglobal/contracts';
import { forgetPendingInvitation } from '@/features/invitations/pending-invitation';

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

export async function request<T>(
  path: string,
  parse: (data: unknown) => T,
  init: RequestInit = {},
  base: string = API_BASE,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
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
  updateMe: (body: UpdateMe) => request('/me', (d) => meSchema.parse(d), { method: 'PATCH', body: JSON.stringify(body) }),
  updateLocation: (body: UpdateMyLocation) =>
    request('/me/location', (d) => meSchema.parse(d), { method: 'PUT', body: JSON.stringify(body) }),
  changeEmail: (body: ChangeEmail) =>
    request('/me/email', (d) => meSchema.parse(d), { method: 'PUT', body: JSON.stringify(body) }),
  changePassword: (body: ChangePassword) =>
    request('/me/password', () => undefined, { method: 'PUT', body: JSON.stringify(body) }),
  consents: () => request('/me/consents', (d) => consentsSchema.parse(d)),
  acceptLegal: (body: LegalAcceptance) =>
    request('/me/legal-acceptance', () => undefined, { method: 'POST', body: JSON.stringify(body) }),
};

/** Deja constancia de los textos leídos (spec 003, FR-041) y vuelve a preguntar qué falta. */
export function useAcceptLegal() {
  const queryClient = useQueryClient();
  return useMutation<void, ApiError, LegalAcceptance>({
    mutationFn: identityApi.acceptLegal,
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: consentsQueryKey });
      await queryClient.invalidateQueries({ queryKey: meQueryKey });
    },
  });
}

export const consentsQueryKey = ['identity', 'me', 'consents'] as const;

export function useConsents() {
  return useQuery<Consent[], ApiError>({ queryKey: consentsQueryKey, queryFn: identityApi.consents });
}

/** Corrige los datos propios. La respuesta trae los datos nuevos, con su versión, y reemplaza los guardados. */
export function useUpdateMe() {
  const queryClient = useQueryClient();
  return useMutation<Me, ApiError, UpdateMe>({
    mutationFn: identityApi.updateMe,
    onSuccess: (me) => queryClient.setQueryData(meQueryKey, me),
  });
}

export function useUpdateLocation() {
  const queryClient = useQueryClient();
  return useMutation<Me, ApiError, UpdateMyLocation>({
    mutationFn: identityApi.updateLocation,
    onSuccess: (me) => {
      // Completar el país agrega un consentimiento.
      queryClient.removeQueries({ queryKey: consentsQueryKey });
      queryClient.setQueryData(meQueryKey, me);
    },
  });
}

export function useChangeEmail() {
  const queryClient = useQueryClient();
  return useMutation<Me, ApiError, ChangeEmail>({
    mutationFn: identityApi.changeEmail,
    onSuccess: (me) => queryClient.setQueryData(meQueryKey, me),
  });
}

export function useChangePassword() {
  return useMutation<void, ApiError, ChangePassword>({ mutationFn: identityApi.changePassword });
}

export const meQueryKey = ['identity', 'me'] as const;

export function useLegalDocuments() {
  return useQuery<LegalDocument[], ApiError>({
    queryKey: ['identity', 'legal-documents'],
    queryFn: identityApi.legalDocuments,
    staleTime: 5 * 60_000,
  });
}

/**
 * Datos propios, o `null` si no hay una sesión vigente (401). "Sin sesión" es un resultado, no un error: así la
 * cabecera, las rutas privadas y /entrar lo distinguen de "cargando" y de "servicio no disponible".
 */
export function useMe() {
  return useQuery<Me | null, ApiError>({
    queryKey: meQueryKey,
    queryFn: async () => {
      try {
        return await identityApi.me();
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) return null;
        throw error;
      }
    },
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
    onSuccess: (me) => {
      // Los consentimientos guardados podían ser de otra persona que usó esta pestaña.
      queryClient.removeQueries({ queryKey: consentsQueryKey });
      queryClient.setQueryData(meQueryKey, me);
    },
  });
}

/**
 * Cierra la sesión actual. Si el servidor ya no la reconocía (401), el resultado es el mismo: no hay sesión.
 * Quien la usa marca después "sin sesión" con `forgetSession`, cuando ya salió de la página privada.
 */
export function useLogout() {
  return useMutation<void, ApiError, void>({
    mutationFn: async () => {
      // FR-047: antes de cerrar, para que la siguiente persona de la pestaña no herede el enlace.
      forgetPendingInvitation();
      try {
        await identityApi.logout();
      } catch (error) {
        if (!(error instanceof ApiError && error.status === 401)) throw error;
      }
    },
  });
}

/** Olvida los datos de la persona guardados en la página y deja constancia de que no hay sesión. */
export function forgetSession(queryClient: QueryClient): void {
  queryClient.removeQueries({ queryKey: consentsQueryKey });
  queryClient.setQueryData<Me | null>(meQueryKey, null);
}