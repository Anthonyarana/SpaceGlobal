import { describe, expect, it } from 'vitest';
import { healthSchema, problemSchema } from '../index.js';

describe('problemSchema', () => {
  const base = {
    type: 'about:blank',
    title: 'Datos no válidos',
    status: 400,
    code: 'VALIDATION_FAILED',
    correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e',
  };

  it('acepta un error del contrato', () => {
    expect(problemSchema.parse({ ...base, errors: [{ field: 'email', code: 'invalid' }] })).toBeTruthy();
  });

  it('rechaza propiedades adicionales (additionalProperties: false)', () => {
    expect(problemSchema.safeParse({ ...base, detail: 'ana@ejemplo.com' }).success).toBe(false);
  });

  it('exige correlationId con formato uuid', () => {
    expect(problemSchema.safeParse({ ...base, correlationId: 'x' }).success).toBe(false);
  });
});

describe('healthSchema', () => {
  it('solo admite ok o error', () => {
    expect(healthSchema.safeParse({ status: 'ok' }).success).toBe(true);
    expect(healthSchema.safeParse({ status: 'degraded' }).success).toBe(false);
  });
});
