// Validación de entradas con los esquemas Zod de @spaceglobal/contracts (constitución, principio VII;
// research.md §2: pieza propia y pequeña, porque nestjs-zod no admite NestJS 12).
import { Injectable, type PipeTransform } from '@nestjs/common';
import type { FieldError } from '@spaceglobal/contracts';
import type { z } from 'zod';
import { Problems } from './problem.js';

/** Convierte los errores de Zod en campo + código, sin copiar nunca el valor recibido. */
export function toFieldErrors(error: z.ZodError): FieldError[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.map(String).join('.') : '$',
    code: issue.code === 'custom' && typeof issue.params?.['code'] === 'string' ? issue.params['code'] : issue.code,
  }));
}

@Injectable()
export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(private readonly schema: S) {}

  transform(value: unknown): z.output<S> {
    const result = this.schema.safeParse(value);
    if (!result.success) throw Problems.validation(toFieldErrors(result.error));
    return result.data;
  }
}
