# Implementation Plan: Administración interna y aprobación de negocios

**Branch**: `003-internal-admin` | **Date**: 2026-12-25 | **Spec**: [spec.md](./spec.md)

## Summary

Se completa el módulo de usuarios: roles y permisos en `svc-identity`, documentos y decisiones en `svc-organizations`, y un
panel interno en la web. **No hay microservicios nuevos.** Este documento reúne las decisiones y el modelo de datos.

## Decisiones

| Tema | Decisión | Por qué |
|---|---|---|
| Dónde viven los permisos | En `svc-identity`. `POST /internal/sessions/verify` devuelve además el tipo de cuenta y sus permisos | Los demás servicios ya consultan la sesión en cada petición: quitar un rol rige de inmediato (FR-004) |
| Panel | Dentro de `apps/web`, en `/interno`, en un archivo que se descarga solo al entrar ahí | Reutiliza componentes, sesión y diseño. La protección real está en el servidor |
| Entrada | La misma página `/entrar`; la cuenta interna va a `/interno` | Una sola puerta que proteger |
| Primer administrador | Un comando dentro del contenedor de `svc-identity`; muestra el enlace en la consola, no en los registros | FR-007, sin contraseñas por defecto |
| Último administrador | Candado consultivo de PostgreSQL dentro de la transacción | `FOR UPDATE` sobre `rol` exigiría dar permiso de escritura en esa tabla |
| Archivos | Volumen de Docker propio, cifrados con AES-256-GCM antes de escribirse, detrás de la interfaz `FileStore` | Un almacén compatible con S3 es otro contenedor que operar; se puede cambiar después sin tocar lo demás |
| Subida | Un archivo por petición, como cuerpo binario de hasta 5 MB | Evita interpretar formularios multiparte |
| Tipo de archivo | Se comprueba por sus primeros bytes; se ignoran el nombre y el tipo que envía el navegador | FR-016 |
| Ver un documento | Las imágenes, dentro del panel; los PDF se descargan. Con `nosniff` y `no-store` | La política de seguridad de la web no permite incrustar archivos |
| Motivos | Texto en las decisiones sobre negocios; códigos de una lista en las cuentas | FR-021 y FR-031 |
| Historial | Cada servicio guarda y entrega el suyo; el panel muestra dos pestañas: "Cuentas" y "Negocios" | Principio III: un servicio no lee los datos de otro |

## Modelo de datos

**`identidad`** (`svc-identity`)

| Tabla | Cambio |
|---|---|
| `permiso` | Nueva: `id`, `codigo` único, `descripcion`. Solo lectura para el servicio. La fase 3B agrega `ROLES_ADMINISTRAR` y la columna `reservado` |
| `rol_permiso` | Nueva: `rol_id`, `permiso_id`. Desde la fase 3B, el servicio agrega y quita filas |
| `rol` | Tres filas: `ADMIN_GENERAL` y `AGENTE_PROVEEDOR` (operativo), `GERENTE_PROVEEDOR` (táctico) |
| `rol` (fase 3B) | Columnas `activo` y `version`; nombre único sin distinguir mayúsculas. El servicio crea y cambia roles, nunca los borra |
| `usuario_rol` | Sin cambios. Quitar un rol pone `vigente_hasta`; nada se borra |
| `usuario` | `tipo_usuario` admite `INTERNO`. Bloquear usa el estado `SUSPENDIDO`, que ya existe |
| `sesion` | La duración puede ser de 168 horas o de 8 |
| `activacion_cuenta` | Nueva: `usuario_id`, `token_hash` (SHA-256), `creada_por`, `vence_en`, `usada_en`, `anulada_en` |
| `documento_legal` | Aviso de privacidad 0.3, que agrega los documentos del negocio y quién los ve |
| `documento_legal` (fase 6B) | Columnas `publicado_por` y `publicado_en`; el servicio puede insertar. Nada se cambia ni se borra |
| `borrador_legal` | Nueva (fase 6B): un borrador por tipo e idioma, con `version` |

