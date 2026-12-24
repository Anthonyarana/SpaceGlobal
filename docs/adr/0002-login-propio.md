# ADR 0002: Inicio de sesión propio, con sesiones en base de datos

- **Estado**: aceptada
- **Fecha**: 2026-12-23 (registrada el 2026-12-24, T074)
- **Contexto de origen**: `research.md` §3, §5, §7 y §8; `spec.md` FR-009 a FR-017 y FR-031

## Contexto

Las personas entran con correo y contraseña (FR-009). Hay que poder cerrar una sesión de inmediato (FR-012),
bloquear por intentos (FR-015) y no revelar qué correos existen (FR-010). El acceso con Google u otros
proveedores está fuera de alcance (spec.md, supuestos), y no hay todavía envío de correos (llega en R5).

## Decisión

Un inicio de sesión propio en `svc-identity`, sin proveedor de identidad externo:

- **Contraseñas**: Argon2id (19 MiB, 2 iteraciones, paralelismo 1), máximo 4 cálculos simultáneos. Lista local de
  las 5000 contraseñas comunes más frecuentes de 12 o más caracteres. Se usan exactamente como se escribieron.
- **Sesiones**: valor aleatorio de 256 bits en la cookie `__Host-sg_session` (`HttpOnly`, `Secure`,
  `SameSite=Lax`, `Path=/`). En la base solo se guarda su SHA-256. Duran 7 días desde que se abren y no se
  prolongan. Cerrar una no cierra las demás; cambiar la contraseña cierra las demás.
- **Respuesta uniforme**: todo acceso fallido responde el mismo 401, con un cálculo de Argon2id también cuando el
  correo no existe o la cuenta está bloqueada.
- **Bloqueo**: el intento se reserva en PostgreSQL antes de verificar; el quinto fallo seguido bloquea 15 minutos.
- **Límites**: 20 accesos fallidos por origen cada 15 minutos (un acceso correcto no cuenta), 10 registros por
  origen por hora y 5 intentos de cambio de correo por cuenta por hora.
- **Comprobación de origen**: toda operación que cambia datos exige un encabezado `Origin` permitido.

## Consecuencias

- **A favor**: una sesión cerrada deja de servir de inmediato (a diferencia de un JWT); una copia de la base no
  sirve para entrar; JavaScript no puede leer la cookie; PostgreSQL decide los casos simultáneos.
- **En contra**: el servicio asume la responsabilidad de toda la autenticación. No hay segundo factor (R5), ni
  recuperación de contraseña (R5), ni aviso al correo cuando cambian la contraseña o el correo (R5). Estas faltas
  se detallan en `docs/security/asvs-identity.md`.
- El registro sí revela si un correo ya existe (supuesto aceptado en spec.md hasta poder avisar por correo).
- Cada acceso consulta la base: con el volumen esperado basta PostgreSQL (Redis llega en R3).

## Alternativas consideradas

- **JWT sin estado**: no se puede invalidar al cerrar sesión sin una lista de anulados.
- **Proveedor externo (OIDC)**: fuera de alcance de este módulo; agrega una dependencia y no evita guardar datos
  propios.
- **`localStorage` para el token**: cualquier script de la página podría robarlo.
- **bcrypt**: limita la contraseña a 72 bytes.
