// R2B T325 a T327: documentos de un negocio (spec 003, historia 3; FR-015 a FR-024). Todo es inventado.
import { randomUUID } from 'node:crypto';
import { readdir, readFile, utimes, writeFile } from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import request from 'supertest';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { CompanyCrypto } from '../src/companies/company-crypto.js';
import { CleanupService } from '../src/infrastructure/persistence/cleanup.service.js';
import { sampleJpg, samplePdf, samplePng } from '../src/test-support/sample-files.js';
import { appClient, companyBody, fakeRuc, ORIGIN, startCompaniesApp } from './companies-app.js';
import { connectAs, integrationConfig } from './support.js';

type Documents = {
  status: string;
  version: number;
  canSubmit: boolean;
  documents: Array<{ type: string; canUpload: boolean; file?: Record<string, unknown> }>;
};

describe('documentos de un negocio', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  let dir: string;
  beforeAll(async () => {
    const config = integrationConfig();
    dir = config.documentsDir;
    ctx = await startCompaniesApp({ documentsDir: dir, filesKey: config.filesKey });
  });
  afterAll(async () => {
    await ctx.close();
  });

  const base = () => {
    const { port } = ctx.app.getHttpServer().address() as { port: number };
    return `http://127.0.0.1:${port}`;
  };

  /** Una persona con su negocio y las operaciones de documentos. */
  const business = async (overrides: Record<string, unknown> = {}) => {
    const person = ctx.person();
    ctx.stub.users.set(person.userId, { userId: person.userId, name: 'Ana Pérez' });
    const res = await person.register(companyBody(overrides));
    expect(res.status).toBe(201);
    const id = (res.body as { id: string }).id;
    return { person, id, company: res.body as { version: number }, ...actions(person.userId, id) };
  };

  const cookieOf = (userId: string) => {
    const [token] = [...ctx.stub.sessions].find(([, s]) => s.userId === userId) as [string, unknown];
    return `__Host-sg_session=${token}`;
  };

  const actions = (userId: string, id: string) => {
    const cookie = () => cookieOf(userId);
    return {
      cookie,
      documents: () => request(base()).get(`/companies/${id}/documents`).set('Cookie', cookie()),
      upload: (type: string, content: Buffer, contentType = 'application/octet-stream') =>
        request(base())
          .put(`/companies/${id}/documents/${type}`)
          .set('Cookie', cookie())
          .set('Origin', ORIGIN)
          .set('Content-Type', contentType)
          .send(content),
      view: (type: string) =>
        request(base())
          .get(`/companies/${id}/documents/${type}`)
          .set('Cookie', cookie())
          .buffer(true)
          .parse((r, done) => {
            const chunks: Buffer[] = [];
            r.on('data', (c: Buffer) => chunks.push(c));
            r.on('end', () => done(null, Buffer.concat(chunks)));
          }),
      submit: (version: number) =>
        request(base())
          .post(`/companies/${id}/verification/submit`)
          .set('Cookie', cookie())
          .set('Origin', ORIGIN)
          .send({ version }),
    };
  };

  type Business = Awaited<ReturnType<typeof business>>;
  const list = async (b: Business) => (await b.documents()).body as Documents;
  const uploadAll = async (b: Business) => {
    for (const type of ['RUC', 'APPOINTMENT', 'REPRESENTATIVE_ID']) {
      expect((await b.upload(type, samplePdf(type))).status).toBe(200);
    }
    return list(b);
  };

  /** Lo que hará la fase 5, escrito directamente en la base. */
  const sql = async (query: string, values: unknown[]) => {
    const db = await appClient();
    try {
      return (await db.query(query, values)).rows as Array<Record<string, unknown>>;
    } finally {
      await db.end();
    }
  };
  /** Deja el expediente en un estado cualquiera, sin recorrer las transiciones (solo el superusuario puede). */
  const setStatus = async (id: string, status: string) => {
    const connection = await connectAs(inject('db').superuser, 'sg_organizations');
    if (!connection.ok) throw new Error(connection.message);
    try {
      await connection.client.query('SET session_replication_role = replica');
      await connection.client.query('UPDATE proveedores.expediente SET estado = $2 WHERE empresa_id = $1', [id, status]);
    } finally {
      await connection.client.end();
    }
  };
  const rows = (id: string) =>
    sql(
      `SELECT d.id, d.tipo, d.estado, d.archivo_id, d.enviado_en FROM proveedores.documento_proveedor d
         JOIN proveedores.expediente e ON e.id = d.expediente_id WHERE e.empresa_id = $1 ORDER BY d.cargado_en`,
      [id],
    );
  const stored = async () => (await readdir(dir)).filter((n) => n !== '.tmp');

  it('pide los documentos según el tipo de contribuyente', async () => {
    const types = async (overrides: Record<string, unknown>) => {
      const b = await business(overrides);
      return (await list(b)).documents.map((d) => d.type);
    };
    expect(await types({})).toEqual(['RUC', 'APPOINTMENT', 'REPRESENTATIVE_ID']);
    expect(await types({ taxpayerType: 'PUBLIC_ENTITY', taxId: `176${fakeRuc().slice(3)}` })).toEqual([
      'RUC',
      'DESIGNATION',
      'AUTHORITY_ID',
    ]);
  });

  it('sube, muestra y descarga un documento, que en el disco no se puede leer', async () => {
    const b = await business();
    const start = await list(b);
    expect(start).toMatchObject({ status: 'PENDING', canSubmit: false });
    expect(start.documents.every((d) => d.canUpload && !d.file)).toBe(true);

    const png = samplePng();
    const res = await b.upload('RUC', png);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.body as Documents;
    expect(body.version).toBe(start.version + 1);
    expect(body.documents[0]?.file).toEqual({
      format: 'PNG',
      size: png.length,
      uploadedAt: expect.any(String) as string,
      state: 'UPLOADED',
    });

    const [row] = await rows(b.id);
    expect((await readFile(path.join(dir, row?.['archivo_id'] as string))).includes(png.subarray(0, 8))).toBe(false);

    const view = await b.view('RUC');
    expect(view.status).toBe(200);
    expect(view.body).toEqual(png);
    expect(view.headers['content-type']).toBe('image/png');
    expect(view.headers['content-disposition']).toBe('inline; filename="documento-ruc.png"');
    expect(view.headers['x-content-type-options']).toBe('nosniff');
    expect(view.headers['cache-control']).toBe('no-store');

    await b.upload('APPOINTMENT', samplePdf());
    expect((await b.view('APPOINTMENT')).headers['content-disposition']).toMatch(/^attachment/);
    expect((await b.view('REPRESENTATIVE_ID')).status).toBe(404);
  });

  it('rechaza por el contenido y el tamaño, sin perder el documento anterior', async () => {
    const b = await business();
    const good = sampleJpg();
    await b.upload('RUC', good);
    const files = await stored();
    const attempt = async (content: Buffer, status: number, code: string) => {
      const res = await b.upload('RUC', content);
      expect([res.status, (res.body as { code: string }).code]).toEqual([status, code]);
    };
    await attempt(Buffer.from('solo texto llamado cedula.pdf'), 400, 'DOCUMENT_TYPE_NOT_ALLOWED');
    await attempt(samplePdf().subarray(0, 30), 400, 'DOCUMENT_DAMAGED');
    await attempt(Buffer.alloc(0), 400, 'DOCUMENT_TYPE_NOT_ALLOWED');
    await attempt(Buffer.concat([samplePdf(), Buffer.alloc(5 * 1024 * 1024)]), 413, 'DOCUMENT_TOO_LARGE');
    expect((await b.upload('RUC', good, 'image/jpeg')).status).toBe(415);
    expect((await b.view('RUC')).body).toEqual(good);
    expect(await stored()).toEqual(files);
  });

  it('si se rechaza antes de leer el archivo, espera a recibirlo: la respuesta llega siempre', async () => {
    const b = await business();
    const total = 5 * 1024 * 1024 + 1;
    const outcome = await new Promise<string>((resolve) => {
      const req = http.request(`${base()}/companies/${b.id}/documents/RUC`, {
        method: 'PUT',
        headers: {
          Cookie: b.cookie(),
          Origin: ORIGIN,
          'Content-Type': 'application/octet-stream',
          'Content-Length': total,
          Connection: 'close',
        },
      });
      let status: number | undefined;
      let sent = false;
      req.on('response', (res) => {
        status = res.statusCode;
        res.resume();
        res.on('end', () => resolve(`${status ?? ''} ${sent ? 'con el archivo completo' : 'antes de tiempo'}`));
      });
      req.on('error', (error: NodeJS.ErrnoException) => resolve(error.code ?? 'error'));
      // Una conexión lenta: la primera mitad, una pausa y el resto.
      req.write(Buffer.alloc(total - 1024));
      setTimeout(() => {
        sent = true;
        req.end(Buffer.alloc(1024));
      }, 700);
    });
    expect(outcome).toBe('413 con el archivo completo');
  });

  it('una subida cortada no deja nada y conserva el documento anterior', async () => {
    const b = await business();
    await b.upload('RUC', samplePng());
    const before = await list(b);
    const files = await stored();
    await new Promise<void>((resolve) => {
      const req = http.request(`${base()}/companies/${b.id}/documents/RUC`, {
        method: 'PUT',
        headers: { Cookie: b.cookie(), Origin: ORIGIN, 'Content-Type': 'application/octet-stream', 'Content-Length': 5000 },
      });
      req.on('error', () => undefined);
      req.write(samplePdf());
      setTimeout(() => {
        req.destroy();
        setTimeout(resolve, 200);
      }, 200);
    });
    expect(await list(b)).toEqual(before);
    expect(await stored()).toEqual(files);
    // El turno quedó libre.
    expect((await b.upload('RUC', samplePdf())).status).toBe(200);
  });

  it('reemplazar un borrador borra el anterior', async () => {
    const b = await business();
    await b.upload('RUC', samplePng());
    const [first] = await rows(b.id);
    await b.upload('RUC', sampleJpg());
    const after = await rows(b.id);
    expect(after).toHaveLength(1);
    expect(after[0]?.['archivo_id']).not.toBe(first?.['archivo_id']);
    expect(await stored()).not.toContain(first?.['archivo_id']);
  });

  it('un miembro ve el estado, no los documentos; otra persona no ve nada', async () => {
    const b = await business();
    await b.upload('RUC', samplePdf());
    const member = ctx.person();
    await sql('INSERT INTO organizacion.miembro (empresa_id, usuario_id, papel) VALUES ($1, $2, $3)', [
      b.id,
      member.userId,
      'MIEMBRO',
    ]);
    const asMember = actions(member.userId, b.id);
    expect((await member.verification(b.id)).body).toEqual({ status: 'PENDING', explanation: 'VERIFICATION_PENDING' });
    for (const res of [
      await asMember.documents(),
      await asMember.view('RUC'),
      await asMember.upload('RUC', samplePdf()),
      await asMember.submit(1),
    ]) {
      expect(res.status).toBe(403);
    }
    const other = actions(ctx.person().userId, b.id);
    for (const res of [
      await other.documents(),
      await other.view('RUC'),
      await other.upload('RUC', samplePdf()),
      await other.submit(1),
    ]) {
      expect(res.status).toBe(404);
    }
    expect((await request(base()).get(`/companies/${b.id}/documents`)).status).toBe(401);
    expect((await b.upload('PASSPORT', samplePdf())).body).toMatchObject({ code: 'DOCUMENT_NOT_REQUIRED' });
    expect((await b.upload('NADA', samplePdf())).status).toBe(404);
  });

  it('sin haber visto el aviso de privacidad no se guarda nada', async () => {
    const b = await business();
    ctx.stub.withoutNotice.add(b.person.userId);
    const res = await b.upload('RUC', samplePdf());
    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ code: 'PRIVACY_NOTICE_NOT_SHOWN' });
    expect(await rows(b.id)).toEqual([]);
    ctx.stub.withoutNotice.delete(b.person.userId);
    expect((await b.upload('RUC', samplePdf())).status).toBe(200);
  });

  it('envía a revisión solo con todo cargado y con lo que se tenía a la vista', async () => {
    const b = await business();
    await b.upload('RUC', samplePdf());
    const partial = await list(b);
    expect((await b.submit(partial.version)).body).toMatchObject({ code: 'DOCUMENTS_MISSING' });
    const complete = await uploadAll(b);
    expect(complete.canSubmit).toBe(true);
    expect((await b.submit(complete.version - 1)).body).toMatchObject({ code: 'VERSION_CONFLICT' });

    const res = await b.submit(complete.version);
    expect(res.status).toBe(200);
    const sent = res.body as Documents;
    expect(sent).toMatchObject({ status: 'IN_REVIEW', canSubmit: false });
    expect(sent.documents.map((d) => [d.canUpload, d.file?.['state']])).toEqual(Array(3).fill([false, 'SENT']));
    expect((await b.upload('RUC', samplePdf())).body).toMatchObject({ code: 'DOCUMENTS_LOCKED' });
    expect((await b.submit(sent.version)).body).toMatchObject({ code: 'DOCUMENTS_LOCKED' });
    const history = (await b.person.verification(b.id)).body as { status: string; history: unknown[] };
    expect(history.status).toBe('IN_REVIEW');
    expect(history.history[0]).toMatchObject({ responsible: 'USER', reason: 'DOCUMENTOS_ENVIADOS' });
    // Ni el servicio puede borrar lo enviado.
    await expect(sql('DELETE FROM proveedores.documento_proveedor WHERE id = $1', [(await rows(b.id))[0]?.['id']])).rejects.toThrow();
  });

  it('con observaciones se cambia solo lo observado y se ve el motivo', async () => {
    const b = await business();
    await b.submit((await uploadAll(b)).version);
    const reason = ctx.app.get(CompanyCrypto).encrypt('La foto está borrosa', 'documento.observacion');
    await sql(
      `UPDATE proveedores.documento_proveedor SET estado = 'OBSERVADO', observacion_cifrada = $2 WHERE id = $1`,
      [(await rows(b.id))[0]?.['id'], Buffer.from(reason)],
    );
    await setStatus(b.id, 'CON_OBSERVACIONES');

    const observed = await list(b);
    expect(observed.documents.map((d) => d.canUpload)).toEqual([true, false, false]);
    expect(observed.documents[0]?.file).toMatchObject({ state: 'OBSERVED', observation: 'La foto está borrosa' });
    expect(observed.canSubmit).toBe(false);
    expect((await b.upload('APPOINTMENT', samplePdf())).body).toMatchObject({ code: 'DOCUMENTS_LOCKED' });

    const replaced = (await b.upload('RUC', samplePng())).body as Documents;
    expect(replaced.canSubmit).toBe(true);
    // El observado se conserva como constancia.
    expect((await rows(b.id)).map((r) => r['estado']).sort()).toEqual(['CARGADO', 'ENVIADO', 'ENVIADO', 'REEMPLAZADO']);
    expect((await b.submit(replaced.version)).body).toMatchObject({ status: 'IN_REVIEW' });
  });

  it('tras un rechazo hay que cambiar al menos un documento', async () => {
    const b = await business();
    await b.submit((await uploadAll(b)).version);
    await setStatus(b.id, 'RECHAZADA');
    const rejected = await list(b);
    expect(rejected).toMatchObject({ status: 'REJECTED', canSubmit: false });
    expect((await b.submit(rejected.version)).body).toMatchObject({ code: 'DOCUMENTS_MISSING' });
    const changed = (await b.upload('RUC', sampleJpg())).body as Documents;
    expect(changed.canSubmit).toBe(true);
    expect((await b.submit(changed.version)).status).toBe(200);
  });

  it('corregir el RUC vuelve a pendiente y hay que enviar los documentos otra vez', async () => {
    const b = await business();
    await b.submit((await uploadAll(b)).version);
    await setStatus(b.id, 'VERIFICADA');
    expect((await b.person.update(b.id, { version: b.company.version, taxId: fakeRuc() })).status).toBe(200);
    const after = await list(b);
    expect(after).toMatchObject({ status: 'PENDING', canSubmit: false });
    expect(after.documents.every((d) => !d.file && d.canUpload)).toBe(true);
    expect((await rows(b.id)).map((r) => r['estado'])).toEqual(Array(3).fill('REEMPLAZADO'));
  });

  it('cambiar el tipo después de enviar vuelve a pendiente; antes, solo cambia la lista', async () => {
    const sent = await business();
    await sent.submit((await uploadAll(sent)).version);
    // El mismo RUC vale para una sociedad privada y para un extranjero sin cédula: solo cambia el tipo.
    const change = { taxpayerType: 'FOREIGNER_WITHOUT_ID_CARD' };
    expect((await sent.person.update(sent.id, { version: sent.company.version, ...change })).status).toBe(200);
    expect(await list(sent)).toMatchObject({ status: 'PENDING' });
    const history = (await sent.person.verification(sent.id)).body as { history: unknown[] };
    expect(history.history[0]).toMatchObject({ reason: 'TIPO_CORREGIDO' });

    const draft = await business();
    await draft.upload('APPOINTMENT', samplePdf());
    const [old] = await rows(draft.id);
    const res = await draft.person.update(draft.id, { version: draft.company.version, ...change });
    expect(res.status).toBe(200);
    expect((await list(draft)).documents.map((d) => d.type)).toEqual(['RUC', 'PASSPORT']);
    expect(await rows(draft.id)).toEqual([]);
    expect(await stored()).not.toContain(old?.['archivo_id']);
  });

  it('un negocio suspendido sigue suspendido al corregir el RUC y no admite cargas', async () => {
    const b = await business();
    await setStatus(b.id, 'SUSPENDIDA');
    expect((await b.person.update(b.id, { version: b.company.version, taxId: fakeRuc() })).status).toBe(200);
    expect(await list(b)).toMatchObject({ status: 'SUSPENDED' });
    expect((await b.upload('RUC', samplePdf())).body).toMatchObject({ code: 'DOCUMENTS_LOCKED' });
  });

  it('atiende dos cargas a la vez y a la tercera le pide esperar', async () => {
    const holders = await Promise.all([business(), business()]);
    const third = await business();
    const open = holders.map((b) => {
      const content = samplePdf();
      const req = http.request(`${base()}/companies/${b.id}/documents/RUC`, {
        method: 'PUT',
        headers: {
          Cookie: b.cookie(),
          Origin: ORIGIN,
          'Content-Type': 'application/octet-stream',
          'Content-Length': content.length,
        },
      });
      const done = new Promise<number>((resolve) => req.on('response', (r) => resolve(r.resume().statusCode as number)));
      req.write(content.subarray(0, 10));
      return { done, finish: () => req.end(content.subarray(10)) };
    });
    await new Promise((resolve) => setTimeout(resolve, 500));
    const busy = await third.upload('RUC', samplePdf());
    expect([busy.status, busy.headers['retry-after']]).toEqual([503, '5']);
    open.forEach((o) => o.finish());
    expect(await Promise.all(open.map((o) => o.done))).toEqual([200, 200]);
    expect((await third.upload('RUC', samplePdf())).status).toBe(200);
  });

  it('muchas descargas lentas a la vez no llenan la memoria, y cortarlas no deja nada abierto', async () => {
    const b = await business();
    const content = Buffer.concat([samplePdf(), Buffer.alloc(4 * 1024 * 1024), samplePdf()]);
    expect((await b.upload('RUC', content)).status).toBe(200);
    // Solo lo que sigue en uso: en un PC cargado Node tarda en soltar los trozos ya enviados, y eso no es lo que se mide.
    setFlagsFromString('--expose-gc');
    const collect = runInNewContext('gc') as () => void;
    const inUse = async () => {
      // Los trozos se sueltan aparte, un momento después de la limpieza: hace falta más de una.
      for (let i = 0; i < 3; i += 1) {
        collect();
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return process.memoryUsage().arrayBuffers;
    };
    const before = await inUse();
    // Quien descarga recibe el comienzo y deja de leer.
    const slow = await Promise.all(
      Array.from(
        { length: 20 },
        () =>
          new Promise<http.IncomingMessage>((resolve, reject) => {
            http
              .get(`${base()}/companies/${b.id}/documents/RUC`, { headers: { Cookie: b.cookie() }, agent: false }, resolve)
              .on('error', reject);
          }),
      ),
    );
    try {
      expect(slow.map((res) => res.headers['content-length'])).toEqual(slow.map(() => String(content.length)));
      await new Promise((resolve) => setTimeout(resolve, 500));
      // Por trozos son unos 4 MB; con el archivo entero en memoria, entre 37 y 57.
      expect((await inUse()) - before).toBeLessThan(20 * 1024 * 1024);
    } finally {
      // Si algo falla, una descarga abierta no deja cerrar la aplicación.
      for (const res of slow) res.destroy();
    }
    expect((await b.view('RUC')).body).toEqual(content);
  });

  it('limita a 30 cargas por cuenta en 24 horas, aunque se rechacen', async () => {
    const b = await business();
    await sql(
      `INSERT INTO organizacion.intento_limitado (usuario_id, accion)
         SELECT $1, 'CARGA_DOCUMENTO' FROM generate_series(1, 29)`,
      [b.person.userId],
    );
    expect((await b.upload('RUC', Buffer.from('texto'))).status).toBe(400);
    const res = await b.upload('RUC', samplePdf());
    expect(res.status).toBe(429);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
  });

  it('la limpieza borra solo los archivos sin registro de hace más de una hora', async () => {
    const b = await business();
    await b.upload('RUC', samplePdf());
    const [kept] = await rows(b.id);
    const orphan = randomUUID();
    const recent = randomUUID();
    await writeFile(path.join(dir, orphan), 'x');
    await writeFile(path.join(dir, recent), 'x');
    const old = new Date(Date.now() - 2 * 3600_000);
    await utimes(path.join(dir, orphan), old, old);
    await utimes(path.join(dir, kept?.['archivo_id'] as string), old, old);
    expect((await ctx.app.get(CleanupService).runOnce()).orphanFiles).toBe(1);
    const files = await stored();
    expect(files).toContain(recent);
    expect(files).toContain(kept?.['archivo_id']);
    expect(files).not.toContain(orphan);
  });

  it('en los registros no aparece el contenido ni el motivo, y la base no lo guarda legible', async () => {
    const b = await business();
    await b.upload('RUC', samplePdf('CONTENIDO-SECRETO-INVENTADO'));
    expect(ctx.logs()).not.toContain('CONTENIDO-SECRETO');
    const db = inject('db');
    const su = await connectAs(db.superuser, 'sg_organizations');
    if (!su.ok) throw new Error(su.code);
    const dump = await su.client.query('SELECT d::text AS fila FROM proveedores.documento_proveedor d');
    await su.client.end();
    expect(JSON.stringify(dump.rows)).not.toContain('CONTENIDO');
  });
});
