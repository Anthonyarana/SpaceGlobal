// Con la suite completa en paralelo, una PC ocupada tardó hasta 9 s en pintar una pantalla (por defecto se espera 1 s).
// Es solo la espera máxima de findBy* y waitFor: una pantalla que nunca aparece sigue fallando.
import { configure } from '@testing-library/react';

configure({ asyncUtilTimeout: 15_000 });
