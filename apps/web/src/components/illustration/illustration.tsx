import { cn } from '@/lib/utils';
import { type SceneKind, sceneFor } from './scene';

/** Dibujo decorativo de un tipo de espacio o recurso. */
export function Illustration({ kind, className }: { kind: SceneKind; className?: string }) {
  const { faces, viewBox } = sceneFor(kind);
  return (
    <div className={cn('relative w-full', className)}>
      <svg viewBox={viewBox} aria-hidden="true" className="absolute inset-0 size-full">
        {faces.map((face, i) => (
          <path key={i} d={face.d} fill={face.c} stroke={face.o ? 'none' : face.c} strokeWidth={0.25} opacity={face.o} />
        ))}
      </svg>
    </div>
  );
}
