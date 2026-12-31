# Guion de pruebas: módulos R1 a R4

Para probar a mano todo lo construido hasta ahora, en orden y en tu propia computadora. Cada módulo usa lo que dejaste
hecho en el anterior, así que **no te saltes ninguno**.

| Módulo | Qué vas a probar |
|---|---|
| Preparación | Instalar y encender la página |
| R1 | Cuentas de las personas |
| R2 | Negocios, locales y equipo |
| R2B | Panel interno y administrador general |
| R3 | Publicar en el catálogo |
| R4 | Buscar, reservar y pagar (simulado) |
| Final | Suspender un negocio y dejar todo ordenado |

**Tres reglas**

- Usa **solo datos inventados**: ni nombres, ni cédulas, ni documentos, ni fotos de personas reales.
- El pago es **simulado**. Nunca se pide una tarjeta; si algo te la pide, anótalo como error grave.
- Marca cada paso con ✅ o ❌. Si algo falla, sigue con el siguiente y anótalo como dice «Cómo reportar un error».

## Preparación

### Qué necesitas

- Windows con **Docker Desktop** abierto, **Git** y **Node.js 24**.
- Dos navegadores, por ejemplo Chrome y Edge.
- Tres imágenes JPG o PNG sin personas, de menos de 5 MB. Sirve cualquier foto de una mesa, una silla o un paisaje.

### Instalar (solo la primera vez)

Abre PowerShell **como administrador** y ejecuta esto una vez:

```powershell
corepack enable
```

Ciérralo, abre PowerShell normal y ejecuta, cambiando `DIRECCION` por la dirección del repositorio en GitHub:

```powershell
git clone -b 005-reservations DIRECCION SpaceGlobal
cd SpaceGlobal
pnpm install
pnpm secrets:dev
docker compose config --services | ForEach-Object { docker compose build $_ }
docker compose up -d
Start-Sleep 90
node scripts\check-containers.mjs
```

- `-b 005-reservations` es necesario: en `main` todavía no están los módulos.
- Las imágenes se construyen de una en una para no trabar la computadora. La primera vez es lo que más demora.
- La última orden debe mostrar **`bien`** en todas las líneas.
- `pnpm secrets:dev` crea claves propias de tu computadora. **No le pidas las suyas a nadie ni compartas las tuyas** (la
  carpeta `.secrets`).

Abre `https://localhost`. El navegador avisará que el certificado no es de confianza; es normal porque es local. Elige
«Configuración avanzada» y continúa.

### Encender y apagar otro día

```powershell
docker compose start      # encender
docker compose stop       # apagar
```

❌ **Nunca** uses `docker compose down -v`: borra todos tus datos.

### Los personajes

Cada uno necesita su propia ventana, para tener varias sesiones abiertas a la vez.

| Personaje | Quién es | Ventana | Correo |
|---|---|---|---|
| **Luis** | Cliente que reserva | Chrome normal | `luis@ejemplo.com` |
| **Olga** | Dueña del negocio | Chrome incógnito | `olga@ejemplo.com` |
| **Marta** | Miembro del equipo de Olga | Edge InPrivate | `marta@ejemplo.com` |
| **Ada** y **Rosa** | Personal de SpaceGlobal | Edge normal, una a la vez | `ada@ejemplo.com` y `rosa@ejemplo.com` |

Contraseña para todos: `caballo correcto batería grapa`. No se envía ningún correo: los correos llegan en el módulo R5.

## R1: Cuentas

En la ventana de **Luis**.

| # | Qué hacer | Qué debe pasar | ✅/❌ |
|-----|-------------------------------|------------------------|------|
| 1.1 | «Crear una cuenta» con los datos de Luis y la contraseña `corta123` | Te dice que debe tener al menos 12 caracteres | |
| 1.2 | Pon la contraseña correcta, elige Ecuador, declara que tienes 18 años y marca «Acepto los términos» | Se abre el texto, y solo deja aceptar al llegar al final | |
| 1.3 | «Crear cuenta» | Aparece «¿Qué quieres hacer primero?» | |
| 1.4 | «Mi cuenta» → «Corregir mis datos»: agrega el teléfono `+593991234567` y guarda | «Se guardaron tus datos.» | |
| 1.5 | Mira «Mis consentimientos» | Están los términos, el aviso de privacidad y la mayoría de edad, con fecha | |
| 1.6 | «Cerrar sesión» y luego escribe `https://localhost/cuenta` | Te lleva a iniciar sesión | |
| 1.7 | Intenta crear otra cuenta con `luis@ejemplo.com` | «Ya existe una cuenta con ese correo.» | |
| 1.8 | Entra como Luis en su ventana y también en otro navegador. En la primera: «Seguridad» → cambia la contraseña por `caballo correcto batería grapa 2` | La otra sesión se cierra al recargar. Desde ahora Luis usa la nueva | |
| 1.9 | En el otro navegador (Edge): crea la cuenta `bloqueo@ejemplo.com`, cierra la sesión y falla su contraseña **5 veces**. Después usa la correcta | Tampoco entra: queda pausada 15 minutos | |

