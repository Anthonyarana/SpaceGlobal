# Copia de la base local

## Hacer una copia

Con Docker Desktop abierto y sin usar la web mientras corre:

```powershell
pnpm db:backup
```

El script (`scripts/backup-db.mjs`):

| Paso | Qué hace |
|---|---|
| 1 | Cuenta las filas de cada tabla y saca la copia completa con `pg_dumpall` a `out/respaldo/sg-AAAAMMDD-HHMMSS.sql` |
| 2 | Crea un PostgreSQL temporal, sin red y con un volumen propio (`spaceglobal-prueba-copia-…`), y restaura ahí la copia |
| 3 | Compara: las mismas bases y el mismo número de filas en cada tabla. Luego borra el contenedor y el volumen temporales |

Hasta el final la copia se llama `….sql.sin-comprobar`: si se corta, no uses ese archivo y bórralo. Termina en «Copia
comprobada» o en «FALLÓ» con el motivo. Si la base cambia mientras se copia, borra esa copia y pide
repetir.

## Qué tiene y qué no

| Tiene | No tiene |
|---|---|
| Todas las bases (también `sg_finance`, con los cobros simulados), con sus datos y los usuarios de PostgreSQL | Los archivos de documentos, logos y fotos (volúmenes `documentos` y `fotos`) |
| Datos cifrados y huellas (no las claves) de contraseñas | Las claves de `.secrets/`: sin ellas los datos cifrados no se pueden leer |

**La copia no se comparte ni se sube a ningún lado.** `out/` está fuera de Git y de las imágenes de Docker.

## Recuperar

El script solo lee la base real y no restaura sobre ella. Si algún día hay que recuperar datos, **no borres `pgdata` ni
uses `docker compose down -v`**: se restaura en un volumen nuevo y se revisa antes de cambiar nada.