Fase 1 (migración `20261227000100_roles_y_permisos`): PostgreSQL además impide que un cliente reciba un rol interno,
que una cuenta interna reciba `CLIENTE`, que una cuenta cambie de tipo y que una sesión dure lo que no corresponde.

Fase 3B: PostgreSQL además impide cambiar `ADMIN_GENERAL` y `CLIENTE`, dar un permiso reservado a otro rol y asignar un rol
desactivado, aunque el servicio tuviera un error.

**`proveedores`** (`svc-organizations`)

| Tabla | Cambio |
|---|---|
| `expediente` | Estados nuevos: `EN_REVISION`, `CON_OBSERVACIONES`, `POR_DECIDIR` y `SUSPENDIDA`; columna `version` |
| `documento_proveedor` | Nueva: `expediente_id`, `tipo`, `archivo_id`, `formato`, `tamano`, `huella`, `estado`, `observacion_cifrada`, `revisado_por`, `revisado_en` |
| `decision_proveedor` | Nueva, solo inserción: `expediente_id`, `tipo`, `motivo_cifrado`, `decidido_por`, `decidido_en` |
| `verificacion` | Admite los estados nuevos; sigue siendo de solo inserción |

- Las migraciones solo amplían reglas o agregan tablas, así que la versión anterior sigue funcionando.
- Un documento reemplazado antes de enviarse se borra; uno ya revisado se conserva como evidencia.
- La limpieza diaria borra los archivos que quedaron sin registro y las activaciones vencidas hace más de 30 días.

**Fase 4** (migraciones `20261231000100_documentos_del_negocio` y `20261231000100_privacidad_0_3`):

- Un documento "reemplazado" (`REEMPLAZADO`) deja de contar pero se conserva; PostgreSQL impide borrar uno enviado.
- Archivo en el volumen `documentos`: versión, IV, etiqueta y contenido cifrado; el identificador es dato asociado.
  Se escribe en un temporal y se renombra. Los sin fila se borran pasada una hora.
- La constancia del aviso vive en `identidad` (`consentimiento`). La web la pide con `POST /me/privacy-notice` y
  `svc-organizations` la comprueba antes de cada carga en `POST /internal/users/privacy-notice`.
- La ruta de documentos en Nginx admite 5 MB y guarda el cuerpo completo antes de pasarlo. Máximo 6 cargas a la vez y 3 por
  dirección, porque ese espacio cuenta dentro de sus 64 MB.

## Operaciones

El contrato OpenAPI de cada fase se escribe antes de su código, en `contracts/`.

| Servicio | Operación | Permiso |
|---|---|---|
| identity | `POST /activations/check` · `POST /activations` | El enlace |
| identity | `GET /panel` | Cualquier cuenta interna |
| identity | `GET /me`: agrega tipo de cuenta y permisos | Sesión |
| identity | `GET /staff` · `POST /staff` · `PUT /staff/{id}/roles` | `CUENTAS_ADMINISTRAR` |
| identity | `GET /roles` · `POST /roles` · `PATCH /roles/{id}` · `POST /roles/{id}/deactivate` · `/reactivate` | `ROLES_ADMINISTRAR`; `GET` también con `CUENTAS_ADMINISTRAR` |
| identity | `POST /staff/{id}/activation-link` · `/deactivate` · `/reactivate` | `CUENTAS_ADMINISTRAR` |
| identity | `POST /customers/search` · `POST /customers/{id}/block` · `/unblock` | `CLIENTES_BLOQUEAR` |
| identity | `GET /staff-activity` | `HISTORIAL_VER` |
| identity | `GET /legal-texts` · `PUT /legal-texts/{type}/draft` · `POST /legal-texts/{type}/publish` | `TEXTOS_LEGALES_ADMINISTRAR` |
| identity | `POST /me/legal-acceptance` | Sesión de cliente |
| organizations | `GET /companies/{id}/documents` · `PUT` y `GET /companies/{id}/documents/{type}` | Administrar ese negocio |
| organizations | `POST /companies/{id}/verification/submit` | Administrar ese negocio |
| organizations | `GET /reviews` · `GET /reviews/{companyId}` · `GET /reviews/{companyId}/documents/{id}` | `NEGOCIOS_VER` |
| organizations | `POST /reviews/{companyId}/documents/{id}/review` · `POST /reviews/{companyId}/finish` | `DOCUMENTOS_REVISAR` |
| organizations | `POST /reviews/{companyId}/decisions` | `NEGOCIOS_DECIDIR` |
| organizations | `GET /reviews/summary`: solo cantidades | `NEGOCIOS_VER` o `CUENTAS_ADMINISTRAR` |
| organizations | `GET /reviews-activity` | `HISTORIAL_VER` |

