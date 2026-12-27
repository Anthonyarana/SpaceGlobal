import { describe, expect, it } from 'vitest';
import { createRoleSchema } from './roles.js';

const permissions = (list: string[]) =>
  createRoleSchema.parse({ name: 'Rol inventado', description: '', level: 'TACTICO', permissions: list }).permissions;

describe('permisos de un rol (FR-033)', () => {
  it('revisar o decidir incluye ver los negocios, sin repetirlo', () => {
    expect(permissions(['NEGOCIOS_DECIDIR'])).toEqual(['NEGOCIOS_DECIDIR', 'NEGOCIOS_VER']);
    expect(permissions(['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR'])).toEqual(['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR']);
    expect(permissions(['HISTORIAL_VER'])).toEqual(['HISTORIAL_VER']);
  });
});
