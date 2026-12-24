// Con la suite completa en paralelo, una PC ocupada tarda más de 1 s (el valor por defecto) en pintar una pantalla.
// Es solo la espera máxima de findBy* y waitFor: una pantalla que nunca aparece sigue fallando.
import { configure } from '@testing-library/react';

configure({ asyncUtilTimeout: 5000 });
