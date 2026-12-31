# Hoja de ruta: marketplace básico en Ecuador

Primera versión completa: registrarse, publicar un espacio, buscarlo, reservarlo con pago simulado
y recibir la confirmación. Cada fila tendrá su propia especificación en `specs/`.

**Estados**: planned · in-progress · done

| ID | Módulo | Resultado | Incluye | Queda fuera | Depende de | Estado | Especificación |
|---|---|---|---|---|---|---|---|
| R1 | Identidad | Registrarse, entrar, salir y corregir los datos propios | CU-O-001, consentimientos y la base técnica del proyecto | Cuentas internas (CU-O-002), permisos detallados, recuperación de contraseña, confirmación de correo, segundo factor | — | in-progress | [001-user-accounts](specs/001-user-accounts/spec.md) |
| R2 | Organizaciones y ubicación | Indicar país, provincia y ciudad; registrar una empresa, invitar a su equipo y registrar sus establecimientos | CU-O-003 y verificación básica de CU-O-004; país, provincia y ciudad de la persona | Evaluación y suspensión de proveedores; reservar a nombre de la empresa (R4) | R1 | in-progress | [002-organizations-locations](specs/002-organizations-locations/spec.md) |
| R2B | Administración interna | Crear cuentas internas con roles y permisos, y aprobar los negocios que quieren publicar | CU-O-002, documentos y verificación de CU-O-004, CU-T-014 | Evaluar proveedores (CU-T-013), comisiones (CU-T-015), roles de otros departamentos | R2 | in-progress | [003-internal-admin](specs/003-internal-admin/spec.md) |
| R3 | Catálogo | Publicar espacios y recursos con foto, precio y horario, y llevar su inventario | CU-O-005 a CU-O-009 | Buscador completo (R4); planificación, utilización y capacidad ociosa (CU-T-008, CU-T-016 y CU-E-006), después de R4 | R2B | in-progress | [004-catalog](specs/004-catalog/spec.md) |
| R4 | Reservaciones | Buscar, cotizar y reservar sin reservas dobles | CU-O-010, CU-O-011, CU-O-012, CU-O-013, CU-O-015a, pago simulado | Cambios y cancelaciones | R3 | in-progress | [005-reservations](specs/005-reservations/spec.md) |
| R5 | Notificaciones | Recibir la confirmación por correo | CU-O-036, solo correo; confirmación del correo de la cuenta, recuperación de contraseña y segundo factor por correo | SMS y push | R4 | planned | — |

## Empresas y ubicación (R2)

Decidido el 2026-12-24. Tendrá su propia especificación.

1. La cuenta siempre es de una persona. La empresa se agrega después y es opcional.
2. Una persona puede pertenecer a varias empresas, y una empresa puede tener varias personas, cada una con su cuenta.
3. Una misma empresa puede ofrecer y también alquilar. Reservar a su nombre llega en R4 (CU-O-013).
4. Al crear la cuenta se elige el país (obligatorio); la provincia y la ciudad son opcionales. Para la empresa y
   sus establecimientos, las tres son obligatorias, con la dirección.
5. Cada lista depende de la anterior, y la segunda se llama como en cada país: provincia, departamento o estado.
6. Se empieza solo con Ecuador, preparado para agregar otros países.
7. La verificación de la empresa en R2 es solo automática: RUC con estructura válida y no repetido. La empresa
   queda "pendiente", con el historial listo para los demás estados. Una empresa pendiente podrá alquilar (R4),
   pero no publicar.

## Segundo factor (R5)

Decidido el 2026-12-23. Tendrá su propia especificación.

1. Es opcional: cada persona lo activa o desactiva en su cuenta.
2. Con el segundo factor activo, la contraseña correcta todavía no da acceso.
3. El sistema envía al correo un código de 6 dígitos.
4. La persona escribe el código y entonces entra.

Requiere que el correo de la cuenta esté confirmado, algo que también llega en R5.

## Publicidad (sin fecha)

No se envía ni se pide permiso todavía. Cuando se planifique, la autorización irá aparte, desmarcada y se podrá
retirar en cualquier momento (constitución, principio IX, regla 2).

## Catálogo (R3)

Decidido el 2026-12-25. Tendrá su propia especificación.

