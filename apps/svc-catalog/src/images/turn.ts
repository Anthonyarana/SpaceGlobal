// R3 T411: el turno para procesar fotos (plan.md, "Memoria"). Una foto abierta ocupa decenas de MB: 1 a la vez, 4
// esperan y la siguiente se rechaza enseguida. Quien espera todavía no ha leído su archivo.

export class PhotoBusy extends Error {
  constructor() {
    super('PHOTO_BUSY');
  }
}

const WAITING = 4;
/** Menos que lo que Nginx espera la respuesta (60 s). */
const MAX_WAIT_MS = 30_000;

export class Turnstile {
  #busy = false;
  readonly #queue: Array<() => void> = [];

  /** Devuelve cómo liberar el turno. `signal` se cancela si quien espera se va. */
  take(signal?: AbortSignal): Promise<() => void> {
    if (signal?.aborted) return Promise.reject(new PhotoBusy());
    if (!this.#busy) {
      this.#busy = true;
      return Promise.resolve(this.#release());
    }
    if (this.#queue.length >= WAITING) return Promise.reject(new PhotoBusy());
    return new Promise((resolve, reject) => {
      const forget = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', leave);
      };
      const enter = () => {
        forget();
        resolve(this.#release());
      };
      const leave = () => {
        forget();
        this.#queue.splice(this.#queue.indexOf(enter), 1);
        reject(new PhotoBusy());
      };
      const timer = setTimeout(leave, MAX_WAIT_MS);
      signal?.addEventListener('abort', leave, { once: true });
      this.#queue.push(enter);
    });
  }

  /** Liberar dos veces no cuenta: no puede dejar pasar a dos a la vez. */
  #release(): () => void {
    let done = false;
    return () => {
      if (done) return;
      done = true;
      const next = this.#queue.shift();
      if (next) next();
      else this.#busy = false;
    };
  }
}
