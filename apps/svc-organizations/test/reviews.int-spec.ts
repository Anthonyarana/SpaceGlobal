// R2B T332 y T333: revisión y decisión sobre un negocio (spec 003, historia 4; FR-018 a FR-025). Todo es inventado.
// Cada prueba usa su propio negocio y solo mira lo suyo: no depende de las demás.
import { activityListSchema, reviewDetailSchema, reviewListSchema, reviewSummarySchema, type ReviewDetail } from '@spaceglobal/contracts';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { samplePdf } from '../src/test-support/sample-files.js';
import { companyBody, fakeRuc, ORIGIN, startCompaniesApp } from './companies-app.js';
import { connectAs } from './support.js';

const TYPES = ['RUC', 'APPOINTMENT', 'REPRESENTATIVE_ID'];
const NOTE = 'La foto del nombramiento está borrosa y no se lee';
const OTHER_NOTE = 'Dejó de cumplir las condiciones de la plataforma';

describe('revisión y decisión', () => {
  let ctx: Awaited<ReturnType<typeof startCompaniesApp>>;
  beforeAll(async () => {
    ctx = await startCompaniesApp();
    // La base es la de todas las pruebas y cada archivo cifra con su propia llave: los negocios que dejaron otros no
    // se pueden leer aquí. Salen de las listas antes de empezar, para que el orden de los archivos no importe.
    const other = await connectAs(inject('db').superuser, 'sg_organizations');
    if (!other.ok) throw new Error(other.message);
    await other.client.query('SET session_replication_role = replica');
    await other.client.query("UPDATE proveedores.expediente SET estado = 'PENDIENTE', datos_cambiados = false");
    // Y sin documentos enviados tampoco aparecen entre los pendientes. Es la base temporal de las pruebas.
    await other.client.query('DELETE FROM proveedores.documento_proveedor');
    await other.client.end();
  });
  afterAll(async () => {
    await ctx.close();
  });

  const base = () => `http://127.0.0.1:${(ctx.app.getHttpServer().address() as { port: number }).port}`;

  const db = async (query: string, values: unknown[] = []) => {
    const connection = await connectAs(inject('db').superuser, 'sg_organizations');
    if (!connection.ok) throw new Error(connection.message);
    try {
      return (await connection.client.query(query, values)).rows as Array<Record<string, unknown>>;
    } finally {
      await connection.client.end();
    }
  };

  /** Una persona con sesión: del negocio o del personal, con los permisos que se indiquen. */
  const session = (permissions?: string[]) => {
    const userId = randomUUID();
    const token = randomUUID();
    ctx.stub.sessions.set(token, permissions ? { userId, accountType: 'INTERNAL', permissions } : { userId });
    ctx.stub.users.set(userId, { userId, name: 'Persona Inventada' });
    const cookie = `__Host-sg_session=${token}`;
    const get = (path: string) => request(base()).get(path).set('Cookie', cookie);
    const post = (path: string, body: object, origin: string | null = ORIGIN) => {
      const req = request(base()).post(path).set('Cookie', cookie);
      return (origin ? req.set('Origin', origin) : req).send(body);
    };
    return { userId, cookie, get, post };
  };
  type Session = ReturnType<typeof session>;

  const reviewer = () => session(['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR']);
  const manager = () => session(['NEGOCIOS_VER', 'NEGOCIOS_DECIDIR']);

  const business = async () => {
    const owner = session();
    const res = await owner.post('/companies', companyBody());
    expect(res.status).toBe(201);
    const id = (res.body as { id: string }).id;
    const upload = (type: string) =>
      request(base())
        .put(`/companies/${id}/documents/${type}`)
        .set('Cookie', owner.cookie)
        .set('Origin', ORIGIN)
        .set('Content-Type', 'application/octet-stream')
        .send(samplePdf(type));
    const documents = async () => (await owner.get(`/companies/${id}/documents`)).body as { version: number; status: string };
    const submit = async () => {
      const res = await owner.post(`/companies/${id}/verification/submit`, { version: (await documents()).version });
      expect(res.status).toBe(200);
    };
    const correct = async (changes: object) => {
      const current = (await owner.get(`/companies/${id}`)).body as { version: number };
      const res = await request(base())
        .patch(`/companies/${id}`)
        .set('Cookie', owner.cookie)
        .set('Origin', ORIGIN)
        .send({ version: current.version, ...changes });
      expect(res.status).toBe(200);
    };
    return { id, owner, upload, documents, submit, correct };
  };
  type Business = Awaited<ReturnType<typeof business>>;

  const sent = async () => {
    const b = await business();
    for (const type of TYPES) expect((await b.upload(type)).status).toBe(200);
    await b.submit();
    return b;
  };

  const open = async (staff: Session, b: Business): Promise<ReviewDetail> => {
    const res = await staff.get(`/reviews/${b.id}`);
    expect(res.status).toBe(200);
    return reviewDetailSchema.parse(res.body);
  };
  const seen = (d: ReviewDetail) => ({ version: d.version, companyVersion: d.companyVersion });
  const review = (staff: Session, d: ReviewDetail, type: string, body: object) =>
    staff.post(`/reviews/${d.companyId}/documents/${d.documents.find((x) => x.type === type)!.id}/review`, {
      ...seen(d),
      ...body,
    });
  const decide = (staff: Session, d: ReviewDetail, decision: string, note?: string) =>
    staff.post(`/reviews/${d.companyId}/decisions`, { ...seen(d), decision, ...(note ? { note } : {}) });
  const ok = (res: request.Response): ReviewDetail => {
    expect(res.status).toBe(200);
    return reviewDetailSchema.parse(res.body);
  };

  const acceptAll = async (staff: Session, b: Business) => {
    let detail = await open(staff, b);
    for (const type of TYPES) detail = ok(await review(staff, detail, type, { decision: 'APPROVE' }));
    return ok(await staff.post(`/reviews/${b.id}/finish`, seen(detail)));
  };
  const awaitingDecision = async () => {
    const b = await sent();
    await acceptAll(reviewer(), b);
    return b;
  };
  const verified = async () => {
    const b = await awaitingDecision();
    const boss = manager();
    ok(await decide(boss, await open(boss, b), 'APPROVE'));
    return { b, boss };
  };
  const ownerView = async (b: Business) =>
    (await b.owner.get(`/companies/${b.id}/verification`)).body as {
      status: string;
      history: Array<{ reason: string; responsible: string; responsibleName?: string; note?: string }>;
    };

  it('recorre envío, observación, corrección, aprobación, suspensión y reactivación', async () => {
    const b = await sent();
    const agent = reviewer();
    let detail = await open(agent, b);
    expect(detail).toMatchObject({ status: 'IN_REVIEW', canFinish: false });
    expect(detail.documents.map((d) => [d.type, d.state])).toEqual(TYPES.map((t) => [t, 'SENT']));

    expect((await agent.post(`/reviews/${b.id}/finish`, seen(detail))).body).toMatchObject({ code: 'REVIEW_INCOMPLETE' });
    detail = ok(await review(agent, detail, 'RUC', { decision: 'APPROVE' }));
    detail = ok(await review(agent, detail, 'APPOINTMENT', { decision: 'OBSERVE', note: NOTE }));
    detail = ok(await review(agent, detail, 'REPRESENTATIVE_ID', { decision: 'APPROVE' }));
    expect(detail.canFinish).toBe(true);
    detail = ok(await agent.post(`/reviews/${b.id}/finish`, seen(detail)));
    expect(detail.status).toBe('OBSERVED');

    const documents = (await b.owner.get(`/companies/${b.id}/documents`)).body as {
      documents: Array<{ type: string; canUpload: boolean; file?: { observation?: string } }>;
    };
    expect(documents.documents.map((d) => d.canUpload)).toEqual([false, true, false]);
    expect(documents.documents[1]?.file?.observation).toBe(NOTE);

    expect((await b.upload('APPOINTMENT')).status).toBe(200);
    // Lo recién cargado y sin enviar no lo ve el personal.
    expect((await open(agent, b)).documents.map((d) => d.type)).toEqual(['RUC', 'REPRESENTATIVE_ID']);
    await b.submit();
    detail = await open(agent, b);
    expect(detail.documents.map((d) => d.state)).toEqual(['APPROVED', 'SENT', 'APPROVED']);
    detail = ok(await review(agent, detail, 'APPOINTMENT', { decision: 'APPROVE' }));
    detail = ok(await agent.post(`/reviews/${b.id}/finish`, seen(detail)));
    expect(detail.status).toBe('AWAITING_DECISION');

    const boss = manager();
    detail = ok(await decide(boss, await open(boss, b), 'APPROVE'));
    expect(detail.status).toBe('VERIFIED');
    detail = ok(await decide(boss, detail, 'SUSPEND', OTHER_NOTE));
    expect(detail.status).toBe('SUSPENDED');
    detail = ok(await decide(boss, detail, 'REACTIVATE', 'Ya entregó lo que se le pidió'));
    expect(detail.status).toBe('VERIFIED');

    // El dueño ve el motivo y "SpaceGlobal", nunca quién fue (FR-025).
    const view = await ownerView(b);
    expect(view.history[1]).toMatchObject({ reason: 'NEGOCIO_SUSPENDIDO', responsible: 'STAFF', note: OTHER_NOTE });
    expect(view.history.filter((h) => h.responsible === 'STAFF').every((h) => h.responsibleName === undefined)).toBe(true);
    expect(JSON.stringify(view)).not.toContain(boss.userId);
    expect(JSON.stringify(view)).not.toContain(agent.userId);

    // En la base, cifrados; en los registros, nada.
    const stored = await db(
      `SELECT d.motivo_cifrado FROM proveedores.decision_proveedor d
         JOIN proveedores.expediente e ON e.id = d.expediente_id WHERE e.empresa_id = $1 AND d.motivo_cifrado IS NOT NULL`,
      [b.id],
    );
    expect(stored).toHaveLength(2);
    expect(Buffer.concat(stored.map((r) => r.motivo_cifrado as Buffer)).toString('utf8')).not.toContain('plataforma');
    expect(ctx.logs()).not.toContain(NOTE);
    expect(ctx.logs()).not.toContain(OTHER_NOTE);
  });

  it('un miembro ve solo el estado', async () => {
    const { b, boss } = await verified();
    ok(await decide(boss, await open(boss, b), 'SUSPEND', OTHER_NOTE));
    const member = session();
    await db(`INSERT INTO organizacion.miembro (empresa_id, usuario_id, papel) VALUES ($1, $2, 'MIEMBRO')`, [
      b.id,
      member.userId,
    ]);
    const res = await member.get(`/companies/${b.id}/verification`);
    expect(res.body).toEqual({ status: 'SUSPENDED', explanation: 'VERIFICATION_SUSPENDED' });
  });

  it.each([
    ['el RUC', () => ({ taxId: fakeRuc() })],
    ['el tipo de contribuyente', () => ({ taxpayerType: 'PUBLIC_ENTITY', taxId: `176${fakeRuc().slice(3)}` })],
  ])('suspendido y con otro %s: al reactivarlo queda Pendiente y envía otra vez', async (_, changes) => {
    const { b, boss } = await verified();
    ok(await decide(boss, await open(boss, b), 'SUSPEND', OTHER_NOTE));
    await b.correct(changes());
    let detail = await open(boss, b);
    expect(detail).toMatchObject({ status: 'SUSPENDED', changedWhileSuspended: true });
    detail = ok(await decide(boss, detail, 'REACTIVATE', 'Vuelve con sus datos nuevos'));
    expect(detail).toMatchObject({ status: 'PENDING', changedWhileSuspended: false, documents: [] });
    expect((await ownerView(b)).history[0]).toMatchObject({
      reason: 'REACTIVADO_CON_CAMBIOS',
      note: 'Vuelve con sus datos nuevos',
    });
    expect(await b.documents()).toMatchObject({ status: 'PENDING', canSubmit: false });
  });

  it('suspendido y sin cambios de RUC ni de tipo, vuelve a Verificado', async () => {
    const { b, boss } = await verified();
    ok(await decide(boss, await open(boss, b), 'SUSPEND', OTHER_NOTE));
    await b.correct({ legalName: 'Otro Nombre Inventado' });
    const detail = await open(boss, b);
    expect(detail.changedWhileSuspended).toBe(false);
    expect(ok(await decide(boss, detail, 'REACTIVATE', OTHER_NOTE)).status).toBe('VERIFIED');
  });

  it('rechazado, puede enviar documentos nuevos', async () => {
    const b = await awaitingDecision();
    const boss = manager();
    ok(await decide(boss, await open(boss, b), 'REJECT', OTHER_NOTE));
    expect((await ownerView(b)).history[0]).toMatchObject({ reason: 'NEGOCIO_RECHAZADO', note: OTHER_NOTE });
    expect((await b.upload('RUC')).status).toBe(200);
    await b.submit();
    expect((await open(boss, b)).status).toBe('IN_REVIEW');
  });

  it('exige un motivo de 10 a 500 caracteres', async () => {
    const b = await sent();
    const agent = reviewer();
    const detail = await open(agent, b);
    for (const note of [undefined, '   corto   ', 'x'.repeat(501), 'con un nulo \u0000 escondido']) {
      const res = await review(agent, detail, 'RUC', { decision: 'OBSERVE', ...(note ? { note } : {}) });
      expect(res.status).toBe(400);
    }
    const waiting = await awaitingDecision();
    const boss = manager();
    const open2 = await open(boss, waiting);
    for (const decision of ['REJECT', 'SUSPEND', 'REACTIVATE']) {
      expect((await decide(boss, open2, decision)).status).toBe(400);
    }
    ok(await decide(boss, open2, 'REJECT', 'x'.repeat(500)));
  });

  it('rechaza las acciones que el estado no admite', async () => {
    const boss = manager();
    const agent = reviewer();
    const pending = await awaitingDecision();
    await pending.correct({ taxId: fakeRuc() });
    const detail = await open(boss, pending);
    expect(detail.status).toBe('PENDING');
    for (const decision of ['APPROVE', 'REJECT', 'SUSPEND', 'REACTIVATE']) {
      const res = await decide(boss, detail, decision, decision === 'APPROVE' ? undefined : OTHER_NOTE);
      expect(res.body).toMatchObject({ code: 'REVIEW_NOT_ALLOWED' });
    }
    expect((await agent.post(`/reviews/${pending.id}/finish`, seen(detail))).body).toMatchObject({
      code: 'REVIEW_NOT_ALLOWED',
    });
    const { b } = await verified();
    const done = await open(agent, b);
    expect((await review(agent, done, 'RUC', { decision: 'APPROVE' })).body).toMatchObject({
      code: 'REVIEW_NOT_ALLOWED',
    });
  });

  it('la base solo admite los cambios de estado de FR-020', async () => {
    const states = ['PENDIENTE', 'EN_REVISION', 'CON_OBSERVACIONES', 'POR_DECIDIR', 'VERIFICADA', 'RECHAZADA', 'SUSPENDIDA'];
    const allowed = new Set([
      'PENDIENTE>EN_REVISION',
      'EN_REVISION>CON_OBSERVACIONES',
      'EN_REVISION>POR_DECIDIR',
      'CON_OBSERVACIONES>EN_REVISION',
      'POR_DECIDIR>VERIFICADA',
      'POR_DECIDIR>RECHAZADA',
      'RECHAZADA>EN_REVISION',
      'VERIFICADA>SUSPENDIDA',
      'SUSPENDIDA>VERIFICADA',
      ...states.filter((s) => s !== 'SUSPENDIDA').map((s) => `${s}>PENDIENTE`),
    ]);
    const connection = await connectAs(inject('db').app, 'sg_organizations');
    if (!connection.ok) throw new Error(connection.message);
    const app = connection.client;
    // Camino permitido hasta cada estado desde PENDIENTE.
    const path: Record<string, string[]> = {
      PENDIENTE: [],
      EN_REVISION: ['EN_REVISION'],
      CON_OBSERVACIONES: ['EN_REVISION', 'CON_OBSERVACIONES'],
      POR_DECIDIR: ['EN_REVISION', 'POR_DECIDIR'],
      VERIFICADA: ['EN_REVISION', 'POR_DECIDIR', 'VERIFICADA'],
      RECHAZADA: ['EN_REVISION', 'POR_DECIDIR', 'RECHAZADA'],
      SUSPENDIDA: ['EN_REVISION', 'POR_DECIDIR', 'VERIFICADA', 'SUSPENDIDA'],
    };
    const set = (id: string, status: string, flag?: boolean) =>
      app
        .query(
          `UPDATE proveedores.expediente SET estado = $2${flag === undefined ? '' : ', datos_cambiados = $3'} WHERE id = $1`,
          flag === undefined ? [id, status] : [id, status, flag],
        )
        .then(
          () => true,
          (error: { code?: string }) => {
            expect(error.code).toBe('23514');
            return false;
          },
        );
    const file = async (status: string) => {
      const res = await app.query<{ id: string }>(
        'INSERT INTO proveedores.expediente (empresa_id) VALUES ($1) RETURNING id',
        [randomUUID()],
      );
      const id = res.rows[0]!.id;
      for (const step of path[status]!) expect(await set(id, step)).toBe(true);
      return id;
    };
    try {
      for (const from of states) {
        for (const to of states.filter((s) => s !== from)) {
          expect([from, to, await set(await file(from), to)]).toEqual([from, to, allowed.has(`${from}>${to}`)]);
        }
      }
      // Suspendido con datos cambiados: no vuelve a Verificado ni se olvida la marca; sí a Pendiente.
      const marked = await file('SUSPENDIDA');
      expect(await set(marked, 'SUSPENDIDA', true)).toBe(true);
      expect(await set(marked, 'SUSPENDIDA', false)).toBe(false);
      expect(await set(marked, 'VERIFICADA', false)).toBe(false);
      expect(await set(marked, 'PENDIENTE', false)).toBe(true);
      await expect(
        app.query("INSERT INTO proveedores.expediente (empresa_id, estado) VALUES ($1, 'VERIFICADA')", [randomUUID()]),
      ).rejects.toMatchObject({ code: '23514' });
    } finally {
      await app.end();
    }
  });

  it('de dos personas a la vez solo vale la primera, y la segunda ve el estado actual', async () => {
    const b = await awaitingDecision();
    const [one, two] = [manager(), manager()];
    const detail = await open(one, b);
    const results = await Promise.all([decide(one, detail, 'APPROVE'), decide(two, detail, 'REJECT', OTHER_NOTE)]);
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(results.find((r) => r.status === 409)!.body).toMatchObject({ code: 'REVIEW_CHANGED' });
    const winner = results[0].status === 200 ? 'VERIFIED' : 'REJECTED';
    expect((await open(two, b)).status).toBe(winner);
    expect((await ownerView(b)).history.filter((h) => h.responsible === 'STAFF')).toHaveLength(2);
  });

  it.each([
    ['el RUC', () => ({ taxId: fakeRuc() })],
    ['el nombre', () => ({ legalName: 'Nombre Cambiado a Última Hora' })],
  ])('rechaza la decisión si cambió %s desde que se abrió', async (_, changes) => {
    const b = await awaitingDecision();
    const boss = manager();
    const detail = await open(boss, b);
    await b.correct(changes());
    expect((await decide(boss, detail, 'APPROVE')).body).toMatchObject({ code: 'REVIEW_CHANGED' });
  });

  it('anota quién vio cada documento antes de entregarlo; si no se puede anotar, no se entrega', async () => {
    const b = await sent();
    const viewer = session(['NEGOCIOS_VER']);
    const detail = await open(viewer, b);
    const path = `/reviews/${b.id}/documents/${detail.documents[0]!.id}`;
    const res = await viewer.get(path);
    expect(res.status).toBe(200);
    expect(res.headers).toMatchObject({ 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
    const views = () =>
      db(
        `SELECT actor_usuario_id, objeto_id, motivo, ocurrido_en FROM organizacion.registro_actividad
          WHERE tipo = 'DOCUMENTO_CONSULTADO' AND empresa_id = $1`,
        [b.id],
      );
    expect(await views()).toMatchObject([
      { actor_usuario_id: viewer.userId, objeto_id: detail.documents[0]!.id, motivo: 'RUC' },
    ]);

    await db(`CREATE FUNCTION organizacion.prueba_falla() RETURNS trigger LANGUAGE plpgsql AS $$
              BEGIN
                IF NEW.tipo = 'DOCUMENTO_CONSULTADO' AND NEW.empresa_id = '${b.id}' THEN
                  RAISE EXCEPTION 'sin registro';
                END IF;
                RETURN NEW;
              END $$`);
    await db(`CREATE TRIGGER prueba_falla BEFORE INSERT ON organizacion.registro_actividad
              FOR EACH ROW EXECUTE FUNCTION organizacion.prueba_falla()`);
    try {
      const failed = await viewer.get(path);
      expect(failed.status).toBeGreaterThanOrEqual(500);
      expect(failed.headers['content-type']).not.toContain('application/pdf');
      expect(await views()).toHaveLength(1);
    } finally {
      await db('DROP TRIGGER prueba_falla ON organizacion.registro_actividad');
      await db('DROP FUNCTION organizacion.prueba_falla()');
    }

    // El documento de otro negocio no se alcanza cambiando la dirección.
    const other = await sent();
    expect((await viewer.get(`/reviews/${other.id}/documents/${detail.documents[0]!.id}`)).status).toBe(404);
  });

  it('anota quién abrió la lista y los datos de cada negocio; si no se puede anotar, no los entrega', async () => {
    const b = await sent();
    const viewer = session(['NEGOCIOS_VER']);
    const views = () =>
      db(
        `SELECT tipo, empresa_id FROM organizacion.registro_actividad WHERE actor_usuario_id = $1 ORDER BY ocurrido_en`,
        [viewer.userId],
      );
    await open(viewer, b);
    expect((await viewer.get('/reviews')).status).toBe(200);
    expect(await views()).toEqual([
      { tipo: 'NEGOCIO_CONSULTADO', empresa_id: b.id },
      { tipo: 'NEGOCIOS_CONSULTADOS', empresa_id: null },
    ]);
    await db(`CREATE FUNCTION organizacion.prueba_consulta() RETURNS trigger LANGUAGE plpgsql AS $$
              BEGIN
                IF NEW.actor_usuario_id = '${viewer.userId}' THEN RAISE EXCEPTION 'sin registro'; END IF;
                RETURN NEW;
              END $$`);
    await db(`CREATE TRIGGER prueba_consulta BEFORE INSERT ON organizacion.registro_actividad
              FOR EACH ROW EXECUTE FUNCTION organizacion.prueba_consulta()`);
    try {
      for (const path of [`/reviews/${b.id}`, '/reviews']) {
        expect((await viewer.get(path)).status).toBeGreaterThanOrEqual(500);
      }
    } finally {
      await db('DROP TRIGGER prueba_consulta ON organizacion.registro_actividad');
      await db('DROP FUNCTION organizacion.prueba_consulta()');
    }
  });

  it('un negocio que nunca envió documentos no lo ve el personal; uno que vuelve a Pendiente, sí', async () => {
    const never = await business();
    await never.upload('RUC');
    const boss = manager();
    expect((await boss.get(`/reviews/${never.id}`)).status).toBe(404);
    const back = await awaitingDecision();
    await back.correct({ taxId: fakeRuc() });
    expect((await open(boss, back)).status).toBe('PENDING');
    const list = reviewListSchema.parse((await boss.get('/reviews?status=PENDING')).body);
    expect(list.items.map((i) => i.companyId)).toContain(back.id);
    expect(list.items.map((i) => i.companyId)).not.toContain(never.id);
    expect(list.total).toBe(list.items.length);
  });

  it('el dueño no ve la revisión a medias: solo cuando el agente la termina', async () => {
    const b = await sent();
    const agent = reviewer();
    let detail = await open(agent, b);
    detail = ok(await review(agent, detail, 'RUC', { decision: 'APPROVE' }));
    detail = ok(await review(agent, detail, 'APPOINTMENT', { decision: 'OBSERVE', note: NOTE }));
    const seenByOwner = async () =>
      ((await b.owner.get(`/companies/${b.id}/documents`)).body as { documents: Array<{ file: { state: string; observation?: string } }> })
        .documents.map((d) => [d.file.state, d.file.observation]);
    expect(await seenByOwner()).toEqual(TYPES.map(() => ['SENT', undefined]));
    detail = ok(await review(agent, detail, 'REPRESENTATIVE_ID', { decision: 'APPROVE' }));
    ok(await agent.post(`/reviews/${b.id}/finish`, seen(detail)));
    expect(await seenByOwner()).toEqual([['APPROVED', undefined], ['OBSERVED', NOTE], ['APPROVED', undefined]]);
  });

  it('cada ruta pide su permiso, y sin él responde como si no existiera', async () => {
    const b = await sent();
    const detail = await open(reviewer(), b);
    const documentId = detail.documents[0]!.id;
    const gets = ['/reviews', `/reviews/${b.id}`, `/reviews/${b.id}/documents/${documentId}`];
    const posts: Array<[string, object, string]> = [
      [`/reviews/${b.id}/documents/${documentId}/review`, { ...seen(detail), decision: 'APPROVE' }, 'DOCUMENTOS_REVISAR'],
      [`/reviews/${b.id}/finish`, seen(detail), 'DOCUMENTOS_REVISAR'],
      [`/reviews/${b.id}/decisions`, { ...seen(detail), decision: 'APPROVE' }, 'NEGOCIOS_DECIDIR'],
    ];
    const all = ['NEGOCIOS_VER', 'DOCUMENTOS_REVISAR', 'NEGOCIOS_DECIDIR'];
    const without = (permission: string) => session(all.filter((p) => p !== permission));

    for (const path of gets) expect((await without('NEGOCIOS_VER').get(path)).status).toBe(404);
    for (const [path, body, needed] of posts) {
      expect((await without(needed).post(path, body)).status).toBe(404);
      // Sin Origin o de otro sitio tampoco se delata.
      expect((await session(all).post(path, body, null)).status).toBe(404);
      expect((await session(all).post(path, body, 'https://ajeno.example')).status).toBe(404);
    }
    // Ni el dueño ni alguien sin sesión.
    for (const path of gets) {
      expect((await b.owner.get(path)).status).toBe(404);
      expect((await request(base()).get(path)).status).toBe(404);
    }
    expect((await b.owner.post(posts[1]![0], posts[1]![1])).status).toBe(404);
  });

  it('lista por estado, del más antiguo al más reciente', async () => {
    const first = await sent();
    const second = await sent();
    const viewer = session(['NEGOCIOS_VER']);
    const found: string[] = [];
    for (let page = 1; ; page += 1) {
      const res = await viewer.get(`/reviews?status=IN_REVIEW&page=${page}`);
      const list = reviewListSchema.parse(res.body);
      found.push(...list.items.map((i) => i.companyId));
      if (page * 20 >= list.total) break;
    }
    expect(found.indexOf(first.id)).toBeGreaterThanOrEqual(0);
    expect(found.indexOf(second.id)).toBeGreaterThan(found.indexOf(first.id));
    expect((await viewer.get('/reviews?status=OTRO')).status).toBe(400);
  });

  it('el resumen da solo cantidades, a quien ve negocios o administra cuentas', async () => {
    await sent();
    await awaitingDecision();
    const [expected] = await db(
      `SELECT count(*) FILTER (WHERE estado = 'EN_REVISION')::int AS "toReview",
              count(*) FILTER (WHERE estado = 'POR_DECIDIR')::int AS "toDecide" FROM proveedores.expediente`,
    );
    for (const permissions of [['NEGOCIOS_VER'], ['CUENTAS_ADMINISTRAR']]) {
      const res = await session(permissions).get('/reviews/summary');
      expect(reviewSummarySchema.parse(res.body)).toEqual(expected);
    }
    expect((await session(['HISTORIAL_VER']).get('/reviews/summary')).status).toBe(404);
    expect((await session().get('/reviews/summary')).status).toBe(404);
    // El administrador general ve la cantidad, pero no los negocios.
    expect((await session(['CUENTAS_ADMINISTRAR']).get('/reviews')).status).toBe(404);
  });

  // R2B fase 6 (US5): el historial de negocios. Se filtra por personas propias: no depende de otras pruebas.
  it('el historial dice quién hizo qué sobre qué negocio, sin motivos ni correos, y queda quién lo miró', async () => {
    const b = await sent();
    const boss = manager();
    const agent = reviewer();
    await acceptAll(agent, b);
    ok(await decide(boss, await open(boss, b), 'REJECT', OTHER_NOTE));
    const auditor = session(['HISTORIAL_VER']);

    const read = async (query: string) => {
      const res = await auditor.get(`/reviews-activity${query}`);
      expect(res.status).toBe(200);
      return activityListSchema.parse(res.body);
    };
    const mine = await read(`?person=${boss.userId}`);
    expect(mine.items.map((i) => i.action)).toEqual(['DECISION_TOMADA', 'NEGOCIO_CONSULTADO']);
    const legalName = (await open(agent, b)).legalName;
    expect(mine.items[0]).toMatchObject({ person: 'Persona Inventada', reason: 'RECHAZADA', subject: legalName });
    // Las personas se ofrecen solo dentro de un cargo.
    expect(mine.people).toEqual([]);
    expect(JSON.stringify(mine)).not.toContain(OTHER_NOTE);

    const only = await read(`?person=${agent.userId}&action=DOCUMENTO_REVISADO`);
    expect(only.total).toBe(3);
    expect((await read(`?person=${agent.userId}&from=2999-01-01T00:00:00Z`)).total).toBe(0);
    expect((await read(`?person=${agent.userId}&to=2000-01-01T00:00:00Z`)).total).toBe(0);
    expect((await auditor.get('/reviews-activity?person=x')).status).toBe(400);

    // Lo que hace el negocio no es de este historial, y ver el historial también queda anotado.
    expect((await read(`?person=${b.owner.userId}`)).total).toBe(0);
    const views = await db(
      `SELECT 1 FROM organizacion.registro_actividad WHERE tipo = 'HISTORIAL_CONSULTADO' AND actor_usuario_id = $1`,
      [auditor.userId],
    );
    expect(views).toHaveLength(5);
    expect((await read(`?person=${auditor.userId}`)).items[0]?.action).toBe('HISTORIAL_CONSULTADO');

    for (const someone of [boss, agent, b.owner, session(['CLIENTES_BLOQUEAR'])]) {
      expect((await someone.get('/reviews-activity')).status).toBe(404);
    }
  });

  it('el historial se filtra por el lugar del negocio y por el cargo que tenía quien lo hizo', async () => {
    const quito = await sent();
    const other = await sent();
    // Cayambe, también en Pichincha, y un lugar de otra provincia.
    await other.correct({ location: { country: 'EC', division: '17', city: '1702' } });
    const agent = reviewer();
    for (const b of [quito, other]) await open(agent, b);
    ok(await review(agent, await open(agent, quito), 'RUC', { decision: 'APPROVE' }));
    expect((await agent.get('/reviews')).status).toBe(200);
    const auditor = session(['HISTORIAL_VER']);
    const read = async (query: string) => {
      const res = await auditor.get(`/reviews-activity?person=${agent.userId}${query}`);
      expect(res.status).toBe(200);
      return activityListSchema.parse(res.body);
    };
    const total = async (query: string) => (await read(query)).total;
    // Abrió tres veces, revisó un documento y abrió la lista, que no es de ningún lugar.
    expect(await total('')).toBe(5);
    expect(await total('&country=EC')).toBe(4);
    expect(await total('&country=EC&division=17')).toBe(4);
    expect(await total('&country=EC&division=17&city=1701')).toBe(3);
    expect(await total('&country=EC&division=17&city=1702')).toBe(1);
    expect(await total('&country=EC&division=09')).toBe(0);
    expect(await total('&country=CO')).toBe(0);
    const [change, ...rest] = (await read('&onlyChanges=true')).items;
    expect(rest).toEqual([]);
    expect(change).toMatchObject({ action: 'DOCUMENTO_REVISADO', place: { country: 'EC', division: '17', city: '1701' } });

    // Fue agente hasta justo después de revisar; lo que abrió luego lo hizo como gerente.
    const from = '2020-01-01T00:00:00.000Z';
    const until = new Date(Date.parse(change!.occurredAt) + 1).toISOString();
    ctx.stub.staffRoles = [
      { code: 'AGENTE_X', name: 'Agente X', level: 'OPERATIVO', terms: [{ userId: agent.userId, from, until }] },
      { code: 'GERENTE_X', name: 'Gerente X', level: 'TACTICO', terms: [{ userId: agent.userId, from: until, until: null }] },
      { code: 'VACIO_X', name: 'Vacío X', level: 'ESTRATEGICO', terms: [] },
    ];
    try {
      expect([await total('&role=AGENTE_X'), await total('&level=TACTICO'), await total('&role=VACIO_X')]).toEqual([4, 1, 0]);
      const agents = await read('&role=AGENTE_X&country=EC&division=17&city=1702');
      expect(agents.total).toBe(1);
      expect(agents.people).toEqual([{ id: agent.userId, name: 'Persona Inventada' }]);
      expect(agents.roles).toContainEqual({ code: 'AGENTE_X', name: 'Agente X', level: 'OPERATIVO' });
    } finally {
      ctx.stub.staffRoles = [];
    }
    for (const bad of ['?division=17', '?country=EC&city=1701', '?country=ecuador', '?level=OTRO']) {
      expect((await auditor.get(`/reviews-activity${bad}`)).status).toBe(400);
    }
  });

  it('dice cuántos negocios tiene una persona, solo a quien puede bloquear clientes', async () => {
    const b = await business();
    const admin = session(['CLIENTES_BLOQUEAR']);
    expect((await admin.get(`/customers/${b.owner.userId}/companies`)).body).toEqual({ companies: 1 });
    expect((await admin.get(`/customers/${randomUUID()}/companies`)).body).toEqual({ companies: 0 });
    expect((await admin.get('/customers/x/companies')).status).toBe(404);
    for (const someone of [b.owner, reviewer()]) {
      expect((await someone.get(`/customers/${b.owner.userId}/companies`)).status).toBe(404);
    }
  });
});
