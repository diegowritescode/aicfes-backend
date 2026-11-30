/**
 * Whose reminder is due, as a function of time.
 *
 * Kept apart from the sweep that sends them so it can be tested
 * without a database and without a clock: the three bugs this kind
 * of code has — the wrong hour, twice in one day, and never at all —
 * are all arithmetic, and arithmetic is only checkable when it is
 * separable.
 */

/**
 * The hour of the local day, 0-23, for a given instant.
 *
 * `Intl` and not an offset table: Colombia does not observe daylight
 * saving but a learner abroad might, and an offset computed once is
 * wrong twice a year for them.
 */
export function horaLocalDe(ahora: Date, zona: string): number {
  try {
    const s = new Intl.DateTimeFormat('en-GB', {
      timeZone: zona,
      hour: '2-digit',
      hour12: false,
    }).format(ahora);
    const h = Number.parseInt(s, 10);
    return Number.isFinite(h) ? h % 24 : ahora.getUTCHours();
  } catch {
    /* An unknown zone falls back to UTC rather than throwing. A bad
       string in one row must not stop the sweep for everybody. */
    return ahora.getUTCHours();
  }
}

/** The local calendar day, as `YYYY-MM-DD`, for comparing «today». */
export function diaLocalDe(ahora: Date, zona: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: zona,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(ahora);
  } catch {
    return ahora.toISOString().slice(0, 10);
  }
}

export interface CandidatoARecordar {
  readonly usuarioId: string;
  readonly zona: string;
  readonly horaLocal: number;
  readonly recordadoEn: Date | null;
}

/**
 * Whether this learner should be reminded right now.
 *
 * Two conditions, and the second is the one that is easy to forget:
 *
 *  - It is their hour, in their timezone.
 *  - They have not already been reminded today, in their timezone.
 *
 * The second is what makes the sweep safe to run more than once an
 * hour, and safe to run late after a restart.
 *
 * A note on what «local day» buys over «less than an hour ago»,
 * because it is less than it looks and I measured it rather than
 * assuming: an hour of local time holds 59 minutes, so «it is still
 * their hour» already implies «under an hour has passed». The two
 * tests agree in every case the first condition lets through. The
 * local day is kept anyway, for the case the hour check cannot
 * cover: a learner who changes `horaLocal` after today's reminder
 * has already gone out. Comparing instants would send them a second
 * one the same evening.
 */
export function tocaRecordar(c: CandidatoARecordar, ahora: Date): boolean {
  if (horaLocalDe(ahora, c.zona) !== c.horaLocal) return false;
  if (!c.recordadoEn) return true;
  return diaLocalDe(c.recordadoEn, c.zona) !== diaLocalDe(ahora, c.zona);
}