## R2: Negocios y equipo

En la ventana de **Olga**, salvo que diga otra cosa.

| # | Qué hacer | Qué debe pasar | ✅/❌ |
|-----|-------------------------------|------------------------|------|
| 2.1 | Crea la cuenta de Olga y elige «Ofrecer mis espacios o servicios» | Se abre «Registrar mi negocio» | |
| 2.2 | Nombre `Salones Prueba`, tipo «Sociedad privada», RUC `1791234567001`, provincia Pichincha. En ciudad escribe `quito`, elige la que sale, pon una dirección inventada y «Registrar negocio» | El negocio queda «Pendiente de verificación» | |
| 2.3 | Como **Luis**: «Mis negocios» → «Registrar mi negocio» con el mismo RUC | «Ese RUC ya está registrado…» y no se crea | |
| 2.4 | «Establecimientos» → «Registrar establecimiento»: `Sede Norte`, Quito, dirección `Calle Secreta 45` | «Se guardó Sede Norte.» | |
| 2.5 | «Equipo» → crea un enlace para un **Miembro** y cópialo | El enlace se muestra una sola vez | |
| 2.6 | Como **Marta**: abre el enlace, «Crear cuenta» y «Aceptar invitación» | Entra a `Salones Prueba` | |
| 2.7 | Como **Marta**: abre «Equipo» | Ve los nombres, pero no puede invitar ni ver correos | |
| 2.8 | Como **Luis**: abre el mismo enlace, que ya se usó | «Esta invitación no está disponible.» | |
| 2.9 | Como Olga: «Equipo» → «Salir del negocio» | No la deja: es la única que administra | |

## R2B: Panel interno

Primero se crea la primera cuenta interna. En PowerShell, dentro de la carpeta `SpaceGlobal`:

```powershell
docker compose exec svc-identity node dist/commands/create-first-admin.js --nombre "Ada Admin" --correo ada@ejemplo.com
```

Sale un enlace que sirve una sola vez. Ábrelo en la ventana del personal. **No lo mandes en capturas.**

| # | Quién | Qué hacer | Qué debe pasar | ✅/❌ |
|-----|------|---------------------------|----------------------|------|
| 3.1 | Ada | Abre el enlace, elige su contraseña y entra | Ve el «Panel interno» con el rol Administrador general | |
| 3.2 | Luis | Escribe `https://localhost/interno` | «Página no encontrada» | |
| 3.3 | Ada | «Cuentas internas» → «Crear cuenta»: `Rosa Revisora`, `rosa@ejemplo.com`, roles **Agente de incorporación** y **Gerente de proveedores**. Copia el enlace | Se crea la cuenta y el enlace se muestra una sola vez | |
| 3.4 | Ada | «Clientes»: busca `marta@ejemplo.com` y «Bloquear cuenta» con un motivo | «Se bloqueó la cuenta…» | |
| 3.5 | Marta | Recarga la página e intenta entrar | La sacó, y dice que su cuenta está bloqueada | |
| 3.6 | Ada | «Desbloquear cuenta» y luego cierra la sesión | Marta puede volver a entrar | |
| 3.7 | Rosa | Abre su enlace, elige su contraseña y entra | Solo ve «Negocios», no las cuentas ni los clientes | |
| 3.8 | Olga | En su negocio, «Verificación»: sube una imagen cualquiera en cada uno de los 3 documentos y «Enviar a revisión» | «Enviaste tus documentos. Ahora están en revisión.» | |
| 3.9 | Rosa | «Negocios» → abre el de Olga. Acepta 2 documentos y en el otro elige «Observar» con el texto `La foto está borrosa`. «Terminar la revisión» | «Revisión terminada.» | |
| 3.10 | Olga | Recarga «Verificación» | Ve la observación, sin el nombre de Rosa, y solo puede cambiar ese documento | |
| 3.11 | Olga | Reemplaza ese documento y envía otra vez | Vuelve a quedar en revisión | |
| 3.12 | Rosa | Acepta el documento, «Terminar la revisión», «Aprobar» y «Sí, aprobar» | «Negocio aprobado.» | |
| 3.13 | Olga | Abre los datos de su negocio | Dice «Verificado» | |

### Lo que solo hace el administrador general

Las cuentas, los roles y los textos legales solo los maneja **Ada**. En la ventana del personal, cierra la sesión de Rosa y
entra con Ada.