Sin permiso se responde 404, igual que una ruta inexistente (FR-005), también sin sesión. Una cuenta interna también
recibe 404 en las operaciones de clientes, y al revés (FR-006).

**Cómo se comprueba** (`packages/service-kit`, `access.ts`): la guarda de sesión de cada servicio mira la marca de la
ruta. Sin marca, solo clientes, así que lo nuevo queda cerrado al personal; `@AnyAccount()` es la cuenta propia (ver
datos, cambiar contraseña y salir); `@RequirePermission(…)` es solo del personal con ese permiso. Tipo y permisos se
leen en cada petición y no se guardan en ningún lado.

`@InternalAccount()` es la entrada al panel: cualquier cuenta interna. En las rutas del personal, un `Origin` ausente o
ajeno también responde 404 y no 403. La prueba `routes.spec.ts` de cada servicio falla si una ruta marcada no tiene
`SessionGuard`, porque quedaría abierta.

Contratos: [identity-api-r2b.yaml](./contracts/identity-api-r2b.yaml). Los dos servicios se despliegan juntos: el
`svc-organizations` anterior rechaza los campos nuevos.

## Activación y primer administrador (fase 2)

- Migración `20261228000100_activacion_cuenta`: un enlace vigente por cuenta, 48 horas exactas, solo cuentas internas; el
  servicio solo puede marcar su final. Agrega `ACTIVACION` a los límites por origen: 30 cada 15 minutos
  (`ORIGIN_LIMIT_ACTIVATION_MAX`; en local, 1000).
- El valor del enlace son 32 bytes al azar; la base guarda su SHA-256. La web lo tiene solo en memoria: al recargar
  `/activar` hay que abrirlo otra vez.
- Comando (con el entorno en marcha, también en PowerShell):

  ```
  docker compose exec svc-identity node dist/commands/create-first-admin.js --nombre "Nombre Apellido" --correo trabajo@ejemplo.com
  ```

  El enlace usa la primera dirección de `ALLOWED_ORIGINS` y se escribe solo en esa consola.

## Cuentas internas (fase 3)

- **Último administrador (FR-010)**: cada cambio toma el candado consultivo y, ya dentro, comprueba que quien lo hace
  sigue siendo un administrador general activo con una contraseña que sirve. Como nadie puede cambiarse a sí mismo, ese
  administrador queda siempre. Uno que no ha abierto su enlace no cuenta. Si dos actúan entre sí, el segundo recibe 404.
- **Enlace nuevo**: en el mismo momento se marca `credencial.invalidada_en` (la contraseña anterior responde como una
  equivocada) y se cierran las sesiones. Al usar el enlace se guarda la nueva, se quita el bloqueo por intentos y se
  vuelven a cerrar las sesiones.
- **Acceso y desactivación a la vez**: antes de abrir la sesión se toma la fila de la cuenta (`FOR SHARE`) y se vuelve a
  comprobar estado y contraseña.
- **Quitar un rol**: la base pone `vigente_hasta`. Un rol vigente es el que no tiene fecha de fin, para que no dependa de
  que el reloj del servicio y el de la base coincidan. No hay roles con fecha de fin futura.
