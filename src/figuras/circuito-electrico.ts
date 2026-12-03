import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A simple DC circuit: one battery and a few components wired in series
 * or in parallel, drawn on a rectangular loop.
 *
 * Physics on the ICFES asks about current and voltage in exactly these
 * two topologies. Rather than store a picture per circuit, the battery
 * and the components come from parameters and the loop is drawn to fit
 * them, so the labels (a resistance's ohms, the battery's volts) always
 * sit on the part they describe.
 */

type Tipo = 'resistencia' | 'bombillo';
type Disposicion = 'serie' | 'paralelo';

interface Componente {
  readonly tipo: Tipo;
  readonly etiqueta?: string;
}

export interface CircuitoParams {
  /** Battery label, e.g. "12 V". */
  readonly fuente?: string;
  /** Series or parallel. Defaults to series. */
  readonly disposicion?: Disposicion;
  /** 1..4 components on the loop. */
  readonly componentes: Componente[];
}

const W = 440;
const H = 300;

export const circuitoElectrico: Plantilla<CircuitoParams> = {
  id: 'circuitoElectrico',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<CircuitoParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (!Array.isArray(p.componentes) || p.componentes.length < 1) {
      return { valida: false, error: 'componentes debe tener al menos un elemento' };
    }
    if (p.componentes.length > 4) {
      return { valida: false, error: 'un circuito legible admite a lo sumo 4 componentes' };
    }
    for (const c of p.componentes) {
      if (!c || typeof c !== 'object' || !['resistencia', 'bombillo'].includes((c as Componente).tipo)) {
        return { valida: false, error: `componente desconocido: ${JSON.stringify(c)}` };
      }
    }
    const d = p.disposicion ?? 'serie';
    if (!['serie', 'paralelo'].includes(d)) {
      return { valida: false, error: `disposición desconocida: ${String(d)}` };
    }
    if (d === 'paralelo' && p.componentes.length > 3) {
      return { valida: false, error: 'en paralelo caben a lo sumo 3 ramas legibles' };
    }
    return { valida: true };
  },

  dibujar(p: CircuitoParams): string {
    const disposicion = p.disposicion ?? 'serie';
    const piezas: string[] = [];
    const L = 40; // left rail x
    const Rr = W - 40; // right rail x
    const T = 60; // top rail y
    const B = H - 60; // bottom rail y

    const cable = (x1: number, y1: number, x2: number, y2: number) =>
      `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="#004884" stroke-width="2.5"/>`;

    const etiqueta = (x: number, y: number, texto: string, anchor = 'middle') =>
      `<text x="${x}" y="${y}" font-size="14" fill="#0f172a" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`;

    // Battery on the left rail, drawn as the long/short plate pair.
    const bateria = (x: number, y: number) => {
      piezas.push(
        `<line x1="${x - 10}" y1="${y - 14}" x2="${x - 10}" y2="${y + 14}" stroke="#004884" stroke-width="2.5"/>`,
        `<line x1="${x + 2}" y1="${y - 7}" x2="${x + 2}" y2="${y + 7}" stroke="#004884" stroke-width="4"/>`,
      );
      if (p.fuente) piezas.push(etiqueta(x - 24, y + 4, p.fuente, 'end'));
    };

    // A resistance is a zigzag; a bulb is a circle with a cross.
    const resistencia = (cx: number, cy: number, horizontal: boolean) => {
      if (horizontal) {
        piezas.push(
          `<path d="M ${cx - 24} ${cy} l 6 -8 l 8 16 l 8 -16 l 8 16 l 6 -8" fill="none" stroke="#004884" stroke-width="2.5"/>`,
        );
      } else {
        piezas.push(
          `<path d="M ${cx} ${cy - 24} l -8 6 l 16 8 l -16 8 l 16 8 l -8 6" fill="none" stroke="#004884" stroke-width="2.5"/>`,
        );
      }
    };
    const bombillo = (cx: number, cy: number) => {
      const r = 14;
      piezas.push(
        `<circle cx="${cx}" cy="${cy}" r="${r}" fill="#FACC15" fill-opacity="0.35" stroke="#004884" stroke-width="2.5"/>`,
        `<line x1="${cx - r * 0.7}" y1="${cy - r * 0.7}" x2="${cx + r * 0.7}" y2="${cy + r * 0.7}" stroke="#004884" stroke-width="2"/>`,
        `<line x1="${cx - r * 0.7}" y1="${cy + r * 0.7}" x2="${cx + r * 0.7}" y2="${cy - r * 0.7}" stroke="#004884" stroke-width="2"/>`,
      );
    };
    // Outer loop.
    piezas.push(cable(L, T, Rr, T), cable(Rr, T, Rr, B), cable(Rr, B, L, B), cable(L, B, L, T));
    bateria(L, (T + B) / 2);

    if (disposicion === 'serie') {
      // Components spread along the top rail.
      const n = p.componentes.length;
      const span = Rr - L - 80;
      p.componentes.forEach((c, i) => {
        const cx = L + 60 + (span * (i + 0.5)) / n;
        if (c.tipo === 'bombillo') bombillo(cx, T);
        else resistencia(cx, T, true);
        if (c.etiqueta) piezas.push(etiqueta(cx, T - 22, c.etiqueta));
      });
    } else {
      // Parallel branches between the top and bottom rails, at shared
      // nodes partway across.
      const n = p.componentes.length;
      const xa = L + 110;
      const xb = Rr - 70;
      piezas.push(cable(xa, T, xa, B), cable(xb, T, xb, B));
      p.componentes.forEach((c, i) => {
        const bx = xa + ((xb - xa) * (i + 1)) / (n + 1);
        piezas.push(cable(bx, T, bx, B));
        const cy = (T + B) / 2;
        if (c.tipo === 'bombillo') bombillo(bx, cy);
        else resistencia(bx, cy, false);
        if (c.etiqueta) piezas.push(etiqueta(bx + 20, cy, c.etiqueta, 'start'));
      });
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: CircuitoParams): string {
    const disposicion = p.disposicion ?? 'serie';
    const partes = p.componentes.map((c) => {
      const nombre = c.tipo === 'bombillo' ? 'un bombillo' : 'una resistencia';
      return c.etiqueta ? `${nombre} (${c.etiqueta})` : nombre;
    });
    const fuente = p.fuente ? `una fuente de ${p.fuente}` : 'una fuente';
    return `Un circuito con ${fuente} y ${partes.join(', ')} conectados en ${disposicion}.`;
  },
};

export default circuitoElectrico;
