/**
 * Run an async mapper over a list with a cap on how many run at once.
 *
 * `Promise.all` fires every call in the same tick. For the item
 * verifier that means N simultaneous LLM requests, which trips the
 * provider's rate limit as soon as N grows. This keeps at most
 * `limite` in flight and starts the next as each finishes, so a batch
 * of 5 verifications runs ~concurrently without asking for 5 slots at
 * once.
 *
 * Results come back in input order regardless of finish order, so the
 * caller's indexing and any order-dependent bookkeeping stay valid.
 * The mapper is never expected to reject here: callers wrap their own
 * try/catch and return a tagged result, so one failure does not sink
 * the batch. If it does reject, the rejection propagates (fail fast),
 * matching `Promise.all`.
 */
export async function mapConLimite<T, R>(
  items: readonly T[],
  limite: number,
  fn: (item: T, indice: number) => Promise<R>,
): Promise<R[]> {
  const n = items.length;
  const resultados = new Array<R>(n);
  if (n === 0) return resultados;

  // At least one in flight, never more than there are items.
  const tope = Math.max(1, Math.min(limite, n));
  let siguiente = 0;

  async function trabajador(): Promise<void> {
    // Each worker pulls the next index until the list is exhausted.
    // `siguiente++` is atomic within a single-threaded event loop tick,
    // so no two workers take the same index.
    while (siguiente < n) {
      const indice = siguiente++;
      resultados[indice] = await fn(items[indice], indice);
    }
  }

  await Promise.all(Array.from({ length: tope }, () => trabajador()));
  return resultados;
}