- **Límites**: nadie genera su propio enlace (tiene "Cambiar la contraseña"); una cuenta necesita al menos un rol; una
  cuenta desactivada no recibe enlaces y desactivarla anula el que tenga.
- **Registro**: la lista guarda quién la consultó y cuántas cuentas vio; cada cambio guarda responsable y código.
- **Recuperación** del único administrador, desde el servidor:

  ```
  docker compose exec svc-identity node dist/commands/create-first-admin.js --recuperar --correo trabajo@ejemplo.com
  ```

## Roles desde el panel (fase 3B)

- **Reglas en PostgreSQL**: disparadores protegen a `ADMIN_GENERAL` y `CLIENTE` (ni el rol ni sus permisos), impiden
  dar un permiso `reservado` a otro rol, borrar un rol, cambiar su código y asignar uno desactivado. Valen para
  cualquiera que escriba en la base: una migración futura que deba dar un permiso al administrador general tiene que
  desactivar `rol_permiso_protegido` mientras lo hace.
- **Nombre único** sin distinguir mayúsculas: disparador con candado, no índice de expresión (Prisma no lo declara).
- **Dos cambios a la vez**: los cambios de roles y de cuentas usan el mismo candado; cada rol tiene `version` y quien
  llega con una vieja recibe `ROLE_CHANGED` y ve los datos actuales.
- **Permisos en cada petición**: ningún servicio los guarda, así que el cambio rige desde la siguiente acción.
- **Lista de roles**: la base decide cuáles existen; `/interno/cuentas` y `/interno/roles` la leen de `GET /roles`.
- **Registro**: `ROL_CREADO` y `ROL_CAMBIADO` (con permisos agregados y quitados), `ROL_DESACTIVADO` y `ROL_REACTIVADO`.
  Nombre, descripción y nivel anteriores no se guardan.
- **Decidido al programar** (para revisar): el rol `CLIENTE` no aparece en el panel; "personas que lo tienen" cuenta las
  cuentas sin desactivar; quien tiene un rol desactivado lo conserva, con sus permisos, y puede recibir otros; el código
  de un rol nuevo lo genera el servidor; nombre de 3 a 60 caracteres y descripción opcional de hasta 200.

## Textos legales desde el panel (fase 6B)

- **Migración** `20270101000100_textos_legales_panel`. El borrador vive en `borrador_legal`, así que el registro,
  `/terminos` y la API pública, que leen `documento_legal`, no pueden mostrarlo.
- **Inmutable**: disparadores rechazan `UPDATE`, `DELETE` y `TRUNCATE` en `documento_legal` y `consentimiento`, también al
  superusuario. El servicio solo inserta `TERMINOS` y `PRIVACIDAD`, con autor y fecha. `MAYORIA_EDAD` no se edita.
- **Publicar**: publica el borrador guardado, con el número de versión que se vio; si cambió, `LEGAL_DRAFT_CHANGED`. Usa
  el candado de administración, así que dos publicaciones a la vez dejan una sola. Queda `TEXTO_LEGAL_PUBLICADO`.
- **Obligación**: `GET /me` devuelve `pendingLegal` y `verify` devuelve `legalPending`. Con algo pendiente, identidad y
  organizaciones responden 403 `LEGAL_ACCEPTANCE_REQUIRED` a todo salvo ver la cuenta, aceptar y salir. Se calcula en
  cada petición, así que también alcanza a las sesiones abiertas.
- **Decidido al programar** (para revisar):
  - La versión nueva es la más alta más una décima (0.3 → 0.4) y rige al publicarse.
  - Toda versión publicada queda con `es_borrador` en verdadero: sigue pendiente del abogado.
  - No se publica un texto igual al vigente. No hay botón para descartar un borrador.
  - La ventana muestra solo lo pendiente, con el botón "He leído y estoy de acuerdo" también cuando es solo el aviso; la
    constancia del aviso sigue siendo "informado".
  - Quien no haya visto el aviso vigente (por ejemplo el 0.3, que entró por migración) lo verá al entrar.
  - El panel escribe solo en español; el texto admite 20 000 caracteres.