| # | Quién | Qué hacer | Qué debe pasar | ✅/❌ |
|-----|------|---------------------------|----------------------|------|
| 3.14 | Ada | «Roles» → «Crear rol»: `Revisor de prueba`, nivel Operativo, permiso «Ver el historial interno» | «Se creó el rol Revisor de prueba.» El rol de administrador general no se puede cambiar | |
| 3.15 | Ada | «Cuentas internas» → Rosa → «Cambiar roles»: marca también `Revisor de prueba` y guarda | «Se guardaron los roles de Rosa Revisora.» | |
| 3.16 | Rosa | Cierra la sesión de Ada y entra con Rosa | Ahora ve también «Historial» | |
| 3.17 | Ada | Vuelve a entrar. «Cuentas internas» → Rosa → «Desactivar», con un motivo. Cierra la sesión e intenta entrar con Rosa | Rosa no puede entrar | |
| 3.18 | Ada | «Cuentas internas» → Rosa → «Reactivar» | Rosa vuelve a entrar con su misma contraseña | |
| 3.19 | Ada | «Roles» → `Revisor de prueba` → «Desactivar» | Ya no se puede dar a nadie más, pero no se borra | |
| 3.20 | Ada | «Textos legales» → «Editar los términos»: agrega al final `Este es un texto de prueba.` y «Guardar borrador» | «Borrador guardado. Nadie más lo ve todavía.» | |
| 3.21 | Ada | «Publicar» y «Sí, publicar» | Se publica una versión nueva, que no se puede deshacer | |
| 3.22 | Luis | Recarga su página | «Los términos cambiaron»: tiene que leerlos y aceptarlos para seguir | |

Desde el paso 3.21, a cada cliente se le pedirá lo mismo una vez. Es normal: acepta y continúa.

## R3: Catálogo

En la ventana de **Olga**, salvo que diga otra cosa. En 4.3 a 4.6 usa un cronómetro: publicar un espacio debería tomar
menos de **5 minutos**.

| # | Qué hacer | Qué debe pasar | ✅/❌ |
|-----|-------------------------------|------------------------|------|
| 4.1 | «Datos del negocio» → «Elegir nombre público»: `Salones Olga` | «Se guardó el nombre público.» | |
| 4.2 | «Elegir logo», una imagen y «Guardar logo» | «Se guardó el logo.» | |
| 4.3 | «Mis recursos» → «Registrar un espacio»: Sala, Sede Norte, nombre `Sala A`, una descripción, aforo 8 y **una foto** | Se guarda en borrador | |
| 4.4 | Abajo, en «Oferta»: título `Sala Prueba`, precio `10`, cancelación Flexible y «Publicar» | No publica todavía: falta guardar un horario | |
| 4.5 | En «Horario semanal»: «Abierto siempre» y «Guardar horario» | «Horario guardado.» | |
| 4.6 | Marca «Ofrecer descuento en unas horas»: `30` %, los **7 días**, de 14:00 a 16:00. «Publicar» | «La oferta está publicada.» Anota el tiempo | |
| 4.7 | «Mis recursos» → «Registrar equipo, mobiliario, servicio o personal»: Mobiliario, Sillas, Sede Norte, `Silla blanca`, 50 unidades y **una foto** | Se guarda en borrador, con 50 unidades y un código para cada una | |
| 4.8 | En «Registrar un movimiento»: Baja, 2 unidades, motivo Daño, «Revisar» y «Guardar movimiento» | Pasa de 50 a 48 y queda en el historial | |
| 4.9 | En una ventana **sin sesión**: abre `https://localhost` y entra a `Sala Prueba` | Se ve sin cuenta. **No** aparecen la dirección, el RUC, `Sede Norte` ni `Salones Prueba` | |
| 4.10 | Repite 4.9 con la ventana muy angosta, como un celular | Todo se lee y nada se sale de lado | |

## R4: Reservas

Elige una fecha **dentro de 3 días** y úsala en todo este módulo.

