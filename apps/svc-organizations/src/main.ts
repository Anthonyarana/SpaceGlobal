import { InternalListener } from '@spaceglobal/service-kit';
import { createApp } from './bootstrap.js';
import { loadConfig } from './config/config.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const app = await createApp(config);
  await app.listen(config.port, '0.0.0.0');
  await app.get(InternalListener).listen(app, config.internalPort);
}

main().catch((error: unknown) => {
  // Sin datos personales: la configuración solo informa los nombres de las variables que fallan.
  process.stderr.write(`svc-organizations no pudo iniciar: ${error instanceof Error ? error.message : 'error desconocido'}\n`);
  process.exit(1);
});
