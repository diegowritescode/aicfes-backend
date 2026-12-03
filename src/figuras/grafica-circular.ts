import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A pie chart: a circle split into sectors sized by their share of the
 * whole, each labelled with its name and percentage.
 *
 * This is the most common figure the existing templates did not cover.
 * Statistics questions across Matemáticas, Ciencias and Sociales lean
 * on it — "which flavour had the largest share", "what fraction chose
 * X". The angles are derived from the values, so a slice's size always
 * matches its number: a 25 that reads as a quarter cannot be drawn as a
 * third.
 */

interface Sector {
  readonly etiqueta: string;
  /** A share of the whole. Any positive scale works — raw counts or
      percentages — because slices are drawn relative to the total. */
  readonly valor: number;
}

export interface CircularParams {
  /** 2..8 sectors. Fewer than two is not a division; more than eight
      is unreadable. */
  readonly sectores: Sector[];
  readonly titulo?: string;
  /** Show each slice's percentage of the total. Defaults to true. */
  readonly mostrarPorcentaje?: boolean;
}

const W = 420;
const H = 360;
const CX = 150;
const CY = 190;
const R = 120;

// A fixed palette, so the same slice reads the same way and the colours
// stay legible in light and dark. Drawn from the brand blues plus warm
// accents that keep enough contrast between neighbours.
const COLORES = ['#0A6CBF', '#03ACBD', '#F5A623', '#7B61FF', '#E0558A', '#4CAF50', '#FF7043', '#26C6DA'];

function esFinitoNoNegativo(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

export const graficaCircular: Plantilla<CircularParams> = {
  id: 'graficaCircular',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<CircularParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (!Array.isArray(p.sectores) || p.sectores.length < 2) {
      return { valida: false, error: 'sectores debe tener al menos 2 elementos' };
    }
    if (p.sectores.length > 8) {
      return { valida: false, error: 'una gráfica circular legible admite a lo sumo 8 sectores' };
    }
    for (const s of p.sectores) {
      if (!s || typeof s !== 'object' || typeof s.etiqueta !== 'string') {
        return { valida: false, error: `sector inválido: ${JSON.stringify(s)}` };
      }
      if (!esFinitoNoNegativo(s.valor)) {
        return { valida: false, error: `valor debe ser un número no negativo en ${s.etiqueta}` };
      }
    }
    const total = p.sectores.reduce((t, s) => t + s.valor, 0);
    if (total <= 0) {
      return { valida: false, error: 'la suma de los valores debe ser mayor que cero' };
    }
    return { valida: true };
  },

  dibujar(p: CircularParams): string {
    const piezas: string[] = [];
    const total = p.sectores.reduce((t, s) => t + s.valor, 0);
    const mostrar = p.mostrarPorcentaje ?? true;

    const punto = (ang: number): [number, number] => [
      CX + R * Math.cos(ang),
      CY + R * Math.sin(ang),
    ];

    // Start at the top (−90°) and go clockwise, the way a pie chart is read.
    let ang = -Math.PI / 2;
    p.sectores.forEach((s, i) => {
      const frac = s.valor / total;
      const barrido = frac * 2 * Math.PI;
      const fin = ang + barrido;
      const color = COLORES[i % COLORES.length];

      if (frac >= 0.999) {
        // A single slice that is the whole circle: a path cannot close
        // a full turn, so draw it as a plain circle.
        piezas.push(
          `<circle cx="${CX}" cy="${CY}" r="${R}" fill="${color}" fill-opacity="0.85" stroke="#fff" stroke-width="2"/>`,
        );
      } else {
        const [x1, y1] = punto(ang);
        const [x2, y2] = punto(fin);
        const largo = barrido > Math.PI ? 1 : 0;
        piezas.push(
          `<path d="M ${CX} ${CY} L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${R} ${R} 0 ${largo} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z" fill="${color}" fill-opacity="0.85" stroke="#fff" stroke-width="2"/>`,
        );
      }

      // Percentage label at the slice's mid-angle, inside the circle.
      if (mostrar && frac >= 0.04) {
        const medio = ang + barrido / 2;
        const lx = CX + R * 0.62 * Math.cos(medio);
        const ly = CY + R * 0.62 * Math.sin(medio);
        piezas.push(
          `<text x="${lx.toFixed(1)}" y="${ly.toFixed(1)}" font-size="13" font-weight="600" fill="#fff" text-anchor="middle" font-family="system-ui, sans-serif">${esc(Math.round(frac * 100) + '%')}</text>`,
        );
      }
      ang = fin;
    });

    // Legend down the right side.
    const lx = 300;
    let ly = CY - (p.sectores.length - 1) * 13;
    p.sectores.forEach((s, i) => {
      const color = COLORES[i % COLORES.length];
      piezas.push(
        `<rect x="${lx}" y="${ly - 10}" width="14" height="14" rx="3" fill="${color}" fill-opacity="0.85"/>`,
        `<text x="${lx + 20}" y="${ly + 1}" font-size="12" fill="#0f172a" text-anchor="start" font-family="system-ui, sans-serif">${esc(s.etiqueta)}</text>`,
      );
      ly += 26;
    });

    if (p.titulo) {
      piezas.push(
        `<text x="${W / 2}" y="22" font-size="15" font-weight="600" fill="#0f172a" text-anchor="middle" font-family="system-ui, sans-serif">${esc(p.titulo)}</text>`,
      );
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: CircularParams): string {
    const total = p.sectores.reduce((t, s) => t + s.valor, 0);
    const titulo = p.titulo ? `${p.titulo}: ` : '';
    const partes = p.sectores
      .map((s) => `${s.etiqueta} ${Math.round((s.valor / total) * 100)}%`)
      .join(', ');
    return `${titulo}gráfica circular con ${p.sectores.length} sectores: ${partes}.`;
  },
};

export default graficaCircular;
