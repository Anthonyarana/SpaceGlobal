import { type ReactNode, useEffect, useRef } from 'react';

/** Un aviso que recibe el foco al aparecer. Con `focus={false}`, no: sale al cargar la página, no por algo que se hizo. */
export function Notice({
  children,
  className = '',
  focus = true,
}: {
  children: ReactNode;
  className?: string;
  focus?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const wanted = useRef(focus);
  useEffect(() => {
    if (wanted.current) ref.current?.focus();
  }, []);
  return (
    <div ref={ref} tabIndex={-1} className={`grid gap-2 rounded-lg border p-3 focus-visible:outline-2 ${className}`}>
      {children}
    </div>
  );
}
