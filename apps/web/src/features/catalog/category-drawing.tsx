// R3 T424 (FR-024): el dibujo de cada categoría de equipo, mobiliario, servicio y personal, para lo que no tiene foto.
// Son trazos propios y sencillos. Es decorativo: el nombre y la categoría ya están escritos al lado.
import { cn } from '@/lib/utils';

const DRAWINGS: Record<string, string> = {
  PROJECTOR:
    'M14 24h60v28H14z M58 38m-9 0a9 9 0 1 0 18 0a9 9 0 1 0-18 0 M22 32h16 M22 40h10 M24 52v6 M64 52v6 M78 32l10-6 M78 40h12 M78 48l10 6',
  SPEAKER: 'M30 10h36v52H30z M48 46m-10 0a10 10 0 1 0 20 0a10 10 0 1 0-20 0 M48 22m-5 0a5 5 0 1 0 10 0a5 5 0 1 0-10 0',
  SCREEN: 'M16 10h64 M20 10v36h56V10 M48 46v14 M48 54l-14 10 M48 54l14 10',
  MICROPHONE: 'M38 22a10 10 0 0 1 20 0v12a10 10 0 0 1-20 0z M30 34a18 18 0 0 0 36 0 M48 52v12 M34 64h28',
  CHAIR: 'M34 8h28v26H34z M28 34h40v8H28z M32 42v22 M64 42v22',
  TABLE: 'M10 26h76v8H10z M18 34v30 M78 34v30 M18 48h60',
  TENT: 'M10 34L48 10l38 24z M16 34v30 M80 34v30 M48 34v30 M10 34q9 8 19 0q9 8 19 0q9 8 19 0q9 8 19 0',
  STAGE: 'M8 40h80v12H8z M16 52v12 M48 52v12 M80 52v12 M16 64l32-12l32 12',
  TRANSPORT:
    'M8 18h50v34H8z M58 30h18l12 14v8H58z M24 56m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0 M70 56m-7 0a7 7 0 1 0 14 0a7 7 0 1 0-14 0',
  SETUP: 'M14 38h28v26H14z M42 38h28v26H42z M28 12h28v26H28z M24 46h8 M52 46h8 M38 20h8',
  SOUND_TECHNICIAN: 'M22 46v-8a26 26 0 0 1 52 0v8 M18 44h12v20H18z M66 44h12v20H66z',
  LIGHTING_TECHNICIAN: 'M32 10h32l6 22H26z M48 4v6 M34 42l-10 18 M48 42v22 M62 42l10 18',
};

export function CategoryDrawing({ code, className }: { code: string; className?: string }) {
  return (
    <div data-drawing={code} className={cn('grid aspect-[4/3] place-items-center rounded-lg bg-soft', className)}>
      <svg
        viewBox="0 0 96 72"
        aria-hidden="true"
        fill="none"
        stroke="currentColor"
        strokeWidth={3}
        strokeLinecap="round"
        strokeLinejoin="round"
        className="h-3/5 w-3/5 text-primary"
      >
        <path d={DRAWINGS[code] ?? 'M20 18h56v36H20z'} />
      </svg>
    </div>
  );
}
