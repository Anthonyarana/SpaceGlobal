// El precio como se escribe en Ecuador.
import type { Money } from '@spaceglobal/contracts';

const FORMAT = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' });

export const money = (price: Money) => FORMAT.format(Number(price.amount));
