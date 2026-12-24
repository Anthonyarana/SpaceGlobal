# ADR 0001: Tecnología de svc-identity y de la web

- **Estado**: aceptada
- **Fecha**: 2026-12-23 (registrada el 2026-12-24, T074)
- **Contexto de origen**: `specs/001-user-accounts/research.md` §1, §2, §10 y §11; `plan.md`, "Technical Context"

## Contexto

El primer módulo (cuentas de usuario) define la base técnica que heredarán los demás servicios. Debe funcionar
con 256 MB de memoria para `svc-identity` en una VM de 4 GB, con PostgreSQL 17 en otra máquina (VM 3), y lo
mantiene un equipo pequeño.

## Decisión

| Pieza | Elección | Versión |
|---|---|---|
| Entorno | Node.js LTS | 24 |
| Lenguaje | TypeScript estricto | 6.0.x |
| Servicio | NestJS | 12.7 |
| Acceso a datos | Prisma con `@prisma/adapter-pg` | 7.10.1 (las tres piezas iguales) |
| Base de datos | PostgreSQL, base `sg_identity`, esquema `identidad` | 17 |
| Validación | Zod, esquemas compartidos en `packages/contracts` | 4.6 |
| Web | React + Vite + TanStack Query + React Router + i18next | 19.3 / 8.4 |
| Monorepo | Nx + pnpm | 24.1 / 12.30 |
| Pruebas | Vitest, Testcontainers con PostgreSQL real, Playwright + axe | 5.1 / 12 / 1.66 |
| Entrada | Nginx como gateway con TLS y cabeceras de seguridad | imagen del gateway |

- La web y la API comparten dirección (`/api/identity/...` detrás del gateway): la cookie de sesión no necesita
  CORS ni `SameSite=None`.
- Los mismos esquemas Zod validan en el servidor y en los formularios: las reglas no se duplican.
- Sin Redis ni eventos en este módulo (principio II): se agregan con su primer consumidor.

## Consecuencias

- **TypeScript 6 y no 7**, **Prisma 7.10.1 y no 8**: por incompatibilidades del día de la elección (research.md
  §1). Hay que revisarlas cuando Nx, `typescript-eslint` y `@prisma/client` las admitan.
- La memoria es el recurso más justo: ver [ADR 0004](0004-medicion-memoria-y-acceso.md). Con el límite actual hay
  poco margen.
- Prisma exige que las migraciones coincidan con `schema.prisma`; las pruebas de integración lo comprueban al
  arrancar.

## Alternativas consideradas

Las últimas versiones de todo (descartado por incompatibilidades); Express sin NestJS (menos estructura para los
servicios siguientes); ORM distinto de Prisma (ninguna ventaja clara para este volumen).
