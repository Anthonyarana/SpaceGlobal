// R3 T428: cuántas unidades hay, cuántas se ofrecen (las que están en el establecimiento del recurso) y cuántas no.
import type { Stock } from '@spaceglobal/contracts';
import type { PrismaTx } from '../infrastructure/persistence/prisma.service.js';

export async function stockOf(tx: PrismaTx, resourceId: string, establishmentId: string): Promise<Stock> {
  const where = { resourceId, removedAt: null };
  const [total, offered] = [
    await tx.inventoryUnit.count({ where }),
    await tx.inventoryUnit.count({ where: { ...where, establishmentId } }),
  ];
  return { total, offered, elsewhere: total - offered };
}