- **Pruebas**: las que publican usan una base aparte (`sg_identity_textos`), para no cambiar la versión vigente de las
  demás. Los recorridos no publican nada: simulan el panel y usan textos inventados.

## Revisión y decisión (fase 5)

- **Migración** `20270102000100_revision_y_decision`: `expediente.datos_cambiados`, `verificacion.decision_id` y un
  disparador que solo deja pasar las transiciones de FR-020, también al superusuario.
- **Una a la vez**: cada acción envía `version` (documentos) y `companyVersion` (datos) de lo que se abrió, toma las dos
  filas y, si algo cambió, responde 409 `REVIEW_CHANGED`.
- **Ver un documento**: primero se anota `DOCUMENTO_CONSULTADO`; si no se puede, no sale el archivo. La pantalla no pide
  ninguno hasta que se pulsa "Ver" o "Descargar".
- **Motivos**: cifrados en `decision_proveedor` y `documento_proveedor`; los registros del servicio los ocultan. El dueño
  ve el motivo con "SpaceGlobal"; un miembro, solo el estado.
- **Pantalla**: muestra lo que había al abrir; si cambió, avisa y la persona decide cuándo verlo. Lo escrito no se borra
  si algo falla, vence la sesión o la acción deja de corresponder.
- **Decidido al programar** (para revisar):
  - Cualquier cambio de RUC o tipo durante la suspensión cuenta, aunque después se vuelva al valor anterior.
  - Cada ruta exige solo el permiso de la tabla. Un rol que revisa o decide incluye siempre `NEGOCIOS_VER`: lo agrega
    `createRoleSchema`.
  - Las observaciones se ven en cada documento, no en el historial.
  - Cambiar el nombre o la dirección también invalida lo que se tenía abierto.
- **Agregado al revisar**: migración `20270102000200_consulta_de_negocios`, con `NEGOCIO_CONSULTADO` y
  `NEGOCIOS_CONSULTADOS`, que se anotan antes de entregar los datos. Un negocio que nunca envió documentos no aparece. El
  dueño ve el resultado de cada documento solo cuando el agente termina.
- **Pruebas**: las del personal usan una base aparte. El recorrido simula las respuestas y no crea cuentas internas.

## Historial y bloqueo (fase 6)

- **Dos historiales**: `GET /staff-activity` en identidad y `GET /reviews-activity` en organizaciones, con `HISTORIAL_VER`,
  20 por página. Cada servicio lee solo su base; organizaciones pide los nombres a identidad (`STAFF_ACTIVITY`).
- **Filtros** (decididos por Anthony el 2026-12-27): `role` o `level`, `person`, `action`, `from` y `to`; en negocios,
  también `country`, `division` y `city`. `onlyChanges=true` deja fuera entrar, salir y consultar (`VIEW_ACTIONS`). El
  cargo se compara con las fechas de `usuario_rol`; organizaciones las pide a identidad con
  `POST /internal/users/staff-roles`, que solo da identificadores y fechas. El lugar es el actual del negocio. En "Cuentas"
  no hay país porque las cuentas internas no tienen uno: llega con los módulos R11 y R13.
- **Textos**: las listas de acciones están en `packages/contracts` (`identity/activity.ts`) y una prueba de la web falla si
  alguna no tiene texto. Un código sin texto no se muestra tal cual.
- **Clientes**: `POST /customers/search` (el correo en el cuerpo), `/customers/{id}/block` y `/unblock`, con
  `CLIENTES_BLOQUEAR`. Solo cuentas externas: una interna responde 404. Bloquear usa la `version` de lo que se abrió (409
  `VERSION_CONFLICT`) y revoca las sesiones. Cuántos negocios tiene lo responde
  `GET /api/organizations/customers/{id}/companies`.
