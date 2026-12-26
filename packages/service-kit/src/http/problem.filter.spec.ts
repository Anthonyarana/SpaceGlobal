// Qué recibe la persona cuando la base no alcanza: 503 ("intenta de nuevo"), no un error interno.
import { describe, expect, it, vi } from 'vitest';
import { ProblemFilter } from './problem.filter.js';

function statusFor(error: unknown): [number, string] {
  const res = { status: vi.fn(), setHeader: vi.fn(), type: vi.fn(), send: vi.fn() };
  res.type.mockReturnValue(res);
  const host = { switchToHttp: () => ({ getRequest: () => ({ correlationId: 'c1' }), getResponse: () => res }) };
  new ProblemFilter({ error: vi.fn() } as never).catch(error, host as never);
  return [res.status.mock.calls[0]?.[0] as number, (JSON.parse(res.send.mock.calls[0]?.[0] as string) as { code: string }).code];
}
const withCode = (code: string) => Object.assign(new Error('detalle interno'), { code });

describe('ProblemFilter', () => {
  it.each(['P1001', 'P2024', 'P2028'])('%s: la base no alcanza, responde 503', (code) => {
    expect(statusFor(withCode(code))).toEqual([503, 'SERVICE_UNAVAILABLE']);
  });

  it('un error de datos o de programación sigue siendo 500', () => {
    expect(statusFor(withCode('P2002'))).toEqual([500, 'INTERNAL_ERROR']);
    expect(statusFor(new TypeError('x'))).toEqual([500, 'INTERNAL_ERROR']);
  });
});
