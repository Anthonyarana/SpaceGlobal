-- R4 6B (spec 005, "Privacidad"): qué ve el negocio de quien reserva, qué se guarda y el acceso a la dirección.
-- Como la anterior: la versión sigue a la más alta que haya (desde el panel se pudo publicar otra) y la sección se
-- agrega al texto vigente, sin perder lo escrito. Sin cambios desde el panel, el resultado es prisma/legal/es/privacidad.md.
DO $migracion$
DECLARE
  anterior record;
  nueva text;
  texto text;
  lugar integer;
  seccion constant text := $seccion$### Cuando reservas

El negocio que ofrece lo que reservas podrá ver tu nombre y tu correo para atenderte; tu teléfono no. Guardamos tus
reservas, su historial y el texto de las condiciones que aceptaste, y no se borran. La dirección exacta del lugar
solo la ves con tu reserva confirmada o completada, y queda registrado cada vez que se consulta. El pago es
simulado: no se pide tarjeta ni ningún dato de pago.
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
