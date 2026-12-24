import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import i18n from '../../i18n';
import { fieldMessage } from '@/components/forms/form-errors';
import { LegalText, parseLegalText } from './legal-text';
import { PasswordField } from '@/components/forms/password-field';

afterEach(cleanup);

describe('PasswordField (FR-030)', () => {
  it('muestra y oculta lo escrito, anunciando el estado', () => {
    render(<PasswordField id="pw" label="Contraseña" autoComplete="new-password" />);
    const input = screen.getByLabelText('Contraseña');
    expect(input.getAttribute('type')).toBe('password');
    expect(input.getAttribute('autocomplete')).toBe('new-password');
    const toggle = screen.getByRole('button', { name: 'Mostrar contraseña' });
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    fireEvent.click(toggle);
    expect(input.getAttribute('type')).toBe('text');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    // El nombre no cambia: el estado lo anuncia aria-pressed.
    expect(toggle.getAttribute('aria-label')).toBe('Mostrar contraseña');
  });

  it('asocia la ayuda y el error al campo', () => {
    render(<PasswordField id="pw" label="Contraseña" hint="Ayuda" error="Muy corta" autoComplete="current-password" />);
    const input = screen.getByLabelText('Contraseña');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe('pw-hint pw-error');
  });
});

describe('fieldMessage', () => {
  const t = i18n.getFixedT('es', 'account');
  it('usa el mensaje del código, el general del campo o el común', () => {
    expect(fieldMessage(t, 'password', 'PASSWORD_TOO_COMMON')).toBe(
      'Esta contraseña es muy común. Elige otra más difícil de adivinar.',
    );
    expect(fieldMessage(t, 'email', 'invalid_format')).toBe('Escribe un correo válido, por ejemplo ana@ejemplo.com.');
    expect(fieldMessage(t, 'otro', 'x')).toBe('Revisa este campo.');
  });
});

describe('LegalText', () => {
  const source = '# Título\n\n**Borrador 0.1.** Texto\nque sigue.\n\n- uno\n- dos\n  continuado\n\n| A | B |\n|---|---|\n| 1 | 2 |\n';

  it('interpreta títulos, párrafos, listas y tablas', () => {
    expect(parseLegalText(source).map((b) => b.kind)).toEqual(['heading', 'paragraph', 'list', 'table']);
  });

  it('muestra el texto sin interpretar HTML', () => {
    const { container } = render(<LegalText source={'Hola <img src=x onerror=alert(1)>'} />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).toContain('<img');
  });

  it('baja el nivel de los títulos para la jerarquía de la página', () => {
    render(<LegalText source={source} headingOffset={2} />);
    expect(screen.getByRole('heading', { level: 3, name: 'Título' })).toBeDefined();
    expect(screen.getByRole('columnheader', { name: 'A' })).toBeDefined();
  });
});
