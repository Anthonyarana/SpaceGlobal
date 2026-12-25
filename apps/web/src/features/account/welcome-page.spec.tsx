// R2 T168: la pregunta al terminar el registro (FR-009; historia 2, escenarios 1 y 2).
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it } from 'vitest';
import '../../i18n';
import { WelcomePage } from './welcome-page';

afterEach(cleanup);

describe('bienvenida', () => {
  it('pregunta qué hacer primero y cada opción lleva a su pantalla', () => {
    render(
      <MemoryRouter>
        <WelcomePage />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { level: 1, name: '¿Qué quieres hacer primero?' })).toBeTruthy();
    expect(screen.getByRole('link', { name: /Buscar y alquilar/ }).getAttribute('href')).toBe('/cuenta');
    expect(screen.getByRole('link', { name: /Ofrecer mis espacios o servicios/ }).getAttribute('href')).toBe(
      '/negocios/nuevo',
    );
    expect(document.body.textContent).not.toMatch(/empresa/i);
  });
});
