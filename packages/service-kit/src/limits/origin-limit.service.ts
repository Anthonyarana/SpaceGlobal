// Límite de intentos por origen (R1 FR-017 y research.md §8; R2 FR-024 y research.md §8). Contador por ventana fija
// en PostgreSQL, en la tabla `limite_origen` del esquema de cada servicio:
// - La dirección de red se guarda solo como huella HMAC con clave (dato personal, principio IX).
// - Cada intento se reserva con una única sentencia atómica (INSERT ... ON CONFLICT DO UPDATE ... WHERE):
//   aunque lleguen muchas peticiones a la vez, nunca pasan más de `max` por ventana (principio IV).
// - Al llenarse la ventana, el contador deja de crecer y se informa cuántos segundos faltan (Retry-After).
//
// Reservas en curso (R1 T062 y su corrección): un intento puede reservarse antes de saber si cuenta (p. ej. un acceso,
// antes de comprobar la contraseña) y devolverse si no cuenta. Mientras tanto la reserva ocupa el cupo. Si el cupo
// está lleno:
// - y hay reservas de ese origen en curso en este servicio, se espera en una cola, por orden de llegada, a que alguna
//   se devuelva. No se consulta la base mientras tanto: cada reserva devuelta despierta al primero de la cola, que
//   vuelve a intentar una vez. Quien llega con la cola ya formada se pone detrás, para que nadie se cuele.
//   La espera termina con 429 si pasan `waitMs` sin que se devuelva ninguna reserva de ese origen: se cuenta sin
//   progreso, no en total;
// - y no hay ninguna en curso, nada va a liberar el cupo: se responde 429 enseguida, con una sola consulta. Lo mismo
//   para los que esperan cuando la última reserva en curso se resuelve sin devolverse.
// Devolución durante la consulta (R1 T081): si la última reserva en curso se devuelve mientras otra petición espera la
// respuesta de la base, esa respuesta ("lleno") ya no vale: el hueco se liberó después de que la base contara. La
// petición no responde 429 ni marca la ventana como llena; vuelve a preguntar a la base, que es la que decide, así
// que el tope sigue siendo exacto. Para saberlo, cada origen cuenta sus devoluciones mientras tiene consultas en
// curso. Si no hubo devolución (p. ej. el último acceso resultó fallido), "lleno" es cierto y se recuerda.
// Limitación: las reservas en curso se cuentan en la memoria de cada instancia del servicio. Con una sola instancia
// (VM 1) es exacto; con varias, una petición solo esperaría por las de su propia instancia.
import type { OriginFingerprinter } from '../crypto/personal-data-cipher.js';
import type { Clock } from '../time/clock.js';

/** Regla de una acción: máximo de intentos por ventana y duración de la ventana. */
export interface OriginLimitRule {
  max: number;
  windowSeconds: number;
}

