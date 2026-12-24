// Escenas isométricas dibujadas con cajas, sin archivos de imagen. Son provisionales: cuando exista el catálogo (R3), cada
// espacio mostrará sus fotos y el dibujo quedará para los que no tengan. Los colores siguen la paleta de index.css.

export type SceneKind = 'meetingRoom' | 'office' | 'auditorium' | 'technology' | 'furniture' | 'tools' | 'staff' | 'logistics';

type P3 = [number, number, number];
type Tone = [top: string, left: string, right: string];
export type Face = { d: string; c: string; o?: number };
type Piece = { order: number; faces: { p: P3[] | P3[][]; c: string; o?: number | undefined }[] };

const T = {
  teal: ['#4fa9b6', '#2f8794', '#1f6c78'], petrol: ['#1f6470', '#124b56', '#0b3a44'], wood: ['#ecd0ab', '#d3ad82', '#bb9367'],
  gray: ['#cfdadd', '#a9babf', '#8a9ea4'], light: ['#ffffff', '#eaf4f5', '#d8e8ea'], plant: ['#7fa65a', '#5f8541', '#4a6b31'], dark: ['#35525a', '#1c363d', '#10242b'],
} satisfies Record<string, Tone>;

const project = ([x, y, z]: P3): [number, number] => [(x - y) * 0.866, (x + y) * 0.5 - z];

function box(x: number, y: number, z: number, w: number, d: number, h: number, t: Tone, order = 0): Piece {
  const X = x + w, Y = y + d, Z = z + h;
  return { order: x + w / 2 + y + d / 2 + z * 0.02 + order, faces: [
    { p: [[x, y, Z], [X, y, Z], [X, Y, Z], [x, Y, Z]], c: t[0] },
    { p: [[x, Y, z], [X, Y, z], [X, Y, Z], [x, Y, Z]], c: t[1] },
    { p: [[X, y, z], [X, Y, z], [X, Y, Z], [X, y, Z]], c: t[2] },
  ] };
}
const at = (order: number, p: Piece): Piece => ({ ...p, order });
const plane = (order: number, c: string, p: P3[], o?: number): Piece => ({ order, faces: [{ p, c, o }] });
const turn = Array.from({ length: 24 }, (_, i) => (i / 24) * Math.PI * 2);
/** Disco sobre la cara izquierda (y fija) o derecha (x fija). */
const disc = (order: number, c: string, axis: 'x' | 'y', [x, y, z]: P3, r: number): Piece =>
  plane(order, c, turn.map((a) => (axis === 'y' ? [x + Math.cos(a) * r, y, z + Math.sin(a) * r] : [x, y + Math.cos(a) * r, z + Math.sin(a) * r])));

