# R4: lista para probar a mano

Para probar todos los módulos en orden, desde cero, está el [guion de pruebas](../../docs/guion-de-pruebas.md).

Con la web levantada en `https://localhost` y datos inventados. Necesitas dos navegadores (o una ventana privada): uno con
tu cuenta de negocio verificado, con una sala publicada, y otro con una cuenta de cliente.

| # | Qué hacer (como cliente, salvo que diga otra cosa) | Qué debes ver |
|---|---|---|
| 1 | **Pon un cronómetro.** Sin buscar nada antes: busca por ciudad, fecha y horas, abre la sala, «Reservar», acepta las reglas y «Pagar» | Reserva confirmada en **menos de 3 minutos** (SC-004). Anota el tiempo |
| 2 | Mira la reserva confirmada | La dirección exacta y el historial; antes de pagar, la dirección no salía |
| 3 | Guarda otro horario y toca «Simular un pago rechazado» | Dice que fue rechazado, que sigue guardado y que puedes intentar otra vez |
| 4 | Toca el rechazo hasta completar **10** | «Van 10 pagos simulados rechazados…», sin botón de pagar. Al acabarse los 15 minutos se suelta |
| 5 | Como negocio: «Ver reservas recibidas» | Aparece la del paso 1 como nueva, con nombre y correo de quien reservó |
| 6 | Como negocio: intenta bloquear la hora del paso 1 | No deja y dice cuál estorba |
| 7 | En «Mis reservas» de otra cuenta | No aparece nada del paso 1 |
| 8 | En el celular, o con la ventana angosta, repite 1 y 2 | Se lee todo sin desplazarse de lado |
| 9 | Al terminar, como negocio: pausa la oferta de prueba | Ya no sale al buscar |
