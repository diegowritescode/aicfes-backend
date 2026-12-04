import { Injectable } from '@nestjs/common';
import { PrismaService } from './prisma.service';
import { Area, Dificultad, GenerationStatus, ParseStatus, Prisma } from '@prisma/client';
import { hashQuestion } from '../common/question-hash';
import { hashEstimulo } from '../common/estimulo-hash';
import { Item } from '../items/schemas/item.schema';
import type { Estimulo } from '../items/schemas/grupo.schema';

@Injectable()
export class PersistenceService {
  constructor(private prisma: PrismaService) {}

  async createGenerationRequest(params: {
    requestId: string;
    area: Area;
    dificultad: Dificultad;
    tema?: string;
    plantilla?: string;
    n: number;
    /** The learner who asked for this, so the detail route can check
        ownership. Null for system-initiated generation. */
    userId?: string | null;
  }) {
    return this.prisma.generationRequest.create({
      data: {
        requestId: params.requestId,
        userId: params.userId ?? null,
        area: params.area,
        dificultad: params.dificultad,
        tema: params.tema || null,
        plantilla: params.plantilla || null,
        n: params.n,
        status: GenerationStatus.PENDING,
      },
    });
  }

  /**
   * Guarda los ítems generados en BD
   * También guarda rawModelOutput, parseStatus y metadata de validación
   */
  async saveGeneratedItems(params: {
    requestId: string;
    items: Item | Item[];
    rawModelOutput?: string;
    parseStatus?: 'OK' | 'FAIL';
    parseError?: string;
  }) {
    const { requestId, items, rawModelOutput, parseStatus, parseError } = params;
    const itemsArray = Array.isArray(items) ? items : [items];

    const createdItems = await Promise.all(
      itemsArray.map((item) =>
        this.prisma.generatedItem.create({
          data: {
            requestId,
            area: item.area as Area,
            dificultad: item.dificultad as Dificultad,
            plantilla: item.plantilla,
            contexto: item.contexto,
            pregunta: item.pregunta,
            opciones: item.opciones,
            respuesta_correcta: item.respuesta_correcta,
            justificacion: item.justificacion,
            tags: item.tags,
            distractores: item.distractores,
            explicaciones: item.explicaciones,
            figura: (item as { figura?: Prisma.InputJsonValue | null }).figura ?? undefined,
            // Everything reaching this point has been solved
            // independently and agreed with, so it belongs in the bank.
            verified: true,
            questionHash: hashQuestion(item.contexto, item.pregunta),
          },
        })
      )
    );

    // Update generation request status and debug info
    await this.prisma.generationRequest.update({
      where: { requestId },
      data: {
        status: itemsArray.length > 0 ? GenerationStatus.SUCCESS : GenerationStatus.ERROR,
        rawModelOutput: rawModelOutput || null,
        parseStatus: parseStatus as ParseStatus,
        parseError: parseError || null,
        normalizedItemsCount: itemsArray.length,
      },
    });

    return createdItems;
  }

  /**
   * Saves a group of questions that share one stimulus (ADR 0038).
   *
   * The stimulus is deduped by its content hash: two generations that
   * land on the same passage reuse the one Estimulo row rather than
   * storing it twice, the same mechanism an item uses. Every item in
   * the group is written pointing at that stimulus, so the serving
   * layer can keep the group whole.
   *
   * The whole save runs in a transaction: a half-saved group — a
   * stimulus with only some of its questions, or questions pointing at
   * a stimulus that failed to write — would show a learner "según el
   * texto anterior" with a text that is missing questions, or questions
   * with no text. Either is worse than nothing, so it is all or none.
   */
  async saveGroup(params: {
    requestId: string;
    area: Area;
    estimulo: Estimulo;
    items: Item[];
    rawModelOutput?: string;
    parseStatus?: 'OK' | 'FAIL';
    parseError?: string;
  }) {
    const { requestId, area, estimulo, items, rawModelOutput, parseStatus, parseError } = params;
    const figuraEstimulo = (estimulo.figura ?? null) as Prisma.InputJsonValue | null;
    const hash = hashEstimulo(area, estimulo.texto ?? null, estimulo.figura ?? null);

    const createdItems = await this.prisma.$transaction(async (tx) => {
      // Reuse the stimulus if this passage already exists; create it
      // otherwise. `connectOrCreate` on a unique hash is exactly this,
      // and it is atomic under the transaction.
      const fila = await tx.estimulo.upsert({
        where: { hash },
        update: {},
        create: {
          area,
          texto: estimulo.texto ?? null,
          figura: figuraEstimulo ?? undefined,
          hash,
        },
      });

      const creados = await Promise.all(
        items.map((item) =>
          tx.generatedItem.create({
            data: {
              requestId,
              estimuloId: fila.id,
              area: item.area as Area,
              dificultad: item.dificultad as Dificultad,
              plantilla: item.plantilla,
              contexto: item.contexto,
              pregunta: item.pregunta,
              opciones: item.opciones,
              respuesta_correcta: item.respuesta_correcta,
              justificacion: item.justificacion,
              tags: item.tags,
              distractores: item.distractores,
              explicaciones: item.explicaciones,
              figura: (item as { figura?: Prisma.InputJsonValue | null }).figura ?? undefined,
              verified: true,
              // The question hash is over the item's own contexto, not
              // the shared text: two items under one stimulus are
              // distinct questions and must each earn their own row.
              questionHash: hashQuestion(item.contexto, item.pregunta),
            },
          }),
        ),
      );

      await tx.generationRequest.update({
        where: { requestId },
        data: {
          status: items.length > 0 ? GenerationStatus.SUCCESS : GenerationStatus.ERROR,
          rawModelOutput: rawModelOutput || null,
          parseStatus: parseStatus as ParseStatus,
          parseError: parseError || null,
          normalizedItemsCount: items.length,
        },
      });

      return creados;
    });

    return { estimuloId: createdItems[0]?.estimuloId ?? null, items: createdItems };
  }

