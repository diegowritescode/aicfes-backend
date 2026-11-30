import { test } from 'node:test';
import * as assert from 'node:assert/strict';
import { diaLocalDe, horaLocalDe, tocaRecordar } from '../src/push/model/cuando-recordar';

/**
 * The reminder's arithmetic.
 *
 * Three bugs are possible here and all three are silent: the wrong
 * hour, twice in one day, and never at all. None of them throws, and
 * none shows up in a log — the only evidence is a learner who says
 * «no me llega» or «me llegó dos veces», months later.
 */

test('la hora local traduce UTC a la hora de Bogotá', () => {
  /* 00:00 UTC is 19:00 the previous day in Bogotá — and 19 is the
     default reminder hour, so this is the exact case a naive
     implementation gets wrong by a whole day. */
  assert.equal(horaLocalDe(new Date('2026-11-30T00:00:00.000Z'), 'America/Bogota'), 19);
});

test('una zona que no existe no rompe el barrido', () => {
  /* One bad string in one row must not stop the sweep for everybody
     else. It falls back to UTC rather than throwing. */
  assert.equal(horaLocalDe(new Date('2026-11-30T15:00:00.000Z'), 'Marte/Olympus'), 15);
});

test('el día local cambia antes que el día UTC', () => {
  const d = new Date('2026-12-01T02:00:00.000Z');
  assert.equal(diaLocalDe(d, 'UTC'), '2026-12-01');
  assert.equal(diaLocalDe(d, 'America/Bogota'), '2026-11-30');
});

const base = {
  usuarioId: 'u1',
  zona: 'America/Bogota',
  horaLocal: 19,
  recordadoEn: null as Date | null,
};

test('le toca a su hora, y no una hora antes', () => {
  assert.equal(tocaRecordar(base, new Date('2026-11-30T00:00:00.000Z')), true);
  assert.equal(tocaRecordar(base, new Date('2026-11-29T23:00:00.000Z')), false);
});

test('no le toca dos veces el mismo día', () => {
  /* This is what lets the sweep run every hour with no lock, and run
     late after a restart without doubling up. */
  const yaFue = { ...base, recordadoEn: new Date('2026-11-30T00:05:00.000Z') };
  assert.equal(tocaRecordar(yaFue, new Date('2026-11-30T00:50:00.000Z')), false);
});

test('le vuelve a tocar al día siguiente', () => {
  const ayer = { ...base, recordadoEn: new Date('2026-11-30T00:05:00.000Z') };
  assert.equal(tocaRecordar(ayer, new Date('2026-12-01T00:05:00.000Z')), true);
});

test('cambiar la hora no dispara un segundo aviso el mismo día', () => {
  /* The case «same local day» exists for, and the only one where it
     beats «less than an hour ago» — measured, not assumed: an hour
     of local time holds 59 minutes, so the hour check already
     implies the gap check in every case it lets through.

     Here the learner was reminded at 19:00 and then moved the
     reminder to 20:00. Same local evening, their new hour, more than
     an hour later. They have already been told today. */
  const alas19 = new Date('2026-11-30T00:00:00.000Z');
  const cambio = { ...base, horaLocal: 20, recordadoEn: alas19 };
  /* 01:30 UTC, not 01:00: the gap has to be clearly over an hour,
     or an implementation testing `> 3600000` ms is excused by a
     single millisecond and the test proves nothing. Verified by
     planting that implementation and watching this fail. */
  const alas20 = new Date('2026-11-30T01:30:00.000Z');
  assert.equal(horaLocalDe(alas20, 'America/Bogota'), 20);
  assert.equal(diaLocalDe(alas20, 'America/Bogota'), diaLocalDe(alas19, 'America/Bogota'));
  assert.equal(tocaRecordar(cambio, alas20), false);
});

test('un día entero después sí vuelve a tocar, aunque el reloj UTC diga otra cosa', () => {
  /* The mirror of the test above: «same local day» must not become
     «never again». Bogotá is UTC-5, so the next reminder is 24h
     later in local terms and the local date has changed. */
  const ayer = { ...base, recordadoEn: new Date('2026-11-30T00:00:00.000Z') };
  assert.equal(tocaRecordar(ayer, new Date('2026-12-01T00:00:00.000Z')), true);
});
