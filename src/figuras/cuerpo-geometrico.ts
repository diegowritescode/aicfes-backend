import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A geometric solid in simple perspective, with its dimensions labelled.
 *
 * Volume and surface-area questions show a cylinder, cone, sphere, cube
 * or rectangular prism, and there was no template for any of them. Each
 * solid is drawn from its named dimensions, so a labelled "radio 5" is
 * always the radius of the shape on screen, not a diameter or a height.
 */

type Solido = 'cilindro' | 'cono' | 'esfera' | 'cubo' | 'prisma';

export interface CuerpoParams {
  readonly solido: Solido;
  /** Radius, for cilindro / cono / esfera. */
  readonly radio?: number;
  /** Height, for cilindro / cono / prisma. */
  readonly altura?: number;
  /** Edge, for cubo. Width/depth default from it for prisma. */
  readonly arista?: number;
  /** Prisma base dimensions; fall back to arista when absent. */
  readonly ancho?: number;
  readonly profundidad?: number;
  readonly titulo?: string;
}

const W = 340;
const H = 340;

function pos(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0;
}

export const cuerpoGeometrico: Plantilla<CuerpoParams> = {
  id: 'cuerpoGeometrico',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<CuerpoParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    const solidos: Solido[] = ['cilindro', 'cono', 'esfera', 'cubo', 'prisma'];
    if (!p.solido || !solidos.includes(p.solido)) {
      return { valida: false, error: `sólido desconocido: ${String(p.solido)}` };
    }
    if ((p.solido === 'cilindro' || p.solido === 'cono' || p.solido === 'esfera') && !pos(p.radio)) {
      return { valida: false, error: `${p.solido} requiere radio positivo` };
    }
    if ((p.solido === 'cilindro' || p.solido === 'cono') && !pos(p.altura)) {
      return { valida: false, error: `${p.solido} requiere altura positiva` };
    }
    if (p.solido === 'cubo' && !pos(p.arista)) {
      return { valida: false, error: 'cubo requiere arista positiva' };
    }
    if (p.solido === 'prisma' && !pos(p.altura)) {
      return { valida: false, error: 'prisma requiere altura positiva' };
    }
    return { valida: true };
  },

  dibujar(p: CuerpoParams): string {
    const piezas: string[] = [];
    const cx = W / 2;
    const S = '#004884';
    const F = '#0A6CBF';

    const etiqueta = (x: number, y: number, texto: string, anchor = 'middle') =>
      `<text x="${x}" y="${y}" font-size="14" fill="#0f172a" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`;
    const cota = (t?: number, def = '') => (typeof t === 'number' ? String(t) : def);

    if (p.solido === 'cilindro') {
      const rx = 70;
      const ry = 22;
      const top = 90;
      const bot = 250;
      piezas.push(
        `<ellipse cx="${cx}" cy="${bot}" rx="${rx}" ry="${ry}" fill="${F}" fill-opacity="0.18" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${cx - rx}" y1="${top}" x2="${cx - rx}" y2="${bot}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${cx + rx}" y1="${top}" x2="${cx + rx}" y2="${bot}" stroke="${S}" stroke-width="2"/>`,
        `<path d="M ${cx - rx} ${bot} A ${rx} ${ry} 0 0 0 ${cx + rx} ${bot}" fill="none" stroke="${S}" stroke-width="2"/>`,
        `<ellipse cx="${cx}" cy="${top}" rx="${rx}" ry="${ry}" fill="${F}" fill-opacity="0.3" stroke="${S}" stroke-width="2"/>`,
      );
      piezas.push(`<line x1="${cx}" y1="${top}" x2="${cx + rx}" y2="${top}" stroke="#03ACBD" stroke-width="2"/>`);
      piezas.push(etiqueta(cx + rx / 2, top - 8, `r = ${cota(p.radio)}`));
      piezas.push(etiqueta(cx + rx + 16, (top + bot) / 2, `h = ${cota(p.altura)}`, 'start'));
    } else if (p.solido === 'cono') {
      const rx = 70;
      const ry = 22;
      const apex = 80;
      const bot = 250;
      piezas.push(
        `<ellipse cx="${cx}" cy="${bot}" rx="${rx}" ry="${ry}" fill="${F}" fill-opacity="0.22" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${cx - rx}" y1="${bot}" x2="${cx}" y2="${apex}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${cx + rx}" y1="${bot}" x2="${cx}" y2="${apex}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${cx}" y1="${bot}" x2="${cx + rx}" y2="${bot}" stroke="#03ACBD" stroke-width="2"/>`,
        `<line x1="${cx}" y1="${apex}" x2="${cx}" y2="${bot}" stroke="#03ACBD" stroke-width="1.5" stroke-dasharray="4 3"/>`,
      );
      piezas.push(etiqueta(cx + rx / 2, bot + 18, `r = ${cota(p.radio)}`));
      piezas.push(etiqueta(cx + 10, (apex + bot) / 2, `h = ${cota(p.altura)}`, 'start'));
    } else if (p.solido === 'esfera') {
      const r = 95;
      const cy = H / 2;
      piezas.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="${F}" fill-opacity="0.18" stroke="${S}" stroke-width="2"/>`,
        `<ellipse cx="${cx}" cy="${cy}" rx="${r}" ry="${r * 0.3}" fill="none" stroke="${S}" stroke-width="1.5" stroke-dasharray="4 3"/>`,
        `<line x1="${cx}" y1="${cy}" x2="${cx + r}" y2="${cy}" stroke="#03ACBD" stroke-width="2"/>`,
        `<circle cx="${cx}" cy="${cy}" r="3" fill="${S}"/>`,
      );
      piezas.push(etiqueta(cx + r / 2, cy - 8, `r = ${cota(p.radio)}`));
    } else if (p.solido === 'cubo') {
      const s = 120;
      const d = 42; // depth offset
      const x0 = cx - s / 2 - d / 2;
      const y0 = 120;
      piezas.push(
        `<rect x="${x0}" y="${y0}" width="${s}" height="${s}" fill="${F}" fill-opacity="0.2" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0}" y1="${y0}" x2="${x0 + d}" y2="${y0 - d}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0 + s}" y1="${y0}" x2="${x0 + s + d}" y2="${y0 - d}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0 + s}" y1="${y0 + s}" x2="${x0 + s + d}" y2="${y0 + s - d}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0 + d}" y1="${y0 - d}" x2="${x0 + s + d}" y2="${y0 - d}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0 + s + d}" y1="${y0 - d}" x2="${x0 + s + d}" y2="${y0 + s - d}" stroke="${S}" stroke-width="2"/>`,
      );
      piezas.push(etiqueta(cx, y0 + s + 22, `a = ${cota(p.arista)}`));
    } else {
      // prisma rectangular
      const w = 130;
      const h = 90;
      const d = 42;
      const x0 = cx - w / 2 - d / 2;
      const y0 = 150;
      piezas.push(
        `<rect x="${x0}" y="${y0}" width="${w}" height="${h}" fill="${F}" fill-opacity="0.2" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0}" y1="${y0}" x2="${x0 + d}" y2="${y0 - d}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0 + w}" y1="${y0}" x2="${x0 + w + d}" y2="${y0 - d}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0 + w}" y1="${y0 + h}" x2="${x0 + w + d}" y2="${y0 + h - d}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0 + d}" y1="${y0 - d}" x2="${x0 + w + d}" y2="${y0 - d}" stroke="${S}" stroke-width="2"/>`,
        `<line x1="${x0 + w + d}" y1="${y0 - d}" x2="${x0 + w + d}" y2="${y0 + h - d}" stroke="${S}" stroke-width="2"/>`,
      );
      piezas.push(etiqueta(cx, y0 + h + 22, `ancho = ${cota(p.ancho, cota(p.arista, '?'))}`));
      piezas.push(etiqueta(x0 - 8, y0 + h / 2, `h = ${cota(p.altura)}`, 'end'));
      piezas.push(etiqueta(x0 + w + d + 6, y0 - d / 2, `prof = ${cota(p.profundidad, cota(p.arista, '?'))}`, 'start'));
    }

    if (p.titulo) {
      piezas.push(etiqueta(cx, 24, p.titulo));
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: CuerpoParams): string {
    const nombres: Record<Solido, string> = {
      cilindro: 'un cilindro',
      cono: 'un cono',
      esfera: 'una esfera',
      cubo: 'un cubo',
      prisma: 'un prisma rectangular',
    };
    const partes: string[] = [];
    if (typeof p.radio === 'number') partes.push(`radio ${p.radio}`);
    if (typeof p.altura === 'number') partes.push(`altura ${p.altura}`);
    if (typeof p.arista === 'number') partes.push(`arista ${p.arista}`);
    const cola = partes.length ? ` con ${partes.join(' y ')}` : '';
    return `${nombres[p.solido]}${cola}, en perspectiva, con sus dimensiones rotuladas.`;
  },
};

export default cuerpoGeometrico;
