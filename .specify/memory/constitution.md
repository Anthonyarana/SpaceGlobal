<!--
Sync Impact Report (temporal: borrar antes del commit)
- Versión: 1.0.0 → 1.1.0 (MENOR: se agrega un principio)
- Principio nuevo: IX. Privacidad en todos los módulos
- Principio modificado: V. Seguridad y privacidad desde el diseño → V. Seguridad desde el diseño
  (sus reglas de privacidad pasan al principio IX)
- Sección nueva: Estándares de referencia
- Pendiente: TODO(RATIFICATION_DATE), falta la aprobación de los tres integrantes
-->

# Constitución de SpaceGlobal 360

## Core Principles

### I. La especificación va primero

- Ninguna funcionalidad se programa sin `spec.md`, `plan.md` y `tasks.md` revisados por una persona.
- `spec.md` describe qué se necesita y por qué, sin tecnología. La tecnología va en `plan.md`.
- Cada especificación MUST citar los identificadores CU, RF, HU, RN y RNF que cubre.
- Si falta un requisito, el agente MUST preguntar. No puede inventarlo.

**Razón**: cada línea de código debe poder rastrearse hasta una necesidad del negocio.

### II. Módulos completos y pequeños

- Cada módulo se entrega de punta a punta: base de datos, servicio, pantalla y pruebas.
- Un módulo MUST poder probarse y demostrarse antes de empezar el siguiente.
- Una herramienta o servicio se incorpora cuando un módulo lo necesita, no antes.

**Razón**: con un equipo de tres personas, lo pequeño y terminado vale más que lo grande a medias.

### III. Cada dato tiene un solo dueño

- Un servicio puede tener varios esquemas, pero cada esquema pertenece a un solo servicio.
- Un servicio MUST NOT leer ni escribir directamente en los datos de otro. Usa su API o sus eventos.
- Las claves foráneas solo existen dentro de un esquema. Hacia otros servicios se guarda solo el ID.
- Un servicio MUST NOT importar código de otro. Solo puede importar de `packages/`.

**Razón**: si los servicios comparten tablas, un cambio en uno rompe a los demás.

### IV. PostgreSQL decide, Redis acelera

- PostgreSQL es la única fuente de verdad. Redis nunca confirma una reserva ni un pago.
- Las reservas superpuestas (RN-001) se impiden con una restricción de exclusión en
  `reservas.asignacion_recurso`, sobre la unidad y el período.
- Las retenciones vencidas MUST liberarse mediante un cambio de estado guardado en PostgreSQL.
- La caché y los eventos usan instancias de Redis separadas. La de eventos MUST NOT expulsar datos.
- Toda clave de caché lleva el prefijo de su servicio y un tiempo de expiración.
- Si la caché falla, las consultas habituales siguen funcionando desde PostgreSQL.

**Razón**: dos clientes no pueden obtener el mismo espacio, ni siquiera si Redis falla.

### V. Seguridad desde el diseño

- Las contraseñas se guardan solo como hash Argon2id con una sal distinta para cada una. Nunca se
  cifran, se registran ni se muestran.
- Las sesiones MUST expirar y poder revocarse.
- Cada servicio verifica los permisos en el servidor, aunque la pantalla ya los haya verificado.
- No se guardan datos de tarjetas.
- Los secretos MUST NOT entrar en Git, en las imágenes ni en las instrucciones a agentes de IA.

- Toda comunicación con el usuario y entre máquinas virtuales usa TLS.

**Razón**: una filtración afecta a personas reales y es mucho más cara de corregir que de prevenir.

### VI. Las reglas críticas se demuestran con pruebas

- Cada criterio de aceptación MUST tener al menos una prueba automática.
- Las pruebas de integración usan PostgreSQL y Redis reales, no simulados.
- Reservas y pagos MUST incluir pruebas de concurrencia y de operaciones repetidas.
- Un cambio con pruebas fallidas no se integra.

