// R2B T357 a T359 (spec 003, US8; FR-039 a FR-043). Publicar cambia el texto vigente, así que este archivo usa su
// propia copia de la base (setup.ts). Cada prueba crea sus cuentas y sus textos inventados: no depende del orden.
import { randomUUID } from 'node:crypto';
import { LegalProblemCode, legalTextsSchema, type LegalTextType, meSchema } from '@spaceglobal/contracts';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, inject, it } from 'vitest';
import { PrismaService } from '../src/infrastructure/persistence/prisma.service.js';
import { InternalListener } from '../src/internal/internal-listener.js';
import {
  createAccount,
  getMe,
  login,
  logout,
  ORIGIN,
  sessionCookieFrom,
  startApp,
  type TestApp,
} from './app.js';
import { signInStaff } from './staff.js';
import { integrationConfig } from './support.js';

const DATABASE = 'sg_identity_textos';
const CHECK_VIOLATION = '23514';
const TOKEN = 'token-de-servicio-de-prueba-0123456789';

let t: TestApp;
let admin: string;
let internalUrl: string;

beforeAll(async () => {
  const config = integrationConfig();
  t = await startApp({
    database: { ...config.database, database: DATABASE },
    organizationsToken: TOKEN,
  });
  admin = (await signInStaff(t, ['ADMIN_GENERAL'])).cookie;
  const port = await t.app.get(InternalListener).listen(t.app, 0, '127.0.0.1');
  internalUrl = `http://127.0.0.1:${port}`;
});

afterAll(async () => {
  await t.close();
});

const get = (path: string, cookie: string) => t.http().get(path).set('Cookie', cookie);
const send = (method: 'post' | 'put' | 'patch', path: string, cookie: string, body: object) =>
  t.http()[method](path).set('Origin', ORIGIN).set('Cookie', cookie).send(body);

const texts = async () => legalTextsSchema.parse((await get('/legal-texts', admin).expect(200)).body).texts;
const textOf = async (type: LegalTextType) => {
  const found = (await texts()).find((x) => x.type === type);
  if (!found) throw new Error(`Falta ${type}`);
  return found;
};
const invented = () => `## Texto inventado ${randomUUID()}\n\n- uno\n- **dos**`;

async function saveDraft(type: LegalTextType, content = invented()): Promise<number> {
  const draft = (await textOf(type)).draft;
  const res = await send('put', `/legal-texts/${type}/draft`, admin, { content, draftVersion: draft?.version ?? null });
  expect(res.status).toBe(200);
  return (res.body as { draftVersion: number }).draftVersion;
}

async function publish(type: LegalTextType, content = invented()): Promise<string> {
  const draftVersion = await saveDraft(type, content);
  const res = await send('post', `/legal-texts/${type}/publish`, admin, { draftVersion }).expect(200);
  return (res.body as { version: string }).version;
}

const publicDocs = async () =>
  (await t.http().get('/legal-documents').expect(200)).body as { id: string; type: string; content: string; version: string; isDraft: boolean }[];
const publicDoc = async (type: string) => {
  const doc = (await publicDocs()).find((d) => d.type === type);
  if (!doc) throw new Error(`Falta ${type}`);
  return doc;
};

async function customer() {
  const account = await createAccount(t);
  const res = await login(t, { email: account.email, password: account.password }).expect(200);
  const cookie = sessionCookieFrom(res);
  return { ...account, cookie, token: cookie.slice(cookie.indexOf('=') + 1) };
}

const pending = async (cookie: string) => meSchema.parse((await getMe(t, cookie).expect(200)).body).pendingLegal;

describe('quién puede (FR-039)', () => {
  it('solo el administrador general; para cualquier otro la ruta no existe', async () => {
    const others = [
      (await signInStaff(t, ['AGENTE_PROVEEDOR'])).cookie,
      (await signInStaff(t, ['GERENTE_PROVEEDOR'])).cookie,
      (await customer()).cookie,
      '',
    ];
    for (const cookie of others) {
      await get('/legal-texts', cookie).expect(404);
      await send('put', '/legal-texts/TERMS/draft', cookie, { content: 'x', draftVersion: null }).expect(404);
      await send('post', '/legal-texts/TERMS/publish', cookie, { draftVersion: 1 }).expect(404);
    }
  });

  it('la declaración de mayoría de edad no se edita', async () => {
    await send('put', '/legal-texts/ADULTHOOD/draft', admin, { content: 'x', draftVersion: null }).expect(404);
    await send('post', '/legal-texts/ADULTHOOD/publish', admin, { draftVersion: 1 }).expect(404);
  });
});

