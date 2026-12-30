// T041: cada migración publica exactamente el texto de su fuente en prisma/legal/es/, marcado como borrador.
// Un texto publicado no se edita: cada versión nueva va en otra migración y su fuente anterior se archiva con el
// número de versión en el nombre (terminos-0.1.md).
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(import.meta.dirname, '../..');
const read = (relative: string) => readFileSync(path.join(root, relative), 'utf8');
const migration = (name: string) => read(`prisma/migrations/${name}/migration.sql`);

const PUBLISHED = [
  ['20261223000600_textos_legales_borrador', 'TERMINOS', '0.1', 'terminos-0.1.md'],
  ['20261223000600_textos_legales_borrador', 'PRIVACIDAD', '0.1', 'privacidad-0.1.md'],
  ['20261223000600_textos_legales_borrador', 'MAYORIA_EDAD', '0.1', 'mayoria-edad.md'],
  ['20261223000700_terminos_0_2', 'TERMINOS', '0.2', 'terminos.md'],
  ['20261225000200_privacidad_0_2', 'PRIVACIDAD', '0.2', 'privacidad-0.2.md'],
  ['20261231000100_privacidad_0_3', 'PRIVACIDAD', '0.3', 'privacidad-0.3.md'],
] as const;

describe('textos legales en borrador (T041)', () => {
  it.each(PUBLISHED)('%s publica %s %s con el texto completo de %s', (name, type, version, file) => {
    const text = read(`prisma/legal/es/${file}`);
    expect(text).toContain(`Borrador ${version}, pendiente de revisión legal profesional`);
    expect(migration(name)).toContain(`VALUES ('${type}', '${version}', 'es', $texto$${text}$texto$, true,`);
  });

  it('la versión 0.2 de los términos describe lo que se alquila y deja de hablar de "espacios para eventos"', () => {
    const terms = read('prisma/legal/es/terminos.md');
    expect(terms).toContain('alquilar espacios, equipos, mobiliario, personal y servicios');
    expect(terms).toContain('horarios ociosos');
    expect(terms).not.toContain('espacios para eventos');
  });

  it('el aviso 0.3 explica los documentos del negocio, quién los ve y ya no dice "empresa" (spec 003, FR-019)', () => {
    const notice = read('prisma/legal/es/privacidad-0.3.md');
    expect(notice).toContain('Documentos para verificar tu negocio');
    expect(notice).toContain('Las demás personas del equipo solo ven el estado');
    expect(notice).not.toMatch(/empresa/i);
  });

  // R3 T408: la versión nueva sigue a la que esté vigente en la base (el panel pudo publicar otra): la migración le
  // agrega la sección a ese texto. Sin cambios desde el panel, el 0.4 es exactamente privacidad-0.4.md.
  it('el aviso 0.4 es el 0.3 más la sección de lo que se publica', () => {
    const sql = migration('20270110000100_privacidad_catalogo');
    const section = /\$seccion\$([\s\S]*?)\$seccion\$/.exec(sql)?.[1] ?? '';
    expect(section).toContain('lo ve cualquiera');
    const before = read('prisma/legal/es/privacidad-0.3.md').replace('Borrador 0.3', 'Borrador 0.4');
    const at = before.indexOf('\n## 2.');
    expect(read('prisma/legal/es/privacidad-0.4.md')).toBe(`${before.slice(0, at)}\n${section}${before.slice(at)}`);
  });

  // R4 T546: igual que el anterior, con lo que pasa al reservar.
  it('el aviso 0.5 es el 0.4 más la sección de las reservas', () => {
    const sql = migration('20270128000100_privacidad_reservas');
    const section = /\$seccion\$([\s\S]*?)\$seccion\$/.exec(sql)?.[1] ?? '';
    for (const said of ['tu nombre y tu correo', 'no se borran', 'dirección exacta', 'queda registrado', 'es\nsimulado']) {
      expect(section).toContain(said);
    }
    expect(section).not.toMatch(/empresa/i);
    const before = read('prisma/legal/es/privacidad-0.4.md').replace('Borrador 0.4', 'Borrador 0.5');
    const at = before.indexOf('\n## 2.');
    expect(read('prisma/legal/es/privacidad-0.5.md')).toBe(`${before.slice(0, at)}\n${section}${before.slice(at)}`);
  });

  // R4 T554: una sola versión nueva, con lo que ve el negocio que ofrece y el que reserva.
  it('el aviso vigente es el 0.5 más quién ve las reservas', () => {
    const sql = migration('20270131000100_privacidad_recibidas');
    const section = /\$seccion\$([\s\S]*?)\$seccion\$/.exec(sql)?.[1] ?? '';
    const said = section.replace(/\s+/g, ' ');
    for (const part of [
      'administran el negocio que ofrece',
      'tu nombre y tu correo',
      'tu teléfono no',
      'administran ese negocio ven que fuiste tú quien reservó',
      'queda registrada',
    ]) {
      expect(said).toContain(part);
    }
    expect(section).not.toMatch(/empresa/i);
    const before = read('prisma/legal/es/privacidad-0.5.md').replace('Borrador 0.5', 'Borrador 0.6');
    const at = before.indexOf('\n## 2.');
    expect(read('prisma/legal/es/privacidad.md')).toBe(`${before.slice(0, at)}\n${section}${before.slice(at)}`);
  });

  it('el aviso de privacidad nombra cada dato personal que se pide y su finalidad (principio IX, regla 1)', () => {
    const notice = read('prisma/legal/es/privacidad.md');
    for (const data of ['Nombre completo', 'Correo', 'Teléfono', 'Idioma y zona horaria', 'Dirección de red', 'País', 'Provincia y ciudad']) {
      expect(notice).toContain(data);
    }
  });
});
