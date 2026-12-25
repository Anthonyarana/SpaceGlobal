// R2 T196: el valor del enlace y la vista previa (FR-017, FR-040).
import { describe, expect, it } from 'vitest';
import { invitationInputSchema, invitationPreviewSchema, invitationTokenSchema } from './invitation.js';

describe('valor del enlace', () => {
  it('admite 43 caracteres base64url', () => {
    expect(invitationTokenSchema.safeParse({ token: `${'a'.repeat(40)}_-9` }).success).toBe(true);
  });

  it.each([
    ['corto', 'a'.repeat(42)],
    ['largo', 'a'.repeat(44)],
    ['con relleno', `${'a'.repeat(42)}=`],
    ['de base64 común', `${'a'.repeat(42)}+`],
  ])('rechaza uno %s', (_, token) => {
    expect(invitationTokenSchema.safeParse({ token }).success).toBe(false);
  });

  it('no admite otros campos', () => {
    expect(invitationTokenSchema.safeParse({ token: 'a'.repeat(43), otro: 1 }).success).toBe(false);
    expect(invitationInputSchema.safeParse({ role: 'MEMBER', email: 'a@ejemplo.com' }).success).toBe(false);
  });
});

describe('vista previa', () => {
  const preview = { legalName: 'Eventos de Prueba', role: 'MEMBER', invitedByName: 'Ana' };

  it('son exactamente tres datos', () => {
    expect(invitationPreviewSchema.safeParse(preview).success).toBe(true);
    expect(invitationPreviewSchema.safeParse({ ...preview, taxId: '1' }).success).toBe(false);
    expect(Object.keys(invitationPreviewSchema.shape)).toEqual(['legalName', 'role', 'invitedByName']);
  });
});
