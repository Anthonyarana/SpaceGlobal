import { describe, expect, it } from 'vitest';
import { loginSchema } from '../index.js';

describe('loginSchema (T053)', () => {
  it('recorta el correo y conserva la contraseña tal como se escribió', () => {
    const data = loginSchema.parse({ email: '  Ana@Ejemplo.com ', password: '  frase con espacios  ' });
    expect(data).toEqual({ email: 'Ana@Ejemplo.com', password: '  frase con espacios  ' });
  });

  it('no aplica la política de contraseñas nuevas: una contraseña corta se puede enviar', () => {
    expect(loginSchema.safeParse({ email: 'ana@ejemplo.com', password: 'corta' }).success).toBe(true);
  });

  it.each([
    [{ password: 'x' }, 'email'],
    [{ email: 'sin-arroba', password: 'x' }, 'email'],
    [{ email: 'ana@ejemplo.com' }, 'password'],
    [{ email: 'ana@ejemplo.com', password: '' }, 'password'],
    [{ email: 'ana@ejemplo.com', password: '🌋'.repeat(129) }, 'password'],
  ])('rechaza %j en %s', (input, field) => {
    const result = loginSchema.safeParse(input);
    expect(result.success).toBe(false);
    expect(result.error?.issues.map((i) => i.path[0])).toContain(field);
  });

  it('acepta 128 caracteres aunque ocupen más unidades UTF-16', () => {
    expect(loginSchema.safeParse({ email: 'ana@ejemplo.com', password: '🌋'.repeat(128) }).success).toBe(true);
  });

  it('rechaza campos que no están en el contrato', () => {
    expect(loginSchema.safeParse({ email: 'ana@ejemplo.com', password: 'x', remember: true }).success).toBe(false);
  });
});
