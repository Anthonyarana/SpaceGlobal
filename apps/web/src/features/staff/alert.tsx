import type { ReactNode } from 'react';

/** Error de una acción del panel. */
export function Alert({ children }: { children: ReactNode }) {
  return children ? (
    <div role="alert" className="rounded-md border border-destructive bg-destructive-soft p-3 text-sm">
      {children}
    </div>
  ) : null;
}
