// T025: los registros no contienen datos personales legibles (SC-005; principio IX, regla 5).
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { requestContext } from '../http/request-context.js';
import { createLogger, NestPinoLogger } from './logger.js';
import { MASK, maskString, sanitize } from './mask.js';

function capture() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk: Buffer, _enc, cb) {
      lines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
      cb();
    },
  });
  return { logger: createLogger('trace', stream), lines, all: () => lines.join('\n') };
}

const PERSONAL = ['ana@ejemplo.com', 'ANA@Ejemplo.com', '+593991234567', '+593 99 123 4567', 'Ana Pérez', '192.0.2.10', 'secreta-123'];

describe('registros JSON', () => {
  it('cada línea es JSON con nivel, hora, servicio y mensaje', () => {
    const { logger, lines } = capture();
    logger.info('servicio iniciado');
    const line = JSON.parse(lines[0] ?? '{}') as Record<string, unknown>;
    expect(line).toMatchObject({ level: 'info', service: 'svc-identity', msg: 'servicio iniciado' });
    expect(typeof line['time']).toBe('string');
  });

  it('oculta los campos con datos personales o secretos', () => {
    const { logger, all } = capture();
    logger.info(
      {
        email: 'ana@ejemplo.com',
        fullName: 'Ana Pérez',
        phone: '+593991234567',
        password: 'secreta-123',
        ip: '192.0.2.10',
        req: { headers: { cookie: '__Host-sg_session=abc', authorization: 'Bearer x', 'x-forwarded-for': '192.0.2.10' } },
      },
      'registro recibido',
    );
    const out = all();
    for (const value of PERSONAL) expect(out).not.toContain(value);
    expect(out).not.toContain('__Host-sg_session=abc');
    expect(out).toContain(MASK);
  });

  it('enmascara correos, teléfonos e IP dentro de mensajes y errores', () => {
    const { logger, all } = capture();
    logger.warn('intento de ANA@Ejemplo.com desde 192.0.2.10 con +593 99 123 4567');
    logger.error({ err: new Error('duplicado: ana@ejemplo.com') }, 'fallo');
    logger.info({ detalle: ['ana@ejemplo.com', { texto: 'tel +593991234567' }] });
    const out = all();
    for (const value of PERSONAL.filter((v) => v !== 'Ana Pérez' && v !== 'secreta-123')) {
      expect(out).not.toContain(value);
    }
    expect(out).toContain('[correo]');
    expect(out).toContain('[teléfono]');
    expect(out).toContain('[ip]');
  });

  it('el adaptador de NestJS también enmascara', () => {
    const { logger, all } = capture();
    const nest = new NestPinoLogger(logger);
    nest.log('usuario ana@ejemplo.com', 'Prueba');
    nest.error(new Error('falló para +593991234567'));
    expect(all()).not.toContain('ana@ejemplo.com');
    expect(all()).not.toContain('+593991234567');
  });

  it('agrega el identificador de correlación de la petición', () => {
    const { logger, lines } = capture();
    requestContext.run({ correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e' }, () => logger.info('dentro'));
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ correlationId: '0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e' });
  });

  it('no altera el objeto original y tolera referencias circulares', () => {
    const original: Record<string, unknown> = { email: 'ana@ejemplo.com' };
    original['self'] = original;
    const clean = sanitize(original) as Record<string, unknown>;
    expect(original['email']).toBe('ana@ejemplo.com');
    expect(clean['email']).toBe(MASK);
    expect(clean['self']).toBe('[circular]');
  });

  it('no confunde identificadores uuid ni horas con teléfonos o IP', () => {
    expect(maskString('usuario 0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e')).toBe('usuario 0193f3a8-6b5e-7cc2-9a65-3f1d2b3c4d5e');
    expect(maskString('a las 14:56:39')).toBe('a las 14:56:39');
  });

  it('enmascara IPv6 completas y abreviadas', () => {
    expect(maskString('desde 2001:db8:0:0:0:0:2:1')).toBe('desde [ip]');
    expect(maskString('desde 2001:db8::1')).toBe('desde [ip]');
    expect(maskString('desde ::1')).toBe('desde [ip]');
  });
});
