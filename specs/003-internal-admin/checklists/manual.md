# Comprobaciones a mano (T348)

Con tres personas, con datos inventados, en la base local. Sin marcar: se hacen en el PC.
Antes: `docker compose up -d --build`.

## Una por historia

- [ ] US1 · Cada persona interna entra y ve en el panel solo las secciones de su rol; un cliente que abre `/interno` ve
      "página no encontrada".
- [ ] US2 · El administrador crea una cuenta interna, entrega el enlace, la persona lo activa y entra. Desactivarla le
      cierra la sesión.
- [ ] US3 · El propietario sube sus documentos y los envía a revisión.
- [ ] US4 · El agente acepta u observa cada documento y termina; el gerente aprueba, suspende y reactiva; el propietario
      ve el resultado sin el nombre de quien lo hizo.
- [ ] US5 · En Historial, las pestañas "Cuentas" y "Negocios" muestran nombres y acciones en español; filtrar por persona,
      acción y fechas. No aparecen correos, enlaces ni el texto de los motivos. Aparece que se vio el historial.
- [ ] US6 · En Clientes, buscar por el correo de una cuenta inventada, bloquearla con la sesión abierta en otro navegador:
      la siguiente acción la saca. Con la contraseña correcta ve que está bloqueada; con una incorrecta, el mensaje de
      siempre. Desbloquear y volver a entrar. Buscar el correo de una cuenta interna dice que no hay ninguna.
- [ ] US7 · El administrador crea un rol, lo da, le quita un permiso y la persona deja de verlo desde la siguiente acción.
- [ ] US8 · El administrador publica un texto legal inventado (no se puede deshacer en esa base) y al entrar se pide.

## Tiempos

- [ ] SC-001 · Crear una cuenta interna y entregar su enlace: menos de 2 minutos. Tiempo: ______
- [ ] SC-002 · Enviar los documentos con ellos ya listos: menos de 5 minutos. Tiempo: ______
