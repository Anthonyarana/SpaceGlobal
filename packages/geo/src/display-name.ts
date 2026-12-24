// Nombre para mostrar a partir del nombre oficial en mayúsculas (research.md §2). Solo cambia mayúsculas y minúsculas:
// las letras y las tildes son las del archivo oficial. Sin importaciones, para que el script del INEC lo use directo.

/** Palabras que van en minúscula salvo al inicio del nombre o de un paréntesis. */
const CONNECTORS = new Set(['de', 'del', 'y']);
/**
 * Artículos: forman parte del nombre y van con mayúscula ("Villa La Unión", "Puerto El Carmen"), salvo detrás de "de"
 * o "del", donde van en minúscula ("Santo Domingo de los Colorados").
 */
const ARTICLES = new Set(['el', 'la', 'los', 'las']);
const AFTER_DE = new Set(['de', 'del']);

function capitalize(word: string): string {
  return word
    .split('-')
    .map((part) => {
      const lower = part.toLocaleLowerCase('es');
      const first = lower.charAt(0);
      return first ? first.toLocaleUpperCase('es') + lower.slice(1) : lower;
    })
    .join('-');
}

export function toDisplayName(official: string): string {
  const words = official.trim().split(/\s+/).filter(Boolean);
  return words
    .map((word, index) => {
      const opensGroup = word.startsWith('(');
      const core = opensGroup ? word.slice(1) : word;
      const lower = core.toLocaleLowerCase('es');
      const previous = (words[index - 1] ?? '').toLocaleLowerCase('es');
      const lowercase = index > 0 && !opensGroup && (CONNECTORS.has(lower) || (ARTICLES.has(lower) && AFTER_DE.has(previous)));
      const text = lowercase ? lower : capitalize(core);
      return opensGroup ? `(${text}` : text;
    })
    .join(' ');
}
