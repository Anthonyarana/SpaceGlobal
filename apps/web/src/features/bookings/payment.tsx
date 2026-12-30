// R4 6A (FR-013, FR-015, FR-040): pagar. El pago es simulado: no se pide tarjeta ni ningún dato. La casilla de las reglas
// empieza sin marcar. Si no se sabe cómo quedó, no se dice ni que se pagó ni que falló: se ofrece «Comprobar pago».
import { type BookingDetail, bookingSchema, type Simulation } from '@spaceglobal/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button } from '@/components/ui/button';
import { ApiError, request, useMe } from '@/features/account/api';
import { RESERVATIONS_API } from '@/features/catalog/reservations-api';
import { money } from '@/features/public/money';
import { bookingsKey } from './api';

/** `failed`: seguro que no se cobró. `unknown`: no se pudo saber. */
export type Outcome = 'paid' | 'rejected' | 'expired' | 'unavailable' | 'failed' | 'unknown' | Refused;
/** R4: reservada a nombre de un negocio por el que ya no puede pagar. Sigue guardada hasta que venza. */
type Refused = 'notAuthorized' | 'suspended' | 'limit';

type Read = () => Promise<{ data?: BookingDetail | undefined; isError: boolean }>;

export function usePayment(bookingId: string, read: Read) {
  const client = useQueryClient();
  const userId = useMe().data?.id ?? '';
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  /** El mismo intento se repite con el mismo id hasta saber cómo quedó: no se cobra dos veces. */
  const attempt = useRef<{ id: string; simulate: Simulation } | null>(null);
  const settle = (result: Outcome | null) => {
    if (result !== 'unknown') attempt.current = null;
    setOutcome(result);
  };
  const refresh = () =>
    Promise.all([
      client.invalidateQueries({ queryKey: bookingsKey(userId) }),
      client.invalidateQueries({ queryKey: ['public'] }),
    ]);
  /** Qué dice el servidor ahora. Al preguntar, él mismo consulta a finanzas. */
  const look = async () => {
    const { data, isError } = await read();
    if (isError || !data) return settle('unknown');
    if (data.status === 'CONFIRMED') return settle('paid');
    // Sigue sin saberse: se ve el aviso de comprobación.
    if (data.paymentPending) return setOutcome(null);
    settle(data.status === 'HELD' ? 'failed' : null);
  };
  const mutation = useMutation({
    mutationFn: (simulate: Simulation) => {
      if (attempt.current?.simulate !== simulate) attempt.current = { id: crypto.randomUUID(), simulate };
      const body = JSON.stringify({ attemptId: attempt.current.id, acceptedRules: true, simulate });
      const path = `/bookings/${encodeURIComponent(bookingId)}/payment`;
      return request(path, (d) => bookingSchema.parse(d), { method: 'POST', body }, RESERVATIONS_API);
    },
    onMutate: () => setOutcome(null),
    onSuccess: async () => {
      settle('paid');
      await refresh();
    },
    onError: async (error) => {
      const code = error instanceof ApiError ? error.code : '';
      if (code === 'PAYMENT_REJECTED') settle('rejected');
      else if (code === 'PAYMENT_LIMIT') settle('limit');
      else if (code === 'EXPIRED') settle('expired');
      else if (code === 'NOT_BOOKABLE') settle('unavailable');
      else if (code === 'COMPANY_SUSPENDED') settle('suspended');
      // Sin permiso, o ya fuera del negocio (404): no se cobró.
      else if (code === 'NOT_AUTHORIZED_FOR_COMPANY' || (error instanceof ApiError && error.status === 404)) {
        settle('notAuthorized');
      } else await look();
      // Sin esperar: el aviso ya salió y los botones vuelven a servir.
      void refresh();
    },
  });
  const check = useMutation({ mutationFn: look, onSuccess: refresh });
  return {
    outcome,
    paying: mutation.isPending,
    pay: (simulate: Simulation) => mutation.mutate(simulate),
    checking: check.isPending,
    check: () => check.mutate(),
  };
}

export function PayPanel({
  booking,
  paying,
  onPay,
}: {
  booking: BookingDetail;
  paying: boolean;
  onPay: (simulate: Simulation) => void;
}) {
  const { t } = useTranslation('catalog', { keyPrefix: 'pay' });
  const [accepted, setAccepted] = useState(false);
  const [missing, setMissing] = useState(false);
  const box = useRef<HTMLInputElement>(null);
  const pay = (simulate: Simulation) => {
    if (!accepted) {
      setMissing(true);
      box.current?.focus();
      return;
    }
    onPay(simulate);
  };
  const total = money({ amount: booking.total, currency: booking.currency });
  return (
    <section aria-labelledby="pay-title" className="grid gap-3 rounded-xl border bg-background p-4">
      <h2 id="pay-title" className="text-xl font-semibold">
        {t('title')}
      </h2>
      <p className="rounded-lg border border-primary bg-soft p-3 font-medium">{t('simulated')}</p>
      <p>{t(booking.onBehalfOfCompanyId ? 'sharedBusiness' : 'shared')}</p>
      <div className="grid gap-1">
        <label className="flex min-h-11 items-center gap-3">
          <input
            ref={box}
            type="checkbox"
            checked={accepted}
            required
            aria-invalid={missing && !accepted ? true : undefined}
            aria-describedby={missing && !accepted ? 'rules-missing' : undefined}
            className="size-6 shrink-0 accent-primary focus-visible:outline-2 focus-visible:outline-offset-2"
            onChange={(event) => setAccepted(event.target.checked)}
          />
          {t('accept')}
        </label>
        {missing && !accepted ? (
          <p id="rules-missing" role="alert" className="pl-9 text-sm font-medium text-destructive">
            {t('acceptMissing')}
          </p>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="button" size="lg" disabled={paying} onClick={() => pay('APPROVE')}>
          {paying ? t('paying') : t('approve', { total })}
        </Button>
        <Button type="button" size="lg" variant="outline" disabled={paying} onClick={() => pay('REJECT')}>
          {t('reject')}
        </Button>
      </div>
    </section>
  );
}
