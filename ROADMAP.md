# Hoja de ruta: marketplace básico en Ecuador

Primera versión completa: registrarse, publicar un espacio, buscarlo, reservarlo con pago simulado
y recibir la confirmación. Cada fila tendrá su propia especificación en `specs/`.

**Estados**: planned · in-progress · done

| ID | Módulo | Resultado | Incluye | Queda fuera | Depende de | Estado | Especificación |
|---|---|---|---|---|---|---|---|
| R1 | Identidad | Registrarse, entrar, salir y corregir los datos propios | CU-O-001, consentimientos y la base técnica del proyecto | Cuentas internas (CU-O-002), permisos detallados, recuperación de contraseña, confirmación de correo, segundo factor | — | in-progress | [001-user-accounts](specs/001-user-accounts/spec.md) |
| R2 | Organizaciones y ubicación | Indicar país, provincia y ciudad; registrar una empresa, invitar a su equipo y registrar sus establecimientos | CU-O-003 y verificación básica de CU-O-004; país, provincia y ciudad de la persona | Evaluación y suspensión de proveedores; reservar a nombre de la empresa (R4) | R1 | in-progress | [002-organizations-locations](specs/002-organizations-locations/spec.md) |
| R2B | Administración interna | Crear cuentas internas con roles y permisos, y aprobar los negocios que quieren publicar | CU-O-002, documentos y verificación de CU-O-004, CU-T-014 | Evaluar proveedores (CU-T-013), comisiones (CU-T-015), roles de otros departamentos | R2 | in-progress | [003-internal-admin](specs/003-internal-admin/spec.md) |
| R3 | Catálogo | Publicar espacios y recursos con foto, precio y horario, y llevar su inventario | CU-O-005 a CU-O-009 | Buscador completo (R4); planificación, utilización y capacidad ociosa (CU-T-008, CU-T-016 y CU-E-006), después de R4 | R2B | planned | — |
| R4 | Reservaciones | Buscar, cotizar y reservar sin reservas dobles | CU-O-010, CU-O-011, CU-O-012, CU-O-013, CU-O-015a, pago simulado | Cambios y cancelaciones | R3 | planned | — |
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

## Máquinas virtuales (al final)

Decidido el 2026-12-27: todo se programa y se prueba primero en el PC principal, con Docker. Las tres máquinas virtuales
de la constitución se montan cuando el proyecto esté terminado: VM 1 aplicaciones, VM 2 Redis y VM 3 PostgreSQL. Hasta
entonces quedan en espera T078 y T079 de R1 y T222 de R2 (`compose.vm.yaml`, TLS hacia PostgreSQL y medición en la VM 1).

## Decisiones pendientes

- **R3**: decidir si SpaceGlobal también publicará espacios propios. Propuesta: registrarla como un negocio más.
- **R3**: la geolocalización de los establecimientos que pide RF-O-003 queda pendiente. En R2, la ubicación es
  país, provincia, ciudad y dirección. Decidido el 2026-12-24.
- **R3**: barra fina de progreso (3 px) arriba de la página, que avance al cambiar de pantalla y termine al cargar. Se
  hace con el catálogo, cuando haya búsquedas que tarden; hoy el cambio es casi inmediato. Las tarjetas del catálogo
  usan las siluetas de carga de `components/ui/skeleton.tsx`. Pedido el 2026-12-24.

## Antes de aceptar usuarios reales

- Descargar y eliminar los datos de la cuenta.
- Plazos de conservación y plan ante filtraciones.
- Segundo factor opcional por correo, código de 6 dígitos (R5). OWASP ASVS 5.0.0, requisito 6.3.3, pide que sea
  obligatorio en el nivel 2; queda anotado como excepción.
- Revisión legal de los términos y del aviso de privacidad.
