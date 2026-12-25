// R2B T306: quién pasa según la regla de la ruta (FR-005, FR-006).
import { describe, expect, it } from 'vitest';
import { assertAccess } from './access.js';
import { ProblemException } from './problem.js';

const customer = { accountType: 'CUSTOMER' as const, permissions: [] };
const staff = { accountType: 'INTERNAL' as const, permissions: ['NEGOCIOS_VER' as const] };
const hidden = { status: 404, code: 'NOT_FOUND' };
const denied = (run: () => void) => {
  expect(run).toThrow(ProblemException);
  try {
    run();
  } catch (error) {
    expect({ status: (error as ProblemException).getStatus(), code: (error as ProblemException).code }).toEqual(hidden);
  }
};

describe('assertAccess', () => {
  it('sin regla, la operación es de clientes: una cuenta interna no la usa', () => {
    expect(() => assertAccess(undefined, customer)).not.toThrow();
    denied(() => assertAccess(undefined, staff));
  });

  it('la cuenta propia la usan los dos tipos', () => {
    expect(() => assertAccess('anyAccount', customer)).not.toThrow();
    expect(() => assertAccess('anyAccount', staff)).not.toThrow();
  });

  it('con permiso: solo la cuenta interna que lo tiene', () => {
    expect(() => assertAccess({ permission: 'NEGOCIOS_VER' }, staff)).not.toThrow();
    denied(() => assertAccess({ permission: 'NEGOCIOS_DECIDIR' }, staff));
    // Aunque a un cliente le llegara el permiso, no entra.
    denied(() => assertAccess({ permission: 'NEGOCIOS_VER' }, { ...customer, permissions: ['NEGOCIOS_VER'] }));
  });
});
