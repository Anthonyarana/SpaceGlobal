// Los botones del editor de textos legales: escriben las marcas sencillas que entiende `LegalText`.
export type Format = 'heading' | 'list' | 'bold';

export function applyFormat(kind: Format, text: string, start: number, end: number, sample: string) {
  if (kind === 'bold') {
    const chosen = text.slice(start, end) || sample;
    return {
      text: `${text.slice(0, start)}**${chosen}**${text.slice(end)}`,
      start: start + 2,
      end: start + 2 + chosen.length,
    };
  }
  // Título y lista van al principio de las líneas elegidas; si ya lo tienen todas, se quita.
  const prefix = kind === 'heading' ? '## ' : '- ';
  const from = text.lastIndexOf('\n', start - 1) + 1;
  const next = text.indexOf('\n', end > start ? end - 1 : end);
  const to = next === -1 ? text.length : next;
  const lines = text.slice(from, to).split('\n');
  const mark = kind === 'heading' ? /^#{1,6}\s+/ : /^\s*-\s+/;
  // Las líneas en blanco separan párrafos: no llevan marca, salvo que no se haya elegido nada más.
  const written = lines.filter((line) => line.trim());
  const skips = (line: string) => written.length > 0 && !line.trim();
  const remove = written.length > 0 && written.every((line) => mark.test(line));
  const changed = lines
    .map((line) => (skips(line) ? line : remove ? line.replace(mark, '') : `${prefix}${line.replace(mark, '')}`))
    .join('\n');
  return { text: `${text.slice(0, from)}${changed}${text.slice(to)}`, start: from, end: from + changed.length };
}