describe('borrador y publicación', () => {
  it('el borrador solo se ve en el panel; el registro y la API pública siguen con lo publicado', async () => {
    const before = await publicDoc('TERMS');
    const content = invented();
    await saveDraft('TERMS', content);
    expect((await textOf('TERMS')).draft?.content).toBe(content);
    expect(await publicDoc('TERMS')).toEqual(before);
    expect(JSON.stringify(await publicDocs())).not.toContain(content.slice(3, 60));
  });

  it('no pisa un borrador que cambió', async () => {
    const version = await saveDraft('TERMS');
    await saveDraft('TERMS');
    for (const draftVersion of [version, null]) {
      const res = await send('put', '/legal-texts/TERMS/draft', admin, { content: 'otro', draftVersion }).expect(409);
      expect(res.body).toMatchObject({ code: LegalProblemCode.LEGAL_DRAFT_CHANGED });
    }
    await send('post', '/legal-texts/TERMS/publish', admin, { draftVersion: version }).expect(409);
  });

  it('publicar lo vuelve vigente con el número que pone el sistema, lo anota y no deja borrador', async () => {
    const before = await textOf('PRIVACY');
    const content = invented();
    const version = await publish('PRIVACY', content);
    expect(version).toBe(before.nextVersion);
    expect(await publicDoc('PRIVACY')).toMatchObject({ version, content, isDraft: true });
    const after = await textOf('PRIVACY');
    expect(after.draft).toBeNull();
    expect(after.current).toEqual({ version, content });
    expect(after.versions[0]).toMatchObject({ version, people: 0 });
    expect(after.versions.slice(1)).toEqual(before.versions);
    const entry = await t.app.get(PrismaService).activityLog.findFirst({
      where: { action: 'TEXTO_LEGAL_PUBLICADO', reason: `PRIVACIDAD_${version.replace('.', '_')}` },
    });
    expect(entry?.actorId).toBeTruthy();
  });

  it('no publica un texto igual al vigente', async () => {
    const content = invented();
    await publish('TERMS', content);
    const draftVersion = await saveDraft('TERMS', content);
    const res = await send('post', '/legal-texts/TERMS/publish', admin, { draftVersion }).expect(409);
    expect(res.body).toMatchObject({ code: LegalProblemCode.LEGAL_TEXT_UNCHANGED });
  });

  it('de dos publicaciones a la vez solo vale una', async () => {
    const draftVersion = await saveDraft('TERMS');
    const before = (await textOf('TERMS')).versions.length;
    const both = await Promise.all(
      [0, 1].map(() => send('post', '/legal-texts/TERMS/publish', admin, { draftVersion })),
    );
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    expect((await textOf('TERMS')).versions).toHaveLength(before + 1);
  });

  it('admite un texto largo y lo guarda tal cual, sin interpretar; rechaza el que se pasa o viene vacío', async () => {
    const html = `<script>alert(1)</script> ${'ñ'.repeat(19_000)}`;
    await saveDraft('PRIVACY', html);
    expect((await textOf('PRIVACY')).draft?.content).toBe(html);
    const draftVersion = (await textOf('PRIVACY')).draft?.version;
    for (const content of ['a'.repeat(20_001), '   \n ', 'con \u0000 nulo']) {
      await send('put', '/legal-texts/PRIVACY/draft', admin, { content, draftVersion }).expect(400);
    }
  });
});

