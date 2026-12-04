import { Injectable, Logger } from '@nestjs/common';
import { PrismaService } from '../persistence/prisma.service';
import { DashboardService } from '../dashboard/dashboard.service';
import { Area, Dificultad } from '@prisma/client';
import { MODOS, MODOS_RETIRADOS } from './modos';
import { DebilidadesService } from '../calidad/debilidades.service';
import { temaLegible } from '../calidad/semana-real.service';
import { FuentePreguntasService } from '../items/services/fuente-preguntas.service';

@Injectable()
export class TimeTrialService {
  private readonly log = new Logger(TimeTrialService.name);

  constructor(
    private prisma: PrismaService,
    private dashboardService: DashboardService,
    private debilidades: DebilidadesService,
    private fuente: FuentePreguntasService,
  ) {}

  async listModes() {
    await this.ensureDefaultModes();
    return this.prisma.timeTrialMode.findMany({
      where: { enabled: true },
      orderBy: [{ nivel: 'asc' }, { segundosPorPregunta: 'desc' }],
    });
  }

  private async ensureDefaultModes() {
    await Promise.all(
      MODOS.map((modo) => {
        const campos = {
          title: modo.title,
          description: modo.description,
          timeLimitSeconds: modo.timeLimitSeconds,
          questions: modo.questions,
          area: (modo.area as Area) || null,
          dificultad: (modo.dificultad as Dificultad) || null,
          mix: modo.mix ? (modo.mix as unknown as object) : undefined,
          nivel: modo.nivel,
          segundosPorPregunta: modo.segundosPorPregunta,
          enabled: true,
        };
        return this.prisma.timeTrialMode.upsert({
          where: { id: modo.id },
          update: campos,
          create: { id: modo.id, ...campos },
        });
      }),
    );

    /* Disabled rather than deleted: a finished session still points at
       the mode it was played under, and deleting it would orphan the
       learner's own history. */
    await this.prisma.timeTrialMode.updateMany({
      where: { id: { in: MODOS_RETIRADOS } },
      data: { enabled: false },
    });
  }

  /**
   * Questions for one section: from the bank first, generated for the
   * rest.
   *
   * The bank-first logic — draw, split with `repartirFuentes`, generate
   * the shortfall, store it — now lives in `FuentePreguntasService`,
   * shared with Entrenar. This passes `excluirRespondidas: false`: a
   * round is short and the point is pace, not novelty, so meeting a
   * question again costs a learner little. `excluir` still carries the
   * ids already served in THIS round, so one mixed round does not serve
   * the same row across two sections.
   */
  private async preguntasParaSeccion(section: {
    area: string;
    dificultad: string;
    n: number;
    tema?: string;
    plantilla?: string;
    userId?: string | null;
    excluir?: readonly string[];
  }) {
    return this.fuente.obtener({
      ...section,
      excluirRespondidas: false,
    });
  }

  async startTimeTrial(params: {
    userId: string;
    modeId?: string;
    custom?: {
      area: string;
      dificultad: string;
      /** A specific topic, as the weekly plan's actions carry. */
      tema?: string;
      timeLimitSeconds: number;
      questions: number;
    };
  }) {
    await this.ensureDefaultModes();

    let mode: any = null;
    let mix: Array<{ area: string; dificultad: string; n: number }> | null = null;
    let area: string | null = null;
    let dificultad: string | null = null;
    /* A topic the caller asked for, as opposed to the one the
       weakness profile would pick. */
    let temaPedido: string | undefined;
    let timeLimitSeconds: number;
    let questions: number;

    if (params.modeId) {
      mode = await this.prisma.timeTrialMode.findUnique({ where: { id: params.modeId } });
      if (!mode || !mode.enabled) {
        return { ok: false, error: { code: 'MODE_NOT_FOUND', message: 'Mode not found.' } };
      }

      timeLimitSeconds = mode.timeLimitSeconds;
      questions = mode.questions;
      mix = (mode.mix as any) || null;
      area = mode.area || null;
      dificultad = mode.dificultad || null;
    } else if (params.custom) {
      timeLimitSeconds = params.custom.timeLimitSeconds;
      questions = params.custom.questions;
      area = params.custom.area;
      dificultad = params.custom.dificultad;
      temaPedido = params.custom.tema;
    } else {
      return { ok: false, error: { code: 'INVALID_REQUEST', message: 'modeId or custom is required.' } };
    }

    if (timeLimitSeconds < 60 || questions < 1) {
      return { ok: false, error: { code: 'VALIDATION_ERROR', message: 'Invalid time limit or questions.' } };
    }

    const items: any[] = [];

    if (mix && mix.length > 0) {
      /* Carried across sections: the areas differ, but a bank draw is
         by area and difficulty, and without this two sections could
         serve the same row twice in one round. */
      const yaServidos: string[] = [];
      for (const section of mix) {
        const result = await this.preguntasParaSeccion({
          ...section,
          userId: params.userId,
          excluir: yaServidos,
        });
        if (result.items.length > 0) {
          items.push(...result.items);
          for (const item of result.items) yaServidos.push(String(item.id));
        }
      }
    } else {
      /* A mode that names no area aims at whatever this learner is
         weakest in. Drilling someone on what they already know is the
         most common way study time gets wasted, and the profile exists
         precisely to answer this question.

         A learner with too little history has no weakest area yet, so
         it falls back to the mode's own area, then to Matemáticas. */
      const objetivo =
        area ?? (await this.areaDebil(params.userId)) ?? 'MAT';
      const nivel = dificultad ?? 'media';
      const result = await this.preguntasParaSeccion({
        area: objetivo,
        dificultad: nivel,
        n: questions,
        /* An explicitly requested topic wins over the computed weak
           one. The learner tapped «practicar ángulos» in their plan;
           silently drilling them on whatever the profile ranks first
           instead would make the plan a suggestion the app ignores. */
        tema: temaPedido ?? (await this.temaDebil(params.userId, objetivo as Area)),
        userId: params.userId,
      });
      if (result.items.length > 0) {
        items.push(...result.items);
      }
      area = objetivo;
      dificultad = nivel;
    }

    const session = await this.dashboardService.startTimeTrialSession({
      userId: params.userId,
      modeId: mode ? mode.id : null,
      timeLimitSeconds,
      questions,
      area: area || (mix && mix.length > 0 ? mix[0].area : 'MAT'),
      dificultad: dificultad || null,
      mix,
    });

    return {
      ok: true,
      data: {
        sessionId: session.sessionId,
        timeLimitSeconds,
        items,
      },
    };
  }

  /** The area this learner is weakest in, or null if we cannot tell. */
  private async areaDebil(userId: string): Promise<string | null> {
    try {
      return await this.debilidades.areaPrioritaria(userId);
    } catch {
      // A profile lookup must never stop someone from practising.
      return null;
    }
  }

  /**
   * The topic worth drilling inside that area.
   *
   * Returns undefined when the profile has too little to go on, which
   * leaves the generator free to pick — better than narrowing a new
   * learner onto a topic chosen from three answers.
   */
  private async temaDebil(userId: string, area: Area): Promise<string | undefined> {
    try {
      const temas = await this.debilidades.temasDebiles(userId, 1, area);
      /* `temaLegible` rather than an inline `.replace()`: the stored
         form is hyphenated and the generator wants prose, and having
         that conversion in one place is what stops the next caller
         from getting it wrong. The bank normalises back to the stored
         spelling itself. */
      return temas[0] ? temaLegible(temas[0].tema) : undefined;
    } catch {
      return undefined;
    }
  }
}
