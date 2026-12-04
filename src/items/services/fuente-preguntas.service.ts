import { Injectable, Logger } from '@nestjs/common';
import { nanoid } from 'nanoid';
import { Area, Dificultad } from '@prisma/client';
import { ItemGeneratorService } from './item-generator.service';
import { ItemBankService } from './item-bank.service';
import { PersistenceService } from '../../persistence/persistence.service';
import { repartirFuentes } from '../../time-trial/fuente-de-preguntas';

/**
 * Questions for a practice section: from the bank first, generated for
 * the rest.
 *
 * This is the one place that decides where a question comes from.
 * Contrarreloj had it inline and always drew the bank first; Entrenar
 * always generated, on the reasoning that novelty was its whole point.
 * But the bank fills with verified items and generation is slow, so
 * «always generate» meant a minute of waiting for questions that, for a
 * broad area, already existed. Novelty is preserved a cheaper way: the
 * bank excludes what this learner has already answered, so a drawn item
 * is new TO THEM even if not new to the bank. Only the shortfall is
 * generated — and that generation still feeds the bank, so the pool
 * keeps growing from real use, not only from seeding accounts.
 *
 * The promise «escritas para usted» holds where it matters: a specific
 * topic the bank has no unseen stock for falls through to generation.
 */
@Injectable()
export class FuentePreguntasService {
  private readonly log = new Logger(FuentePreguntasService.name);

  constructor(
    private generator: ItemGeneratorService,
    private bank: ItemBankService,
    private persistence: PersistenceService,
  ) {}

  /**
   * @returns items (bank + generated, shuffled together), the requestId
   *   of the generation if any ran, and a soft error if generation was
   *   attempted and produced nothing.
   */
  async obtener(params: {
    area: string;
    dificultad: string;
    n: number;
    tema?: string;
    plantilla?: string;
    userId?: string | null;
    /** Ids never to draw from the bank, on top of what this learner has
     *  already answered (which this method looks up itself). */
    excluir?: readonly string[];
    /** Whether to also exclude items this learner has already answered.
     *  True for Entrenar, where a repeat breaks the promise of fresh
     *  practice. False for Contrarreloj, where the point is pace, not
     *  novelty, and meeting a question again costs a learner little —
     *  its own comment said so, so the behaviour is preserved. */
    excluirRespondidas?: boolean;
    /** With a topic, draw ONLY topic matches from the bank and generate
     *  the rest on that topic, instead of padding with the area. On for
     *  Entrenar, where a typed topic is a contract; off for the plan and
     *  the time trial, where it is a steer. No effect without a topic. */
    temaEstricto?: boolean;
  }): Promise<{
    items: Array<Record<string, unknown>>;
    requestId: string | null;
    error?: string;
  }> {
    const { area, dificultad, n, tema, plantilla, userId, temaEstricto } = params;

    // What this learner has already answered, so the bank hands back
    // only questions new to them. A failed lookup must not block
    // practice — fall back to excluding nothing. Default on; callers that
    // value pace over novelty turn it off.
    const excluirRespondidas = params.excluirRespondidas ?? true;
    let respondidas: string[] = [];
    if (userId && excluirRespondidas) {
      try {
        respondidas = await this.persistence.itemsRespondidosPor(userId);
      } catch (e) {
        this.log.warn(`No se pudo leer el historial de ${userId}: ${String(e)}`);
      }
    }
    const excluir = [...new Set([...(params.excluir ?? []), ...respondidas])];

    // Bank first. A bank failure must not stop practice: generation
    // still answers.
    let delBanco: Array<Record<string, unknown>> = [];
    try {
      delBanco = await this.bank.draw({
        area: area as Area,
        dificultad: dificultad as Dificultad,
        tema,
        limit: n,
        excludeIds: excluir,
        // Only meaningful with a topic; the bank ignores it otherwise.
        temaEstricto: temaEstricto && !!tema,
      });
    } catch (e) {
      this.log.warn(`Banco no disponible para ${area}: ${String(e)}`);
    }

    const reparto = repartirFuentes(n, delBanco.length);
    const usados = delBanco.slice(0, reparto.delBanco).map((i) => this.aItem(i));

    if (reparto.porGenerar === 0) {
      // Everything came from the bank: no model call, no wait.
      return { items: this.barajar(usados), requestId: null };
    }

    const generados = await this.generar({
      area,
      dificultad,
      tema,
      plantilla,
      n: reparto.porGenerar,
      userId: userId ?? null,
    });

    const items = this.barajar([...usados, ...generados.items]);
    return { items, requestId: generados.requestId, error: generados.error };
  }

  /** Generate the shortfall, store it (which feeds the bank), index it. */
  private async generar(section: {
    area: string;
    dificultad: string;
    n: number;
    tema?: string;
    plantilla?: string;
    userId?: string | null;
  }): Promise<{ items: Array<Record<string, unknown>>; requestId: string; error?: string }> {
    const requestId = nanoid();
    await this.persistence.createGenerationRequest({
      requestId,
      area: section.area as Area,
      dificultad: section.dificultad as Dificultad,
      tema: section.tema,
      plantilla: section.plantilla,
      n: section.n,
      userId: section.userId ?? null,
    });

    const result = await this.generator.generate(
      {
        area: section.area,
        dificultad: section.dificultad,
        tema: section.tema,
        plantilla: section.plantilla,
        n: section.n,
      },
      requestId,
      section.userId ?? null,
    );

    if (result.items.length === 0) {
      await this.persistence.markGenerationError(
        requestId,
        result.parseError || 'No valid items generated',
        result.rawModelOutput,
      );
      return { items: [], requestId, error: result.parseError || 'No valid items generated' };
    }

    const guardados = await this.persistence.saveGeneratedItems({
      requestId,
      items: result.items,
      rawModelOutput: result.rawModelOutput,
      parseStatus: result.parseStatus,
      parseError: result.parseError,
    });

    // Indexing needs an embedding per item; do it after, not in the
    // caller's critical path. Without it the item is stored but never
    // drawn, because the bank's similarity search cannot see it.
    void Promise.all(
      guardados.map((row, i) =>
        result.items[i] ? this.bank.indexItem(row.id, result.items[i]) : undefined,
      ),
    ).catch((error) => this.log.warn(`indexing failed: ${String(error)}`));

    // The stored id travels with the item: without it the client cannot
    // say which question it answered, so the answer is unattributable.
    const conId = result.items.map((item, i) => ({ ...item, id: guardados[i]?.id }));
    return { items: conId, requestId, error: result.parseError };
  }

  /**
   * A bank row in the shape the client reads — the same fields a
   * generated item carries, so the two sources mix without the client
   * telling them apart.
   */
  private aItem(item: Record<string, unknown>) {
    return {
      id: String(item.id),
      area: item.area,
      dificultad: String(item.dificultad),
      contexto: (item.contexto as string | null) ?? null,
      pregunta: String(item.pregunta),
      opciones: item.opciones,
      respuesta_correcta: String(item.respuesta_correcta),
      justificacion: (item.justificacion as string | undefined) ?? undefined,
      explicaciones: (item.explicaciones as Record<string, string> | null) ?? null,
      distractores: (item.distractores as Record<string, string> | null) ?? null,
      figura: item.figura ?? null,
      tags: (item.tags as string[] | undefined) ?? undefined,
    };
  }

  /**
   * Shuffle bank and generated together, so the seam is invisible.
   * Without this the drawn items always lead and the generated ones
   * trail, which over a session reads as a pattern. Fisher–Yates, a new
   * array — the inputs are not mutated.
   */
  private barajar<T>(items: T[]): T[] {
    const a = [...items];
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }
}
