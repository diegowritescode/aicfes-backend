import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A particle model: a container holding coloured circles, used to show
 * a mixture (homogeneous vs heterogeneous), a state of matter, or the
 * composition of a sample.
 *
 * Chemistry questions ask the learner to read a drawing of particles —
 * "is this a compound or a mixture", "which represents a gas". The
 * particles are placed from counts and an arrangement, so the picture
 * matches the description: a drawing labelled "20 of A, 5 of B" shows
 * exactly that, and a gas is drawn sparse while a solid is drawn packed.
 */

type Disposicion = 'dispersa' | 'compacta' | 'aleatoria';

interface Especie {
  readonly etiqueta: string;
  readonly cantidad: number;
  /** One of a small fixed palette index 0..3; defaults by order. */
  readonly color?: number;
}

export interface ParticulasParams {
  /** 1..4 kinds of particle. */
  readonly especies: Especie[];
  /** How the particles sit: dispersa (gas), compacta (solid),
      aleatoria (liquid / mixture). Defaults to aleatoria. */
  readonly disposicion?: Disposicion;
  readonly titulo?: string;
}

const W = 340;
const H = 320;
const BOX = { x: 40, y: 50, w: 260, h: 230 };
const COLORES = ['#0A6CBF', '#F5A623', '#03ACBD', '#E0558A'];

function esEnteroPositivo(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0;
}

// A deterministic pseudo-random so the same parameters always draw the
// same picture (a figure must be reproducible — see the module's
// contract). Not for security; just a stable scatter.
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

export const modeloParticulas: Plantilla<ParticulasParams> = {
  id: 'modeloParticulas',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<ParticulasParams> | null;
    if (!p || typeof p !== 'object') {
      return { valida: false, error: 'los parámetros deben ser un objeto' };
    }
    if (!Array.isArray(p.especies) || p.especies.length < 1) {
      return { valida: false, error: 'especies debe tener al menos un elemento' };
    }
    if (p.especies.length > 4) {
      return { valida: false, error: 'a lo sumo 4 tipos de partícula' };
    }
    for (const e of p.especies) {
      if (!e || typeof e !== 'object' || typeof e.etiqueta !== 'string') {
        return { valida: false, error: `especie inválida: ${JSON.stringify(e)}` };
      }
      // A count is a positive integer. We do NOT cap the total: the model
      // thinks in real sample sizes (30 of water, 35 of salt), and the
      // drawing scales those down to a readable number of circles while
      // keeping the proportions — the real counts stay in the legend.
      if (!esEnteroPositivo(e.cantidad)) {
        return { valida: false, error: `cantidad debe ser un entero positivo en ${e.etiqueta}` };
      }
    }
    if (p.disposicion !== undefined && p.disposicion !== null) {
      if (!['dispersa', 'compacta', 'aleatoria'].includes(p.disposicion)) {
        return { valida: false, error: `disposición desconocida: ${String(p.disposicion)}` };
      }
    }
    return { valida: true };
  },

  dibujar(p: ParticulasParams): string {
    const piezas: string[] = [];
    const disp = p.disposicion ?? 'aleatoria';
    const r = 9;

    // Container.
    piezas.push(
      `<rect x="${BOX.x}" y="${BOX.y}" width="${BOX.w}" height="${BOX.h}" rx="6" fill="#f8fafc" stroke="#475569" stroke-width="2.5"/>`,
    );

    const total = p.especies.reduce((t, e) => t + e.cantidad, 0);
    const rand = rng(total * 97 + p.especies.length * 13);

    // Scale counts to at most MAX circles, keeping proportions and
    // drawing at least one circle per non-empty species so none vanishes.
    // The legend still shows the real counts; the picture shows the ratio.
    const MAX = 48;
    const factor = total > MAX ? MAX / total : 1;
    const dibujadas = p.especies.map((e) =>
      factor === 1 ? e.cantidad : Math.max(1, Math.round(e.cantidad * factor)),
    );

    // Build the flat list of particles (species index per particle).
    const bolas: number[] = [];
    p.especies.forEach((_, i) => {
      for (let k = 0; k < dibujadas[i]; k++) bolas.push(i);
    });

    let posiciones: Array<[number, number]> = [];
    if (disp === 'compacta') {
      // A packed grid near the bottom of the box.
      const cols = Math.ceil(Math.sqrt(bolas.length * (BOX.w / BOX.h)));
      const paso = Math.min(2 * r + 3, (BOX.w - 20) / cols);
      const filas = Math.ceil(bolas.length / cols);
      const startY = BOX.y + BOX.h - 12 - r - (filas - 1) * paso;
      for (let k = 0; k < bolas.length; k++) {
        const c = k % cols;
        const f = Math.floor(k / cols);
        posiciones.push([BOX.x + 12 + r + c * paso, startY + f * paso]);
      }
    } else {
      // dispersa / aleatoria: scattered, dispersa with more spacing.
      const margen = disp === 'dispersa' ? r + 18 : r + 8;
      for (let k = 0; k < bolas.length; k++) {
        let x = 0;
        let y = 0;
        let intentos = 0;
        do {
          x = BOX.x + margen + rand() * (BOX.w - 2 * margen);
          y = BOX.y + margen + rand() * (BOX.h - 2 * margen);
          intentos++;
        } while (
          intentos < 30 &&
          posiciones.some(([px, py]) => (px - x) ** 2 + (py - y) ** 2 < (2 * r + 2) ** 2)
        );
        posiciones.push([x, y]);
      }
    }

    bolas.forEach((esp, k) => {
      const [x, y] = posiciones[k];
      const idx = p.especies[esp].color ?? esp;
      const color = COLORES[((idx % COLORES.length) + COLORES.length) % COLORES.length];
      piezas.push(`<circle cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${r}" fill="${color}" stroke="#1e293b" stroke-width="1"/>`);
    });

    // Legend below the box.
    let lx = BOX.x;
    const ly = BOX.y + BOX.h + 24;
    p.especies.forEach((e, i) => {
      const color = COLORES[((e.color ?? i) % COLORES.length + COLORES.length) % COLORES.length];
      piezas.push(
        `<circle cx="${lx + 8}" cy="${ly - 4}" r="7" fill="${color}" stroke="#1e293b" stroke-width="1"/>`,
        `<text x="${lx + 20}" y="${ly}" font-size="12" fill="#0f172a" text-anchor="start" font-family="system-ui, sans-serif">${esc(e.etiqueta)} (${e.cantidad})</text>`,
      );
      lx += 20 + 14 + e.etiqueta.length * 7 + 28;
    });

    if (p.titulo) {
      piezas.push(
        `<text x="${W / 2}" y="30" font-size="15" font-weight="600" fill="#0f172a" text-anchor="middle" font-family="system-ui, sans-serif">${esc(p.titulo)}</text>`,
      );
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: ParticulasParams): string {
    const disp = p.disposicion ?? 'aleatoria';
    const comoEstan =
      disp === 'dispersa'
        ? 'separadas y en movimiento'
        : disp === 'compacta'
          ? 'muy juntas y ordenadas'
          : 'mezcladas sin orden';
    const partes = p.especies.map((e) => `${e.cantidad} de ${e.etiqueta}`).join(', ');
    const titulo = p.titulo ? `${p.titulo}: ` : '';
    return `${titulo}recipiente con partículas ${comoEstan}: ${partes}.`;
  },
};

export default modeloParticulas;
