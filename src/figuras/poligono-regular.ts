import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A regular polygon of n sides, optionally inscribed in a circle, with
 * its radius, interior angle or side length marked.
 *
 * ICFES geometry asks about interior-angle sums, apothems and inscribed
 * figures, and there was no template for the polygon itself. The shape
 * is built from n alone, so a hexagon always has six equal sides and a
 * labelled interior angle is always the one the shape actually has.
 */

type Marca = 'radio' | 'lado' | 'anguloInterior' | 'ninguna';

export interface PoligonoParams {
  /** Number of sides, 3..12. */
  readonly lados: number;
  /** Draw the circumscribed circle around the polygon. */
  readonly inscrito?: boolean;
  /** What to mark. Defaults to no measurement. */
  readonly marca?: Marca;
  /** Label for the marked element, e.g. "6 cm", "r", "120°". */
  readonly etiqueta?: string;
  readonly titulo?: string;
}

const W = 340;
const H = 340;
const CX = W / 2;
const CY = H / 2 + 6;
const R = 120;

export const poligonoRegular: Plantilla<PoligonoParams> = {
  id: 'poligonoRegular',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<PoligonoParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (typeof p.lados !== 'number' || !Number.isInteger(p.lados) || p.lados < 3 || p.lados > 12) {
      return { valida: false, error: 'lados debe ser un entero entre 3 y 12' };
    }
    if (p.marca !== undefined && p.marca !== null) {
      if (!['radio', 'lado', 'anguloInterior', 'ninguna'].includes(p.marca)) {
        return { valida: false, error: `marca desconocida: ${String(p.marca)}` };
      }
    }
    return { valida: true };
  },

  dibujar(p: PoligonoParams): string {
    const piezas: string[] = [];
    const n = p.lados;
    const marca = p.marca ?? 'ninguna';

    // Vertices start at the top and go clockwise.
    const vertices: Array<[number, number]> = [];
    for (let i = 0; i < n; i++) {
      const ang = -Math.PI / 2 + (i * 2 * Math.PI) / n;
      vertices.push([CX + R * Math.cos(ang), CY + R * Math.sin(ang)]);
    }

    if (p.inscrito) {
      piezas.push(
        `<circle cx="${CX}" cy="${CY}" r="${R}" fill="none" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 4"/>`,
      );
    }

    const puntos = vertices.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`).join(' ');
    piezas.push(
      `<polygon points="${puntos}" fill="#0A6CBF" fill-opacity="0.1" stroke="#004884" stroke-width="2.5"/>`,
    );

    const etiqueta = (x: number, y: number, texto: string, anchor = 'middle') =>
      `<text x="${x}" y="${y}" font-size="15" fill="#0f172a" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`;

    if (marca === 'radio') {
      piezas.push(`<circle cx="${CX}" cy="${CY}" r="3.5" fill="#004884"/>`);
      const [vx, vy] = vertices[0];
      piezas.push(`<line x1="${CX}" y1="${CY}" x2="${vx.toFixed(2)}" y2="${vy.toFixed(2)}" stroke="#03ACBD" stroke-width="2.5"/>`);
      piezas.push(etiqueta((CX + vx) / 2 + 10, (CY + vy) / 2, p.etiqueta ?? 'r', 'start'));
    } else if (marca === 'lado') {
      // Mark the bottom-most side.
      const [x1, y1] = vertices[Math.floor(n / 2)];
      const [x2, y2] = vertices[Math.floor(n / 2) - 1 < 0 ? n - 1 : Math.floor(n / 2) - 1];
      const mx = (x1 + x2) / 2;
      const my = (y1 + y2) / 2;
      piezas.push(`<line x1="${x1.toFixed(2)}" y1="${y1.toFixed(2)}" x2="${x2.toFixed(2)}" y2="${y2.toFixed(2)}" stroke="#03ACBD" stroke-width="4"/>`);
      piezas.push(etiqueta(mx, my + 20, p.etiqueta ?? 'l'));
    } else if (marca === 'anguloInterior') {
      const interior = ((n - 2) * 180) / n;
      // Label at the top vertex.
      const [vx, vy] = vertices[0];
      piezas.push(etiqueta(vx, vy - 12, p.etiqueta ?? `${interior % 1 === 0 ? interior : interior.toFixed(1)}°`));
    }

    if (p.titulo) {
      piezas.push(etiqueta(CX, 22, p.titulo));
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: PoligonoParams): string {
    const nombres: Record<number, string> = {
      3: 'triángulo equilátero',
      4: 'cuadrado',
      5: 'pentágono',
      6: 'hexágono',
      7: 'heptágono',
      8: 'octágono',
      9: 'eneágono',
      10: 'decágono',
      11: 'endecágono',
      12: 'dodecágono',
    };
    const nombre = nombres[p.lados] ?? `polígono regular de ${p.lados} lados`;
    const dentro = p.inscrito ? ' inscrito en una circunferencia' : '';
    const interior = ((p.lados - 2) * 180) / p.lados;
    const extra =
      p.marca === 'anguloInterior'
        ? ` Cada ángulo interior mide ${interior % 1 === 0 ? interior : interior.toFixed(1)} grados.`
        : '';
    return `Un ${nombre} regular${dentro}.${extra}`;
  },
};

export default poligonoRegular;