**Razón**: una regla que no se prueba es solo una intención.

### VII. Contratos explícitos y operaciones repetibles

- Toda entrada externa se valida en el servidor con Zod.
- Las API se describen con OpenAPI y los eventos llevan versión.
- Un cambio incompatible en un contrato MUST acordarse antes de programarlo.
- Los eventos se guardan en `evento_outbox` dentro de la misma transacción del negocio.
- Pagos y consumidores de eventos MUST ser idempotentes: repetirlos no duplica el efecto.
- Lo confirmado no se borra: se compensa (RN-013).

**Razón**: en un sistema distribuido, los mensajes se repiten y los servicios fallan.

### VIII. Preparado para varios países

- El dinero se guarda en `numeric` junto con su moneda ISO 4217. Nunca en punto flotante.
- Las fechas se guardan en `timestamptz` (UTC) y se muestran en la zona horaria del recurso.
- Cada operación registra país, moneda y zona horaria (RN-011).
- Los textos de la interfaz van en archivos de idioma, no escritos dentro de los componentes.

**Razón**: Ecuador es el primer mercado, no el único.

### IX. Privacidad en todos los módulos

Obligatorio desde el primer módulo:

1. **Mínimo necesario**: cada dato personal que se pide tiene una finalidad escrita en `spec.md`.
2. **Información y consentimiento**: se registra qué texto se mostró o aceptó, su versión y la fecha.
   Los usos opcionales, como la publicidad, se piden aparte y desmarcados.
3. **Cifrado**: nombre, correo, teléfono y documentos de identidad de personas se guardan cifrados.
   Las claves MUST guardarse fuera de la base de datos.
4. **Un solo dueño**: cada dato personal pertenece a un servicio. Los demás guardan solo `usuario_id`.
5. **Registros limpios**: los datos personales se enmascaran en los registros y no viajan en eventos
   sin una necesidad escrita.
6. **Acceso mínimo y auditado**: queda constancia de quién accedió a datos personales ajenos, a
   cuáles y cuándo.
7. **Derecho a ver y corregir**: cada persona puede consultar y corregir sus propios datos.
8. **Sin datos reales** en pruebas, demostraciones ni instrucciones a agentes de IA.

Obligatorio antes de aceptar usuarios reales:

9. **Derecho a descargar y eliminar** los datos. Lo que la ley obligue a conservar queda bloqueado,
   con acceso restringido.
10. **Plazo de conservación** definido para cada tipo de dato.
11. **Plan ante filtraciones**: quién avisa, a quién y en qué plazo.
12. **Revisión legal** de los textos y del tratamiento por un profesional.

Las estadísticas usan datos anonimizados y MUST NOT mostrar grupos de menos de 10 personas.
Un país se habilita solo después de revisar su ley de protección de datos (RN-022).

**Razón**: cifrar o reemplazar un nombre por un código no basta: esos datos siguen siendo personales.

## Estándares de referencia

Se usan como guía de diseño y verificación. El proyecto no declara estar certificado en ninguno.

| Tema | Estándar | Aplicación |
|---|---|---|
| Protección de datos | LOPDP de Ecuador; RGPD como referencia | Base común, con ajustes por país |
| Seguridad de la aplicación | OWASP ASVS 5.0.0 | Nivel 1 obligatorio; nivel 2 como objetivo |
| Contraseñas | Argon2id (RFC 9106) | Todas las cuentas |
| Pagos | PCI DSS 4.0.1 | La pasarela trata la tarjeta; el sistema nunca la recibe |
| Accesibilidad | WCAG 2.2 AA | Todas las pantallas |
| Datos internacionales | ISO 3166-1, ISO 4217, BCP 47, IANA | País, moneda, idioma y zona horaria |
| API | OpenAPI | Todos los servicios |
| Apoyo documental | ISO/IEC 27001, 27701:2025 y 25010 | Referencia académica |

