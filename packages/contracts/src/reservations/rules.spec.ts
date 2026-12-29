import { describe, expect, it } from 'vitest';
import { bookingInputSchema } from './booking.js';
import { freeUnits, placeIds } from './rules.js';

const RESOURCE = '6f9619ff-8b86-4d01-b42d-00cf4fc964ff';

describe('lugares y unidades libres', () => {
  it('los lugares de un recurso son ids válidos y siempre los mismos', () => {
    expect(placeIds(RESOURCE.toUpperCase(), 2)).toEqual([
      '6f9619ff-8b86-4d01-b42d-00cf4fc90001',
      '6f9619ff-8b86-4d01-b42d-00cf4fc90002',
    ]);
  });

  it('lo que se toca justo en el borde no estorba', () => {
    const [a, b] = placeIds(RESOURCE, 2) as [string, string];
    const found = {
      resourceId: RESOURCE,
      slots: [],
      busy: [
        { from: '2027-03-01T08:00', to: '2027-03-01T10:00', unitIds: [a] },
        { from: '2027-03-01T11:00', to: '2027-03-01T12:00', unitIds: [b] },
      ],
    };
    const offer = { minimumHours: 1, isSpace: false, total: 2, unitIds: new Set([a, b]) };
    expect(freeUnits(found, offer, '2027-03-01T10:00', '2027-03-01T11:00')).toEqual([a, b]);
    expect(freeUnits(found, offer, '2027-03-01T09:30', '2027-03-01T11:30')).toEqual([]);
  });

  it('el pedido lleva medias horas, hasta un día, y el total que se vio', () => {
    const body = {
      id: RESOURCE,
      offerId: RESOURCE,
      from: '2027-03-01T23:00',
      to: '2027-03-02T01:00',
      quantity: 1,
      expectedTotal: '20.00',
    };
    expect(bookingInputSchema.safeParse(body).success).toBe(true);
    for (const bad of [{ to: body.from }, { to: '2027-03-03T00:00' }, { expectedTotal: '20' }, { quantity: 1.5 }]) {
      expect(bookingInputSchema.safeParse({ ...body, ...bad }).success).toBe(false);
    }
  });
});
