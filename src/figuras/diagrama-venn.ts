import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A Venn diagram of two or three overlapping sets, each region carrying
 * a count.
 *
 * Set and counting questions on the ICFES draw this constantly — "how
 * many play football but not basketball", "how many use all three".
 * The counts are placed in fixed regions derived from the number of
 * sets, so the figure a learner reads is exactly the partition the
 * numbers describe; no region is left ambiguous.
 */

export interface VennParams {
  /** 2 or 3 set names, drawn as labelled circles. */
  readonly conjuntos: string[];
  /**
   * The count in each region, keyed by which sets it belongs to.
   * For two sets A, B: keys "A", "B", "AB" (intersection), and
   * optionally "fuera" (outside both).
   * For three sets A, B, C: "A","B","C","AB","AC","BC","ABC","fuera".
   * A missing key is drawn as empty (no number), not as zero.
   */
  readonly regiones: Record<string, number>;
  readonly titulo?: string;
}

const W = 420;
const H = 360;

function esConteo(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0;
}

export const diagramaVenn: Plantilla<VennParams> = {
  id: 'diagramaVenn',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<VennParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (!Array.isArray(p.conjuntos) || (p.conjuntos.length !== 2 && p.conjuntos.length !== 3)) {
      return { valida: false, error: 'conjuntos debe tener 2 o 3 elementos' };
    }
    if (p.conjuntos.some((c) => typeof c !== 'string' || c.length === 0)) {
      return { valida: false, error: 'cada conjunto debe tener un nombre' };
    }
    if (!p.regiones || typeof p.regiones !== 'object') {
      return { valida: false, error: 'regiones debe ser un objeto con los conteos' };
    }
    const claves =
      p.conjuntos.length === 2
        ? ['A', 'B', 'AB', 'fuera']
        : ['A', 'B', 'C', 'AB', 'AC', 'BC', 'ABC', 'fuera'];
    const entradas = Object.entries(p.regiones);
    if (entradas.length === 0) {
      return { valida: false, error: 'regiones no puede estar vacío' };
    }
    for (const [k, v] of entradas) {
      if (!claves.includes(k)) {
        return { valida: false, error: `región desconocida "${k}"; válidas: ${claves.join(', ')}` };
      }
      if (!esConteo(v)) {
        return { valida: false, error: `el conteo de la región "${k}" debe ser un número no negativo` };
      }
    }
    return { valida: true };
  },

  dibujar(p: VennParams): string {
    const piezas: string[] = [];
    const n = p.conjuntos.length;
    const r = n === 2 ? 95 : 80;

    const num = (x: number, y: number, clave: string) => {
      const v = p.regiones[clave];
      if (typeof v === 'number' && Number.isFinite(v)) {
        piezas.push(
          `<text x="${x}" y="${y}" font-size="16" font-weight="600" fill="#0f172a" text-anchor="middle" font-family="system-ui, sans-serif">${esc(String(v))}</text>`,
        );
      }
    };
    const nombre = (x: number, y: number, texto: string, anchor = 'middle') =>
      piezas.push(
        `<text x="${x}" y="${y}" font-size="14" font-weight="600" fill="#004884" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`,
      );

    // Outer box, so "fuera" has somewhere to live.
    piezas.push(`<rect x="12" y="34" width="${W - 24}" height="${H - 58}" rx="8" fill="none" stroke="#cbd5e1" stroke-width="1.5"/>`);

    if (n === 2) {
      const cyC = H / 2 + 8;
      const ax = W / 2 - 50;
      const bx = W / 2 + 50;
      piezas.push(
        `<circle cx="${ax}" cy="${cyC}" r="${r}" fill="#0A6CBF" fill-opacity="0.22" stroke="#0A6CBF" stroke-width="2"/>`,
        `<circle cx="${bx}" cy="${cyC}" r="${r}" fill="#03ACBD" fill-opacity="0.22" stroke="#03ACBD" stroke-width="2"/>`,
      );
      num(ax - 45, cyC + 5, 'A');
      num(bx + 45, cyC + 5, 'B');
      num(W / 2, cyC + 5, 'AB');
      nombre(ax - r + 10, cyC - r + 8, p.conjuntos[0], 'start');
      nombre(bx + r - 10, cyC - r + 8, p.conjuntos[1], 'end');
      num(W - 40, 56, 'fuera');
    } else {
      const cx = W / 2;
      const topY = 140;
      const botY = 210;
      const ax = cx - 55;
      const bx = cx + 55;
      const ccx = cx;
      piezas.push(
        `<circle cx="${ax}" cy="${topY}" r="${r}" fill="#0A6CBF" fill-opacity="0.2" stroke="#0A6CBF" stroke-width="2"/>`,
        `<circle cx="${bx}" cy="${topY}" r="${r}" fill="#03ACBD" fill-opacity="0.2" stroke="#03ACBD" stroke-width="2"/>`,
        `<circle cx="${ccx}" cy="${botY}" r="${r}" fill="#F5A623" fill-opacity="0.2" stroke="#F5A623" stroke-width="2"/>`,
      );
      num(ax - 42, topY - 18, 'A');
      num(bx + 42, topY - 18, 'B');
      num(ccx, botY + 52, 'C');
      num(cx, topY - 12, 'AB');
      num(ax + 2, topY + 42, 'AC');
      num(bx - 2, topY + 42, 'BC');
      num(cx, topY + 28, 'ABC');
      nombre(ax - r + 6, topY - r + 6, p.conjuntos[0], 'start');
      nombre(bx + r - 6, topY - r + 6, p.conjuntos[1], 'end');
      nombre(ccx, botY + r + 2, p.conjuntos[2]);
      num(W - 40, 56, 'fuera');
    }

    if (p.titulo) {
      nombre(W / 2, 24, p.titulo);
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: VennParams): string {
    const titulo = p.titulo ? `${p.titulo}: ` : '';
    const inter = p.conjuntos.length === 2 ? p.regiones['AB'] : p.regiones['ABC'];
    const cola =
      typeof inter === 'number'
        ? ` En la intersección de ${p.conjuntos.length === 2 ? 'ambos' : 'los tres'} hay ${inter}.`
        : '';
    return `${titulo}diagrama de Venn de ${p.conjuntos.length} conjuntos (${p.conjuntos.join(', ')}) con el conteo de cada región.${cola}`;
  },
};

export default diagramaVenn;
