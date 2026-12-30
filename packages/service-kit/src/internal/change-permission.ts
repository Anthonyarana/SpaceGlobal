// R4 fase 5 (FR-024, plan §3): quien va a cambiar algo que puede estorbar a lo reservado pide permiso a reservas antes,
// guarda y avisa que terminó. Lo usan el catálogo y organizaciones, cada uno con su token.
// Nunca se llama con una transacción abierta: se pide, se guarda (en menos de 15 s) y se termina.
import {
  blockingSchema,
  CHANGE_PREPARE_MS,
  CHANGE_SAVE_MS,
  changeAnswerSchema,
  type ChangeRequest,
  changeVersionSchema,
  ReservationProblemCode,
} from '@spaceglobal/contracts';
import type { Logger } from 'pino';
import { ProblemException } from '../http/problem.js';
import { currentCorrelationId } from '../http/request-context.js';

const TIMEOUT_MS = 3000;
/** Más de lo que reservas se da a sí misma: si no lo logra, allí se deshace y aquí se sabe. */
const PREPARE_TIMEOUT_MS = CHANGE_PREPARE_MS + 3000;
const PATH = '/internal/changes';

/** 503: no se pudo preguntar (o hay otro cambio en curso), así que no se cambia nada. */
const unchecked = () =>
  new ProblemException({
    status: 503,
    code: ReservationProblemCode.CHANGE_UNCHECKED,
    title: 'No se pudo comprobar las reservas',
    headers: { 'Retry-After': '5' },
  });

/** Cuánto se insiste mientras hay otro cambio en curso sobre lo mismo. */
const BUSY_MS = 5000;

/** Otro cambio en curso, o ya pasado: hay que volver a leer y a pedir. Si se acaba el tiempo, sale como 503. */
export class ChangeBusy extends ProblemException {
  constructor() {
    super({
      status: 503,
      code: ReservationProblemCode.CHANGE_UNCHECKED,
      title: 'No se pudo comprobar las reservas',
      headers: { 'Retry-After': '5' },
    });
  }
}

export class ChangePermission {
  constructor(
    private readonly target: { url: string; token: string },
    private readonly logger: Logger,
  ) {}

  /** Antes de leer los datos con los que se va a pedir quitar unidades o bajar una cantidad. */
  async version(resourceId: string): Promise<number> {
    const res = await this.post('version', { scope: { resourceId } });
    const body: unknown = await res.json().catch(() => undefined);
    const parsed = res.status === 200 ? changeVersionSchema.safeParse(body) : null;
    if (parsed?.success) return parsed.data.version;
    throw this.failed('version', res.status, body);
  }

  /**
   * Lee lo necesario (`change`), pide permiso, guarda y avisa. `save` llama a `inTime()` justo antes de confirmar su
   * transacción: si pasaron 15 s, lanza y nada se guarda, porque la veda podría vencer con el cambio a medias. Si hay
   * reservas que estorban, 409 `BOOKED` con ellas y `save` no se llama. Con otro cambio en curso sobre lo mismo, se
   * espera y se vuelve a leer. Si `change` da `null`, no hace falta permiso.
   */
  async during<T, C extends ChangeRequest>(
    change: () => Promise<C | null> | C | null,
    save: (inTime: () => void, permitted: C | null) => Promise<T>,
  ): Promise<T> {
    const until = Date.now() + BUSY_MS;
    for (let wait = 25; ; wait = Math.min(wait * 2, 400)) {
      try {
        return await this.once(change, save);
      } catch (error) {
        if (!(error instanceof ChangeBusy) || Date.now() >= until) throw error;
        // Con algo de azar, para que los que esperan no vuelvan todos a la vez.
        await new Promise((resolve) => setTimeout(resolve, wait * (0.5 + Math.random())));
      }
    }
  }

  /**
   * R4 fase 9: veda el negocio mientras se guarda su suspensión. Nunca la frena: si reservas no responde, se sigue sin
   * veda, porque de todos modos no confirma sin preguntar. Devuelve cómo avisar que se terminó.
   */
  async closing(companyId: string): Promise<(applied: boolean) => Promise<void>> {
    try {
      const changeId = await this.prepare({ kind: 'SUSPEND', scope: { companyId } });
      return (applied) => this.finish(changeId, applied);
    } catch {
      // Ya quedó anotado.
      return () => Promise.resolve();
    }
  }

  private async once<T, C extends ChangeRequest>(
    change: () => Promise<C | null> | C | null,
    save: (inTime: () => void, permitted: C | null) => Promise<T>,
  ): Promise<T> {
    const planned = await change();
    if (!planned) return save(() => undefined, null);
    const asked = Date.now();
    const changeId = await this.prepare(planned);
    let applied = false;
    try {
      const result = await save(() => {
        if (Date.now() - asked >= CHANGE_SAVE_MS) throw unchecked();
      }, planned);
      applied = true;
      return result;
    } finally {
      await this.finish(changeId, applied);
    }
  }

  private async prepare(change: ChangeRequest): Promise<string> {
    const res = await this.post('prepare', change);
    const body: unknown = await res.json().catch(() => undefined);
    if (res.status === 200) {
      const parsed = changeAnswerSchema.safeParse(body);
      if (parsed.success) return parsed.data.changeId;
    }
    if (res.status === 409) {
      const current = blockingSchema.safeParse((body as { current?: unknown } | undefined)?.current);
      if (current.success) {
        throw new ProblemException({
          status: 409,
          code: ReservationProblemCode.BOOKED,
          title: 'Hay reservas u horarios guardados que estorban',
          current: current.data,
        });
      }
    }
    throw this.failed('prepare', res.status, body);
  }

  /** Si no llega, la veda vence sola: el cambio ya está hecho (o descartado) y no se deshace. */
  private async finish(changeId: string, applied: boolean): Promise<void> {
    try {
      const res = await this.post('finish', { changeId, applied });
      if (res.status !== 204) this.failed('finish', res.status);
    } catch {
      // Ya quedó anotado.
    }
  }

  private failed(step: string, status: number, body?: unknown): ProblemException {
    if ((body as { code?: unknown } | undefined)?.code === ReservationProblemCode.CHANGE_BUSY) return new ChangeBusy();
    this.logger.error({ path: `${PATH}/${step}`, status }, 'respuesta inesperada de reservas');
    return unchecked();
  }

  private async post(step: string, body: object): Promise<Response> {
    const correlationId = currentCorrelationId();
    try {
      return await fetch(`${this.target.url}${PATH}/${step}`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.target.token}`,
          'Content-Type': 'application/json',
          ...(correlationId ? { 'X-Correlation-Id': correlationId } : {}),
        },
        body: JSON.stringify(body),
        redirect: 'error',
        signal: AbortSignal.timeout(step === 'prepare' ? PREPARE_TIMEOUT_MS : TIMEOUT_MS),
      });
    } catch (error) {
      this.logger.error(
        { path: `${PATH}/${step}`, reason: error instanceof Error ? error.name : 'desconocido' },
        'reservas no responde',
      );
      throw unchecked();
    }
  }
}
