// Siluetas de carga: bloques con el tamaño y el lugar del contenido final, con un brillo suave (index.css). Aparecen
// solo si la carga tarda más de 300 ms, para que lo rápido no parpadee. El lector de pantalla oye el texto de siempre.
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function Skeleton({ className }: { className?: string }) {
  return <span aria-hidden="true" className={cn('skeleton block max-w-full rounded-md', className)} />;
}

/** Envuelve las siluetas y anuncia qué se está cargando. */
export function LoadingBlock({ label, className, children }: { label: string; className?: string; children: ReactNode }) {
  return (
    <div role="status">
      <span className="sr-only">{label}</span>
      <div aria-hidden="true" className={cn('skeleton-late', className)}>
        {children}
      </div>
    </div>
  );
}

const WIDTHS = ['w-48', 'w-56', 'w-36', 'w-44', 'w-40'];

/** Tarjeta de datos con etiqueta y valor, como las de "Mi cuenta" y "Mi negocio". */
export function SkeletonRows({ rows }: { rows: number }) {
  return (
    <div className="rounded-xl border bg-background px-5 py-2 sm:px-6">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="grid gap-1 border-b py-3.5 last:border-b-0 sm:grid-cols-3 sm:gap-4">
          <div className="flex h-5 items-center">
            <Skeleton className="h-3.5 w-24" />
          </div>
          <div className="sm:col-span-2">
            <div className="flex h-6 items-center">
              <Skeleton className={cn('h-4', WIDTHS[i % WIDTHS.length])} />
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** Título principal de una página (h1). */
export function SkeletonTitle() {
  return <Skeleton className="h-[30px] w-56 sm:h-[35px] sm:w-72" />;
}

/** Página privada completa mientras se comprueba la sesión: el menú, el título y una tarjeta de datos. */
export function PrivatePageSkeleton({ label, rows }: { label: string; rows: number }) {
  return (
    <div className="flex flex-1 flex-col">
      <LoadingBlock label={label} className="lg:grid lg:min-h-96 lg:grid-cols-[248px_minmax(0,1fr)]">
        <div className="flex gap-1 overflow-hidden border-b px-3 py-2 lg:flex-col lg:border-r lg:border-b-0 lg:px-3.5 lg:py-5">
          {['w-20', 'w-20', 'w-20', 'w-24'].map((width, i) => (
            <div key={i} className="flex h-11 shrink-0 items-center px-3.5">
              <Skeleton className={cn('h-4', width)} />
            </div>
          ))}
        </div>
        <div className="px-4 py-7 sm:px-8 sm:py-9">
          <div className="mx-auto grid max-w-4xl gap-6">
            <SkeletonTitle />
            <SkeletonRows rows={rows} />
          </div>
        </div>
      </LoadingBlock>
    </div>
  );
}
