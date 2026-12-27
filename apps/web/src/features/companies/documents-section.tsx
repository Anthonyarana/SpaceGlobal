// R2B T330: documentos de un negocio para quien lo administra (historia 3; spec 003, FR-015 a FR-021). Antes de la
// primera carga se muestra el aviso de privacidad vigente y queda constancia (FR-019).
import {
  type CompanyDocument,
  type CompanyDocuments,
  CompanyProblemCode,
  DOCUMENT_MAX_BYTES,
  DocumentProblemCode,
} from '@spaceglobal/contracts';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { LoadingBlock, Skeleton } from '@/components/ui/skeleton';
import { type ApiError, useConsents, useLegalDocuments } from '@/features/account/api';
import { PrivacyNotice } from '@/features/account/privacy-notice';
import {
  documentUrl,
  useAcknowledgePrivacy,
  useDocuments,
  useSubmitDocuments,
  useUploadDocument,
} from './documents-api';

const KNOWN_ERRORS = new Set<string>([
  DocumentProblemCode.DOCUMENT_TYPE_NOT_ALLOWED,
  DocumentProblemCode.DOCUMENT_DAMAGED,
  DocumentProblemCode.DOCUMENT_TOO_LARGE,
  DocumentProblemCode.DOCUMENT_INCOMPLETE,
  DocumentProblemCode.DOCUMENTS_LOCKED,
  DocumentProblemCode.DOCUMENT_NOT_REQUIRED,
  DocumentProblemCode.DOCUMENTS_MISSING,
  DocumentProblemCode.PRIVACY_NOTICE_NOT_SHOWN,
  DocumentProblemCode.UPLOADS_BUSY,
  CompanyProblemCode.VERSION_CONFLICT,
  CompanyProblemCode.FORBIDDEN_ROLE,
]);

/** Texto para lo que respondió el servidor, o Nginx: corta lo que pasa de 5 MB o de sus subidas a la vez sin explicar nada. */
function useProblemText() {
  const { t } = useTranslation('companies');
  return (error: ApiError): string => {
    if (error.status === 413) return t('documents.errors.DOCUMENT_TOO_LARGE');
    if (error.status === 503 && !error.problem) return t('documents.errors.UPLOADS_BUSY');
    if (error.status === 429) {
      return t('documents.errors.limit', { count: Math.max(1, Math.ceil((error.retryAfterSeconds ?? 3600) / 3600)) });
    }
    return KNOWN_ERRORS.has(error.code)
      ? t(`documents.errors.${error.code}` as 'documents.errors.default')
      : t('documents.errors.default');
  };
}