| # | Quién | Qué hacer | Qué debe pasar | ✅/❌ |
|-----|------|---------------------------|----------------------|------|
| 5.1 | Olga | «Datos del negocio» → «Reglas para reservar»: anticipación `4` horas, tiempo libre 30 minutos. Guarda | «Se guardaron las reglas.» | |
| 5.2 | Luis | **Pon el cronómetro.** En el inicio busca: ciudad Quito, tu fecha, de 13:00 a 15:00 | Sale `Sala Prueba` con **$17,00 en total por 2 horas** (una hora a $10 y otra con 30 % menos) | |
| 5.3 | Luis | Ábrela y toca «Reservar» | «Tu horario está guardado», con 15 minutos en cuenta regresiva | |
| 5.4 | Luis | «Revisar y pagar», acepta las reglas y «Pagar $17,00 (simulado)» | «Tu reserva está confirmada.» **Para el cronómetro: menos de 3 minutos.** Anota el tiempo | |
| 5.5 | Luis | Mira la reserva confirmada | Ahora sí aparece `Calle Secreta 45`, que antes de pagar no salía | |
| 5.6 | Marta | Copia la dirección de la página de Luis y ábrela | «No encontramos esa reserva» | |
| 5.7 | Marta | Abre `Sala Prueba` y elige tu fecha | De 13:00 a 15:00 sale «Ocupada», sin decir quién reservó | |
| 5.8 | Olga | Abre su oferta desde el catálogo, elige una hora libre y «Reservar» | «No puedes reservar lo que ofrece tu propio negocio.» | |
| 5.9 | Olga | «Datos del negocio» | «Reservas recibidas» dice **1 nueva** | |
| 5.10 | Olga | «Ver reservas recibidas» y abre la de Luis | Ve su nombre y su correo. Al volver ya no sale como nueva | |
| 5.11 | Olga | En `Sala A`, «Bloqueos»: tu fecha, de 14:00 a 14:30, Mantenimiento | «No se bloqueó nada» y muestra la reserva que estorba | |
| 5.12 | Luis | «Mis negocios» → registra `Eventos Luis` (Sociedad privada, RUC `1797654321001`) y ponle nombre público | Queda pendiente, y aun así puede reservar | |
| 5.13 | Luis | En `Sala Prueba`: «¿Quién reserva?» → `Eventos Luis`, tu fecha, de 18:00 a 19:00, «Reservar» y «Revisar y pagar» | Dice que va a nombre de `Eventos Luis` | |
| 5.14 | Luis | Acepta las reglas y toca «Simular un pago rechazado» una vez | Dice que sigue guardado y que puede intentar otra vez | |
| 5.15 | Luis | Sigue hasta completar **10** rechazos | «Van 10 pagos simulados rechazados…» y ya no hay botón de pagar | |
| 5.16 | Luis | Vuelve cuando se acaben los 15 minutos | Esa reserva sale «Vencida» y la hora vuelve a estar libre | |
| 5.17 | Luis | Repite 5.2 a 5.5 en otra hora, con la ventana muy angosta | Todo se lee y nada se sale de lado | |

## Final: suspender y ordenar

| # | Quién | Qué hacer | Qué debe pasar | ✅/❌ |
|-----|------|---------------------------|----------------------|------|
| 6.1 | Rosa | «Negocios», estado «Verificado», abre el de Olga y toca «Suspender» | Antes de confirmar dice cuántas reservas se anularán | |
| 6.2 | Rosa | Escribe un motivo y «Suspender el negocio» | «Negocio suspendido.» | |
| 6.3 | Luis | Espera medio minuto y abre su reserva confirmada | «El negocio no está disponible» y se devuelve todo: $17,00 (simulado) | |
| 6.4 | Sin sesión | Busca `Sala Prueba` | Ya no aparece | |
| 6.5 | Rosa | «Reactivar», con un motivo | «Negocio reactivado.» La reserva anulada **no** revive | |
| 6.6 | Olga | En `Sala A`, «Pausar» | Deja de verse en el catálogo | |
| 6.7 | Ada | Entra y abre «Historial», pestañas «Cuentas» y «Negocios» | Se ve quién hizo cada cambio y no aparecen correos | |

## Cómo reportar un error

Un error por mensaje, con esto:

```text
Paso: 5.4
Qué hice:
Qué esperaba:
Qué pasó:
Navegador y si era celular o computadora:
Hora aproximada:
Captura: (sin contraseñas ni enlaces de activación o invitación)
```

**Antes de reportar, revisa si es uno de estos casos normales**

| Lo que ves | Por qué |
|---|---|
| Aviso de certificado al abrir la página | El certificado es local |
| «Hubo demasiados intentos» | Es una protección. Espera los minutos que indica |
| «Ya guardaste 10 horarios en la última hora» | Ese es el límite por persona |
| «Ese horario empieza demasiado pronto» | El negocio pide anticipación: usa una fecha más lejana |
| No llega ningún correo | Los correos son del módulo R5, que aún no existe |
| No hay botón para cancelar una reserva | Cancelar y cambiar reservas es de un módulo posterior |
| La página no abre | Mira `docker compose ps`. Si algo no está `healthy`, reinicia Docker Desktop y usa `docker compose start` |

## Resultados

| Quién probó | Fecha | Publicar un espacio (menos de 5 min) | Reservar (menos de 3 min) | Pasos con ❌ |
|---|---|---|---|---|
| | | | | |
| | | | | |
| | | | | |