/** Lo que el límite necesita de Prisma: sus dos consultas con plantilla. */
export interface RawSqlClient {
  $queryRaw<T = unknown>(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<T>;
  $executeRaw(query: TemplateStringsArray, ...values: unknown[]): PromiseLike<number>;
}

export interface OriginLimitOptions<A extends string> {
  /** Esquema de PostgreSQL del servicio, p. ej. "identidad" u "organizacion". */
  schema: string;
  /** Tabla de los contadores. Por defecto, `limite_origen`. */
  table?: string;
  rules: Record<A, OriginLimitRule>;
}

/** Intento reservado: identifica la ventana en que se contó, para devolverlo con `settle`. */
export interface LimitSlot<A extends string = string> {
  action: A;
  originHash: Uint8Array<ArrayBuffer>;
  windowStart: Date;
  /** Si la reserva cuenta como "en curso" hasta que se resuelva con `settle`. */
  tracked: boolean;
  settled: boolean;
}

export type LimitDecision<A extends string = string> =
  | { allowed: true; slot: LimitSlot<A> }
  | { allowed: false; retryAfterSeconds: number };

/** Ventana fija alineada a múltiplos de su duración, y segundos que faltan para la siguiente. */
export function windowFor(now: Date, windowSeconds: number): { start: Date; retryAfterSeconds: number } {
  const ms = windowSeconds * 1000;
  const start = Math.floor(now.getTime() / ms) * ms;
  return { start: new Date(start), retryAfterSeconds: Math.max(1, Math.ceil((start + ms - now.getTime()) / 1000)) };
}

/** Sin dirección conocida, todas las peticiones comparten un mismo contador: se limita de más, nunca de menos. */
const UNKNOWN_ORIGIN = 'origen-desconocido';

/** Espera máxima de un acceso cuando el cupo está ocupado por reservas en curso (R1 FR-017). */
export const FAILED_LOGIN_WAIT_MS = 2000;
const REFUND_TRIES = 5;

/** Resultado de esperar en la cola: le toca intentarlo, o termina sin hueco. */
type Turn = 'turn' | 'idle' | 'timeout';

interface WaitQueue {
  waiters: Array<(turn: Turn) => void>;
  waitMs: number;
  timer: ReturnType<typeof setTimeout> | undefined;
}

const keyOf = (action: string, originHash: Uint8Array) => `${action}:${Buffer.from(originHash).toString('base64')}`;

const IDENTIFIER = /^[a-z_][a-z0-9_]*$/;

/** Plantilla para `$queryRaw`/`$executeRaw` con el nombre de la tabla fijado; los valores siguen siendo parámetros. */
function template(parts: readonly string[]): TemplateStringsArray {
  return Object.assign([...parts], { raw: [...parts] });
}

interface Statements {
  reserve: TemplateStringsArray;
  decrement: TemplateStringsArray;
  remove: TemplateStringsArray;
  exists: TemplateStringsArray;
}

function statements(schema: string, table: string): Statements {
  for (const name of [schema, table]) {
    if (!IDENTIFIER.test(name)) throw new Error(`Nombre de esquema o tabla no válido para el límite por origen: ${name}`);
  }
  const qualified = `"${schema}"."${table}"`;
  const sameRow = [
    `\n        WHERE "origen_hash" = `,
    `\n          AND "accion" = `,
    `\n          AND "ventana_inicio" = `,
  ];
  return {
    // Valores: origen, acción, ventana, máximo.
    reserve: template([
      `\n      INSERT INTO ${qualified} ("origen_hash", "accion", "ventana_inicio", "cantidad")\n      VALUES (`,
      `, `,
      `, `,
      `, 1)\n      ON CONFLICT ("origen_hash", "accion", "ventana_inicio")\n        DO UPDATE SET "cantidad" = "${table}"."cantidad" + 1\n        WHERE "${table}"."cantidad" < `,
      `\n      RETURNING "cantidad"`,
    ]),
    // Valores: origen, acción, ventana.
    decrement: template([
      `\n        UPDATE ${qualified}\n        SET "cantidad" = "cantidad" - 1${sameRow[0]}`,
      sameRow[1] as string,
      sameRow[2] as string,
      `\n          AND "cantidad" > 1`,
    ]),
    remove: template([
      `\n        DELETE FROM ${qualified}${sameRow[0]}`,
      sameRow[1] as string,
      sameRow[2] as string,
      `\n          AND "cantidad" = 1`,
    ]),
    exists: template([`\n        SELECT 1 AS uno FROM ${qualified}${sameRow[0]}`, sameRow[1] as string, sameRow[2] as string, ``]),
  };
}

/**
 * Límite por origen de un servicio. Cada servicio lo extiende con su base de datos, su huella de origen, su reloj,
 * su esquema y sus reglas (p. ej. `svc-identity`: esquema `identidad`, acciones `REGISTRO` y `ACCESO_FALLIDO`).
 */
export class OriginLimitService<A extends string = string> {
  readonly #rules: Record<A, OriginLimitRule>;
  readonly #sql: Statements;
  /** Reservas en curso por acción y origen, en esta instancia. */
  readonly #inFlight = new Map<string, number>();
  /** Peticiones que esperan un hueco, en orden de llegada, y el plazo sin progreso de esa cola. */
  readonly #queues = new Map<string, WaitQueue>();
  /**
   * Ventanas que esta instancia vio llenas sin nada de ese origen en curso. Mientras siga siendo así, nada puede
   * liberar el cupo hasta la ventana siguiente: se responde 429 sin consultar la base, así cientos de peticiones
   * bloqueadas no ocupan las conexiones que necesitan los demás. Se olvida al devolverse una reserva de ese origen.
   */
  readonly #knownFull = new Map<string, number>();
  /** Consultas a la base en curso por origen (solo reservas "en curso"). */
  readonly #querying = new Map<string, number>();
  /**
   * Devoluciones por origen ocurridas mientras ese origen tenía consultas en curso (T081). Solo existe mientras hay
   * alguna consulta, así no crece con el número de orígenes.
   */
  readonly #refundsDuringQuery = new Map<string, number>();

  constructor(
    private readonly db: RawSqlClient,
    private readonly fingerprinter: OriginFingerprinter,
    private readonly clock: Clock,
    options: OriginLimitOptions<A>,
  ) {
    this.#rules = options.rules;
    this.#sql = statements(options.schema, options.table ?? 'limite_origen');
  }

