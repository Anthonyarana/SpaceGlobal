// R4 T564: antes y después de toda la corrida se quita de la vista lo que un recorrido anterior, cortado a la mitad,
// haya dejado en la base local. Cada recorrido además limpia lo suyo al terminar.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import type { FullConfig } from '@playwright/test';
import { isLocal } from './verification.js';

export function cleanJourney(tag?: string) {
  const script = fileURLToPath(new URL('../../../scripts/clean-journey.mjs', import.meta.url));
  execFileSync(process.execPath, [script, ...(tag ? [tag] : [])], { stdio: ['ignore', 'inherit', 'inherit'] });
}

export default function cleanBeforeAndAfter(config: FullConfig) {
  if (!isLocal(config.projects[0]?.use.baseURL ?? 'https://localhost')) return;
  try {
    cleanJourney();
  } catch {
    // Sin base a mano (pruebas que simulan los servicios) no hay nada que limpiar.
    process.stderr.write('No se pudo limpiar lo de recorridos anteriores: node scripts/clean-journey.mjs\n');
  }
}