function DocumentCard({
  companyId,
  item,
  ready,
  busy,
  onPick,
}: {
  companyId: string;
  item: CompanyDocument;
  /** Ya vio el aviso de privacidad. */
  ready: boolean;
  busy: boolean;
  onPick: (file: File) => void;
}) {
  const { t } = useTranslation('companies');
  const input = useRef<HTMLInputElement>(null);
  const [showing, setShowing] = useState(false);
  const name = t(`documents.types.${item.type}`);
  const titleId = `documento-${item.type}`;
  const file = item.file;
  const url = file ? documentUrl(companyId, item.type, file.uploadedAt) : '';

  return (
    <li aria-labelledby={titleId} className="grid gap-2 border-t py-4 first:border-t-0">
      <h3 id={titleId} className="font-semibold break-words">
        {name}
      </h3>
      <p className="text-sm text-muted-foreground">
        {file
          ? `${t(`documents.states.${file.state}`)} · ${file.format} · ${t('documents.size', {
              size: Math.max(1, Math.round(file.size / 1024)),
            })}`
          : t('documents.missing')}
      </p>
      {file?.observation ? (
        <p className="rounded-md bg-soft p-3 text-sm break-words">
          <strong>{t('documents.observation')}</strong> {file.observation}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {file && file.format === 'PDF' ? (
          <Button asChild variant="outline">
            <a href={url} download>
              {t('documents.download')}
              <span className="sr-only">: {name}</span>
            </a>
          </Button>
        ) : null}
        {file && file.format !== 'PDF' ? (
          <Button type="button" variant="outline" aria-expanded={showing} onClick={() => setShowing(!showing)}>
            {showing ? t('documents.hide') : t('documents.show')}
            <span className="sr-only">: {name}</span>
          </Button>
        ) : null}
        {item.canUpload && ready ? (
          <>
            <Button type="button" variant={file ? 'outline' : 'default'} disabled={busy} onClick={() => input.current?.click()}>
              {file ? t('documents.replace') : t('documents.upload')}
              <span className="sr-only">: {name}</span>
            </Button>
            <input
              ref={input}
              type="file"
              hidden
              accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
              aria-label={t('documents.fileFor', { name })}
              onChange={(event) => {
                const picked = event.target.files?.[0];
                // Se vacía para que elegir otra vez el mismo archivo vuelva a intentarlo.
                event.target.value = '';
                if (picked) onPick(picked);
              }}
            />
          </>
        ) : null}
      </div>
      {showing && file && file.format !== 'PDF' ? (
        <img src={url} alt={t('documents.imageOf', { name })} className="max-h-96 max-w-full rounded-md border" />
      ) : null}
    </li>
  );
}

function List({ companyId, data }: { companyId: string; data: CompanyDocuments }) {
  const { t } = useTranslation('companies');
  const problemText = useProblemText();
  const legal = useLegalDocuments();
  const consents = useConsents();
  const acknowledge = useAcknowledgePrivacy();
  const upload = useUploadDocument(companyId);
  const submit = useSubmitDocuments(companyId);
  const [message, setMessage] = useState<{ error: boolean; text: string } | null>(null);

  const privacy = legal.data?.find((d) => d.type === 'PRIVACY' && d.locale.startsWith('es'));
  const shown = consents.data?.some((c) => c.type === 'PRIVACY' && c.documentId === privacy?.id) ?? false;
  const editable = data.documents.some((d) => d.canUpload);
  const busy = upload.isPending || submit.isPending;

  const send = async (type: CompanyDocument['type'], file: File) => {
    const name = t(`documents.types.${type}`);
    if (file.size > DOCUMENT_MAX_BYTES) {
      setMessage({ error: true, text: `${name}: ${t('documents.errors.DOCUMENT_TOO_LARGE')}` });
      return;
    }
    setMessage({ error: false, text: t('documents.uploading', { name }) });
    try {
      await upload.mutateAsync({ type, file });
      setMessage({ error: false, text: t('documents.uploaded', { name }) });
    } catch (error) {
      setMessage({ error: true, text: `${name}: ${problemText(error as ApiError)}` });
    }
  };

  const sendForReview = async () => {
    setMessage(null);
    try {
      await submit.mutateAsync(data.version);
      setMessage({ error: false, text: t('documents.sent') });
    } catch (error) {
      setMessage({ error: true, text: problemText(error as ApiError) });
    }
  };

  return (
    <>
      {editable && !shown ? (
        privacy && !consents.isPending ? (
          <div className="grid justify-items-start gap-3">
            <p>{t('documents.noticeFirst')}</p>
            <PrivacyNotice privacy={privacy} />
            {acknowledge.isError ? <p role="alert">{problemText(acknowledge.error)}</p> : null}
            <Button type="button" disabled={acknowledge.isPending} onClick={() => acknowledge.mutate(privacy.id)}>
              {t('documents.noticeSeen')}
            </Button>
          </div>
        ) : legal.isError || consents.isError ? (
          <p role="alert">{t('documents.noticeUnavailable')}</p>
        ) : null
      ) : null}
      {editable ? <p className="text-sm text-muted-foreground">{t('documents.formats')}</p> : null}
      <ul>
        {data.documents.map((item) => (
          <DocumentCard
            key={item.type}
            companyId={companyId}
            item={item}
            ready={shown}
            busy={busy}
            onPick={(file) => void send(item.type, file)}
          />
        ))}
      </ul>
      {/* La región existe siempre, para que el lector de pantalla anuncie lo que aparezca. */}
      <p role={message?.error ? 'alert' : 'status'} className={message ? 'rounded-md bg-soft p-3 text-sm font-medium' : 'sr-only'}>
        {message?.text}
      </p>
      {editable ? (
        <div className="grid justify-items-start gap-2">
          <Button type="button" disabled={!data.canSubmit || busy} onClick={() => void sendForReview()}>
            {t('documents.submit')}
          </Button>
          {!data.canSubmit ? (
            <p className="text-sm text-muted-foreground">
              {t(data.status === 'REJECTED' ? 'documents.changeOne' : 'documents.needAll')}
            </p>
          ) : null}
        </div>
      ) : null}
    </>
  );
}

export function DocumentsSection({ companyId }: { companyId: string }) {
  const { t } = useTranslation('companies');
  const documents = useDocuments(companyId);
  return (
    <section aria-labelledby="documents-title" className="grid gap-3 rounded-xl border bg-background px-5 py-4 sm:px-6">
      <h2 id="documents-title" className="text-lg font-semibold">
        {t('documents.title')}
      </h2>
      {documents.isPending ? (
        <LoadingBlock label={t('documents.loading')} className="grid gap-3">
          <Skeleton className="h-5 w-44" />
          <Skeleton className="h-16 w-full" />
          <Skeleton className="h-16 w-full" />
        </LoadingBlock>
      ) : documents.data ? (
        <List companyId={companyId} data={documents.data} />
      ) : (
        <div className="grid justify-items-start gap-3">
          <p role="alert">{t('documents.unavailable')}</p>
          <Button type="button" variant="outline" onClick={() => void documents.refetch()}>
            {t('list.retry')}
          </Button>
        </div>
      )}
    </section>
  );
}
