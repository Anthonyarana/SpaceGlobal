# Hoja de ruta: marketplace básico en Ecuador

Primera versión completa: registrarse, publicar un espacio, buscarlo, reservarlo con pago simulado
y recibir la confirmación. Cada fila tendrá su propia especificación en `specs/`.

**Estados**: planned · in-progress · done

| ID | Módulo | Resultado | Incluye | Queda fuera | Depende de | Estado | Especificación |
|---|---|---|---|---|---|---|---|
| R1 | Identidad | Registrarse, entrar, salir y corregir los datos propios | CU-O-001, consentimientos y la base técnica del proyecto | Cuentas internas (CU-O-002), permisos detallados, recuperación de contraseña, confirmación de correo, segundo factor | — | in-progress | [001-user-accounts](specs/001-user-accounts/spec.md) |
| R2 | Organizaciones y ubicación | Indicar país, provincia y ciudad; registrar una empresa, invitar a su equipo y registrar sus establecimientos | CU-O-003 y verificación básica de CU-O-004; país, provincia y ciudad de la persona | Evaluación y suspensión de proveedores; reservar a nombre de la empresa (R4) | R1 | in-progress | [002-organizations-locations](specs/002-organizations-locations/spec.md) |
| R3 | Catálogo | Publicar un espacio con foto, precio y horario | CU-O-005, CU-O-007, CU-O-009 | Inventario, equipos y personal | R2 | planned | — |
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

## Decisiones pendientes

- **R3**: el modelo guarda la tarifa base en el esquema `precios`, de `svc-commercial`, que aún no
  existe en esta fase. Hay que decidir quién guarda el precio al publicar.
- **R3**: especificar la revisión de documentos de la empresa y quién la hace, antes de publicar (RN-010,
  RF-O-004). Hasta entonces ninguna empresa queda verificada. Decidido el 2026-12-24.
- **R3**: la geolocalización de los establecimientos que pide RF-O-003 queda pendiente. En R2, la ubicación es
  país, provincia, ciudad y dirección. Decidido el 2026-12-24.
- **R3**: decidir qué papel de la empresa (administradora o miembro) puede publicar espacios.
- **R3**: barra fina de progreso (3 px) arriba de la página, que avance al cambiar de pantalla y termine al cargar. Se
  hace con el catálogo, cuando haya búsquedas que tarden; hoy el cambio es casi inmediato. Las tarjetas del catálogo
  usan las siluetas de carga de `components/ui/skeleton.tsx`. Pedido el 2026-12-24.

## Antes de aceptar usuarios reales

- Descargar y eliminar los datos de la cuenta.
- Plazos de conservación y plan ante filtraciones.
- Segundo factor opcional por correo, código de 6 dígitos (R5). OWASP ASVS 5.0.0, requisito 6.3.3, pide que sea
  obligatorio en el nivel 2; queda anotado como excepción.
- Revisión legal de los términos y del aviso de privacidad.
