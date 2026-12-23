// T041: la migración publica exactamente los textos de prisma/legal/es/, marcados como borrador.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const migration = readFileSync(
  path.join(root, 'prisma/migrations/20261223000600_textos_legales_borrador/migration.sql'),
  'utf8',
);

describe('textos legales en borrador (T041)', () => {
  it.each([
    ['TERMINOS', 'terminos.md'],
    ['PRIVACIDAD', 'privacidad.md'],
    ['MAYORIA_EDAD', 'mayoria-edad.md'],
  ])('%s: la migración contiene el texto completo de %s', (type, file) => {
    const text = readFileSync(path.join(root, 'prisma/legal/es', file), 'utf8');
    expect(text).toContain('Borrador 0.1, pendiente de revisión legal profesional');
    expect(migration).toContain(`VALUES ('${type}', '0.1', 'es', $texto$${text}$texto$, true,`);
  });

  it('el aviso de privacidad nombra cada dato personal que se pide y su finalidad (principio IX, regla 1)', () => {
    const notice = readFileSync(path.join(root, 'prisma/legal/es/privacidad.md'), 'utf8');
    for (const data of ['Nombre completo', 'Correo', 'Teléfono', 'Idioma y zona horaria', 'Dirección de red']) {
      expect(notice).toContain(data);
    }
  });
});
