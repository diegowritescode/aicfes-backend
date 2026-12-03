import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A population pyramid: age groups stacked vertically, with men's bars
 * running left and women's running right from a central axis.
 *
 * Sociales reads these constantly — a young expansive pyramid versus an
 * ageing one is a whole question on its own. The bars come from
 * parameters and are scaled to the widest value, so the shape a learner
 * reads is the shape the data describes.
 */

interface Grupo {
  /** Age band label, e.g. "0-4", "80+". */
  readonly edad: string;
  readonly hombres: number;
  readonly mujeres: number;
}

export interface PiramideParams {
  /** Bottom (youngest) to top (oldest); 3..12 bands. */
  readonly grupos: Grupo[];
  readonly titulo?: string;
  /** Axis unit, e.g. "millones" or "%". */
  readonly unidad?: string;
}

const W = 460;
const H = 340;
const PAD_X = 40;
const PAD_TOP = 40;
const PAD_BOT = 36;
const CENTRO_HUECO = 44; // gap for the age labels down the middle

function esFinitoNoNegativo(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

export const piramidePoblacional: Plantilla<PiramideParams> = {
  id: 'piramidePoblacional',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<PiramideParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (!Array.isArray(p.grupos) || p.grupos.length < 3) {
      return { valida: false, error: 'grupos debe tener al menos 3 bandas de edad' };
    }
    if (p.grupos.length > 12) {
      return { valida: false, error: 'una pirámide legible admite a lo sumo 12 bandas' };
    }
    for (const g of p.grupos) {
      if (!g || typeof g !== 'object' || typeof g.edad !== 'string') {
        return { valida: false, error: `grupo inválido: ${JSON.stringify(g)}` };
      }
      if (!esFinitoNoNegativo(g.hombres) || !esFinitoNoNegativo(g.mujeres)) {
        return { valida: false, error: `hombres y mujeres deben ser números no negativos en ${g.edad}` };
      }
    }
    const max = Math.max(...p.grupos.flatMap((g) => [g.hombres, g.mujeres]));
    if (max <= 0) {
      return { valida: false, error: 'al menos un valor debe ser mayor que cero' };
    }
    return { valida: true };
  },

  dibujar(p: PiramideParams): string {
    const piezas: string[] = [];
    const max = Math.max(...p.grupos.flatMap((g) => [g.hombres, g.mujeres]));
    const n = p.grupos.length;

    const cx = W / 2;
    const ladoAncho = (W - PAD_X * 2 - CENTRO_HUECO) / 2;
    const xHombresBorde = cx - CENTRO_HUECO / 2; // bars grow left from here
    const xMujeresBorde = cx + CENTRO_HUECO / 2; // bars grow right from here
    const altoBanda = (H - PAD_TOP - PAD_BOT) / n;
    const gap = Math.min(4, altoBanda * 0.2);

    const H_COLOR = '#0A6CBF';
    const M_COLOR = '#03ACBD';

    const etiqueta = (x: number, y: number, texto: string, anchor = 'middle', size = 13) =>
      `<text x="${x}" y="${y}" font-size="${size}" fill="#0f172a" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`;

    // Bars from bottom (first group) to top (last).
    p.grupos.forEach((g, i) => {
      const yTop = H - PAD_BOT - (i + 1) * altoBanda + gap / 2;
      const alto = altoBanda - gap;
      const wH = (g.hombres / max) * ladoAncho;
      const wM = (g.mujeres / max) * ladoAncho;
      piezas.push(
        `<rect x="${xHombresBorde - wH}" y="${yTop}" width="${wH}" height="${alto}" fill="${H_COLOR}" fill-opacity="0.8"/>`,
        `<rect x="${xMujeresBorde}" y="${yTop}" width="${wM}" height="${alto}" fill="${M_COLOR}" fill-opacity="0.85"/>`,
      );
      piezas.push(etiqueta(cx, yTop + alto / 2 + 4, g.edad, 'middle', 11));
    });

    // Axis and headings.
    piezas.push(
      `<line x1="${PAD_X}" y1="${H - PAD_BOT}" x2="${W - PAD_X}" y2="${H - PAD_BOT}" stroke="#94a3b8" stroke-width="1.5"/>`,
    );
    piezas.push(etiqueta(xHombresBorde - ladoAncho / 2, PAD_TOP - 14, 'Hombres', 'middle', 13));
    piezas.push(etiqueta(xMujeresBorde + ladoAncho / 2, PAD_TOP - 14, 'Mujeres', 'middle', 13));
    if (p.titulo) piezas.push(etiqueta(cx, 20, p.titulo, 'middle', 15));
    if (p.unidad) piezas.push(etiqueta(W - PAD_X, H - 10, p.unidad, 'end', 11));

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: PiramideParams): string {
    const titulo = p.titulo ? `${p.titulo}: ` : '';
    const n = p.grupos.length;
    const base = p.grupos[0];
    const cima = p.grupos[n - 1];
    return `${titulo}pirámide poblacional con ${n} bandas de edad, hombres a la izquierda y mujeres a la derecha. La base (${base?.edad}) y la cima (${cima?.edad}) permiten comparar la estructura por edades.`;
  },
};

export default piramidePoblacional;