- **Entrar**: con la contraseña correcta, una cuenta bloqueada recibe 403 `ACCOUNT_BLOCKED`; con una incorrecta, la
  respuesta de siempre tras verificar la contraseña una vez, como cualquier otra.
- **Base**: en identidad no hizo falta migrar. En organizaciones, `20270103000100_historial_consultado`.
- **Decidido al programar**:
  - El historial muestra además sobre quién o sobre qué negocio fue la acción (nombre, nunca correo).
  - Incluye lo que hicieron las cuentas internas, también entrar y salir, y lo hecho con el comando del servidor.
  - Desbloquear no pide motivo.
  - Si la cuenta cambió desde que se abrió, la confirmación se cierra: la acción contraria siempre pide empezar de nuevo.
  - Una fecha del historial se consulta solo completa y entre 2000 y 2099, porque cada consulta queda registrada.
  - La limpieza diaria no cambió (T345): identidad ya borraba las activaciones vencidas y organizaciones, desde la
    fase 4, los archivos sin fila.

## Pantallas

| Ruta | Quién | Contenido |
|---|---|---|
| `/activar` | Persona nueva | Elegir la contraseña. El enlace llega en el fragmento, como las invitaciones de R2 |
| `/interno` | Interno | Resumen y lo que su rol permite |
| `/interno/cuentas` | Administrador general | Lista, crear, roles, desactivar y generar otro enlace |
| `/interno/roles` | Administrador general | Lista de roles, crear, cambiar, permisos con casillas, desactivar y reactivar |
| `/interno/clientes` | Administrador general | Buscar por correo exacto, bloquear y desbloquear |
| `/interno/historial` | Administrador general | Pestañas "Cuentas" y "Negocios", con filtros |
| `/interno/negocios` | Agente y gerente | Negocios por revisar o por decidir |
| `/interno/negocios/:id` | Agente y gerente | Datos, documentos, observaciones y decisión |
| `/interno/textos-legales` | Administrador general | Versiones, editor con botones, vista previa, guardar y publicar |
| `/negocios/:id/verificacion` | Propietario | Documentos, estado e historial |

Usan el diseño actual (R2, plan.md, "Pantallas").

## Constitution Check

| Principio | Cómo se cumple |
|---|---|
| I y II | Especificación con CU, RF y HU; seis fases que se pueden mostrar por separado |
| III. Un solo dueño | Cuentas y permisos en `identidad`; documentos y decisiones en `proveedores` |
| IV. PostgreSQL decide | Último administrador, activación de un solo uso y decisión sobre la versión vista |
| V. Seguridad | Permisos en el servidor en cada acción; sesión interna de 8 horas; sin contraseñas por defecto |
| VI. Pruebas | Concurrencia en FR-010 y FR-024; una prueba por cada fila de la tabla de permisos |
| VII. Contratos | OpenAPI y Zod; los cambios en `verify` y `me` solo agregan campos |
| VIII. Varios países | Textos en archivos de idioma; documentos exigidos según país y tipo de contribuyente |
| IX. Privacidad | Aviso 0.3, archivos y motivos cifrados, y registro de quién vio cada documento |

**Controles de nivel 2 de ASVS que quedan pendientes**

| Tema | Cuándo |
|---|---|
| Segundo factor para cuentas internas | R5; obligatorio antes de aceptar usuarios reales |
| Análisis de virus en los archivos | Antes de aceptar usuarios reales. Mientras tanto, los PDF solo se descargan |
| Plazo de conservación de los documentos | Antes de aceptar usuarios reales |

**Memoria**: se mantienen 384 MB en `svc-identity` y 256 MB en `svc-organizations`, que atiende como máximo dos subidas a la
vez. Los documentos se entregan por trozos: la memoria no depende de cuántos se descargan (ADR 0010).

**Respaldo**: el volumen de archivos se suma a la guía de respaldo (T079 de R1).