type Facing = 'x+' | 'x-' | 'y+' | 'y-';
/** Silla de 10 × 10; `facing` indica hacia dónde se sienta la persona. */
function chair(x: number, y: number, facing: Facing, t: Tone = T.teal): Piece[] {
  const legs = ([[0, 0], [8.5, 0], [0, 8.5], [8.5, 8.5]] as const).map(([a, b]) => box(x + a, y + b, 0, 1.5, 1.5, 8, T.dark, -3));
  const r = { 'y+': [0, 0, 10, 2], 'y-': [0, 8, 10, 2], 'x+': [0, 0, 2, 10], 'x-': [8, 0, 2, 10] }[facing] as [number, number, number, number];
  return [...legs, box(x, y, 8, 10, 10, 2, t), box(x + r[0], y + r[1], 10, r[2], r[3], 11, t, facing.endsWith('+') ? -1 : 1)];
}
function plantPot(x: number, y: number): Piece[] {
  return [box(x, y, 0, 8, 8, 8, T.light), box(x - 1, y - 1, 8, 10, 10, 9, T.plant, 0.5), box(x + 1, y + 1, 17, 6, 6, 6, T.plant, 1)];
}
function room(w: number, d: number, height = 46): Piece[] {
  const windows = Math.max(2, Math.round(d / 34)), step = d / windows;
  return [
    box(-3, -3, -4, w + 3, d + 3, 4, ['#f2fafb', '#b3d2d7', '#98bfc5'], -999),
    box(-3, -3, 0, 3, d + 3, height, ['#ffffff', '#cfe8eb', '#e0f1f3'], -900), box(0, -3, 0, w, 3, height, ['#ffffff', '#d8ecef', '#b9dade'], -899),
    ...Array.from({ length: windows }, (_, i): Piece => {
      const a = i * step + step * 0.18, b = (i + 1) * step - step * 0.18;
      return { order: -800, faces: [
        { p: [[0, a, 14], [0, b, 14], [0, b, height - 8], [0, a, height - 8]], c: '#ffffff' },
        // La luz de la ventana cae sobre el piso.
        { p: [[4, a + 6, 0], [4, b + 6, 0], [34, b + 18, 0], [34, a + 18, 0]], c: '#ffffff', o: 0.8 },
      ] };
    }),
  ];
}
const screen = (x: number, width: number): Piece => ({ order: -700, faces: [
  { p: [[x, 0, 13], [x + width, 0, 13], [x + width, 0, 38], [x, 0, 38]], c: '#10242b' },
  { p: [[x + 2, 0, 15], [x + width - 2, 0, 15], [x + width - 2, 0, 36], [x + 2, 0, 36]], c: '#1f6470' }] });

function meetingRoom(seats: number): Piece[] {
  const side = Math.ceil((seats - 2) / 2), step = 15, length = side * step, w = length + 62, d = 92;
  const tables = [box(31, 34, 11, length, 24, 3, T.wood)];
  return [...room(w, d), screen(w / 2 - 22, 44), ...plantPot(8, d - 14), ...tables,
    box(37, 40, 0, 5, 12, 11, T.dark, -length), box(31 + length - 11, 40, 0, 5, 12, 11, T.dark, -length),
    ...Array.from({ length: side }, (_, i) => [...chair(33.5 + i * step, 20, 'y+'), ...chair(33.5 + i * step, 62, 'y-')]).flat(),
    ...chair(16, 41, 'x+'), ...chair(31 + length + 5, 41, 'x-')];
}
function office(seats: number): Piece[] {
  const col = Math.ceil(seats / 2), step = 34, w = col * step + 26, d = 108;
  const desk = (x: number, y: number) => [box(x, y, 11, 28, 16, 2.5, T.wood), box(x + 1, y + 1, 0, 2, 14, 11, T.gray, -6), box(x + 25, y + 1, 0, 2, 14, 11, T.gray, -6),
    box(x + 8, y + 4, 15, 13, 1.5, 9, T.dark, 1), box(x + 13, y + 4, 13, 3, 3, 2, T.gray, 0.5), ...chair(x + 9, y + 20, 'y-')];
  return [...room(w, d), ...plantPot(w - 14, 5), ...Array.from({ length: col }, (_, i) => [...desk(14 + i * step, 14), ...desk(14 + i * step, 62)]).flat()];
}
function auditorium(seats: number): Piece[] {
  const col = 20, rows = Math.min(10, Math.ceil(seats / col)), w = 56 + rows * 15, d = 176;
  const pieces: Piece[] = [box(-3, -3, -4, w + 3, d + 3, 4, ['#f2fafb', '#b3d2d7', '#98bfc5'], -999), box(-3, -3, 0, 3, d + 3, 66, ['#ffffff', '#cfe8eb', '#e0f1f3'], -900),
    box(0, -3, 0, w, 3, 66, ['#ffffff', '#d8ecef', '#c6e3e7'], -899), at(-500, box(0, 20, 0, 30, d - 40, 7, T.wood)),
    plane(-600, '#10242b', [[0, 42, 16], [0, d - 42, 16], [0, d - 42, 60], [0, 42, 60]]), plane(-599, '#1f6470', [[0, 45, 19], [0, d - 45, 19], [0, d - 45, 57], [0, 45, 57]]),
    at(-400, box(16, 44, 7, 6, 8, 14, T.petrol))];
  for (let f = 0; f < rows; f++) {
    const x = 48 + f * 15, z = f * 3.2;
    pieces.push(at(f * 10, box(x, 0, 0, 15, d, z + 0.1, T.light)));
    // Las butacas de una fila se juntan en un solo trazo por cara: 200 seatBlocks no pueden ser 1.200 elementos.
    const t = f < 2 ? T.petrol : T.teal, seatBlocks: Piece[] = [], backs: Piece[] = [];
    for (let c = 0; c < col; c++) {
      const y = 8 + c * 7.6 + (c > 4 ? 5 : 0) + (c > 14 ? 5 : 0);
      seatBlocks.push(box(x + 2, y, z, 5, 6.2, 5, t));
      backs.push(box(x + 7, y, z, 2, 6.2, 11, t));
    }
    pieces.push(...[seatBlocks, backs].map((g, i) => ({ order: f * 10 + 1 + i, faces: [1, 2, 0].map((k) => ({ p: g.map((b) => b.faces[k]!.p as P3[]), c: t[k]! })) })));
  }
  return pieces;
}
const floor = (w: number, d: number) => box(0, 0, -4, w, d, 4, ['#ffffff', '#cfe8eb', '#b3d2d7'], -999);

