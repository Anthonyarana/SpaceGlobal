import { MutationCache, QueryCache, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider } from 'react-router';
import { createRouter } from './app';
import { ApiError, meQueryKey } from './features/account/api';
import './i18n';
import './index.css';

// Si publican textos nuevos con la página abierta, el servidor lo dice en la siguiente petición: se vuelve a preguntar
// qué falta y aparece la ventana (spec 003, FR-041).
const onError = (error: unknown) => {
  if (error instanceof ApiError && error.code === 'LEGAL_ACCEPTANCE_REQUIRED') {
    void queryClient.invalidateQueries({ queryKey: meQueryKey });
  }
};

const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  // Los errores 4xx (sin sesión, datos inválidos) no se reintentan.
  defaultOptions: {
    queries: {
      retry: (count, error) => !(error instanceof ApiError && error.status >= 400 && error.status < 500) && count < 1,
      refetchOnWindowFocus: false,
    },
  },
});

const container = document.getElementById('root');
if (!container) throw new Error('No se encontró el elemento #root');

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={createRouter()} />
    </QueryClientProvider>
  </StrictMode>,
);
