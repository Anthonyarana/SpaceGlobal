// R2 T125: conexión a sg_organizations con el rol sg_organizations_app (permisos mínimos; data-model.md §2), como en
// svc-identity. Prisma 7 usa el adaptador de `pg`; el pool es pequeño porque la VM 1 tiene poca memoria.
import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { APP_CONFIG, type AppConfig } from '../../config/config.js';
import { PrismaClient } from '../../generated/prisma/client.js';

/** Cuánto espera una operación por una conexión libre. Pasado ese tiempo se responde 503 (ProblemFilter). */
export const CONNECTION_WAIT_MS = 5_000;

export type DatabaseConfig = AppConfig['database'];

/** Cliente transaccional que reciben los repositorios dentro de `$transaction`. */
export type PrismaTx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];

export function createAdapter(db: DatabaseConfig): PrismaPg {
  return new PrismaPg({
    host: db.host,
    port: db.port,
    database: db.database,
    user: db.user,
    password: db.password,
    ssl: db.ssl,
    max: db.max,
    // Una consulta que tarde demasiado no debe dejar al servicio sin conexiones (RNF-004: p95 < 2 s).
    connectionTimeoutMillis: CONNECTION_WAIT_MS,
    idleTimeoutMillis: 30_000,
    statement_timeout: 10_000,
    application_name: 'svc-organizations',
    // Prisma envía las fechas sin zona: con el servidor en otra hora, se guardarían corridas.
    options: '-c timezone=UTC',
  });
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor(@Inject(APP_CONFIG) config: AppConfig) {
    super({
      adapter: createAdapter(config.database),
      // Por defecto Prisma solo espera 2 s para empezar una transacción, menos que el resto de las consultas.
      transactionOptions: { maxWait: CONNECTION_WAIT_MS },
    });
  }

  /**
   * Conecta al iniciar, pero sin impedir el arranque si la base aún no responde: /health lo informa con 503 y el
   * adaptador vuelve a intentarlo en la siguiente consulta.
   */
  async onModuleInit(): Promise<void> {
    await this.$connect().catch(() => undefined);
  }

  async onModuleDestroy(): Promise<void> {
    await this.$disconnect();
  }

  /** Comprueba que la base responde; lo usa /health. */
  async isHealthy(timeoutMs = 2_000): Promise<boolean> {
    let timer: NodeJS.Timeout | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), timeoutMs);
      });
      await Promise.race([this.$queryRaw`SELECT 1`, timeout]);
      return true;
    } catch {
      return false;
    } finally {
      clearTimeout(timer);
    }
  }
}
