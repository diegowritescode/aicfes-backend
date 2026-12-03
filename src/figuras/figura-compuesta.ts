import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A rectangle with a simpler shape removed or marked inside it, and the
 * leftover region shaded.
 *
 * This is the shaded-area question the ICFES asks constantly: a square
 * with a circle cut out, a rectangle with a triangle removed, a tile
 * with a quarter-circle in the corner. The outer shape is always a
 * rectangle; the inner one is named and placed from parameters, and the
 * shading marks exactly the region whose area is asked for, so the
 * drawing cannot disagree with the question.
 */

type Interior = 'circulo' | 'triangulo' | 'rectangulo' | 'semicirculo';

export interface FiguraCompuestaParams {
  /** Outer rectangle, in the question's units. */
  readonly ancho: number;
  readonly alto: number;
  /** The shape removed from (or marked inside) the rectangle. */
  readonly interior: Interior;
  /** true: the leftover (rectangle minus interior) is shaded — the usual
      "area of the shaded region". false: the interior itself is shaded. */
  readonly sombrearResto?: boolean;
  readonly etiquetaAncho?: string;
  readonly etiquetaAlto?: string;
  /** A label placed on the interior shape, e.g. its radius or base. */
  readonly etiquetaInterior?: string;
}

const W = 420;
const H = 320;
const PAD = 48;

function esFinitoPositivo(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

export const figuraCompuesta: Plantilla<FiguraCompuestaParams> = {
  id: 'figuraCompuesta',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<FiguraCompuestaParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (!esFinitoPositivo(p.ancho)) {
      return { valida: false, error: 'ancho debe ser un número positivo' };
    }
    if (!esFinitoPositivo(p.alto)) {
      return { valida: false, error: 'alto debe ser un número positivo' };
    }
    if (!['circulo', 'triangulo', 'rectangulo', 'semicirculo'].includes(p.interior as string)) {
      return { valida: false, error: `interior desconocido: ${String(p.interior)}` };
    }
    const razon = Math.max(p.ancho, p.alto) / Math.min(p.ancho, p.alto);
    if (razon > 10) {
      return {
        valida: false,
        error: `la razón entre los lados (${razon.toFixed(1)}) hace la figura ilegible`,
      };
    }
    return { valida: true };
  },

  dibujar(p: FiguraCompuestaParams): string {
    const escala = Math.min((W - PAD * 2) / p.ancho, (H - PAD * 2) / p.alto);
    const w = p.ancho * escala;
    const h = p.alto * escala;
    const x0 = (W - w) / 2;
    const y0 = (H - h) / 2;
    const resto = p.sombrearResto ?? true;

    const piezas: string[] = [];
    const RELLENO = '#03ACBD';
    const relleno = (sombra: boolean) =>
      sombra ? `fill="${RELLENO}" fill-opacity="0.22"` : 'fill="#ffffff"';

    // When the leftover is shaded, paint the rectangle shaded and the
    // interior white (a hole). When the interior is shaded, the reverse.
    piezas.push(
      `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" ${relleno(resto)} stroke="#004884" stroke-width="2.5"/>`,
    );

    const cx = x0 + w / 2;
    const cy = y0 + h / 2;
    const rInt = Math.min(w, h) / 2 - 6;

    if (p.interior === 'circulo') {
      piezas.push(
        `<circle cx="${cx}" cy="${cy}" r="${rInt}" ${relleno(!resto)} stroke="#004884" stroke-width="2"/>`,
      );
    } else if (p.interior === 'semicirculo') {
      // Flat side on the bottom edge of the rectangle.
      const r = Math.min(w / 2 - 6, h - 12);
      const by = y0 + h;
      piezas.push(
        `<path d="M ${cx - r} ${by} A ${r} ${r} 0 0 1 ${cx + r} ${by} Z" ${relleno(!resto)} stroke="#004884" stroke-width="2"/>`,
      );
    } else if (p.interior === 'triangulo') {
      // Right triangle in the lower-left corner.
      piezas.push(
        `<polygon points="${x0},${y0 + h} ${x0 + w},${y0 + h} ${x0},${y0}" ${relleno(!resto)} stroke="#004884" stroke-width="2"/>`,
      );
    } else {
      // A smaller centred rectangle.
      const iw = w * 0.5;
      const ih = h * 0.5;
      piezas.push(
        `<rect x="${cx - iw / 2}" y="${cy - ih / 2}" width="${iw}" height="${ih}" ${relleno(!resto)} stroke="#004884" stroke-width="2"/>`,
      );
    }

    const etiqueta = (x: number, y: number, texto: string, anchor = 'middle') =>
      `<text x="${x}" y="${y}" font-size="15" fill="#0f172a" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`;

    piezas.push(etiqueta(cx, y0 + h + 22, p.etiquetaAncho ?? String(p.ancho)));
    piezas.push(etiqueta(x0 - 12, cy, p.etiquetaAlto ?? String(p.alto), 'end'));
    if (p.etiquetaInterior) {
      piezas.push(etiqueta(cx, cy + 4, p.etiquetaInterior));
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: FiguraCompuestaParams): string {
    const resto = p.sombrearResto ?? true;
    const nombre =
      p.interior === 'circulo'
        ? 'un círculo'
        : p.interior === 'semicirculo'
          ? 'un semicírculo'
          : p.interior === 'triangulo'
            ? 'un triángulo'
            : 'un rectángulo';
    const que = resto
      ? `con ${nombre} recortado en su interior; la región que queda está sombreada`
      : `con ${nombre} sombreado en su interior`;
    return `Un rectángulo de ${p.etiquetaAncho ?? p.ancho} por ${p.etiquetaAlto ?? p.alto} ${que}.`;
  },
};

export default figuraCompuesta;
