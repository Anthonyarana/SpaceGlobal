// R3 T420: fotos de un espacio (FR-024, FR-040). Las elegidas se quedan hasta que se suben, pase lo que pase. El orden
// se cambia con botones, así funciona con teclado. Cada foto lleva su texto alternativo.
import { type Resource, type ResourcePhoto, PHOTOS_MAX } from '@spaceglobal/contracts';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { CategoryDrawing } from './category-drawing';
import { loadPhoto, type PreparedPhoto } from './photo';
import { photoUrl } from './resources-api';

export interface QueuedPhoto {
  id: string;
  photo: PreparedPhoto;
  altText: string;
}

/** Las fotos elegidas que todavía no se subieron. */
export function usePhotoQueue() {
  const [items, setItems] = useState<QueuedPhoto[]>([]);
  const [preparing, setPreparing] = useState(false);
  return {
    items,
    preparing,
    /** Devuelve por qué no entraron todas, si pasó. */
    async add(files: File[], alreadySaved: number): Promise<'limit' | 'unreadable' | null> {
      const room = PHOTOS_MAX - alreadySaved - items.length;
      let failed: 'limit' | 'unreadable' | null = files.length > room ? 'limit' : null;
      setPreparing(true);
      try {
        for (const file of files.slice(0, Math.max(0, room))) {
          try {
            const photo = await loadPhoto(file);
            setItems((all) => [...all, { id: crypto.randomUUID(), photo, altText: '' }]);
          } catch {
            failed = 'unreadable';
          }
        }
      } finally {
        setPreparing(false);
      }
      return failed;
    },
    describe: (id: string, altText: string) => setItems((all) => all.map((p) => (p.id === id ? { ...p, altText } : p))),
    remove: (id: string) => setItems((all) => all.filter((p) => p.id !== id)),
  };
}
export type PhotoQueue = ReturnType<typeof usePhotoQueue>;

const PREVIEW_SIDE = 320;
const NONE: ResourcePhoto[] = [];

function Preview({ source, label }: { source: PreparedPhoto['preview']; label: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const scale = Math.min(1, PREVIEW_SIDE / Math.max(source.width, source.height)) || 1;
    canvas.width = Math.max(1, Math.round(source.width * scale));
    canvas.height = Math.max(1, Math.round(source.height * scale));
    canvas.getContext('2d')?.drawImage(source, 0, 0, canvas.width, canvas.height);
  }, [source]);
  return <canvas ref={ref} role="img" aria-label={label} className="max-h-48 max-w-full rounded-lg border" />;
}

const FIELD = 'h-[54px] w-full min-w-0 rounded-lg border border-input bg-background px-3 text-base';
const CARD = 'grid min-w-0 content-start gap-2 rounded-lg border p-3';

function AltField({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <div className="grid gap-1">
      <label htmlFor={id} className="text-[15px] font-semibold">
        {label}
      </label>
      <input id={id} value={value} maxLength={160} onChange={(e) => onChange(e.target.value)} className={FIELD} />
    </div>
  );
}

export interface PhotoChanges {
  move: (photoId: string, position: number) => Promise<boolean>;
  describe: (photoId: string, altText: string) => Promise<boolean>;
  remove: (photoId: string) => Promise<boolean>;
}

export interface PhotosSectionProps {
  companyId: string;
  /** `undefined` mientras el espacio no se ha registrado. */
  resource: Resource | undefined;
  name: string;
  queue: PhotoQueue;
  busy: boolean;
  changes: PhotoChanges;
  inputRef: React.Ref<HTMLInputElement>;
  /** Servicios y personal: la foto no es obligatoria. */
  optional: boolean;
  /** Para lo que no es un espacio: el dibujo de su categoría mientras no hay foto. */
  drawing: string | null;
  onChoose: (files: File[]) => void;
  onUpload: () => void;
}

