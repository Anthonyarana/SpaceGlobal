# ADR 0008: roles y permisos del personal en la base de identidad

- **Estado**: Aceptado
- **Fecha**: 2026-12-27 (R2B, spec 003)

## Contexto

El personal de SpaceGlobal usa un panel. El administrador general crea roles y elige qué permite cada uno, y un cambio
debe regir desde la siguiente acción.

## Decisión

- Los permisos son una lista fija del código; los roles, filas en `sg_identity` que juntan permisos.
- Los permisos se leen de la base **en cada petición**, no se guardan en la sesión ni en un token. Organizaciones los
  recibe al validar la sesión por la API interna (ADR 0006).
- Quien no tiene el permiso recibe 404: la función parece no existir.
- Administrar cuentas, roles y textos legales queda reservado al administrador general.
- Las cuentas internas son distintas de las de clientes y no se borran.

## Alternativas descartadas

Roles escritos en el código (cambiarlos exigiría publicar una versión); permisos dentro de un token firmado (no se revocan
al instante); un servicio de autorización aparte (demasiado para este tamaño).

## Consecuencias

- Quitar un permiso o desactivar una cuenta surte efecto de inmediato.
- Cada petición privada depende de identidad: si está caída, organizaciones responde 503.
- No hay segundo factor todavía; es obligatorio para el personal cuando existan los correos (R5).
