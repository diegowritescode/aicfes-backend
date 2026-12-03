import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A free-body diagram: a block with force vectors drawn from its centre,
 * each an arrow in one of the four cardinal directions plus the two
 * diagonals, labelled.
 *
 * The staple of ICFES mechanics — weight, normal, friction, tension,
 * applied force. The arrows are derived from a direction and a relative
 * magnitude, so the picture always agrees with the names: "peso" points
 * down, "normal" up, and their lengths reflect the numbers the question
 * gives rather than being drawn by eye.
 */

type Direccion = 'arriba' | 'abajo' | 'izquierda' | 'derecha' | 'noreste' | 'noroeste' | 'sureste' | 'suroeste';

interface Fuerza {
  readonly direccion: Direccion;
  readonly etiqueta?: string;
  /** Relative length, 0 < m <= 1. Defaults to a readable medium. */
  readonly magnitud?: number;
}

export interface FuerzasParams {
  /** 1..5 forces on the body. */
  readonly fuerzas: Fuerza[];
  /** Draw a ground line under the block. */
  readonly conSuelo?: boolean;
  /** A label inside the block, e.g. its mass. */
  readonly etiquetaCuerpo?: string;
}

const W = 360;
const H = 360;
const CX = W / 2;
const CY = H / 2;
const LARGO = 110; // max arrow length

const UNIT: Record<Direccion, [number, number]> = {
  // SVG y grows downward, so "arriba" is negative y.
  arriba: [0, -1],
  abajo: [0, 1],
  izquierda: [-1, 0],
  derecha: [1, 0],
  noreste: [Math.SQRT1_2, -Math.SQRT1_2],
  noroeste: [-Math.SQRT1_2, -Math.SQRT1_2],
  sureste: [Math.SQRT1_2, Math.SQRT1_2],
  suroeste: [-Math.SQRT1_2, Math.SQRT1_2],
};

export const diagramaFuerzas: Plantilla<FuerzasParams> = {
  id: 'diagramaFuerzas',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<FuerzasParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (!Array.isArray(p.fuerzas) || p.fuerzas.length < 1) {
      return { valida: false, error: 'fuerzas debe tener al menos un elemento' };
    }
    if (p.fuerzas.length > 5) {
      return { valida: false, error: 'un diagrama legible admite a lo sumo 5 fuerzas' };
    }
    for (const f of p.fuerzas) {
      if (!f || typeof f !== 'object' || !(f.direccion in UNIT)) {
        return { valida: false, error: `dirección desconocida: ${JSON.stringify(f)}` };
      }
      // magnitud is any positive quantity the question uses — often a
      // real force in newtons, since the schema advertises a plain
      // number and nothing tells the model to stay in 0..1. Lengths are
      // derived by scaling to the largest magnitude in the set (see
      // dibujar), so we only reject what cannot be a length at all: a
      // non-finite or non-positive value. The strict JSON schema sends
      // an omitted optional as null, which is read as "not given".
      if (f.magnitud !== undefined && f.magnitud !== null) {
        if (typeof f.magnitud !== 'number' || !Number.isFinite(f.magnitud) || f.magnitud <= 0) {
          return { valida: false, error: 'magnitud debe ser un número positivo' };
        }
      }
    }
    return { valida: true };
  },

  dibujar(p: FuerzasParams): string {
    const piezas: string[] = [];

    piezas.push(
      `<defs><marker id="punta" markerWidth="10" markerHeight="10" refX="7" refY="3" orient="auto"><path d="M0,0 L7,3 L0,6 Z" fill="#004884"/></marker></defs>`,
    );

    if (p.conSuelo) {
      const gy = CY + 40;
      piezas.push(
        `<line x1="${CX - 90}" y1="${gy}" x2="${CX + 90}" y2="${gy}" stroke="#94a3b8" stroke-width="2"/>`,
      );
    }

    // The body.
    piezas.push(
      `<rect x="${CX - 26}" y="${CY - 26}" width="52" height="52" rx="4" fill="#0A6CBF" fill-opacity="0.12" stroke="#004884" stroke-width="2.5"/>`,
    );

    const etiqueta = (x: number, y: number, texto: string, anchor = 'middle') =>
      `<text x="${x}" y="${y}" font-size="15" fill="#0f172a" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`;

    if (p.etiquetaCuerpo) piezas.push(etiqueta(CX, CY + 5, p.etiquetaCuerpo));

    // Arrow length is relative: scale every force to the largest
    // magnitude given, so a 200 N weight and a 150 N normal read as the
    // bars the numbers describe. Forces without a magnitude draw at a
    // readable medium. This keeps the picture honest whether the model
    // sends 0..1 fractions or real newtons.
    const magnitudes = p.fuerzas
      .map((f) => f.magnitud)
      .filter((m): m is number => typeof m === 'number' && Number.isFinite(m) && m > 0);
    const maxMag = magnitudes.length ? Math.max(...magnitudes) : 0;
    const fraccion = (m: number | null | undefined): number => {
      if (typeof m === 'number' && Number.isFinite(m) && m > 0 && maxMag > 0) {
        // Keep the shortest arrow visible: floor the ratio at 0.25.
        return Math.max(0.25, m / maxMag);
      }
      return 0.8;
    };

    for (const f of p.fuerzas) {
      const [ux, uy] = UNIT[f.direccion];
      const largo = LARGO * fraccion(f.magnitud);
      const x2 = CX + ux * largo;
      const y2 = CY + uy * largo;
      piezas.push(
        `<line x1="${CX}" y1="${CY}" x2="${x2}" y2="${y2}" stroke="#004884" stroke-width="3" marker-end="url(#punta)"/>`,
      );
      if (f.etiqueta) {
        // Label just past the arrow tip, nudged off the line.
        const lx = CX + ux * (largo + 16);
        const ly = CY + uy * (largo + 20);
        const anchor = ux > 0.1 ? 'start' : ux < -0.1 ? 'end' : 'middle';
        piezas.push(etiqueta(lx, ly, f.etiqueta, anchor));
      }
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: FuerzasParams): string {
    const nombreDir: Record<Direccion, string> = {
      arriba: 'hacia arriba',
      abajo: 'hacia abajo',
      izquierda: 'hacia la izquierda',
      derecha: 'hacia la derecha',
      noreste: 'hacia arriba y a la derecha',
      noroeste: 'hacia arriba y a la izquierda',
      sureste: 'hacia abajo y a la derecha',
      suroeste: 'hacia abajo y a la izquierda',
    };
    const partes = p.fuerzas.map((f) => {
      const nombre = f.etiqueta ? `${f.etiqueta}, ` : '';
      return `una fuerza ${nombre}${nombreDir[f.direccion]}`;
    });
    const cuerpo = p.etiquetaCuerpo ? ` (${p.etiquetaCuerpo})` : '';
    return `Un cuerpo${cuerpo} sobre el que actúan ${partes.join('; ')}.`;
  },
};

export default diagramaFuerzas;
