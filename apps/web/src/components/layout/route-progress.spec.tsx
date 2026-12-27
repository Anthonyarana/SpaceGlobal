// R3 T407 (FR-041): barra fina de progreso al cambiar de pantalla.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import { act } from 'react';
import { createMemoryRouter, Outlet, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import '@/i18n';
import { RouteProgress } from './route-progress';

describe('barra de progreso', () => {
  afterEach(cleanup);

  it('aparece al cambiar de pantalla y se va sola; no al abrir la aplicación', async () => {
    const router = createMemoryRouter([
      {
        element: (
          <>
            <RouteProgress />
            <Outlet />
          </>
        ),
        children: [
          { path: '/', element: <p>Uno</p> },
          { path: '/dos', element: <p>Dos</p> },
        ],
      },
    ]);
    render(
      <QueryClientProvider client={new QueryClient()}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );
    expect(screen.queryByRole('progressbar')).toBeNull();
    await act(() => router.navigate('/dos'));
    expect(screen.getByRole('progressbar', { name: 'Cargando la pantalla' })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('progressbar')).toBeNull(), { timeout: 3000 });
  });
});
