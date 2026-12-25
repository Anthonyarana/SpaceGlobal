// R2 T221 (FR-036): ningún texto de las pantallas está escrito dentro de los componentes; todo sale de locales/.
// Se revisa el código de cada .tsx: texto suelto entre etiquetas y atributos que la persona lee o escucha.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const ROOT = join(process.cwd(), 'src');
const READ_ALOUD = new Set(['alt', 'aria-label', 'aria-description', 'title', 'placeholder', 'label', 'hint']);
/** El nombre del producto no se traduce. */
const BRAND = /SpaceGlobal( 360)?/g;
const hasWords = (text: string) => /\p{L}{2,}/u.test(text.replace(BRAND, ''));

function components(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return components(path);
    return entry.name.endsWith('.tsx') && !entry.name.endsWith('.spec.tsx') ? [path] : [];
  });
}

/** `&&`, `||`, `??` y `+` pueden dar el texto; una comparación como `estado === 'PENDING'`, no. */
const JOINS = new Set([
  ts.SyntaxKind.AmpersandAmpersandToken,
  ts.SyntaxKind.BarBarToken,
  ts.SyntaxKind.QuestionQuestionToken,
  ts.SyntaxKind.PlusToken,
]);

/** Los textos que puede dar una expresión: `a ? 'Sí' : 'No'`, `a && 'Sí'`, `a ?? 'Sí'` o una plantilla. */
function literalsOf(node: ts.Expression): string[] {
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isParenthesizedExpression(node)) return literalsOf(node.expression);
  if (ts.isConditionalExpression(node)) return [...literalsOf(node.whenTrue), ...literalsOf(node.whenFalse)];
  if (ts.isBinaryExpression(node) && JOINS.has(node.operatorToken.kind)) {
    return [...literalsOf(node.left), ...literalsOf(node.right)];
  }
  if (ts.isTemplateExpression(node)) return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)];
  return [];
}

function literalTexts(code: string, file: string): string[] {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: string[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node) && hasWords(node.text)) found.push(node.text.trim());
    if (ts.isJsxAttribute(node) && READ_ALOUD.has(node.name.getText()) && node.initializer) {
      const value = ts.isJsxExpression(node.initializer) ? node.initializer.expression : node.initializer;
      if (value && ts.isExpression(value)) found.push(...literalsOf(value).filter(hasWords));
    }
    // {'Texto'} como hijo de una etiqueta.
    if (ts.isJsxExpression(node) && node.expression && !ts.isJsxAttribute(node.parent)) {
      found.push(...literalsOf(node.expression).filter(hasWords));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

describe('textos en los componentes', () => {
  it('la revisión reconoce un texto escrito a mano', () => {
    const bad = `const a = <p aria-label="Cerrar ventana">Hola mundo{'Adiós'}<b>{t('x')}</b></p>;`;
    expect(literalTexts(bad, 'x.tsx')).toEqual(['Cerrar ventana', 'Hola mundo', 'Adiós']);
    const hidden = 'const a = <p title={`Quitar ${n}`}>{busy ? "Guardando" : t("x")}{ok && "Listo"}{role === "ADMIN" && <b />}</p>;';
    expect(literalTexts(hidden, 'x.tsx').map((text) => text.trim())).toEqual(['Quitar', 'Guardando', 'Listo']);
  });

  it('no hay ninguno en la web', () => {
    const files = components(ROOT);
    expect(files.length).toBeGreaterThan(20);
    const problems = files.flatMap((file) =>
      literalTexts(readFileSync(file, 'utf8'), file).map((text) => `${relative(ROOT, file)}: ${text}`),
    );
    expect(problems).toEqual([]);
  });
});
