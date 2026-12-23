import { render, screen } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { routes } from './app';
import './i18n';

describe('aplicación web', () => {
  it('muestra la portada con textos del archivo de idioma', () => {
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/'] })} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Bienvenido a SpaceGlobal 360' })).toBeDefined();
    expect(screen.getByRole('link', { name: 'Saltar al contenido' })).toBeDefined();
  });

  it('muestra la página de no encontrado', () => {
    render(<RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/no-existe'] })} />);
    expect(screen.getByRole('heading', { level: 1, name: 'Página no encontrada' })).toBeDefined();
  });
});
