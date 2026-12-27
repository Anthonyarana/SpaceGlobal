// R3 T407 (FR-041): barra fina arriba al cambiar de pantalla. Sigue mientras la pantalla nueva pide datos.
import { useIsFetching } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useLocation } from 'react-router';

/** Lo mínimo que se ve, para que no sea un parpadeo. */
const MINIMUM_MS = 300;
const DONE_MS = 250;

export function RouteProgress() {
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const fetching = useIsFetching() > 0;
  const [path, setPath] = useState(pathname);
  const [phase, setPhase] = useState<'idle' | 'loading' | 'done'>('idle');

  if (pathname !== path) {
    setPath(pathname);
    setPhase('loading');
  }

  useEffect(() => {
    if (phase === 'idle' || (phase === 'loading' && fetching)) return undefined;
    const timer = setTimeout(
      () => setPhase(phase === 'loading' ? 'done' : 'idle'),
      phase === 'loading' ? MINIMUM_MS : DONE_MS,
    );
    return () => clearTimeout(timer);
  }, [phase, fetching, path]);

  if (phase === 'idle') return null;
  return (
    <div role="progressbar" aria-label={t('app.loadingScreen')} className="pointer-events-none fixed inset-x-0 top-0 z-30 h-[3px]">
      <div key={path} data-done={phase === 'done' ? '' : undefined} className="route-progress h-full bg-primary" />
    </div>
  );
}
