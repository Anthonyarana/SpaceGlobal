# ADR 0006: API interna de identidad

- **Estado**: Aceptado
- **Fecha**: 2026-12-25

## Contexto

`svc-organizations` necesita saber quién hace cada petición y mostrar nombres, sin leer la base de identidad.

## Decisión

- `svc-identity` escucha además en el puerto 3001, solo en la red de Docker; el gateway no lo publica.
- Exige un token de servicio leído de `/run/secrets`, comparado en tiempo constante.
- `POST /internal/sessions/verify`: usuario, si le falta el país y cuándo vence la sesión.
- `POST /internal/users/display`: solo nombre, o nombre y correo; nunca teléfono. Cada consulta queda en
  `identidad.registro_actividad`; si no se puede registrar, no se entrega.

## Alternativas descartadas

Validar la sesión en el gateway y pasar un encabezado (habría que confiar en él); copiar nombres y correos
(duplica datos personales); JWT entre servicios (no se revoca al instante).

## Consecuencias

- Una sesión cerrada deja de servir de inmediato.
- Si identidad está caída, lo privado de organizaciones responde 503.
- El token es estático y el tráfico interno no usa TLS: pendiente en
  [asvs-organizations.md](../security/asvs-organizations.md).
