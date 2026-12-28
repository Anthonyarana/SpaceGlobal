# Diseño de la web

Aprobado por Anthony el 2026-12-27. Vale para todos los módulos. Las muestras navegables están en
`Claude outputs/traspaso/diseno/` (catálogo y 50 pantallas de 23 módulos) y usan datos inventados.

## Reglas

| Tema | Regla |
|---|---|
| Logo | `logo.svg`: una S dentro de una G. Al lado, "SpaceGlobal 360". También es el icono de la pestaña |
| Letra | Figtree, servida por la propia web (`@fontsource-variable/figtree`). Reemplaza a Plus Jakarta Sans |
| Colores | Petróleo `#0b5f6b` en botones y lo elegido; oscuro `#0a3a44` en el panel interno; celeste `#a3dde5` en franjas |
| Amarillo | `#ffcb2e` solo para horas con descuento o casi vacías, y en la S del logo. Nunca en botones ni en estrellas |
| Formas | Tarjetas y fotos con esquinas de 20 px, botones de 12 px, filtros y buscador en píldora |
| Fotos | Las del negocio, casi cuadradas en las listas. Pequeña (480 px) en listas y grande (1600 px) en la página |
| Tablas | En celular, cada fila pasa a ser una ficha con sus etiquetas. Sin desplazamiento lateral, salvo agendas y mapas de horas |
| Estados | Siempre icono y texto, no solo color |

## Guía visual: el artefacto R4

Decidido por Anthony el 2026-12-28 para que toda la web se vea igual. Los diseños nuevos y las pantallas ya programadas
se comparan con el artefacto "SG360 R4 Reservaciones". En la web, las piezas compartidas ya siguen ese estilo:

| Pieza | Dónde está |
|---|---|
| Etiqueta de estado, con icono, texto y color | `components/ui/badge.tsx`. Verde solo si ya está bien; celeste si espera; rojo si hay que corregir |
| "Volver a…", encima del título | `components/ui/back-link.tsx` |
| Botones: relleno petróleo, o borde y letra petróleo | `components/ui/button.tsx` |
| Campos de 54 px, con su nombre en 15 px y seminegrita | `components/forms/` |
| Títulos de página | 26 px en celular y 32 px en pantallas anchas |

No repetir a mano esas piezas en una pantalla nueva. Lo que el artefacto marca "Por decidir" no se programa hasta decidirlo.

## Tres cabeceras

| Parte | Cómo se distingue |
|---|---|
| Cliente | Logo, buscador en píldora, avisos y cuenta |
| Mi negocio | Menú a la izquierda; en celular, una fila que se desliza |
| Panel interno | Igual, en petróleo oscuro. Solo iniciales, sin fotos |

## Mientras carga

- Siluetas con el tamaño final, para que nada salte. La leyenda y los filtros se ven desde el inicio.
- Cada foto guarda su lugar y muestra una silueta hasta que llega. Si falla, dice "Foto no disponible".
- Línea fina de 3 px arriba al cambiar de pantalla o de filtro (`RouteProgress`, ya hecha en la fase 1 de R3).

## Pantalla principal (R3, fase 7)

De arriba hacia abajo: logo y buscador, categorías (Todo, Salas, Oficinas, Auditorios, Equipos, Mobiliario, Personal y
Logística; sin Herramientas), cantidad de opciones, y tarjetas de 4 columnas. Debajo, el gráfico de horas y las ciudades.

Lo que la muestra enseña y **no** entra en la fase 7:

| Pieza | Cuándo |
|---|---|
| Buscador en píldora (decidido el 2026-12-28: en la fase 7 solo se filtra por categoría) | R4 |
| Cantidad de opciones y sección de ciudades | Con la búsqueda de R4 |
| Buscar por fecha, hora y personas; franja de horas de cada tarjeta; vista Agenda | R4 |
| Descuentos, "Solo horario ocioso" y "Alta demanda" | Sin módulo todavía. Se decide al planear R4 |
| Favoritos (corazón) | Sin módulo todavía. Se decide al planear R4 |
| Otros países y monedas | R13. Cada precio ya guarda su moneda |

No mostrar en la web real botones que todavía no hacen nada, ni descuentos inventados fuera del ejemplo señalado.

## Qué no copiar de las muestras

Son una guía visual. El código de la web sigue siendo React con sus componentes, textos en archivos de idioma y WCAG 2.2 AA.
Los precios, porcentajes, plazos y nombres son inventados: cada módulo define los suyos en su especificación.
