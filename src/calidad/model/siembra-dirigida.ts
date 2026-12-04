/**
 * The decisions behind targeted pre-generation (ADR 0039), as pure
 * functions with no clock and no database, so the rules can be tested
 * directly. The service wires these to Prisma and the generator.
 */

/** A weak topic as the weakness profile reports it. */
export interface TemaParaSembrar {
  readonly area: string;
  readonly tema: string;
  readonly prioridad: number;
}

/** One action of the weekly plan (shape of `InformeRespuesta.plan[]`),
 *  whose fields are optional because the schema defaults the array. */
interface AccionDelPlan {
  readonly area?: string;
  readonly tema?: string;
}

/** A weak topic as the report payload carries it (`TemaDebilPlano`).
 *  Note: no `prioridad` — the payload deliberately holds no priority
 *  number, so the queue derives one from accuracy instead. */
interface TemaDebilEnPayload {
  readonly area: string;
  readonly tema: string;
  readonly aciertoPorcentaje: number;
}

/**
 * The topics to stock: those the plan actually named, each with a
 * priority for the cron to drain by.
 *
 * Driven by the plan, not by the full weakness list, so stocking stays
 * capped at the plan's three actions — the queue follows the same
 * recommendation the learner sees, and does not quietly pre-generate
 * topics the plan chose to leave out. A plan action whose {area, tema}
 * is not among the weak topics is dropped: `planConTemasReales` should
 * have removed it already, and without an accuracy there is nothing to
 * rank it by.
 *
 * Priority is `100 - aciertoPorcentaje`: the worse the learner does at
 * a topic, the sooner the cron stocks it. The weakness profile's own
 * `prioridad` also folds in recency, but the report payload does not
 * carry it (it holds no numbers the model could cite), and accuracy is
 * enough to order three topics.
 */
export function temasDelPlan(
  plan: readonly AccionDelPlan[],
  temasDebiles: readonly TemaDebilEnPayload[],
): TemaParaSembrar[] {
  const salida: TemaParaSembrar[] = [];
  for (const accion of plan) {
    if (!accion.area || !accion.tema) continue;
    const debil = temasDebiles.find(
      (t) => t.area === accion.area && t.tema === accion.tema,
    );
    if (!debil) continue;
    salida.push({
      area: accion.area,
      tema: accion.tema,
      prioridad: 100 - debil.aciertoPorcentaje,
    });
  }
  return salida;
}

/** A row the plan wants stocked, before it is written to the queue. */
export interface FilaACola {
  readonly area: string;
  readonly tema: string;
  readonly dificultad: string;
  readonly prioridad: number;
}

/**
 * Which difficulties to stock for a weak topic.
 *
 * A learner weak at a topic needs to meet it where the exam does, not
 * only at its hardest: drilling 'media' first and 'alta' once that
 * holds is how the topic is actually learned. 'facil' is left out on
 * purpose — a topic someone is failing is not one to practise at the
 * easy level, and stocking it would spend the budget on the questions
 * least likely to help.
 */
export const DIFICULTADES_A_SEMBRAR = ['media', 'alta'] as const;

/**
 * Turn the plan's weak topics into queue rows.
 *
 * Only topics the plan actually named are passed in — the report caps
 * the plan at three, so this does not fan out to every weak topic the
 * profile holds. Each topic becomes one row per difficulty in
 * `DIFICULTADES_A_SEMBRAR`, carrying the topic's priority so the cron
 * drains the worst first.
 */
export function filasParaCola(temas: readonly TemaParaSembrar[]): FilaACola[] {
  const filas: FilaACola[] = [];
  for (const t of temas) {
    for (const dificultad of DIFICULTADES_A_SEMBRAR) {
      filas.push({
        area: t.area,
        tema: t.tema,
        dificultad,
        prioridad: t.prioridad,
      });
    }
  }
  return filas;
}

/**
 * How many verified items a weak topic should have in the bank before
 * the queue stops stocking it. Small on purpose: the point is to have
 * *something* ready when the learner arrives, not to fill the bank.
 * Once the learner practises and keeps failing, the topic re-enters the
 * plan and is stocked again.
 */
export const OBJETIVO_POR_TEMA = 4;

/**
 * Whether a queued row still needs generating, given what the bank
 * already holds for its {area, tema, dificultad}.
 *
 * Returns the shortfall (how many to generate), clamped at zero. Zero
 * means the bank is already stocked and the row can be marked done
 * without a model call — the bank may have filled from another
 * learner's plan or from the bulk stocker since the row was enqueued.
 */
export function faltanParaObjetivo(
  enBanco: number,
  objetivo = OBJETIVO_POR_TEMA,
): number {
  return Math.max(0, objetivo - enBanco);
}

/**
 * The topic spelled the way `ItemBankService.draw` will look for it.
 *
 * This matches the draw's own normalisation (`trim`, lowercase,
 * spaces to hyphens) and NOT the stronger `normalizarTema` in
 * `semana-real.service`, on purpose: the stock check must count exactly
 * the items the draw will later serve, so it has to ask the question
 * the draw asks. A topic coming from `PerfilDebilidad.tema` is already
 * through the stronger normaliser, so this is idempotent on it; a topic
 * from anywhere else is brought to the same form the draw expects.
 */
export function temaComoLoBuscaElBanco(bruto: string): string {
  return bruto.trim().toLowerCase().replace(/\s+/g, '-');
}