  async markGenerationError(requestId: string, error: string, rawOutput?: string) {
    return this.prisma.generationRequest.update({
      where: { requestId },
      data: {
        status: GenerationStatus.ERROR,
        error,
        rawModelOutput: rawOutput || null,
        parseStatus: 'FAIL' as ParseStatus,
        parseError: error,
      },
    });
  }

  async markRequestCancelled(requestId: string) {
    return this.prisma.generationRequest.update({
      where: { requestId },
      data: {
        status: GenerationStatus.ERROR,
        error: 'CANCELLED',
        parseStatus: 'FAIL' as ParseStatus,
        parseError: 'Cancelled by user',
      },
    });
  }

  /* Scoped to the owner. `findFirst` with both predicates, not
     `findUnique` by requestId alone: a learner must not read another
     learner's generated items by id. A row with a null userId is
     system-owned and belongs to no learner, so it is never returned
     here — the TTL the caller also applies is a freshness bound, not
     an ownership one. */
  async getGenerationRequest(requestId: string, userId: string) {
    return this.prisma.generationRequest.findFirst({
      where: { requestId, userId },
      include: { items: true },
    });
  }

  async listGenerationRequests(limit: number = 50, offset: number = 0) {
    return this.prisma.generationRequest.findMany({
      take: limit,
      skip: offset,
      orderBy: { createdAt: 'desc' },
      include: { items: true },
    });
  }

  /**
   * Items of one area, newest first.
   *
   * The `select` is not an optimisation, it is the fix for a 500. A
   * bare `findMany` returns every column, and `tiempoTotalMs` is a
   * `BigInt` — which `JSON.stringify` refuses to serialise, so the
   * response threw `TypeError: Do not know how to serialize a BigInt`
   * and the route answered 500 for every area. It went unnoticed
   * because the mobile app never calls this endpoint; it surfaced
   * from a script that did.
   *
   * Listing the fields also keeps `embedding`, the quality counters
   * and the verifier's own answer out of a response that anyone with
   * a session can read.
   */
  async getGeneratedItemsByArea(area: Area, limit: number = 100) {
    return this.prisma.generatedItem.findMany({
      where: { area },
      take: limit,
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        area: true,
        dificultad: true,
        plantilla: true,
        contexto: true,
        pregunta: true,
        opciones: true,
        respuesta_correcta: true,
        justificacion: true,
        /* The topic. This is what a caller needs to practise one. */
        tags: true,
        explicaciones: true,
        figura: true,
        verified: true,
        createdAt: true,
      },
    });
  }

  /**
   * Obtiene requests con errores de parsing (para debugging)
   */
  async getFailedParsingRequests(limit: number = 20) {
    return this.prisma.generationRequest.findMany({
      where: { parseStatus: 'FAIL' as ParseStatus },
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: { items: true },
    });
  }

  /**
   * Obtiene requests con análisis de éxito/fallo
   */
  async getRequestsWithStats(limit: number = 50) {
    const requests = await this.prisma.generationRequest.findMany({
      take: limit,
      orderBy: { createdAt: 'desc' },
      include: {
        items: {
          select: { id: true },
        },
      },
    });

    return requests.map((req) => ({
      requestId: req.requestId,
      area: req.area,
      dificultad: req.dificultad,
      status: req.status,
      parseStatus: req.parseStatus,
      itemsRequested: req.n,
      itemsGenerated: req.items.length,
      normalizedCount: req.normalizedItemsCount,
      hasParseError: !!req.parseError,
      createdAt: req.createdAt,
    }));
  }

  /**
   * The ids of items a learner has already answered, in any mode.
   *
   * Used to keep the bank from handing back a question they have seen:
   * drawing novel-to-them items first is what lets Entrenar serve from
   * the bank without breaking its promise of fresh practice. The join
   * is through StudySession, which carries the owner; Answer itself does
   * not. Null itemIds (answers recorded before items were linked) are
   * dropped. `distinct` so a question answered five times is one id.
   */
  async itemsRespondidosPor(userId: string): Promise<string[]> {
    const filas = await this.prisma.answer.findMany({
      where: { itemId: { not: null }, session: { userId } },
      select: { itemId: true },
      distinct: ['itemId'],
    });
    return filas
      .map((f) => f.itemId)
      .filter((id): id is string => id !== null);
  }
}