1. Publica y pone precios solo quien administra el negocio, y el negocio debe estar verificado (R2B).
2. Se cobra por hora y en dólares, solo en Ecuador. Cada precio guarda su moneda.
3. El precio base se guarda por ahora en el catálogo. Pasará a `svc-commercial`, dueño del esquema `precios`, cuando
   lleguen las promociones y los precios dinámicos.
4. Cada espacio tiene de 1 a 10 fotos.
5. La cancelación es flexible, moderada o estricta. Las condiciones de cada una se definen en la especificación.
6. Los horarios y bloqueos nacen en `svc-reservations`, que R4 completa con las reservas.
7. Los reportes tácticos y estratégicos se hacen después de R4, porque miden uso y demanda.
8. **Se alquila lo que la gente usa durante una reunión o un evento**: espacios, equipos, mobiliario, personal técnico y
   logística. Las herramientas de trabajo (taladros, escaleras) quedan fuera: el personal técnico lleva las suyas.
   Decidido el 2026-12-26. Se aparta del RF-O-006 del documento de arquitectura, que las incluye y debe corregirse.
9. SpaceGlobal no publica por aparte: si tiene espacios, se registra como un negocio más. Decidido el 2026-12-27.

## Reservaciones (R4)

Decidido el 2026-12-28. Detalle en [005-reservations](specs/005-reservations/spec.md).
**Programada y comprobada en el PC el 2026-12-30.** Falta que el equipo mida a mano el tiempo de una reserva (SC-004) con el
[guion de pruebas](docs/guion-de-pruebas.md).

1. La reserva se confirma sola si el horario está libre: el negocio no tiene que aceptarla.
2. El descuento de hora ociosa va en R4 y lo pone el negocio: qué días y horas, y cuánto.
3. Sin recargo por alta demanda: el precio publicado es siempre el máximo que se paga.
4. El horario se guarda 15 minutos mientras la persona termina de reservar y pagar.
5. Una reserva es de un solo recurso. Juntar sala, sillas y técnico llega con R10.
6. Anticipación mínima: la elige el negocio, de 2 horas a 7 días; 24 horas si no la cambia.
7. Tiempo libre entre reservas para limpiar o preparar: lo elige el negocio, de 0 a 2 horas; no se cobra ni se puede
   reservar.
8. A nombre de un negocio reservan sus administradoras y los miembros que ellas autoricen.

Al escribir la especificación: hasta 90 días en el futuro; descuento del 5 al 50 %, uno por oferta; comisión anotada del
10 %; nadie reserva lo de su propio negocio; al suspender un negocio se anulan sus reservas futuras; no se bloquea, da de
baja ni archiva lo reservado; el negocio ve nombre y correo, solo sus administradoras; favoritos y el operador interno de
reservas quedan fuera.

## Mapa completo de módulos

Decidido el 2026-12-27, después de comparar los 79 casos de uso con lo hecho. Son 24: 6 grandes y 18 de apoyo. La primera
versión son solo R1, R2, R2B, R3, R4 y R5. Las etapas y el orden son una propuesta por revisar con el equipo.

| Módulo | Etapa | Casos de uso |
|---|---|---|
| R3B Moderación de publicaciones | 2. Ganar dinero | No estaba en el documento |
| R4B Cambios y cancelaciones | 2 | O-014, O-015b, T-009 |
| R4C Panel del negocio | 2 | No estaba |
| R4D Mensajes entre cliente y negocio | 2 | No estaba |
| R6 Reseñas y reputación | 2 | O-028, T-013 |
| **R7 Ganancias: pagos y comisiones** | 2 | O-020, O-021, T-010, T-015, E-003, E-007, E-008 |
| R7B Pagos a negocios y reembolsos | 2 | O-023, O-024, T-011 |
| R7C Facturas y cuadre de cuentas | 2 | O-022, O-025, T-012 |
| R7D Destacados y promociones | 2 | O-035, T-004, T-005, T-006, E-004 |
| R8 Atención al cliente | 2 | O-026, O-027, T-019 a T-021 |
| R9 Entregas y mantenimiento | 3. Crecer | O-029 a O-032, T-017 |
| **R10 Eventos completos** | 3 | O-016 a O-019 |
| R11 Personal de SpaceGlobal | 3 | O-033, O-034, T-018 |
| R12 Reportes de ocupación | 3 | T-007, T-008, T-016, E-005, E-006 |
| R13 Dirección y países | 4. Dirigir | O-040, T-001 a T-003, E-001, E-002, E-011, E-012 |
| R14 Tecnología y calidad de datos | 4 | O-037 a O-039, T-022 a T-024, E-009, E-010 |
| R15 Privacidad y riesgo | 4 | E-013, E-014 |
| R16 Puesta en marcha | 5. Al terminar | Máquinas virtuales, copias y vigilancia |

