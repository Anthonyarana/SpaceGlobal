# SpaceGlobal 360

Marketplace de espacios. Monorepo Nx + pnpm con TypeScript estricto.

- Reglas del proyecto: [`.specify/memory/constitution.md`](.specify/memory/constitution.md)
- Hoja de ruta: [`ROADMAP.md`](ROADMAP.md)
- Módulo actual (R1, identidad): [`specs/001-user-accounts/`](specs/001-user-accounts/spec.md)

## Estructura

```text
apps/gateway/          Nginx: TLS, cabeceras de seguridad, web estática y rutas /api/
apps/svc-identity/     Servicio de identidad (NestJS + Prisma, esquema `identidad`)
apps/web/              Aplicación React (Vite, Tailwind, shadcn/ui)
packages/contracts/    Esquemas Zod compartidos entre servicios y web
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
docker compose up -d --build
docker compose ps             # todos los servicios deben aparecer como "healthy"
```

La web queda en `https://localhost` y el servicio responde en `https://localhost/api/identity/health`.
El certificado es local, así que el navegador mostrará un aviso la primera vez.

> **Claves de cifrado**: `.secrets/identity-pii-keys.json` cifra los datos personales. Si se pierde, esos
> datos no se pueden recuperar. `pnpm secrets:dev` nunca sobrescribe claves existentes.

## Verificación

Todo en un solo comando (con Docker Desktop abierto); el resultado queda en `out/comprobar/resumen.txt`:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\comprobar.ps1             # agrega -Pantalla para Playwright
```

O paso por paso:

```powershell
pnpm nx run-many -t lint typecheck test build
pnpm nx run svc-identity:integration   # PostgreSQL real con Testcontainers (requiere Docker)
pnpm nx run e2e:e2e                    # requiere el entorno levantado
```

## Flujo de trabajo

Ramas cortas desde `develop`; `main` contiene solo lo aprobado. Todo cambio entra por pull request revisado
por otro integrante, con lint, tipos, compilación, pruebas y análisis de dependencias en verde.
