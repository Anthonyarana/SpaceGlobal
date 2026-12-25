# ADR 0005: servicio de organizaciones

- **Estado**: Aceptado
- **Fecha**: 2026-12-25

## Contexto

La constitución asigna los esquemas `organizacion` y `proveedores` a un servicio distinto del de identidad.

## Decisión

- Nuevo `svc-organizations` (NestJS y Prisma) con base propia, `sg_organizations`, y roles separados para migrar y
  para ejecutar.
- Lo común con identidad vive en `packages/` (`service-kit`, `contracts`, `geo`); ningún servicio importa de otro.
- La verificación de un negocio va en el esquema `proveedores`, sin clave foránea hacia `organizacion`; ambas
  filas se crean en la misma transacción.
- Sin Redis, eventos ni outbox. Las reglas de concurrencia las resuelve PostgreSQL.
- Claves de cifrado propias: cada servicio descifra solo sus datos.
- Límite de 256 MB (ver [ADR 0007](./0007-medicion-memoria-r2.md)).

## Consecuencias

Un contenedor y una base más que operar. No hay consultas entre bases: los nombres de las personas se piden a
identidad ([ADR 0006](./0006-api-interna-identidad.md)).