**Posibles, sin decidir**: reservas especiales (última hora, nocturnas, repetidas), espacios propios, mapa y Google
Calendar, contratos con empresas y venta de entradas. La **app móvil** se hará después de terminar la web.

## Ganancias (R7 y R7D)

Propuesto a Anthony el 2026-12-27, a partir de ARCH-05. Se confirma al especificar cada módulo.

1. La base es una comisión de cada alquiler de otros negocios (5 a 20 %). Publicar es gratis y no hay suscripciones.
2. **R4 debe guardar en cada reserva el porcentaje de comisión vigente**: después no se puede reconstruir.
3. **Destacados** (idea de Anthony): un negocio paga para salir arriba. Máximo 3 por ciudad y categoría, siempre con la
   etiqueta "Destacado", solo si cumplen lo buscado y a precio fijo por días.
4. Debajo, el orden es por estrellas y alquileres cumplidos. Pagar nunca cambia las estrellas.
5. Las reseñas (R6) van antes que los destacados.

## Fotos de perfil

Decidido el 2026-12-27: no van en R2B. Reutilizan la subida de fotos del catálogo.

- Con R3: logo del negocio e iniciales en la cuenta. Con R4 o R4D: foto de perfil opcional, que la persona puede quitar.
- Las cuentas internas usan solo iniciales, y el historial no muestra fotos.
- Antes de pedirla, el aviso de privacidad debe explicarla.

## Máquinas virtuales (al final)

Decidido el 2026-12-27: todo se programa y se prueba primero en el PC principal, con Docker. Las tres máquinas virtuales
de la constitución se montan cuando el proyecto esté terminado: VM 1 aplicaciones, VM 2 Redis y VM 3 PostgreSQL. Hasta
entonces quedan en espera T078 y T079 de R1 y T222 de R2 (`compose.vm.yaml`, TLS hacia PostgreSQL y medición en la VM 1).

## Diseño de la web

Aprobado el 2026-12-27 para todos los módulos: [docs/design/README.md](docs/design/README.md), con el logo (una S dentro de
una G). El estilo base se aplica en un commit propio antes de la fase 7 de R3 (T451), y cada módulo nuevo lo sigue. La barra
fina de progreso ya está hecha (T407); las tarjetas del catálogo usarán siluetas de carga. Otros países y monedas llegan con
R13.

## Decisiones pendientes

- **Inventario (R3)**: poder recuperar unidades dadas de baja por error, con su mismo código. Hoy un ajuste crea unidades
  nuevas y el código anterior no se reutiliza. No exige cambiar la base. Mejora anotada el 2026-12-27; no frena R3.
- **Reservas recibidas**: mostrar al negocio qué unidad exacta le reservaron y en qué establecimiento. Mejora anotada el
  2026-12-30; no frena R4.
- **R3**: la geolocalización de los establecimientos que pide RF-O-003 queda pendiente. En R2, la ubicación es
  país, provincia, ciudad y dirección. Decidido el 2026-12-24.
- **Favoritos**: están en el diseño aprobado, pero ningún módulo los incluye (fuera de R4). Hasta entonces la web no los
  muestra. El descuento de hora ociosa va en R4 y no habrá recargo por alta demanda (2026-12-28).

## Antes de aceptar usuarios reales

- Cambios y cancelaciones (R4B): sin ellos, quien se equivoca al reservar no tiene salida y el horario queda ocupado.
- Moderación de publicaciones (R3B): sin ella, quitar una sola foto indebida obliga a suspender al negocio entero.
- Descargar y eliminar los datos de la cuenta.
- Plazos de conservación y plan ante filtraciones.
- Segundo factor opcional por correo, código de 6 dígitos (R5). OWASP ASVS 5.0.0, requisito 6.3.3, pide que sea
  obligatorio en el nivel 2; queda anotado como excepción.
- Revisión legal de los términos y del aviso de privacidad.