const RESOURCES: Record<Exclude<SceneKind, 'meetingRoom' | 'office' | 'auditorium'>, () => Piece[]> = {
  technology: () => [floor(150, 90), box(138, 8, 0, 4, 74, 62, T.light, -400), box(20, 28, 0, 34, 34, 16, T.wood), box(24, 32, 16, 26, 26, 10, T.teal, 20),
    plane(-390, '#b5dde2', [[138, 14, 10], [138, 76, 10], [138, 76, 54], [138, 14, 54]]), plane(150, '#8fd0d9', [[50, 45, 21], [138, 14, 54], [138, 14, 10], [138, 76, 10], [138, 76, 54]], 0.22),
    disc(200, '#10242b', 'x', [50, 45, 21], 4), disc(201, '#e3f4f6', 'x', [50.2, 45, 21], 2.3), box(28, 36, 26, 8, 2, 0.6, T.petrol, 200), box(28, 41, 26, 8, 2, 0.6, T.petrol, 200)],
  furniture: () => [floor(120, 84), ...[0, 1, 2, 3, 4].flatMap((i) => [0, 1, 2, 3].flatMap((j) => chair(12 + i * 21, 10 + j * 18, 'y+', j % 2 ? T.petrol : T.teal)))],
  tools: () => [floor(110, 78), box(10, 8, 0, 56, 26, 20, T.petrol), box(30, 16, 20, 16, 10, 4, T.dark, 1), plane(60, '#e3f4f6', [[16, 34, 6], [30, 34, 6], [30, 34, 13], [16, 34, 13]]),
    box(34, 48, 0, 22, 16, 9, T.dark, 30), box(40, 51, 9, 11, 10, 16, T.teal, 31), box(34, 49, 25, 34, 14, 14, T.teal, 32), box(68, 52, 28, 9, 8, 8, T.dark, 33), box(77, 55, 31, 22, 2, 2, T.gray, 34),
    plane(140, '#e3f4f6', [[38, 63, 30], [54, 63, 30], [54, 63, 34], [38, 63, 34]]), box(82, 12, 0, 16, 12, 12, T.teal), box(82, 30, 0, 16, 12, 12, T.teal)],
  staff: () => [floor(124, 88), box(46, 16, 0, 26, 14, 12, T.dark), box(47, 15, 12, 24, 14, 24, T.teal, 1), box(40, 20, 14, 7, 9, 17, T.petrol, 2), box(71, 20, 14, 7, 9, 17, T.petrol, 3),
    box(53, 17, 36, 12, 11, 13, ['#e0b999', '#c99a76', '#b98964'], 6), box(52, 16, 48, 14, 12, 5, T.dark, 7), box(50, 20, 40, 3, 6, 8, T.petrol, 8), box(65, 20, 40, 3, 6, 8, T.petrol, 9),
    box(16, 46, 0, 88, 26, 14, T.wood, 10), box(22, 48, 14, 76, 22, 4, T.petrol, 20),
    ...Array.from({ length: 9 }, (_, i) => [plane(200, '#8cc9d1', [[28 + i * 8, 51, 18], [29.2 + i * 8, 51, 18], [29.2 + i * 8, 67, 18], [28 + i * 8, 67, 18]]), box(26.6 + i * 8, 53 + ((i * 5) % 11), 18, 4, 3, 2, T.light, 210)]).flat(),
    box(6, 8, 0, 14, 14, 44, T.dark), disc(90, '#8fd0d9', 'x', [20, 15, 30], 5), disc(90, '#8fd0d9', 'x', [20, 15, 14], 5), box(106, 8, 0, 14, 14, 44, T.dark), disc(190, '#8fd0d9', 'x', [120, 15, 30], 5), disc(190, '#8fd0d9', 'x', [120, 15, 14], 5)],
  logistics: () => [floor(170, 84), box(16, 18, 6, 92, 44, 52, T.teal), box(16, 20, 4, 132, 40, 6, T.dark, -60), box(110, 20, 8, 34, 40, 34, T.light, 10),
    plane(300, '#35525a', [[144, 23, 24], [144, 57, 24], [144, 57, 39], [144, 23, 39]]), plane(300, '#35525a', [[122, 60, 24], [140, 60, 24], [140, 60, 39], [122, 60, 39]]),
    plane(300, '#e3f4f6', [[24, 62, 24], [60, 62, 24], [60, 62, 40], [24, 62, 40]], 0.9),
    ...[38, 126].flatMap((x) => [disc(301, '#10242b', 'y', [x, 62.2, 9], 10), disc(302, '#cfdadd', 'y', [x, 62.4, 9], 4.5)]),
    box(144, 25, 10, 2, 7, 5, T.light, 40), box(144, 48, 10, 2, 7, 5, T.light, 40), box(66, 66, 0, 14, 12, 12, T.wood, 60), box(82, 66, 0, 11, 12, 9, T.wood, 61)],
};

