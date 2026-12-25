import { invitationTokenSchema } from '@spaceglobal/contracts';
import { describe, expect, it } from 'vitest';
import { hashInvitationToken, newInvitationToken } from './invitation-token.js';

describe('valor de la invitación', () => {
  it('son 256 bits distintos cada vez, con su huella de 32 bytes', () => {
    const a = newInvitationToken();
    const b = newInvitationToken();
    expect(invitationTokenSchema.safeParse({ token: a.token }).success).toBe(true);
    expect(Buffer.from(a.token, 'base64url')).toHaveLength(32);
    expect(a.token).not.toBe(b.token);
    expect(a.hash).toHaveLength(32);
    expect(a.hash).toEqual(hashInvitationToken(a.token));
  });
});
