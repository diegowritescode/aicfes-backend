import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A circle with one measured element marked: a radius, a diameter, a
 * chord, or a central angle with its arc.
 *
 * Geometry on the ICFES leans on the circle — area, circumference,
 * inscribed angles, arc length — and none of the existing templates
 * draws one. Like the triangle, the drawing is derived from the
 * parameters so the label can never contradict the figure: a radius
 * labelled `r` always runs from the centre to the edge, never a
 * diameter by accident.
 */

type Marca = 'radio' | 'diametro' | 'cuerda' | 'anguloCentral';

export interface CircunferenciaParams {
  /** The geometric radius, in the question's own units. Only its sign
      and finiteness matter; the drawing is scaled to the frame. */
  readonly radio: number;
  /** What to mark on the circle. Defaults to the radius. */
  readonly marca?: Marca;
  /** Label for the marked element, e.g. "r", "5 cm", "d". */
  readonly etiqueta?: string;
  /** For `anguloCentral`: the angle in degrees, 0 < θ < 360. Ignored
      for the other marks. */
  readonly anguloGrados?: number;
  /** Marks the centre with a dot and an optional label. */
  readonly etiquetaCentro?: string;
}

const W = 360;
const H = 360;
const R = 120; // drawn radius; the parameter's value is only a label

function esFinitoPositivo(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

export const circunferencia: Plantilla<CircunferenciaParams> = {
  id: 'circunferencia',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<CircunferenciaParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (!esFinitoPositivo(p.radio)) {
      return { valida: false, error: 'radio debe ser un número positivo' };
    }
    const marca = p.marca ?? 'radio';
    if (!['radio', 'diametro', 'cuerda', 'anguloCentral'].includes(marca)) {
      return { valida: false, error: `marca desconocida: ${String(marca)}` };
    }
    if (marca === 'anguloCentral') {
      const a = p.anguloGrados;
      if (typeof a !== 'number' || !Number.isFinite(a) || a <= 0 || a >= 360) {
        return {
          valida: false,
          error: 'anguloCentral requiere anguloGrados entre 0 y 360',
        };
      }
    }
    return { valida: true };
  },

  dibujar(p: CircunferenciaParams): string {
    const cx = W / 2;
    const cy = H / 2;
    const marca = p.marca ?? 'radio';
    const piezas: string[] = [];

    // The circle itself.
    piezas.push(
      `<circle cx="${cx}" cy="${cy}" r="${R}" fill="#0A6CBF" fill-opacity="0.06" stroke="#004884" stroke-width="2.5"/>`,
    );

    const etiqueta = (x: number, y: number, texto: string, anchor = 'middle') =>
      `<text x="${x}" y="${y}" font-size="15" fill="#0f172a" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`;

    const centro = () =>
      piezas.push(`<circle cx="${cx}" cy="${cy}" r="3.5" fill="#004884"/>`);

    if (marca === 'radio') {
      centro();
      // A radius to the right edge.
      piezas.push(
        `<line x1="${cx}" y1="${cy}" x2="${cx + R}" y2="${cy}" stroke="#03ACBD" stroke-width="2.5"/>`,
      );
      piezas.push(etiqueta(cx + R / 2, cy - 10, p.etiqueta ?? `r = ${p.radio}`));
    } else if (marca === 'diametro') {
      centro();
      piezas.push(
        `<line x1="${cx - R}" y1="${cy}" x2="${cx + R}" y2="${cy}" stroke="#03ACBD" stroke-width="2.5"/>`,
      );
      piezas.push(etiqueta(cx, cy - 10, p.etiqueta ?? `d = ${2 * p.radio}`));
    } else if (marca === 'cuerda') {
      // A horizontal chord below the centre: endpoints on the circle.
      const dy = R * 0.5;
      const dx = Math.sqrt(R * R - dy * dy);
      piezas.push(
        `<line x1="${cx - dx}" y1="${cy + dy}" x2="${cx + dx}" y2="${cy + dy}" stroke="#03ACBD" stroke-width="2.5"/>`,
      );
      piezas.push(etiqueta(cx, cy + dy + 20, p.etiqueta ?? 'cuerda'));
    } else {
      // anguloCentral: two radii dividing the circle, the arc between
      // them highlighted. Measured from the positive x-axis, counter-
      // clockwise, which is how the ICFES draws it.
      centro();
      const a = ((p.anguloGrados ?? 90) * Math.PI) / 180;
      const x1 = cx + R;
      const y1 = cy;
      const x2 = cx + R * Math.cos(-a);
      const y2 = cy + R * Math.sin(-a);
      const largo = (p.anguloGrados ?? 90) > 180 ? 1 : 0;
      piezas.push(
        `<line x1="${cx}" y1="${cy}" x2="${x1}" y2="${y1}" stroke="#004884" stroke-width="2.5"/>`,
        `<line x1="${cx}" y1="${cy}" x2="${x2}" y2="${y2}" stroke="#004884" stroke-width="2.5"/>`,
        `<path d="M ${x1} ${y1} A ${R} ${R} 0 ${largo} 0 ${x2} ${y2}" fill="none" stroke="#03ACBD" stroke-width="3.5"/>`,
      );
      // A small arc near the centre marks the angle, labelled.
      const r2 = 30;
      const mx = cx + r2 * Math.cos(-a / 2);
      const my = cy + r2 * Math.sin(-a / 2);
      piezas.push(etiqueta(mx + 8, my, p.etiqueta ?? `${p.anguloGrados}°`, 'start'));
    }

    if (p.etiquetaCentro) {
      piezas.push(etiqueta(cx - 8, cy + 18, p.etiquetaCentro, 'end'));
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: CircunferenciaParams): string {
    const marca = p.marca ?? 'radio';
    const centro = p.etiquetaCentro ? ` con centro ${p.etiquetaCentro}` : '';
    if (marca === 'anguloCentral') {
      return `Una circunferencia${centro} con un ángulo central de ${p.anguloGrados} grados y el arco que abarca marcado.`;
    }
    const nombre =
      marca === 'diametro' ? 'su diámetro' : marca === 'cuerda' ? 'una cuerda' : 'su radio';
    const valor =
      p.etiqueta ??
      (marca === 'diametro' ? `${2 * p.radio}` : marca === 'radio' ? `${p.radio}` : '');
    return `Una circunferencia${centro} con ${nombre}${valor ? ` rotulado ${valor}` : ''} marcado.`;
  },
};

export default circunferencia;
