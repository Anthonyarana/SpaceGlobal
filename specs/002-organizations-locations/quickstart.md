# Quickstart: validar Organizaciones y ubicación

Guía para comprobar el módulo cuando esté programado. Los archivos y comandos que menciona se crean durante la
implementación. Usa solo datos inventados: los RUC de esta guía son ficticios.

## Requisitos

- Lo mismo que R1 ([quickstart de R1](../001-user-accounts/quickstart.md)): Docker Desktop, Node.js 24 y pnpm 12.
- T081 terminada (plan.md, orden de construcción).

## Preparación

```powershell
pnpm install
pnpm secrets:dev              # crea solo lo que falta: las claves de svc-organizations y el token entre servicios
pnpm db:init:organizations    # base sg_organizations y sus roles en el PostgreSQL que ya existe (ver abajo)
docker compose up -d --build
docker compose ps             # gateway, svc-identity, svc-organizations y postgres en "healthy"
```

**Base nueva con datos existentes (R2 T227).** Los scripts de `/docker-entrypoint-initdb.d` solo se ejecutan cuando
el volumen de PostgreSQL está vacío, y el volumen local ya tiene los datos de R1. Por eso
`infrastructure/postgres/init-organizations.sh` se aplica a mano con `pnpm db:init:organizations`, que hace:

1. `docker compose up -d --wait postgres`: recrea solo el contenedor de PostgreSQL para que tenga montados el
   script y las contraseñas nuevas (`organizations-migrator-password` y `organizations-app-password`). El volumen
   `pgdata` se conserva.
2. `docker compose exec -T -u postgres postgres bash /docker-entrypoint-initdb.d/20-init-organizations.sh`: crea la
   base y los roles si no existen y vuelve a fijar las contraseñas y los permisos.

El script se puede repetir sin daño y no toca `sg_identity`. Con un volumen nuevo no hace falta: PostgreSQL lo
ejecuta solo al iniciar.

> **Prohibido en local**: borrar el volumen `pgdata`, recrearlo o usar `docker compose down -v`. Tiene las cuentas
> de R1. Para comprobar que siguen ahí:
> `docker compose exec -u postgres postgres psql -d sg_identity -tAc "select count(*) from identidad.usuario"`.

Para volver a generar el catálogo desde el archivo del INEC (research §2):

```powershell
pnpm geo:import --file <ruta>/cdpa2026.xlsx   # debe dar 24 provincias y 222 cantones, sin el código 90
```

## Pruebas automáticas

```powershell
pnpm nx run-many -t lint typecheck test build
pnpm nx run svc-identity:integration          # sigue pasando igual que en R1, más las pruebas nuevas
pnpm nx run svc-organizations:integration     # incluye concurrencia y la búsqueda del token en los registros
pnpm nx run e2e:e2e                           # recorridos y axe
```

Entre las pruebas de integración y de recorrido deben estar:

- Concurrencia de SC-017: crear invitaciones mientras se retira a su creadora, se le cambia el papel o ella sale
  (20 repeticiones); al final no queda ninguna pendiente de quien ya no administra, y la persona retirada recibe
  404 con cada enlace que creó.
- Recorrido completo de SC-018 en Playwright: enlace sin sesión → recarga → crear cuenta (o entrar con una cuenta
  de R1 y completar el país) → aceptar; con variantes de rechazo, cierre de sesión y enlace no válido.
- Reactivación de un establecimiento, con su registro de actividad.
- RUC de persona natural con tercer dígito 6 (SC-004).

## Comprobaciones manuales

Detalles de datos en [data-model.md](./data-model.md) y de operaciones en
[organizations-api.yaml](./contracts/organizations-api.yaml) e [identity-api-r2.yaml](./contracts/identity-api-r2.yaml).

