/**
 * Grading an answer on the server, not on the client's word.
 *
 * The client sends `isCorrect`, but it computes that in the browser,
 * and in some modes the correct answer travels with the question — so a
 * scripted request could claim a perfect round and forge XP, the
 * leaderboard and the weakness profile. When the answer names the stored
 * item and what was selected, the verdict is re-derived here from the
 * item and the client's claim is discarded.
 *
 * Pure, so the one rule that decides a learner's score can be tested
 * without a database — the same shape as `xp-desglose` and the duel
 * privacy model.
 */

export interface RespuestaAReCalificar {
  /** The stored item this answers, if the client named one. */
  readonly itemId?: string | null;
  /** What the learner picked. Null when the client did not say. */
  readonly selectedAnswer?: string | null;
  /** The verdict the client claims. Only trusted when we cannot check. */
  readonly isCorrect?: boolean;
}

/**
 * The server's verdict for one answer.
 *
 * - No `itemId` or no `selectedAnswer`: an older client we cannot
 *   re-grade, so its own claim stands. This keeps the old path working
 *   while closing the common one.
 * - `itemId` names no known item: it cannot be scored correct on a
 *   claim the server cannot verify, so it is false.
 * - Otherwise: correct exactly when the selection matches the stored
 *   answer, whatever the client claimed.
 *
 * @param correctaPorItem stored correct option keyed by item id; an id
 *   absent from the map is an item that does not exist.
 */
export function calificarEnServidor(
  respuesta: RespuestaAReCalificar,
  correctaPorItem: ReadonlyMap<string, string>,
): boolean {
  if (!respuesta.itemId || respuesta.selectedAnswer == null) {
    return respuesta.isCorrect ?? false;
  }
  const correcta = correctaPorItem.get(respuesta.itemId);
  if (correcta === undefined) {
    return false;
  }
  return respuesta.selectedAnswer === correcta;
}