describe('aceptar lo nuevo (FR-041, FR-042)', () => {
  it('con términos nuevos solo puede leerlos, aceptarlos o salir, y su constancia anterior sigue', async () => {
    const person = await customer();
    const other = await customer();
    const old = await publicDoc('TERMS');
    const version = await publish('TERMS');
    expect(await pending(person.cookie)).toEqual(['TERMS']);

    const blocked = [
      get('/me/consents', person.cookie),
      send('patch', '/me', person.cookie, { fullName: 'Otra', version: 1 }),
      send('put', '/me/password', person.cookie, { currentPassword: person.password, newPassword: 'otra frase larga e inventada' }),
    ];
    for (const res of await Promise.all(blocked)) {
      expect(res.status).toBe(403);
      expect(res.body).toMatchObject({ code: LegalProblemCode.LEGAL_ACCEPTANCE_REQUIRED });
    }
    const verified = () =>
      request(internalUrl)
        .post('/internal/sessions/verify')
        .set('Authorization', `Bearer ${TOKEN}`)
        .send({ sessionToken: person.token })
        .expect(200);
    expect((await verified()).body).toMatchObject({ legalPending: true });

    // Los textos anteriores ya no sirven.
    const stale = await send('post', '/me/legal-acceptance', person.cookie, { termsDocumentId: old.id }).expect(409);
    expect(stale.body).toMatchObject({ code: 'LEGAL_DOCUMENT_NOT_CURRENT' });
    await send('post', '/me/legal-acceptance', person.cookie, {}).expect(400);

    const termsDocumentId = (await publicDoc('TERMS')).id;
    await send('post', '/me/legal-acceptance', person.cookie, { termsDocumentId }).expect(204);
    await send('post', '/me/legal-acceptance', person.cookie, { termsDocumentId }).expect(204);
    expect(await pending(person.cookie)).toEqual([]);
    expect((await verified()).body).toMatchObject({ legalPending: false });
    const consents = (await get('/me/consents', person.cookie).expect(200)).body as { type: string; documentId: string; documentVersion: string }[];
    const terms = consents.filter((c) => c.type === 'TERMS');
    expect(terms.map((c) => c.documentId)).toEqual([termsDocumentId, old.id]);
    expect(terms[0]?.documentVersion).toBe(version);
    expect((await textOf('TERMS')).versions[0]?.people).toBe(1);
    // Aceptar por sí misma no acepta por nadie más.
    expect(await pending(other.cookie)).toEqual(['TERMS']);
    await logout(t, other.cookie).expect(204);
  });

  it('con un aviso nuevo basta que conste que lo vio; los términos no se piden otra vez', async () => {
    const person = await customer();
    await publish('PRIVACY');
    expect(await pending(person.cookie)).toEqual(['PRIVACY']);
    const privacyDocumentId = (await publicDoc('PRIVACY')).id;
    await send('post', '/me/legal-acceptance', person.cookie, { privacyDocumentId }).expect(204);
    expect(await pending(person.cookie)).toEqual([]);
    const consents = (await get('/me/consents', person.cookie).expect(200)).body as { documentId: string; action: string }[];
    expect(consents.find((c) => c.documentId === privacyDocumentId)?.action).toBe('INFORMED');
  });

  it('al personal no se le pide nada', async () => {
    await publish('TERMS');
    const staff = await signInStaff(t, ['AGENTE_PROVEEDOR']);
    expect(await pending(staff.cookie)).toEqual([]);
    await get('/panel', staff.cookie).expect(200);
  });

  it('quien se registra después acepta la versión nueva y no queda pendiente', async () => {
    await publish('TERMS');
    const person = await customer();
    expect(await pending(person.cookie)).toEqual([]);
  });
});

describe('la base impide cambiar o borrar (FR-040, FR-042)', () => {
  async function connect(user: 'superuser' | 'migrator' | 'app') {
    const db = inject('db');
    const url = new URL(user === 'superuser' ? db.superuserUrl : db.migratorUrl);
    url.pathname = `/${DATABASE}`;
    if (user === 'app') {
      url.username = db.appUser;
      url.password = db.appPassword;
    }
    const client = new pg.Client({ connectionString: url.toString() });
    await client.connect();
    return client;
  }
  const code = (client: pg.Client, sql: string) =>
    client.query(sql).then(
      () => null,
      (error: unknown) => (error as { code?: string }).code ?? 'sin código',
    );

  it.each(['superuser', 'migrator'] as const)('ni siquiera %s', async (user) => {
    await customer();
    const client = await connect(user);
    for (const sql of [
      `UPDATE identidad.documento_legal SET contenido = 'x'`,
      `DELETE FROM identidad.documento_legal`,
      `TRUNCATE identidad.documento_legal CASCADE`,
      `UPDATE identidad.consentimiento SET accion = 'INFORMADO'`,
      `DELETE FROM identidad.consentimiento`,
      `TRUNCATE identidad.consentimiento`,
    ]) {
      expect(await code(client, sql), sql).toBe(CHECK_VIOLATION);
    }
    await client.end();
  });

  it('el servicio solo publica términos y avisos, con autor', async () => {
    const client = await connect('app');
    const insert = (type: string, author: string) =>
      `INSERT INTO identidad.documento_legal (tipo, version, idioma, contenido, vigente_desde, publicado_por, publicado_en)
       VALUES ('${type}', '99.${Math.floor(Math.random() * 1e6)}', 'xx', 'x', now(), ${author}, now())`;
    expect(await code(client, insert('TERMINOS', 'NULL'))).toBe(CHECK_VIOLATION);
    expect(await code(client, insert('MAYORIA_EDAD', '(SELECT id FROM identidad.usuario LIMIT 1)'))).toBe(CHECK_VIOLATION);
    await client.end();
  });
});