| # | Qué hacer | Resultado esperado | Cubre |
|---|---|---|---|
| 1 | Registrarse sin país | Rechazado junto al campo | Historia 1, esc. 1 |
| 2 | Elegir Ecuador, abrir la segunda lista | Se llama "Provincia" y tiene 24 opciones | Historia 1, esc. 3 |
| 3 | Elegir Pichincha y escribir "quito" | Aparece "Distrito Metropolitano de Quito" | Historia 1, esc. 4 |
| 4 | Cambiar de provincia | La ciudad se vacía | Historia 1, esc. 6 |
| 5 | Entrar con una cuenta de R1 | Pide el país y muestra el aviso 0.2; en "Mi cuenta → Consentimientos" aparece la 0.2 | Historia 1, esc. 9 y 13 |
| 6 | Registrar una empresa "Sociedad privada" con `1790000000001` | Se crea; la persona es administradora; estado "pendiente" | Historia 2, esc. 3 y 7; historia 5 |
| 7 | Registrar "Persona natural" con `1712345670001` | Rechazado: dígito verificador | Historia 2, esc. 6 |
| 8 | Con otra cuenta, registrar `1790000000001` | 409; sugiere pedir una invitación | Historia 2, esc. 8 |
| 9 | Hacer 5 intentos de registro válidos de formato y un sexto | El sexto da 429 con el tiempo de espera | Historia 2, esc. 13 |
| 10 | Corregir el RUC de la empresa | Vuelve a "pendiente" con una entrada nueva en el historial | Historia 2, esc. 16 |
| 11 | Registrar un establecimiento en Galápagos | Propone `Pacific/Galapagos` | Historia 3, esc. 4 |
| 12 | Crear una invitación de miembro y abrirla en otra ventana privada | Solo razón social, papel y nombre de quien invita; el enlace no aparece en `docker compose logs` | Historia 4, esc. 2; FR-040 |
| 13 | Aceptarla con una cuenta nueva y volver a abrir el enlace | La persona pertenece; el enlace ya no muestra datos | Historia 4, esc. 4 y 6 |
| 14 | Ver el equipo como miembro | Solo nombres y papeles; sin correos ni teléfonos | Historia 4, esc. 9 y 10 |
| 15 | Siendo la única administradora, intentar salir | Rechazado: falta otra administradora | Historia 4, esc. 14 |
| 16 | Retirar el acceso al miembro y que este recargue la empresa | Ya no la ve; su cuenta sigue funcionando | Historia 4, esc. 11 |
| 17 | Registrar "Persona natural" con `1760000008001`; luego `1760000000001` como persona natural y como entidad pública | El primero se acepta; el segundo se rechaza como persona natural y se acepta como entidad pública | Historia 2, esc. 17 y 18 |
| 18 | Desactivar un establecimiento y reactivarlo | Vuelve a activo con sus datos; en `registro_actividad` aparecen `ESTABLECIMIENTO_DESACTIVADO` y `ESTABLECIMIENTO_REACTIVADO` | Historia 3, esc. 6 y 8 |
| 19 | Con dos administradoras, A crea una invitación; B retira a A; A abre su enlace con su cuenta | La invitación aparece cancelada; A ve "ya no es válida", sin datos, y no vuelve a pertenecer | Historia 4, esc. 18 y 19 |
| 20 | Abrir un enlace en una ventana privada, sin sesión; recargar; crear la cuenta | Vuelve a la invitación sin abrir el enlace otra vez. En las herramientas del navegador, el valor está en `sessionStorage` y no en `localStorage` ni en la barra; tras aceptar, ya no está | Historia 4, esc. 21 y 22 |
| 21 | Abrir un enlace, cerrar sesión antes de aceptar, o abrir un enlace cancelado | El valor desaparece de `sessionStorage` | Historia 4, esc. 22 |
| 22 | Elegir Pastaza y escribir "puyo"; elegir Pichincha y escribir "sangolqui" | Aparece "Pastaza" con "Puyo" debajo, y "Rumiñahui" con "Sangolquí" debajo; al guardar, "Mi cuenta" muestra el cantón | Historia 1, esc. 15 |

### Resultados

Commit `df18262`, 2026-12-25, según lo informado por el equipo:

| Comprobaciones | Resultado |
|---|---|
| 1 a 4, 6 a 16, 18 a 20 y "sangolqui" de la 22 | Bien a mano. Lo que no se ve en pantalla (registros, `sessionStorage` y `registro_actividad`) lo revisan las pruebas automáticas |
| 5 | Pendiente de confirmar si se hizo con una cuenta de R1 real; en automático pasa con una simulada |
| 17, 21 y "puyo" de la 22 | No se pidieron a mano |
| Prueba con personas sin ayuda (SC-001, SC-002, SC-009) | Pendiente: quienes probaron siguieron una lista de pasos |

## Comprobaciones de privacidad

- En una copia de `sg_organizations`, la razón social, el RUC y la dirección de la empresa y de cada
  establecimiento no son legibles (FR-033, SC-019).
- `grep` del valor de un enlace de invitación en los registros del gateway y de los dos servicios: sin
  resultados.
- En `identidad.registro_actividad` aparece `DATOS_PERSONALES_CONSULTADOS` por cada vez que se vio el equipo o
  una invitación.

## Medición de memoria al cierre

Igual que en R1 ([ADR 0004](../../docs/adr/0004-medicion-memoria-y-acceso.md)), sin intercambio:

- `svc-identity` con 384 MB y `svc-organizations` con 256 MB (plan.md, "Límites de memoria").
- Carga: la prueba de accesos de R1 más el recorrido de empresas, equipo e invitaciones, para que
  `svc-identity` atienda también las validaciones de sesión de `svc-organizations`.
- Se anota el pico real (`memory.peak` del contenedor y `VmHWM`), no solo `docker stats`, en un ADR nuevo. Si un
  servicio supera el 85 % de su límite, ese límite no se da por bueno.
