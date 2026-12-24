// R2 T207: los registros de svc-organizations ocultan, además de los campos comunes, los datos de la empresa y de
// los establecimientos (FR-033; research.md §7; constitución, principio IX, regla 5). Datos inventados.
import { Writable } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { createLogger, ORGANIZATIONS_SENSITIVE_KEYS } from './logging.js';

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

const LEGAL_NAME = 'Comercial Ficticia del Pacífico S.A.';
const RUC = '1790000000001';
const ADDRESS = 'Av. Inventada N12-34 y Calle Supuesta';
const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789-_AbCd';

describe('registros de svc-organizations', () => {
  it('cada línea dice que es de svc-organizations', () => {
    const { logger, lines } = capture();
    logger.info('servicio iniciado');
    expect(JSON.parse(lines[0] ?? '{}')).toMatchObject({ service: 'svc-organizations', msg: 'servicio iniciado' });
  });

  it('incluye los campos pedidos en T207', () => {
    for (const key of ['legalName', 'razonSocial', 'taxId', 'ruc', 'identificacion', 'address', 'direccion']) {
      expect(ORGANIZATIONS_SENSITIVE_KEYS, key).toContain(key);
    }
  });

  it.each([
    'legalName',
    'legal_name',
    'LEGAL-NAME',
    'razonSocial',
    'razón_social',
    'razónSocial',
    'taxId',
    'tax_id',
    'RUC',
    'ruc',
    'identificacion',
    'identificación',
    'address',
    'Address',
    'direccion',
    'dirección',
    'razon_social_cifrada',
    'identificacion_cifrada',
    'identificacion_indice',
    'direccion_cifrada',
  ])('oculta "%s"', (key) => {
    const { logger, all } = capture();
    logger.info({ [key]: LEGAL_NAME }, 'dato');
    expect(all()).not.toContain(LEGAL_NAME);
    expect(all()).toContain('[oculto]');
  });

  it('oculta los datos de la empresa y del establecimiento también dentro de objetos anidados', () => {
    const { logger, all } = capture();
    logger.info(
      {
        body: { legalName: LEGAL_NAME, taxId: RUC, location: { country: 'EC' }, address: ADDRESS },
        establecimientos: [{ nombre: 'Sede Norte', dirección: ADDRESS }],
      },
      'registro de empresa recibido',
    );
    const out = all();
    for (const value of [LEGAL_NAME, RUC, ADDRESS, 'Sede Norte']) expect(out).not.toContain(value);
    expect(out).toContain('"country":"EC"');
  });

  it('mantiene los campos comunes: token del enlace, correo, nombre y teléfono', () => {
    const { logger, all } = capture();
    logger.info({ token: TOKEN, email: 'ana@ejemplo.com', fullName: 'Ana Pérez', phone: '+593991234567' }, 'x');
    const out = all();
    for (const value of [TOKEN, 'ana@ejemplo.com', 'Ana Pérez', '+593991234567']) expect(out).not.toContain(value);
  });
});
