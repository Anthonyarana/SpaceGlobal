// R2B fase 6B (spec 003, US8): el administrador general escribe y publica los términos y el aviso de privacidad. El
// borrador vive en su propia tabla: lo único que ven el registro y /terminos es lo publicado. La declaración de mayoría
// de edad no se toca desde aquí. La versión la pone el sistema.
import { Inject, Injectable } from '@nestjs/common';
import {
  LegalProblemCode,
  type LegalText,
  type LegalTexts,
  type LegalTextType,
  type SaveLegalDraft,
} from '@spaceglobal/contracts';
import { ActivityAction, ActivityService } from '../activity/activity.service.js';
import { type Clock, CLOCK } from '../infrastructure/clock.js';
import { ProblemException } from '../infrastructure/http/problem.js';
import { PrismaService, type PrismaTx } from '../infrastructure/persistence/prisma.service.js';
import { asAdministrator } from './as-administrator.js';

const DB_TYPE = { TERMS: 'TERMINOS', PRIVACY: 'PRIVACIDAD' } as const;
/** El panel escribe en español; otro idioma entra por migración. */
const LANGUAGE = 'es';

const conflict = (code: string, title: string) => new ProblemException({ status: 409, code, title });
const draftChanged = () => conflict(LegalProblemCode.LEGAL_DRAFT_CHANGED, 'El borrador cambió; revisa cómo quedó');

/** La siguiente a la más alta: 0.3 → 0.4. */
export function nextVersion(existing: readonly string[]): string {
  let best: [number, number] = [0, 0];
  for (const version of existing) {
    const [major = 0, minor = 0] = version.split('.').map((part) => Number.parseInt(part, 10) || 0);
    if (major > best[0] || (major === best[0] && minor > best[1])) best = [major, minor];
  }
  return `${best[0]}.${best[1] + 1}`;
}

@Injectable()
export class LegalTextsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly activity: ActivityService,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async list(): Promise<LegalTexts> {
    return { texts: [await this.one('TERMS'), await this.one('PRIVACY')] };
  }

  private async one(type: LegalTextType): Promise<LegalText> {
    const dbType = DB_TYPE[type];
    const [documents, draft, people] = await Promise.all([
      this.prisma.legalDocument.findMany({
        where: { type: dbType },
        orderBy: [{ effectiveFrom: 'desc' }, { id: 'asc' }],
        select: { id: true, version: true, language: true, content: true, effectiveFrom: true },
      }),
      this.prisma.legalDraft.findUnique({ where: { type_language: { type: dbType, language: LANGUAGE } } }),
      // Cuántas personas distintas por versión, sin sus nombres.
      this.prisma.$queryRaw<{ documento_id: string; people: number }[]>`
        SELECT c.documento_id, count(DISTINCT c.usuario_id)::int AS people
          FROM identidad.consentimiento c JOIN identidad.documento_legal d ON d.id = c.documento_id
         WHERE d.tipo = ${dbType} GROUP BY c.documento_id`,
    ]);
    const now = this.clock.now();
    const current = documents.find((d) => d.language === LANGUAGE && d.effectiveFrom <= now);
    const count = new Map(people.map((p) => [p.documento_id, p.people]));
    return {
      type,
      current: current ? { version: current.version, content: current.content } : null,
      draft: draft
        ? { content: draft.content, version: draft.version, updatedAt: draft.updatedAt.toISOString() }
        : null,
      nextVersion: nextVersion(documents.map((d) => d.version)),
      versions: documents
        .filter((d) => d.language === LANGUAGE)
        .map((d) => ({
          version: d.version,
          effectiveFrom: d.effectiveFrom.toISOString(),
          people: count.get(d.id) ?? 0,
        })),
    };
  }

  save(actorId: string, type: LegalTextType, input: SaveLegalDraft): Promise<{ draftVersion: number }> {
    const key = { type: DB_TYPE[type], language: LANGUAGE };
    return this.change(actorId, async (tx) => {
      const draft = await tx.legalDraft.findUnique({ where: { type_language: key } });
      // Lo que se cree que hay debe ser lo que hay: no se pisa lo que escribió otra persona.
      if ((draft?.version ?? null) !== input.draftVersion) throw draftChanged();
      const data = { content: input.content, updatedById: actorId, updatedAt: this.clock.now() };
      const saved = draft
        ? await tx.legalDraft.update({ where: { type_language: key }, data: { ...data, version: { increment: 1 } } })
        : await tx.legalDraft.create({ data: { ...key, ...data } });
      return { draftVersion: saved.version };
    });
  }

  /** Publica el borrador guardado, el mismo que se vio en la vista previa. No se puede deshacer. */
  publish(actorId: string, type: LegalTextType, draftVersion: number): Promise<{ version: string }> {
    const dbType = DB_TYPE[type];
    const key = { type: dbType, language: LANGUAGE };
    return this.change(actorId, async (tx) => {
      const draft = await tx.legalDraft.findUnique({ where: { type_language: key } });
      if (draft?.version !== draftVersion) throw draftChanged();
      const documents = await tx.legalDocument.findMany({
        where: { type: dbType },
        orderBy: [{ effectiveFrom: 'desc' }, { id: 'asc' }],
        select: { version: true, language: true, content: true, effectiveFrom: true },
      });
      const current = documents.find((d) => d.language === LANGUAGE);
      if (current && current.content.replace(/\r\n?/g, '\n').trim() === draft.content) {
        throw conflict(LegalProblemCode.LEGAL_TEXT_UNCHANGED, 'El borrador es igual al texto vigente');
      }
      const now = this.clock.now();
      const version = nextVersion(documents.map((d) => d.version));
      await tx.legalDocument.create({
        data: {
          ...key,
          version,
          content: draft.content,
          // Pendiente de revisión de un abogado, se publique como se publique.
          isDraft: true,
          effectiveFrom: now,
          publishedById: actorId,
          publishedAt: now,
        },
      });
      await tx.legalDraft.delete({ where: { type_language: key } });
      await this.activity.record(
        { action: ActivityAction.LEGAL_TEXT_PUBLISHED, actorId, reason: `${dbType}_${version.replace('.', '_')}` },
        tx,
      );
      return { version };
    });
  }

  private change<T>(actorId: string, work: (tx: PrismaTx) => Promise<T>): Promise<T> {
    return asAdministrator(this.prisma, this.clock, actorId, work);
  }
}