Todo control de nivel 2 de ASVS que un módulo no cumpla MUST quedar anotado en su `plan.md`, con el
motivo y el momento en que se resolverá.

## Restricciones técnicas

| Área | Decisión |
|---|---|
| Lenguaje y repositorio | TypeScript estricto, monorepo con Nx y pnpm |
| Frontend | React con Vite, Tailwind CSS, shadcn/ui, TanStack Query, React Hook Form |
| Backend | NestJS sobre Node.js LTS |
| Datos | PostgreSQL con Prisma; las restricciones avanzadas, en SQL dentro de las migraciones |
| Caché y eventos | Redis; Redis Streams para eventos |
| Identidad | Servicio propio `svc-identity`; no se usa Keycloak |
| Pagos, fase 1 | Pasarela simulada detrás de una interfaz reemplazable |
| Entrada | Nginx como único punto público |
| Ejecución | Docker Compose en tres máquinas virtuales: aplicaciones, Redis y PostgreSQL |
| Pruebas | Vitest, Testcontainers y Playwright |

- La máquina de aplicaciones tiene 4 GB de RAM. Cada servicio MUST declarar un límite de memoria,
  de 256 MB como valor inicial. Superarlo requiere justificación en `plan.md`.
- Las consultas habituales MUST responder en menos de 2 s en el percentil 95 (RNF-004).
- Las pantallas MUST cumplir WCAG 2.2 AA (RNF-019).
- Las tablas y columnas usan los nombres en español del modelo de datos. El código, las carpetas
  y las API usan inglés. Prisma traduce entre ambos.
- Cada servicio usa su propia base de datos y credenciales con los permisos mínimos.
- Las versiones exactas se fijan en `package.json` y `pnpm-lock.yaml`.

**Dueño de cada esquema**

| Servicio | Esquemas |
|---|---|
| `svc-identity` | `identidad` |
| `svc-organizations` | `organizacion`, `proveedores` |
| `svc-catalog` | `catalogo` |
| `svc-reservations` | `reservas` |
| `svc-notifications` | `notificaciones` |
| `svc-events` | `eventos` |
| `svc-finance` | `pagos`, `facturacion` |
| `svc-commercial` | `precios`, `talento` |
| `svc-support` | `atencion` |
| `svc-logistics` | `logistica` |
| `svc-governance` | `gobierno_datos` |
| `svc-analytics` | `analitica` |

`svc-strategy` no se crea mientras no tenga datos propios.

## Flujo de desarrollo y calidad

1. Orden por módulo: specify, clarify, plan, checklist, tasks, analyze, implement y converge.
2. Una persona revisa el resultado de cada paso antes de continuar.
3. Cada módulo se trabaja en una rama corta que sale de `develop`. `main` contiene solo lo aprobado.
4. Todo cambio entra por pull request, con la revisión de otro integrante.
5. Antes de integrar MUST pasar lint, tipos, compilación, pruebas y análisis de dependencias.
6. Un agente de IA MUST NOT aprobar ni integrar sus propios cambios.
7. Las decisiones técnicas importantes se registran en `docs/adr/`.
8. Las migraciones MUST permitir volver a la versión anterior de la aplicación.

## Governance

- Esta constitución prevalece sobre cualquier otro documento del proyecto. Donde el documento de
  arquitectura menciona Angular, Spring Boot o Spring Cloud Gateway, rige lo que se indica aquí.
- Para modificarla se necesita un pull request que explique el motivo y el impacto, aprobado por
  los tres integrantes.
- Versiones: MAYOR si se elimina o redefine un principio; MENOR si se agrega uno; PARCHE si solo
  se aclara la redacción.
- Cada `plan.md` MUST comprobar que cumple estos principios. Toda excepción se justifica por escrito.
- Cada pull request MUST confirmar que respeta la constitución.

**Version**: 1.1.0 | **Ratified**: TODO(RATIFICATION_DATE): pendiente de aprobación del equipo | **Last Amended**: 2026-12-23
