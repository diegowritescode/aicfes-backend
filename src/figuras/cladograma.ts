import { esc, type Plantilla, type ValidacionFigura } from './types';

/**
 * A cladogram: a branching tree whose leaves are taxa and whose nodes
 * are the points where lineages split, read left (ancestral) to right
 * (recent).
 *
 * Biology questions on classification and shared traits give one of
 * these — "which two share the most recent common ancestor", "where
 * does the trait appear". The tree is built from a nested structure, so
 * the branching the learner reads is exactly the relationship the data
 * encodes; two taxa drawn as siblings really are siblings.
 */

interface Nodo {
  /** Leaf: a taxon name. Internal node: omit, give hijos instead. */
  readonly nombre?: string;
  /** A trait that appears on the branch leading to this node. */
  readonly rasgo?: string;
  /** Children. A leaf has none. */
  readonly hijos?: Nodo[];
}

export interface CladogramaParams {
  readonly raiz: Nodo;
  readonly titulo?: string;
}

const W = 440;
const H = 340;
const PAD_L = 20;
const PAD_R = 130; // room for leaf labels
const PAD_Y = 40;

function contarHojas(n: Nodo): number {
  if (!n.hijos || n.hijos.length === 0) return 1;
  return n.hijos.reduce((t, h) => t + contarHojas(h), 0);
}

function profundidad(n: Nodo): number {
  if (!n.hijos || n.hijos.length === 0) return 1;
  return 1 + Math.max(...n.hijos.map(profundidad));
}

function hojas(n: Nodo): Nodo[] {
  if (!n.hijos || n.hijos.length === 0) return [n];
  return n.hijos.flatMap(hojas);
}

export const cladograma: Plantilla<CladogramaParams> = {
  id: 'cladograma',

  validar(parametros: unknown): ValidacionFigura {
    const p = parametros as Partial<CladogramaParams> | null;
    if (!p || typeof p !== 'object' || !p.raiz || typeof p.raiz !== 'object') {
      return { valida: false, error: 'se requiere una raíz' };
    }
    let hojasVal: Nodo[];
    try {
      hojasVal = hojas(p.raiz);
    } catch {
      return { valida: false, error: 'la estructura del árbol es inválida' };
    }
    if (hojasVal.length < 2) {
      return { valida: false, error: 'el árbol debe tener al menos 2 hojas (taxones)' };
    }
    if (hojasVal.length > 8) {
      return { valida: false, error: 'un cladograma legible admite a lo sumo 8 taxones' };
    }
    for (const h of hojasVal) {
      if (typeof h.nombre !== 'string' || h.nombre.length === 0) {
        return { valida: false, error: 'cada hoja debe tener un nombre (taxón)' };
      }
    }
    if (profundidad(p.raiz) > 6) {
      return { valida: false, error: 'el árbol es demasiado profundo para leerse' };
    }
    return { valida: true };
  },

  dibujar(p: CladogramaParams): string {
    const piezas: string[] = [];
    const totalHojas = contarHojas(p.raiz);
    const prof = profundidad(p.raiz);
    const anchoUtil = W - PAD_L - PAD_R;
    const altoUtil = H - PAD_Y * 2;
    const dx = anchoUtil / prof;
    const dy = altoUtil / Math.max(1, totalHojas - 1 || 1);

    let hojaIdx = 0;
    const etiqueta = (x: number, y: number, texto: string, anchor = 'start', color = '#0f172a', size = 13) =>
      piezas.push(
        `<text x="${x}" y="${y}" font-size="${size}" fill="${color}" text-anchor="${anchor}" font-family="system-ui, sans-serif">${esc(texto)}</text>`,
      );

    // Lay out: x by depth, y by leaf position. Returns the node's y.
    const colocar = (n: Nodo, nivel: number): number => {
      const x = PAD_L + nivel * dx;
      if (!n.hijos || n.hijos.length === 0) {
        const y = totalHojas === 1 ? H / 2 : PAD_Y + hojaIdx * dy;
        hojaIdx++;
        // Horizontal branch out to the leaf label.
        piezas.push(`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${(W - PAD_R + 6).toFixed(1)}" y2="${y.toFixed(1)}" stroke="#94a3b8" stroke-width="1.5"/>`);
        etiqueta(W - PAD_R + 12, y + 4, n.nombre ?? '?', 'start', '#004884', 13);
        return y;
      }
      const ys = n.hijos.map((h) => colocar(h, nivel + 1));
      const yTop = Math.min(...ys);
      const yBot = Math.max(...ys);
      const xHijo = PAD_L + (nivel + 1) * dx;
      // Vertical connector spanning the children, plus horizontals to each.
      piezas.push(`<line x1="${xHijo.toFixed(1)}" y1="${yTop.toFixed(1)}" x2="${xHijo.toFixed(1)}" y2="${yBot.toFixed(1)}" stroke="#004884" stroke-width="2"/>`);
      const y = (yTop + yBot) / 2;
      ys.forEach((yc) => {
        piezas.push(`<line x1="${xHijo.toFixed(1)}" y1="${yc.toFixed(1)}" x2="${xHijo.toFixed(1)}" y2="${yc.toFixed(1)}" stroke="#004884" stroke-width="2"/>`);
      });
      // Branch from this node into the vertical connector.
      piezas.push(`<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${xHijo.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#004884" stroke-width="2"/>`);
      // A trait mark on the branch into this node.
      if (n.rasgo) {
        piezas.push(`<circle cx="${(x + (xHijo - x) / 2).toFixed(1)}" cy="${y.toFixed(1)}" r="4" fill="#F5A623" stroke="#b45309" stroke-width="1"/>`);
        etiqueta(x + (xHijo - x) / 2, y - 8, n.rasgo, 'middle', '#b45309', 10);
      }
      return y;
    };

    colocar(p.raiz, 0);

    if (p.titulo) {
      etiqueta(W / 2, 22, p.titulo, 'middle', '#0f172a', 15);
    }

    return [
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" role="img" width="100%">`,
      `<title>${esc(this.describir(p))}</title>`,
      ...piezas,
      '</svg>',
    ].join('');
  },

  describir(p: CladogramaParams): string {
    const nombres = hojas(p.raiz).map((h) => h.nombre ?? '?');
    const titulo = p.titulo ? `${p.titulo}: ` : '';
    return `${titulo}cladograma con ${nombres.length} taxones (${nombres.join(', ')}), ramificado de ancestral a reciente, para leer qué grupos comparten ancestro más cercano.`;
  },
};

export default cladograma;
