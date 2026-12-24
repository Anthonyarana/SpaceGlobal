// Un día inventado para la portada: muestra cómo cambia el precio según la hora. No son anuncios reales; cuando exista
// el catálogo (R3), el tablero recibirá la disponibilidad del servidor con esta misma forma.
export const OPENING = 7;

export type HourState = 'idle' | 'free' | 'demand' | 'busy';
export interface SampleOffer {
  id: string;
  name: string;
  place: string;
  /** Precio por hora en USD; la hora ociosa baja y la de alta demanda sube. */
  price: { idle: number; free: number; demand: number };
  hours: readonly HourState[];
}
export interface HourRun {
  state: HourState;
  from: number;
  to: number;
}

const CODE = { i: 'idle', f: 'free', d: 'demand', x: 'busy' } as const;
/** Un carácter por hora, de 7:00 a 21:00. */
const day = (pattern: string): HourState[] => [...pattern].map((c) => CODE[c as keyof typeof CODE]);

export const SAMPLE_OFFERS: readonly SampleOffer[] = [
  {
    id: 'cotopaxi',
    name: 'Sala Cotopaxi',
    place: 'La Carolina, Quito',
    price: { idle: 12.6, free: 18, demand: 20.7 },
    hours: day('xfddfffiiifxxf'),
  },
  {
    id: 'yaku',
    name: 'Auditorio Yaku',
    place: 'El Batán, Quito',
    price: { idle: 61.75, free: 95, demand: 114 },
    hours: day('fiiixxxffxfddd'),
  },
  {
    id: 'proyector',
    name: 'Proyector láser 4K',
    place: 'La Mariscal, Quito',
    price: { idle: 7.2, free: 9, demand: 9 },
    hours: day('iiixifffffffxf'),
  },
  {
    id: 'tomebamba',
    name: 'Sala Tomebamba',
    place: 'El Ejido, Cuenca',
    price: { idle: 9.8, free: 14, demand: 14 },
    hours: day('ffxfffffiixxff'),
  },
  {
    id: 'furgon',
    name: 'Furgón con conductor',
    place: 'Carcelén, Quito',
    price: { idle: 16.8, free: 21, demand: 21 },
    hours: day('fxffiiiiffxxff'),
  },
];

/** Une las horas seguidas que comparten estado. */
export function runsOf(hours: readonly HourState[]): HourRun[] {
  const runs: HourRun[] = [];
  hours.forEach((state, i) => {
    const last = runs.at(-1);
    if (last?.state === state) last.to += 1;
    else runs.push({ state, from: OPENING + i, to: OPENING + i + 1 });
  });
  return runs;
}
