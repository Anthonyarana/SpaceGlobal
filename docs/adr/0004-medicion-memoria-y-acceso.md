# ADR 0004: Medición de memoria y tiempo de inicio de sesión (SC-002)

- **Estado**: medido; **margen de memoria insuficiente para dar el límite de 256 MB por bueno**
- **Fecha**: 2026-12-24 (T077)
- **Código medido**: commit `9c2482b` (rama `001-user-accounts`), imágenes construidas desde la carpeta principal
- **Herramienta**: [`scripts/measure-identity.mjs`](../../scripts/measure-identity.mjs)

## Dónde y cómo se midió

- **Equipo**: computador de desarrollo con Windows 11 y Docker Desktop (motor Linux). **No es la VM 1.**
  research.md §3 pide medir el tiempo de Argon2id en la VM 1: sigue pendiente, junto con el despliegue (T078).
- **Entorno**: `docker compose up -d --build --force-recreate` desde la carpeta principal: gateway Nginx con TLS,
  `svc-identity` con `mem_limit: 256m` y `memswap_limit: 256m` (sin intercambio), PostgreSQL 17 en el mismo equipo.
  En la VM real PostgreSQL está en otra máquina (VM 3): habrá además la latencia de la red.
- **Cliente**: el script, en otro proceso, contra `https://localhost` a través del gateway. Crea 40 cuentas de prueba
  y hace los accesos repartidos entre ellas, con contraseña correcta.
- **Memoria**: `docker stats` cada pocos cientos de milisegundos durante la prueba, y además los contadores del
  cgroup del contenedor (`memory.peak`, `memory.current`, `memory.stat`) leídos al arrancar y al terminar.

## Resultados

### Tiempo de inicio de sesión

| Prueba | Accesos | Simultáneos | Resultado | p50 | p95 | p99 | Máximo | Accesos/s |
|---|---|---|---|---|---|---|---|---|
| 1 | 400 | 8 | 400 × 200 | 68 ms | 81 ms | 118 ms | 159 ms | 115 |
| 2 | 800 | 32 | 800 × 200 | 238 ms | 274 ms | 402 ms | 519 ms | 129 |
| 3 (tras reiniciar el servicio) | 800 | 32 | 800 × 200 | — | 281 ms | — | — | — |

**SC-002 (el 95 % en menos de 2 s): se cumple** en este equipo, con amplio margen. El rendimiento se estabiliza en
unos 120-130 accesos por segundo: el cuello de botella es Argon2id con 4 cálculos simultáneos. Con 32 a la vez, la
espera en esa cola explica que p50 pase de 68 a 238 ms.

### Memoria de svc-identity (límite 256 MiB, sin intercambio)

| Momento | Pico del cgroup | Actual | Memoria anónima |
|---|---|---|---|
| Recién arrancado | 117 MiB | 100 MiB | 71 MiB |
| Tras 800 accesos con 32 simultáneos (prueba 3) | **208 MiB (81 %)** | 159 MiB | 127 MiB |
| Acumulado tras 72 pruebas e2e y las pruebas 1 y 2 | **237 MiB (93 %)** | 181 MiB (según `docker stats`) | 116 MiB |

- `docker stats` mostró picos de 215-217 MiB: **subestima el pico real**, porque toma muestras. El dato fiable es
  `memory.peak` del cgroup.
- Tras la carga la memoria no vuelve al nivel de arranque (de 100 a unos 160-180 MiB): el montón de V8 y los búferes
  de Argon2id quedan reservados.
- Pico de memoria residente del proceso (`VmHWM`): 228 MiB tras la prueba 3 y 247 MiB en la medición acumulada
  (incluye páginas compartidas).

## Decisión y consecuencias

1. **Tiempo**: SC-002 se da por cumplido **en el equipo de desarrollo**. Hay que repetir la medición en la VM 1, con
   PostgreSQL en la VM 3, antes de aceptar usuarios reales.
2. **Memoria: no se da por buena.** Con carga sostenida el servicio llegó al 93 % del límite. Al no haber
   intercambio, superarlo significa que el sistema mata el proceso (OOM). Opciones, por orden de preferencia,
   a decidir antes del despliegue (T078):
   - fijar el tamaño máximo del montón de V8 (`--max-old-space-size`) por debajo del límite, para que el recolector
     trabaje antes de que el contenedor llegue al tope, y volver a medir;
   - bajar a 3 los cálculos simultáneos de Argon2id (menos memoria, menos accesos por segundo);
   - subir el límite a 320-384 MB, que la VM 1 de 4 GB permite, cambiando la restricción de plan.md.
3. Agregar a la vigilancia del servicio (cuando exista monitoreo) una alerta por encima del 85 % de memoria.

## Accesos bloqueados por el límite por origen

En la corrección del 2026-12-24 (commit `9c2482b`) se cambió la espera del límite por origen: con los 20 fallos ya
usados y nada en curso, cada petición bloqueada hacía unas 30 consultas durante 2 s; ahora hace como máximo una, y
las siguientes ninguna. Medido en la prueba de integración con 400 peticiones bloqueadas a la vez: **5918 consultas
antes y como máximo 405 después**.

**No se pudo medir** con este script el caso "400 peticiones bloqueadas desde una dirección mientras otra persona
entra desde otra": a través del gateway local todas las peticiones llegan desde la misma dirección, así que el
acceso legítimo también quedaría bloqueado. Se medirá en la VM 1 con clientes en dos máquinas.

## Cómo repetirlo

```sh
docker compose up -d --build --force-recreate        # desde la carpeta principal
node scripts/measure-identity.mjs --accounts 40 --logins 800 --concurrency 32
docker exec spaceglobal-svc-identity-1 cat /sys/fs/cgroup/memory.peak
```
