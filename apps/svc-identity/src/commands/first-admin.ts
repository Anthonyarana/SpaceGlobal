// R2B T311 (FR-007): lógica del comando del primer administrador general. El enlace se escribe una sola vez en la
// consola de quien ejecuta el comando: nunca pasa por el registro del servicio.
import { parseArgs } from 'node:util';
import { emailSchema, fullNameSchema } from '@spaceglobal/contracts';
import type { ActivationService } from '../activations/activation.service.js';

export const USAGE =
  'Uso: node dist/commands/create-first-admin.js --nombre "Nombre Apellido" --correo persona@ejemplo.com';

export interface Console {
  out: (line: string) => void;
  error: (line: string) => void;
}

/** Devuelve el código de salida: 0 si entregó un enlace. `webUrl` es la dirección pública de la web. */
export async function firstAdmin(
  args: string[],
  activations: Pick<ActivationService, 'createFirstAdmin'>,
  webUrl: string,
  console: Console,
): Promise<number> {
  let values: { nombre?: string; correo?: string };
  try {
    ({ values } = parseArgs({ args, options: { nombre: { type: 'string' }, correo: { type: 'string' } } }));
  } catch {
    values = {};
  }
  const fullName = fullNameSchema.safeParse(values.nombre);
  const email = emailSchema.safeParse(values.correo);
  if (!fullName.success || !email.success) {
    console.error(!fullName.success ? 'Falta el nombre o no es válido.' : 'Falta el correo o no es válido.');
    console.error(USAGE);
    return 1;
  }

  const result = await activations.createFirstAdmin({ fullName: fullName.data, email: email.data });
  switch (result.outcome) {
    case 'activeExists':
      console.error('Ya hay un administrador general activo. Las demás cuentas internas se crean desde el panel.');
      return 1;
    case 'pendingOtherEmail':
      console.error('Hay un administrador general sin activar con otro correo. Repite el comando con ese correo.');
      return 1;
    case 'emailTaken':
      console.error('Ese correo ya tiene una cuenta. La cuenta de trabajo usa otro correo.');
      return 1;
    default:
      console.out(
        result.outcome === 'created'
          ? 'Cuenta creada. Abre este enlace para elegir la contraseña:'
          : 'Enlace nuevo. El anterior ya no sirve. Abre este enlace para elegir la contraseña:',
      );
      console.out('');
      console.out(`${webUrl}/activar#t=${result.token}`);
      console.out('');
      console.out(`Vence el ${result.expiresAt.toISOString()} (48 horas). Sirve una sola vez y no se vuelve a mostrar.`);
      return 0;
  }
}
