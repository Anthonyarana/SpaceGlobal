// Muestra un texto legal escrito en Markdown sencillo (títulos, párrafos, listas, tablas y negritas) sin
// interpretar HTML: el texto se trata siempre como texto, nunca como marcado.
import { Fragment, type ReactNode } from 'react';
import { ScrollX } from '@/components/ui/scroll-x';

type Block =
  | { kind: 'heading'; level: number; text: string }
  | { kind: 'paragraph'; text: string }
  | { kind: 'list'; items: string[] }
  | { kind: 'table'; header: string[]; rows: string[][] };

const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());

export function parseLegalText(source: string): Block[] {
  const blocks: Block[] = [];
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (!line.trim()) {
      i += 1;
      continue;
    }
    const heading = /^(#{1,6})\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push({ kind: 'heading', level: heading[1]?.length ?? 1, text: heading[2] ?? '' });
      i += 1;
    } else if (/^\s*-\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*-\s+/.test(lines[i] ?? '')) {
        let item = (lines[i] ?? '').replace(/^\s*-\s+/, '');
        i += 1;
        // Continuación de un elemento en la línea siguiente, con sangría.
        while (i < lines.length && /^\s{2,}\S/.test(lines[i] ?? '')) {
          item += ` ${(lines[i] ?? '').trim()}`;
          i += 1;
        }
        items.push(item);
      }
      blocks.push({ kind: 'list', items });
    } else if (line.trim().startsWith('|')) {
      const tableLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('|')) {
        tableLines.push(lines[i] ?? '');
        i += 1;
      }
      const [head, , ...body] = tableLines;
      blocks.push({ kind: 'table', header: cells(head ?? ''), rows: body.map(cells) });
    } else {
      const parts: string[] = [];
      while (i < lines.length && (lines[i] ?? '').trim() && !/^(#|\s*-\s|\|)/.test(lines[i] ?? '')) {
        parts.push((lines[i] ?? '').trim());
        i += 1;
      }
      blocks.push({ kind: 'paragraph', text: parts.join(' ') });
    }
  }
  return blocks;
}

function inline(text: string): ReactNode {
  return text.split(/(\*\*[^*]+\*\*)/g).map((part, index) =>
    part.startsWith('**') && part.endsWith('**') ? (
      <strong key={index}>{part.slice(2, -2)}</strong>
    ) : (
      <Fragment key={index}>{part}</Fragment>
    ),
  );
}

/** `headingOffset` baja el nivel de los títulos para que encajen en la jerarquía de la página. */
export function LegalText({ source, headingOffset = 2 }: { source: string; headingOffset?: number }) {
  return (
    <div className="grid gap-3 text-sm leading-relaxed">
      {parseLegalText(source).map((block, index) => {
        switch (block.kind) {
          case 'heading': {
            const level = Math.min(6, block.level + headingOffset);
            const Tag = `h${level}` as 'h3';
            return (
              <Tag key={index} className="font-semibold">
                {inline(block.text)}
              </Tag>
            );
          }
          case 'list':
            return (
              <ul key={index} className="list-disc space-y-1 pl-5">
                {block.items.map((item, j) => (
                  <li key={j}>{inline(item)}</li>
                ))}
              </ul>
            );
          case 'table':
            return (
              <ScrollX key={index} label={block.header.join(', ')}>
                <table className="w-full border-collapse text-left">
                  <thead>
                    <tr>
                      {block.header.map((h, j) => (
                        <th key={j} scope="col" className="border-b p-1.5 font-semibold">
                          {inline(h)}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {block.rows.map((row, j) => (
                      <tr key={j}>
                        {row.map((cell, k) => (
                          <td key={k} className="border-b p-1.5 align-top">
                            {inline(cell)}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </ScrollX>
            );
          default:
            return <p key={index}>{inline(block.text)}</p>;
        }
      })}
    </div>
  );
}
