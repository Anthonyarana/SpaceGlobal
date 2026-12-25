// R2 T208: el enlace pendiente solo vive en la pestaña (FR-047).
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  afterAccountStep,
  forgetPendingInvitation,
  readPendingInvitation,
  savePendingInvitation,
  tokenFromHash,
} from './pending-invitation';

const TOKEN = 'a'.repeat(43);

describe('enlace pendiente', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    window.sessionStorage.clear();
  });

  it('se guarda solo en sessionStorage, sin consola, localStorage ni cookies', () => {
    const logs = (['log', 'info', 'warn', 'error', 'debug'] as const).map((m) => vi.spyOn(console, m));
    savePendingInvitation(TOKEN);
    expect(window.sessionStorage.getItem('sg.invitation.token')).toBe(TOKEN);
    expect(readPendingInvitation()).toBe(TOKEN);
    expect(JSON.stringify({ ...window.localStorage })).not.toContain(TOKEN);
    expect(document.cookie).not.toContain(TOKEN);
    forgetPendingInvitation();
    expect(window.sessionStorage.length).toBe(0);
    for (const log of logs) expect(log).not.toHaveBeenCalled();
  });

  it('lee el valor del fragmento y descarta lo que no tenga su forma', () => {
    expect(tokenFromHash(`#t=${TOKEN}`)).toBe(TOKEN);
    expect(tokenFromHash('#t=corto')).toBe('');
    expect(tokenFromHash('#otra')).toBeNull();
    window.sessionStorage.setItem('sg.invitation.token', 'cualquier cosa');
    expect(readPendingInvitation()).toBeNull();
  });

  it('con un enlace pendiente, los pasos de la cuenta vuelven a la invitación, sin el valor en la ruta', () => {
    expect(afterAccountStep('/cuenta')).toBe('/cuenta');
    savePendingInvitation(TOKEN);
    expect(afterAccountStep('/cuenta')).toBe('/invitacion');
  });
});