export function PhotosSection(props: PhotosSectionProps) {
  const { companyId, resource, name, queue, busy, changes, inputRef, onChoose, onUpload, optional, drawing } = props;
  const { t } = useTranslation('companies', { keyPrefix: 'resources.photos' });
  const { t: tr } = useTranslation('companies', { keyPrefix: 'resources' });
  const saved = resource?.photos ?? NONE;
  /** Lo que se está escribiendo de cada foto guardada. */
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [removing, setRemoving] = useState<string | null>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  const questionRef = useRef<HTMLDivElement>(null);
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  /** Tras mover, el foco sigue a la foto: su orden en pantalla cambió. */
  const follow = useRef<{
    id: string;
    way: 'up' | 'down';
    position: number;
  } | null>(null);

  useEffect(() => {
    if (removing) questionRef.current?.focus();
  }, [removing]);
  useEffect(() => {
    const moved = follow.current;
    if (!moved || busy) return;
    const at = saved.findIndex((p) => p.id === moved.id);
    if (at !== moved.position - 1) return;
    const usable = (way: 'up' | 'down') => (way === 'up' ? at > 0 : at < saved.length - 1);
    const way = usable(moved.way) ? moved.way : moved.way === 'up' ? 'down' : 'up';
    buttons.current.get(`${moved.id}:${way}`)?.focus();
    follow.current = null;
  }, [saved, busy]);

  const move = async (photo: ResourcePhoto, position: number, way: 'up' | 'down') => {
    follow.current = { id: photo.id, way, position };
    if (!(await changes.move(photo.id, position))) follow.current = null;
  };
  /** Guardada, se muestra lo que quedó en el servidor, que pudo quitar espacios de más. */
  const describe = async (photoId: string, text: string) => {
    if (!(await changes.describe(photoId, text))) return;
    setTexts(({ [photoId]: _, ...others }) => others);
  };
  const remove = async (photoId: string) => {
    if (!(await changes.remove(photoId))) return;
    setRemoving(null);
    titleRef.current?.focus();
  };
  const ref = (key: string) => (node: HTMLButtonElement | null) => {
    if (node) buttons.current.set(key, node);
    else buttons.current.delete(key);
  };

  return (
    <section aria-labelledby="photos-title" className="grid gap-4 rounded-xl border bg-background p-4 sm:p-6">
      <h2 id="photos-title" ref={titleRef} tabIndex={-1} className="text-lg font-semibold outline-none">
        {t('title')}
      </h2>
      <p className="text-sm text-muted-foreground">
        {t(optional ? 'introOptional' : 'intro')} {t('describeHint')}
      </p>
      {saved.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {saved.map((photo, i) => {
            const n = i + 1;
            const text = texts[photo.id] ?? photo.altText;
            return (
              <li key={photo.id} className={CARD}>
                <img
                  src={photoUrl(companyId, resource?.id ?? '', photo.id)}
                  alt={photo.altText || t('alt', { n, name })}
                  width={photo.width}
                  height={photo.height}
                  className="aspect-[4/3] h-auto w-full rounded-md border object-cover"
                />
                <AltField
                  id={`alt-${photo.id}`}
                  label={t('describe', { n })}
                  value={text}
                  onChange={(value) => setTexts((all) => ({ ...all, [photo.id]: value }))}
                />
                {text !== photo.altText ? (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={busy}
                    onClick={() => void describe(photo.id, text)}
                  >
                    {t('saveText', { n })}
                  </Button>
                ) : null}
                {removing === photo.id ? (
                  <div
                    ref={questionRef}
                    tabIndex={-1}
                    role="group"
                    aria-label={t('removeQuestion', { n })}
                    className="grid gap-2 outline-none"
                  >
                    <p className="text-sm font-medium">{t('removeQuestion', { n })}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button type="button" disabled={busy} onClick={() => void remove(photo.id)}>
                        {t('removeConfirm')}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => {
                          setRemoving(null);
                          titleRef.current?.focus();
                        }}
                      >
                        {tr('cancel')}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      ref={ref(`${photo.id}:up`)}
                      aria-label={t('up', { n })}
                      disabled={busy || i === 0}
                      onClick={() => void move(photo, n - 1, 'up')}
                    >
                      <span aria-hidden="true">↑</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      ref={ref(`${photo.id}:down`)}
                      aria-label={t('down', { n })}
                      disabled={busy || i === saved.length - 1}
                      onClick={() => void move(photo, n + 1, 'down')}
                    >
                      <span aria-hidden="true">↓</span>
                    </Button>
                    <Button type="button" variant="outline" disabled={busy} onClick={() => setRemoving(photo.id)}>
                      {t('remove', { n })}
                    </Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      ) : drawing && queue.items.length === 0 ? (
        <div className="grid justify-items-start gap-2">
          <CategoryDrawing code={drawing} className="w-full max-w-64" />
          <p className="text-sm">{t('drawing')}</p>
        </div>
      ) : resource ? (
        <p className="text-sm">{t('none')}</p>
      ) : null}
      {queue.items.length > 0 ? (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {queue.items.map((item, i) => (
            <li key={item.id} className={CARD}>
              <Preview source={item.photo.preview} label={t('newAlt', { n: i + 1 })} />
              <AltField
                id={`new-alt-${item.id}`}
                label={t('describeNew', { n: i + 1 })}
                value={item.altText}
                onChange={(value) => queue.describe(item.id, value)}
              />
              <Button type="button" variant="outline" disabled={busy} onClick={() => queue.remove(item.id)}>
                {t('removeNew', { n: i + 1 })}
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="grid gap-2">
        <label htmlFor="resource-photos" className="text-[15px] font-semibold">
          {t('choose')}
        </label>
        <input
          ref={inputRef}
          id="resource-photos"
          type="file"
          multiple
          accept="image/jpeg,image/png"
          aria-describedby="content-warning"
          disabled={queue.preparing || busy}
          className="w-full min-w-0 text-sm file:mr-3 file:rounded-md file:border file:bg-background file:px-3 file:py-2 file:font-medium"
          onChange={(event) => {
            const files = [...(event.currentTarget.files ?? [])];
            // Se vacía para que elegir otra vez el mismo archivo también avise.
            event.currentTarget.value = '';
            onChoose(files);
          }}
        />
        {queue.preparing ? <p role="status">{t('preparing')}</p> : null}
      </div>
      {resource && queue.items.length > 0 ? (
        <Button type="button" className="justify-self-start" disabled={busy} onClick={onUpload}>
          {busy ? t('uploading') : t('upload')}
        </Button>
      ) : null}
    </section>
  );
}
