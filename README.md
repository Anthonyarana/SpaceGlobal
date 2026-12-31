# SpaceGlobal 360

Marketplace de espacios. Monorepo Nx + pnpm con TypeScript estricto.

- Reglas del proyecto: [`.specify/memory/constitution.md`](.specify/memory/constitution.md)
- Hoja de ruta: [`ROADMAP.md`](ROADMAP.md)
- Módulos: [R1, identidad](specs/001-user-accounts/spec.md), [R2, negocios y ubicación](specs/002-organizations-locations/spec.md),
  [R2B, administración interna](specs/003-internal-admin/spec.md), [R3, catálogo](specs/004-catalog/spec.md) y
  [R4, reservaciones](specs/005-reservations/spec.md)
- **Para probar todo a mano, módulo por módulo**: [guion de pruebas](docs/guion-de-pruebas.md)

## Estructura

```text
apps/gateway/          Nginx: TLS, cabeceras de seguridad, web estática y rutas /api/
apps/svc-identity/     Servicio de identidad (NestJS + Prisma, esquema `identidad`)
apps/svc-organizations/ Servicio de negocios (NestJS + Prisma, esquemas `organizacion` y `proveedores`)
apps/svc-catalog/      Servicio de catálogo (NestJS + Prisma, esquema `catalogo`)
apps/svc-reservations/ Servicio de reservas (horarios, bloqueos, horarios guardados y permiso antes de cambiar; esquema `reservas`)
apps/svc-finance/       Servicio de finanzas: cobro y devolución simulados, sin ruta en el gateway; solo reservas lo llama y le avisa por Redis (esquema `pagos`)
apps/web/              Aplicación React (Vite, Tailwind, shadcn/ui)
packages/contracts/    Esquemas Zod compartidos entre servicios y web
packages/geo/          Países, provincias y cantones
packages/service-kit/  Piezas comunes de los servicios
packages/config/       TypeScript y ESLint comunes
infrastructure/        Creación de bases y roles de PostgreSQL
scripts/               Utilidades de desarrollo
tests/e2e/             Recorridos y accesibilidad con Playwright + axe
```

## Requisitos

Docker Desktop, Node.js 24 y pnpm 12 (`corepack enable`).

## Arranque local

```powershell
pnpm install
pnpm secrets:dev              # genera claves y certificado locales en .secrets/ (no se suben a Git)
docker compose config --services | ForEach-Object { docker compose build $_ }   # de una en una: todas a la vez traban la PC
docker compose up -d
node scripts\check-containers.mjs   # pasado un minuto, todas las líneas deben decir "bien"
```

La web queda en `https://localhost` y el servicio responde en `https://localhost/api/identity/health`.
El certificado es local, así que el navegador mostrará un aviso la primera vez.

> **Claves de cifrado**: `.secrets/identity-pii-keys.json` cifra los datos personales. Si se pierde, esos
> datos no se pueden recuperar. `pnpm secrets:dev` nunca sobrescribe claves existentes.

Si la base local ya tenía datos de una versión anterior, PostgreSQL no crea solo las bases nuevas. Se crean sin borrar nada,
y se puede repetir: `pnpm db:init:organizations`, `pnpm db:init:catalog`,
`pnpm db:init:reservations` y `pnpm db:init:finance`. `comprobar.ps1` avisa si falta alguna.

Copia de la base, con comprobación de que se restaura: `pnpm db:backup` ([guía](docs/database/copia-de-la-base.md)).

## Primer administrador general (panel interno)

Con el entorno levantado, una sola vez:

```powershell
docker compose exec svc-identity node dist/commands/create-first-admin.js --nombre "Nombre Apellido" --correo trabajo@ejemplo.com
```

El enlace de activación aparece solo en esa consola, sirve una vez y vence a las 48 horas. Si se pierde antes de
usarlo, repite el comando con el mismo correo: genera otro y anula el anterior. Las demás cuentas internas se crean en
`/interno/cuentas`. Si el único administrador general olvida su contraseña:

```powershell
docker compose exec svc-identity node dist/commands/create-first-admin.js --recuperar --correo trabajo@ejemplo.com
```

## Verificación

Todo en un solo comando (con Docker Desktop abierto); el resultado queda en `out/comprobar/resumen.txt`:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\comprobar.ps1             # agrega -Pantalla para Playwright
```

O paso por paso:

```powershell
pnpm nx run-many -t lint typecheck test build
pnpm nx run svc-identity:integration   # PostgreSQL real con Testcontainers (requiere Docker)
pnpm nx run svc-organizations:integration
pnpm nx run svc-catalog:integration
pnpm nx run svc-reservations:integration
pnpm nx run svc-finance:integration
pnpm nx run e2e:e2e                    # requiere el entorno levantado
```

**Volúmenes que nunca se borran** (nada de `docker compose down -v`): `pgdata` (las bases), `documentos`, `fotos` y
`eventos` (los avisos entre servicios que Redis guarda hasta entregarlos). Sin `redis-events` todo sigue atendiendo: los
avisos esperan en la base y se entregan al volver.

El recorrido completo publica una oferta inventada y la quita de la vista al terminar, también si falla. Si cortas
Playwright a la mitad, se quita así (no borra nada):

```powershell
node scripts\clean-journey.mjs
```

## Medir el catálogo y las reservas

Con Docker Desktop abierto. Levanta una copia aparte del proyecto, con bases y volúmenes propios, le siembra 5000 ofertas
inventadas y unas 40 000 reservas, mide tiempos y memoria, y la borra. **No toca tu base ni tus fotos.**

```powershell
node scripts\measure-r3.mjs                    # --ofertas 20000 para probar con más
```

Termina con `"resultado": "CUMPLE"` o dice qué falló. Lo deja en `out/medicion/`, con los registros si algo falla. Si la
cortas con `Ctrl + C`, espera a que apague y borre la copia.

## Flujo de trabajo

Ramas cortas desde `develop`; `main` contiene solo lo aprobado. Todo cambio entra por pull request revisado
por otro integrante, con lint, tipos, compilación, pruebas y análisis de dependencias en verde.
