/** Semáforo simple en memoria: limita cuántas tareas se ejecutan a la vez. */
export class Semaphore {
  #active = 0;
  readonly #waiting: Array<() => void> = [];

  constructor(
    readonly limit: number,
    private readonly onChange?: (active: number) => void,
  ) {
    if (!Number.isInteger(limit) || limit < 1) {
      throw new RangeError(`El límite del semáforo debe ser un entero positivo (recibido: ${limit})`);
    }
  }

  get active(): number {
    return this.#active;
  }

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.#active >= this.limit) {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    } else {
      this.#active += 1;
      this.onChange?.(this.#active);
    }
    try {
      return await task();
    } finally {
      const next = this.#waiting.shift();
      if (next) {
        // El turno pasa directamente a la siguiente tarea: el número de activas no cambia.
        next();
      } else {
        this.#active -= 1;
        this.onChange?.(this.#active);
      }
    }
  }
}
