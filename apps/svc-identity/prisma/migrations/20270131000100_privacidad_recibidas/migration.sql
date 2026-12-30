-- R4 fase 8 (spec 005, "Privacidad"): qué ve el negocio que ofrece y que quienes administran un negocio ven quién
-- reservó a su nombre (esto ya pasa desde la fase 7). Como las anteriores: la versión sigue a la más alta que haya y
-- la sección se agrega al texto vigente. Sin cambios desde el panel, el resultado es prisma/legal/es/privacidad.md.
DO $migracion$
DECLARE
  anterior record;
  nueva text;
  texto text;
  lugar integer;
  seccion constant text := $seccion$### Quién ve tus reservas

Cuando tu reserva se confirma, quienes administran el negocio que ofrece lo reservado ven tu nombre y tu correo, el
día, el horario, la cantidad y el precio; tu teléfono no. Si reservaste a nombre de un negocio, ven también el nombre
público de ese negocio. Lo que guardas sin pagar no les muestra quién eres.

Si reservas a nombre de un negocio, quienes administran ese negocio ven que fuiste tú quien reservó, con tu nombre, la
reserva y, cuando está confirmada, la dirección del lugar. Cada consulta de tu nombre o tu correo queda registrada.
$seccion$;
BEGIN
  SELECT "version", "contenido" INTO STRICT anterior
    FROM "identidad"."documento_legal"
   WHERE "tipo" = 'PRIVACIDAD' AND "idioma" = 'es' AND "vigente_desde" <= now()
   ORDER BY "vigente_desde" DESC, "id"
   LIMIT 1;

  SELECT split_part("version", '.', 1) || '.' || (split_part("version", '.', 2)::integer + 1) INTO STRICT nueva
    FROM "identidad"."documento_legal"
   WHERE "tipo" = 'PRIVACIDAD'
   ORDER BY split_part("version", '.', 1)::integer DESC, split_part("version", '.', 2)::integer DESC
   LIMIT 1;

  texto := replace(anterior."contenido", 'Borrador ' || anterior."version", 'Borrador ' || nueva);
  lugar := position(E'\n## 2.' IN texto);
  IF lugar > 0 THEN
    texto := substr(texto, 1, lugar - 1) || E'\n' || seccion || substr(texto, lugar);
  ELSE
    texto := rtrim(texto, E'\n') || E'\n\n' || seccion;
  END IF;

  INSERT INTO "identidad"."documento_legal" ("tipo", "version", "idioma", "contenido", "es_borrador", "vigente_desde")
  VALUES ('PRIVACIDAD', nueva, 'es', texto, true, now());
END $migracion$;
