/**
 * A figure is a template plus the numbers of the question.
 *
 * The model never draws. It names a template and supplies values, and
 * the drawing is derived from those values — so a label can never sit
 * on the wrong side, and a triangle's angle always matches its sides.
 */

export type PlantillaId =
  | 'trianguloRectangulo'
  | 'graficaBarras'
  | 'tablaDatos'
  | 'planoCartesiano'
  | 'graficaLineas'
  | 'montajeExperimental'
  | 'circunferencia'
  | 'figuraCompuesta'
  | 'circuitoElectrico'
  | 'diagramaFuerzas'
  | 'piramidePoblacional'
  | 'lineaDeTiempo'
  | 'graficaCircular'
  | 'diagramaVenn'
  | 'poligonoRegular'
  | 'cuerpoGeometrico'
  | 'cladograma'
  | 'modeloParticulas';

export interface FiguraSpec {
  readonly plantilla: PlantillaId;
  readonly parametros: Record<string, unknown>;
  /** What a screen reader says in place of the drawing. */
  readonly alt?: string;
}

/** The outcome of checking a spec before it is stored or drawn. */
export interface ValidacionFigura {
  readonly valida: boolean;
  readonly error?: string;
}

/**
 * Escape text before it goes inside an SVG element.
 *
 * Label text comes from the model, and the model takes its cue from
 * the learner's `tema`/`plantilla`. So a label is untrusted: a `<` that
 * is not escaped lets `</text><script>…` break out of the element and
 * run in the browser, because the figure SVG is injected with
 * `dangerouslySetInnerHTML` on the web. This lives here, shared, so a
 * new template cannot be added without it the way four of six were.
 */
export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Every template implements this, so adding one is a local change. */
export interface Plantilla<P> {
  readonly id: PlantillaId;
  /** Rejects values that cannot describe a real figure. */
  validar(parametros: unknown): ValidacionFigura;
  /** Draws it. Only ever called with parameters that passed validar. */
  dibujar(parametros: P): string;
  /** The text alternative, built from the same values. */
  describir(parametros: P): string;
}