/** Personas que caben en cada espacio dibujado. */
const SEATS = { meetingRoom: 10, office: 8, auditorium: 120 } as const;

export interface Scene {
  faces: Face[];
  viewBox: string;
}
const cache = new Map<SceneKind, Scene>();

export function sceneFor(kind: SceneKind): Scene {
  const known = cache.get(kind);
  if (known) return known;
  const pieces =
    kind === 'meetingRoom' ? meetingRoom(SEATS.meetingRoom)
    : kind === 'office' ? office(SEATS.office)
    : kind === 'auditorium' ? auditorium(SEATS.auditorium)
    : RESOURCES[kind]();
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const faces = pieces.sort((a, b) => a.order - b.order).flatMap((piece) => piece.faces).map(({ p, c, o }): Face => {
    const polygons = (Array.isArray(p[0]?.[0]) ? p : [p]) as P3[][];
    const d = polygons.map((polygon) => `M${polygon.map((point) => {
      const [x, y] = project(point);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      return `${x.toFixed(1)} ${y.toFixed(1)}`;
    }).join('L')}Z`).join('');
    return o === undefined ? { d, c } : { d, c, o };
  });
  const m = (x1 - x0) * 0.03;
  const scene = { faces, viewBox: `${(x0 - m).toFixed(1)} ${(y0 - m).toFixed(1)} ${(x1 - x0 + 2 * m).toFixed(1)} ${(y1 - y0 + 2 * m).toFixed(1)}` };
  cache.set(kind, scene);
  return scene;
}
