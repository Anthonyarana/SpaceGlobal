import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { LoadingBlock, SkeletonRows } from './skeleton';

afterEach(cleanup);

it('anuncia qué se carga y oculta las siluetas al lector de pantalla', () => {
  const { container } = render(
    <LoadingBlock label="Cargando tus negocios…">
      <SkeletonRows rows={3} />
    </LoadingBlock>,
  );
  expect(screen.getByRole('status').textContent).toBe('Cargando tus negocios…');
  const shapes = [...container.querySelectorAll('.skeleton')];
  expect(shapes).toHaveLength(6);
  expect(shapes.every((shape) => shape.closest('[aria-hidden="true"]'))).toBe(true);
});
