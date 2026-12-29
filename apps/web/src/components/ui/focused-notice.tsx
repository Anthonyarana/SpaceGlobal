import { type ReactNode, useEffect, useRef } from 'react';

/** Un aviso que recibe el foco al aparecer. */
export function Notice({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div ref={ref} tabIndex={-1} className={`grid gap-2 rounded-lg border p-3 focus-visible:outline-2 ${className}`}>
      {children}
    </div>
  );
}
