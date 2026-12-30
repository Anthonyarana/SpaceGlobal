// R4 fase 9A: comprueba que cada contenedor de compose.yaml quedó como debe. Lo usa scripts/comprobar.ps1 después de
// arrancar. Hace falta porque uno puede no arrancar sin que nada más falle: sin `redis-events` todo sigue atendiendo.
//   node scripts/check-containers.mjs
// Solo mira. No arranca, no detiene ni borra nada.
import { execFileSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const compose = (...args) => execFileSync('docker', ['compose', ...args], { cwd: ROOT, encoding: 'utf8' }).trim();

// Según la versión de Compose viene una lista o un objeto por línea.
const text = compose('ps', '-a', '--format', 'json');
const rows = text.startsWith('[') ? JSON.parse(text) : text.split('\n').filter(Boolean).map((line) => JSON.parse(line));
const found = new Map(rows.map((row) => [row.Service, row]));

let bad = 0;
for (const service of compose('config', '--services').split(/\r?\n/).sort()) {
  const row = found.get(service);
  // Los que aplican migraciones terminan; los demás siguen encendidos y sanos.
  const good = service.endsWith('-migrate')
    ? row?.State === 'exited' && row.ExitCode === 0
    : row?.State === 'running' && row.Health === 'healthy';
  if (!good) bad += 1;
  console.log(`${good ? 'bien ' : 'FALLA'}  ${service}: ${row ? `${row.State} ${row.Health || `código ${row.ExitCode}`}` : 'no existe'}`);
}
if (bad > 0) {
  console.log('\nPara ver por qué: docker compose logs --tail 50 NOMBRE');
  process.exit(1);
}