  /**
   * Reserva un intento. Si la ventana ya está llena, no lo cuenta y devuelve la espera.
   * Con `waitMs`, la reserva queda "en curso" hasta `settle`, y si el cupo está lleno se espera a que se devuelva
   * alguna reserva en curso del mismo origen (ver arriba). El tope no se relaja: solo se pasa si una reserva se
   * devolvió de verdad.
   */
  async consume(action: A, ip: string | undefined, options: { waitMs?: number } = {}): Promise<LimitDecision<A>> {
    const originHash = new Uint8Array(this.fingerprinter.origin(ip ?? UNKNOWN_ORIGIN));
    const key = keyOf(action, originHash);
    const tracked = options.waitMs !== undefined;
    const waitMs = options.waitMs ?? 0;
    let woken = false;
    // Con una cola ya formada, se espera detrás en lugar de intentarlo antes que los que llegaron primero.
    if (tracked && waitMs > 0 && (this.#queues.get(key)?.waiters.length ?? 0) > 0) {
      const turn = await this.enqueue(key, waitMs, false);
      if (turn !== 'turn') return this.denied(action);
      woken = true;
    }
    for (;;) {
      const windowStart = windowFor(this.clock.now(), this.#rules[action].windowSeconds).start.getTime();
      if (tracked && this.#knownFull.get(key) === windowStart && (this.#inFlight.get(key) ?? 0) === 0) {
        return this.denied(action);
      }
      const { decision, refundedMeanwhile } = tracked
        ? await this.tryConsumeWatchingRefunds(key, action, originHash)
        : { decision: await this.tryConsume(action, originHash, false), refundedMeanwhile: false };
      if (decision.allowed) {
        if (tracked) this.#inFlight.set(key, (this.#inFlight.get(key) ?? 0) + 1);
        return decision;
      }
      // Se devolvió una reserva de este origen mientras la base respondía: su "lleno" puede ser anterior al hueco
      // liberado. Se vuelve a preguntar a la base en lugar de dar 429 o marcar la ventana (T081).
      if (refundedMeanwhile) continue;
      if (tracked && (this.#inFlight.get(key) ?? 0) === 0) this.rememberFull(key, windowStart);
      if (!tracked || waitMs <= 0 || (this.#inFlight.get(key) ?? 0) === 0) return decision;
      // Quien ya esperaba y no consiguió el hueco vuelve al principio de la cola, no al final.
      const turn = await this.enqueue(key, waitMs, woken);
      if (turn !== 'turn') return decision;
      woken = true;
    }
  }

  /**
   * Resuelve una reserva. `refund: true` la devuelve (p. ej. un acceso correcto, que no cuenta) y despierta a una
   * petición en espera. Si ya no queda ninguna en curso, despierta a todas: nada más va a liberar el cupo. Llamarlo
   * más de una vez con la misma reserva no hace nada.
   */
  async settle(slot: LimitSlot<A>, { refund }: { refund: boolean }): Promise<void> {
    if (slot.settled) return;
    slot.settled = true;
    if (refund) await this.refund(slot);
    if (!slot.tracked) return;
    const key = keyOf(slot.action, slot.originHash);
    // Las consultas de este origen que siguen esperando a la base deben saber que se liberó un hueco (T081).
    if (refund && (this.#querying.get(key) ?? 0) > 0) {
      this.#refundsDuringQuery.set(key, (this.#refundsDuringQuery.get(key) ?? 0) + 1);
    }
    const remaining = Math.max(0, (this.#inFlight.get(key) ?? 1) - 1);
    if (remaining === 0) this.#inFlight.delete(key);
    else this.#inFlight.set(key, remaining);
    if (refund) {
      // Se liberó un hueco: hay progreso, el plazo vuelve a empezar y le toca al primero de la cola.
      this.#knownFull.delete(key);
      this.progress(key);
      this.wakeOne(key);
    } else if (remaining === 0) {
      // Sin devolución y ya no queda nada en curso: nada va a liberar el cupo.
      this.release(key, 'idle');
    }
  }

  /** Reservas en curso de un origen (para las pruebas). */
  inFlightFor(action: A, ip: string | undefined): number {
    return this.#inFlight.get(keyOf(action, new Uint8Array(this.fingerprinter.origin(ip ?? UNKNOWN_ORIGIN)))) ?? 0;
  }

  /** Espera en la cola de ese origen. `front`: vuelve al principio (ya esperaba). */
  private enqueue(key: string, waitMs: number, front: boolean): Promise<Turn> {
    return new Promise<Turn>((resolve) => {
      let queue = this.#queues.get(key);
      if (!queue) {
        queue = { waiters: [], waitMs, timer: undefined };
        this.#queues.set(key, queue);
      }
      if (front) queue.waiters.unshift(resolve);
      else queue.waiters.push(resolve);
      queue.timer ??= setTimeout(() => this.release(key, 'timeout'), queue.waitMs);
    });
  }

  /** Hubo progreso en la cola: el plazo sin progreso vuelve a empezar. */
  private progress(key: string): void {
    const queue = this.#queues.get(key);
    if (!queue) return;
    clearTimeout(queue.timer);
    queue.timer = queue.waiters.length > 0 ? setTimeout(() => this.release(key, 'timeout'), queue.waitMs) : undefined;
  }

  private wakeOne(key: string): void {
    const queue = this.#queues.get(key);
    const next = queue?.waiters.shift();
    if (queue && queue.waiters.length === 0) {
      clearTimeout(queue.timer);
      this.#queues.delete(key);
    }
    next?.('turn');
  }

  /** Termina la espera de toda la cola: sin nada en curso ('idle') o sin progreso durante `waitMs` ('timeout'). */
  private release(key: string, reason: Exclude<Turn, 'turn'>): void {
    const queue = this.#queues.get(key);
    if (!queue) return;
    clearTimeout(queue.timer);
    this.#queues.delete(key);
    for (const resolve of queue.waiters) resolve(reason);
  }

  /** Recuerda la ventana llena. Las de ventanas anteriores ya no sirven y se descartan, para no crecer sin límite. */
  private rememberFull(key: string, windowStart: number): void {
    for (const [k, start] of this.#knownFull) if (start < windowStart) this.#knownFull.delete(k);
    this.#knownFull.set(key, windowStart);
  }

  private denied(action: A): LimitDecision<A> {
    return { allowed: false, retryAfterSeconds: windowFor(this.clock.now(), this.#rules[action].windowSeconds).retryAfterSeconds };
  }

  /**
   * Consulta la base y dice si, mientras tanto, se devolvió alguna reserva de este origen (T081). El contador de
   * devoluciones se toma antes de la consulta y se compara después; se borra cuando ese origen ya no tiene consultas
   * en curso.
   */
  private async tryConsumeWatchingRefunds(
    key: string,
    action: A,
    originHash: Uint8Array<ArrayBuffer>,
  ): Promise<{ decision: LimitDecision<A>; refundedMeanwhile: boolean }> {
    const refundsBefore = this.#refundsDuringQuery.get(key) ?? 0;
    this.#querying.set(key, (this.#querying.get(key) ?? 0) + 1);
    try {
      const decision = await this.tryConsume(action, originHash, true);
      return { decision, refundedMeanwhile: (this.#refundsDuringQuery.get(key) ?? 0) !== refundsBefore };
    } finally {
      const remaining = (this.#querying.get(key) ?? 1) - 1;
      if (remaining > 0) {
        this.#querying.set(key, remaining);
      } else {
        this.#querying.delete(key);
        this.#refundsDuringQuery.delete(key);
      }
    }
  }

  private async tryConsume(action: A, originHash: Uint8Array<ArrayBuffer>, tracked: boolean): Promise<LimitDecision<A>> {
    const rule = this.#rules[action];
    const window = windowFor(this.clock.now(), rule.windowSeconds);
    const rows = await this.db.$queryRaw<Array<{ cantidad: number }>>(
      this.#sql.reserve,
      originHash,
      action,
      window.start,
      rule.max,
    );
    return rows.length > 0
      ? { allowed: true, slot: { action, originHash, windowStart: window.start, tracked, settled: false } }
      : { allowed: false, retryAfterSeconds: window.retryAfterSeconds };
  }

  /**
   * Devuelve un intento a la ventana en que se contó. La tabla exige `cantidad > 0`: si era el único intento, la fila
   * se borra. Sin devoluciones perdidas aunque coincidan muchas: cada sentencia vuelve a evaluar su condición sobre la
   * versión vigente de la fila mientras la tiene bloqueada. Primero se resta si quedan más de uno; si no, se borra si
   * queda exactamente uno; si otra petición cambió la fila entre medias, se repite.
   */
  private async refund(slot: LimitSlot<A>): Promise<void> {
    for (let i = 0; i < REFUND_TRIES; i += 1) {
      const decremented = await this.db.$executeRaw(this.#sql.decrement, slot.originHash, slot.action, slot.windowStart);
      if (decremented > 0) return;
      const deleted = await this.db.$executeRaw(this.#sql.remove, slot.originHash, slot.action, slot.windowStart);
      if (deleted > 0) return;
      // Ni más de uno ni exactamente uno: la fila ya no existe (nada que devolver) o una reserva la subió a 2
      // entre las dos sentencias; en ese caso se vuelve a intentar.
      const exists = await this.db.$queryRaw<Array<{ uno: number }>>(
        this.#sql.exists,
        slot.originHash,
        slot.action,
        slot.windowStart,
      );
      if (exists.length === 0) return;
    }
  }
}
