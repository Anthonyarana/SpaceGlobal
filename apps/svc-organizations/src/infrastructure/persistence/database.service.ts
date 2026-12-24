// Conexión a sg_organizations con el rol del servicio (sg_organizations_app). En la Fase 4 solo se usa para /health:
// el servicio arranca sin tablas (las migraciones llegan en la Fase 5, después de T134). Cuando llegue Prisma, este
// pool pasa a ser el adaptador de Prisma (como @prisma/adapter-pg en svc-identity).
import { Inject, Injectable, type OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';

@Injectable()
export class DatabaseService implements OnModuleDestroy {
  readonly #pool: pg.Pool;

  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    const db = config.database;
    this.#pool = new pg.Pool({
      host: db.host,
      port: db.port,
      database: db.database,
      user: db.user,
      password: db.password,
      ssl: db.ssl === false ? false : db.ssl,
      max: db.max,
      connectionTimeoutMillis: 3000,
      idleTimeoutMillis: 30_000,
      application_name: 'svc-organizations',
    });
    // Un error de una conexión inactiva no debe tumbar el proceso; /health lo informará.
    this.#pool.on('error', () => undefined);
  }

  /** La base responde a una consulta mínima. */
  async isHealthy(): Promise<boolean> {
    try {
      await this.#pool.query('SELECT 1');
      return true;
    } catch {
      return false;
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.#pool.end();
  }
}
