# Quickstart: validar Cuentas de usuario

Guía para comprobar el módulo cuando esté programado. Los archivos y comandos que menciona se crean durante la
implementación.

## Requisitos

- Docker Desktop, Node.js 24 y pnpm 12.

## Preparación

```powershell
pnpm install
pnpm secrets:dev          # genera claves locales; no se suben a Git
docker compose up -d --build
docker compose ps         # todos los servicios deben aparecer como "healthy"
```

La web queda en `https://localhost`. El certificado es local, así que el navegador mostrará un aviso la
primera vez.

## Pruebas automáticas

```powershell
pnpm nx run-many -t lint typecheck test build
pnpm nx run svc-identity:integration
pnpm nx run e2e:e2e
```

## Comprobaciones manuales

Usa solo datos inventados.

| # | Qué hacer | Resultado esperado | Cubre |
|---|---|---|---|
| 1 | Registrar `ana@ejemplo.com` | Entra y ve "Mi cuenta" | Historia 1 |
| 2 | Registrar ` ANA@ejemplo.com ` | Rechazado; sugiere iniciar sesión | FR-002 |
| 3 | Usar una contraseña de 11 caracteres | Rechazada, con explicación | FR-003 |
| 4 | Cerrar sesión y abrir `/cuenta` | Lleva a `/entrar` | Historia 2 |
| 5 | Fallar 5 veces y usar la contraseña correcta | Rechazado con el mismo mensaje | Historia 3 |
| 6 | Esperar 15 minutos y repetir | Entra | FR-016 |
| 7 | Cambiar la contraseña con otro navegador abierto | El otro navegador pierde la sesión | FR-021 |
| 8 | Corregir el nombre y el teléfono | Ambos cambios se ven en "Mi cuenta" | Historia 4 |

## Comprobar la privacidad

Registra dos cuentas con la misma contraseña y revisa lo guardado:

```powershell
docker compose exec postgres psql -U postgres -d sg_identity -c "SELECT encode(correo_cifrado,'hex') FROM identidad.usuario;"
docker compose exec postgres psql -U postgres -d sg_identity -c "SELECT hash_contrasena FROM identidad.credencial;"
docker compose logs svc-identity | Select-String "ana@ejemplo.com"
```

- El correo no se puede leer.
- Los dos hashes son distintos, aunque la contraseña sea la misma.
- La última búsqueda no encuentra nada.

## En las máquinas virtuales

1. Comprobar que las tres tienen la hora sincronizada: `timedatectl`.
2. Comprobar que `svc-identity` ve la dirección real de cada equipo y no la de Docker. Si no, el límite por
   origen afectaría a todos a la vez.
3. Con el sistema en uso, ejecutar `docker stats --no-stream`: `svc-identity` debe quedar bajo 256 MB.
4. Medir el tiempo de acceso: el 95 % en menos de 2 segundos.

Más detalle: [API](./contracts/identity-api.yaml) · [Modelo de datos](./data-model.md)
