import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A horizontal timeline: dated events placed along an axis in
 * proportion to when they happened.
 *
 * Sociales asks learners to order events and read the gaps between
 * them. Spacing the marks by their real dates — rather than evenly —
 * is the point: a question about "which period was longest" is only
 * answerable if the drawing reflects the dates, so the positions are
 * computed from them.
 */

interface Evento {
  /** A number on the axis: a year, or any ordered value. */
  readonly fecha: number;
  readonly etiqueta: string;
}

export interface LineaTiempoParams {
  /** 2..8 events. Order does not matter; they are placed by date. */
  readonly eventos: Evento[];
  readonly titulo?: string;
}

const W = 520;
const H = 220;
const PAD_X = 50;
const EJE_Y = H / 2;

export const lineaDeTiempo: Plantilla<LineaTiempoParams> = {
  id: 'lineaDeTiempo',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<LineaTiempoParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (!Array.isArray(p.eventos) || p.eventos.length < 2) {
      return { valida: false, error: 'eventos debe tener al menos 2 elementos' };
    }
    if (p.eventos.length > 8) {
      return { valida: false, error: 'una línea de tiempo legible admite a lo sumo 8 eventos' };
    }
    for (const e of p.eventos) {
      if (!e || typeof e !== 'object' || typeof e.etiqueta !== 'string') {
        return { valida: false, error: `evento inválido: ${JSON.stringify(e)}` };
      }
      if (typeof e.fecha !== 'number' || !Number.isFinite(e.fecha)) {
        return { valida: false, error: `fecha debe ser un número en "${e.etiqueta}"` };
      }
    }
    const fechas = p.eventos.map((e) => e.fecha);
    if (Math.max(...fechas) === Math.min(...fechas)) {
      return { valida: false, error: 'las fechas no pueden ser todas iguales' };
    }
    return { valida: true };
  },

  dibujar(p: LineaTiempoParams): string {
    const piezas: string[] = [];
    const eventos = [...p.eventos].sort((a, b) => a.fecha - b.fecha);
    const min = eventos[0]!.fecha;
    const max = eventos[eventos.length - 1]!.fecha;
    const span = max - min;
    const x = (fecha: number) => PAD_X + ((fecha - min) / span) * (W - PAD_X * 2);

    piezas.push(
      `<defs><marker id="flecha" markerWidth="10" markerHeight="10" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#004884"/></marker></defs>`,
    );

    // The axis.
    piezas.push(
      `<line x1="${PAD_X - 16}" y1="${EJE_Y}" x2="${W - PAD_X + 20}" y2="${EJE_Y}" stroke="#004884" stroke-width="2.5" marker-end="url(#flecha)"/>`,
    );

    const etiqueta = (x1: number, y: number, texto: string, anchor = 'middle', size = 13) =>
      `<text x="${x1}" y="${y}" font-size="${size}" fill="#0f172a" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`;

    // Events alternate above/below the axis so labels do not collide.
    eventos.forEach((e, i) => {
      const px = x(e.fecha);
      const arriba = i % 2 === 0;
      const marca = arriba ? EJE_Y - 10 : EJE_Y + 10;
      piezas.push(
        `<line x1="${px}" y1="${EJE_Y}" x2="${px}" y2="${marca}" stroke="#03ACBD" stroke-width="2.5"/>`,
        `<circle cx="${px}" cy="${EJE_Y}" r="4" fill="#03ACBD"/>`,
      );
      const yFecha = arriba ? EJE_Y - 18 : EJE_Y + 30;
      const yTexto = arriba ? EJE_Y - 36 : EJE_Y + 48;
      piezas.push(etiqueta(px, yFecha, String(e.fecha), 'middle', 13));
      piezas.push(etiqueta(px, yTexto, e.etiqueta, 'middle', 12));
    });

    if (p.titulo) piezas.push(etiqueta(W / 2, 20, p.titulo, 'middle', 15));

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: LineaTiempoParams): string {
    const eventos = [...p.eventos].sort((a, b) => a.fecha - b.fecha);
    const partes = eventos.map((e) => `${e.etiqueta} (${String(e.fecha)})`);
    const titulo = p.titulo ? `${p.titulo}. ` : '';
    return `${titulo}Línea de tiempo con los eventos, en orden: ${partes.join('; ')}.`;
  },
};

export default lineaDeTiempo;
