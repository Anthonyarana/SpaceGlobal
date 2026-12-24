import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import '@/i18n';
import { DayBoard } from './day-board';
import { runsOf, SAMPLE_OFFERS } from './sample-day';

describe('tablero de horas de la portada', () => {
  it('avisa de que los datos son inventados y cambia título y precio al mover la hora', () => {
    render(<DayBoard />);
    expect(screen.getByText(/datos inventados/)).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'A las 16:00, 2 opciones tienen descuento' })).toBeTruthy();
    const cotopaxi = screen.getByText('Sala Cotopaxi').closest('li') as HTMLElement;
    expect(within(cotopaxi).getByText('$12,60')).toBeTruthy();

    const slider = screen.getByRole('slider', { name: 'Mueve la hora' });
    fireEvent.change(slider, { target: { value: '18' } });
    expect(screen.getByRole('heading', { name: 'A las 18:00, ninguna opción tiene descuento' })).toBeTruthy();
    expect(within(cotopaxi).getByText('Ocupada')).toBeTruthy();
    expect(slider.getAttribute('aria-valuetext')).toBe('De 18:00 a 19:00');

    fireEvent.change(slider, { target: { value: '10' } });
    expect(within(cotopaxi).getByText('$20,70')).toBeTruthy();
    expect(within(cotopaxi).getByText('alta demanda')).toBeTruthy();
  });

  it('cada opción de muestra cubre las 14 horas del día sin huecos', () => {
    for (const offer of SAMPLE_OFFERS) {
      const runs = runsOf(offer.hours);
      expect(runs[0]?.from).toBe(7);
      expect(runs.at(-1)?.to).toBe(21);
      runs.slice(1).forEach((run, i) => expect(run.from).toBe(runs[i]?.to));
    }
  });
});
