// R2B T326: el tipo se decide por el contenido, no por el nombre; lo dañado se rechaza (spec 003, FR-016).
import { describe, expect, it } from 'vitest';
import { PNG_SIGNATURE, sampleJpg, samplePdf, samplePng } from '../test-support/sample-files.js';
import { inspectFile } from './file-type.js';

describe('tipo de archivo por contenido', () => {
  it.each([
    ['PDF', samplePdf()],
    ['JPG', sampleJpg()],
    ['PNG', samplePng()],
  ])('reconoce un %s válido', (format, content) => {
    expect(inspectFile(content)).toEqual({ ok: true, format });
  });

  it('acepta datos añadidos después del final de una foto, como hacen algunos teléfonos', () => {
    expect(inspectFile(Buffer.concat([sampleJpg(), Buffer.from('extra')]))).toMatchObject({ ok: true });
  });

  it.each([
    ['un texto', Buffer.from('esto no es un PDF, aunque se llame cedula.pdf')],
    ['un programa de Windows', Buffer.from('MZ\x90\x00\x03\x00\x00\x00', 'latin1')],
    ['un SVG', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')],
    ['un GIF', Buffer.from('GIF89a\x01\x00\x01\x00', 'latin1')],
    ['un archivo vacío', Buffer.alloc(0)],
  ])('rechaza %s', (_, content) => {
    expect(inspectFile(content)).toEqual({ ok: false, problem: 'TYPE' });
  });

  it.each([
    ['PDF cortado', samplePdf().subarray(0, 40)],
    ['PDF sin contenido', Buffer.from('%PDF-1.4\n%%EOF')],
    ['JPG cortado', sampleJpg().subarray(0, sampleJpg().length - 2)],
    ['JPG solo con la firma', Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
    ['JPG con un bloque más largo que el archivo', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0xff, 0xff, 1, 2])],
    ['PNG cortado', samplePng().subarray(0, samplePng().length - 6)],
    ['PNG solo con la firma', PNG_SIGNATURE],
    [
      'PNG con un byte alterado',
      (() => {
        const png = samplePng();
        png[18] = 9;
        return png;
      })(),
    ],
  ])('rechaza un %s como dañado', (_, content) => {
    expect(inspectFile(content)).toEqual({ ok: false, problem: 'DAMAGED' });
  });
});
