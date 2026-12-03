import { createHash } from 'node:crypto';

/**
 * Identity of a shared stimulus, for dedup — the same mechanism a
 * question already uses (see question-hash.ts). Two generations that
 * land on the same passage reuse the `Estimulo` row instead of storing
 * it twice, so the simulacro never shows a learner the same text under
 * two different ids.
 *
 * The hash is over everything that makes the stimulus what it is: its
 * area, its reading passage, and its figure spec. A passage is
 * normalised the way a question is — case, accents, punctuation and
 * whitespace stripped — so two spellings of the same text hash alike;
 * numbers survive, because a chart of 3 against a chart of 4 is a
 * different stimulus. The figure is hashed from its canonical JSON
 * (keys sorted) so {plantilla, parametros} in any key order hashes the
 * same.
 *
 * Lives here, beside question-hash, because the generation path and
 * any later re-extraction both need it and neither should own it.
 */

function normaliseTexto(texto: string): string {
  return texto
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^\p{L}\p{N}\s]/gu, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// JSON with object keys sorted at every depth, so logically equal
// figuras hash the same regardless of the order their keys were
// written. Arrays keep their order — order is meaning in a figure's
// parameters (the sequence of bars, the points of a path).
function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  const keys = Object.keys(value as Record<string, unknown>).sort();
  const body = keys
    .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
    .join(',');
  return `{${body}}`;
}

/**
 * The dedup key for a stimulus. At least one of `texto` or `figura`
 * must be present — an empty stimulus is not a thing, and the caller
 * is expected to have rejected it already — but this function stays
 * total: given two empty inputs it still returns a stable hash rather
 * than throwing, so it can never be the thing that breaks a write.
 */
export function hashEstimulo(
  area: string,
  texto: string | null | undefined,
  figura: unknown | null | undefined,
): string {
  const textoParte = texto ? normaliseTexto(texto) : '';
  const figuraParte = figura ? canonicalJson(figura) : '';
  return createHash('sha256')
    .update(`${area}\u0000${textoParte}\u0000${figuraParte}`)
    .digest('hex');
}
