import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { PromptLoaderService } from './prompt-loader.service';
import { OpenaiService } from './openai.service';
import { NormalizerService } from './normalizer.service';
import { ValidatorsService } from './validators.service';
import { AnswerVerifierService } from './answer-verifier.service';
import { ItemBankService } from './item-bank.service';
import { ReferenciaService } from './referencia.service';
import { ITEMS_JSON_SCHEMA } from '../schemas/item.json-schema';
import { ItemSchema } from '../schemas/item.schema';
import { GRUPO_JSON_SCHEMA } from '../schemas/grupo.json-schema';
import { GrupoSchema, type Estimulo } from '../schemas/grupo.schema';
import type { FiguraSpec } from '../../figuras/types';
import { hashQuestion } from '../../common/question-hash';
import { mapConLimite } from '../../common/concurrencia';
import { z } from 'zod';
import { ConfigService } from '@nestjs/config';
import type { Operacion } from '../../calidad/costos.service';

/**
 * Servicio de generación de ítems ICFES
 * Orquesta: prompts → OpenAI → normalización → validación → retorno
 */
@Injectable()
export class ItemGeneratorService {
  constructor(
    private promptLoader: PromptLoaderService,
    private openai: OpenaiService,
    private normalizer: NormalizerService,
    private validators: ValidatorsService,
    private verifier: AnswerVerifierService,
    private bank: ItemBankService,
    private referencia: ReferenciaService,
    private config: ConfigService
  ) {}

  /**
   * Randomiza la posición de la respuesta correcta en las opciones
   * Reorganiza opciones, respuesta_correcta, distractores y explicaciones
   */
  private randomizeCorrectAnswerPosition(item: any): any {
    const positions = ['A', 'B', 'C', 'D'];
    // Seleccionar posición aleatoria para la respuesta correcta (0-3)
    const randomIndex = Math.floor(Math.random() * 4);
    const newCorrectPosition = positions[randomIndex];

    // Si ya está en la posición aleatoria, no hacer nada
    if (item.respuesta_correcta === newCorrectPosition) {
      return item;
    }

    // Mapeo: vieja posición → nueva posición
    const mapping: Record<string, string> = {};
    const oldPositions = [...positions];
    const newPositions = [...positions];

    // Reordenar: mover respuesta correcta a newCorrectPosition
    const oldCorrectPos = item.respuesta_correcta;
    const indexOfNew = newPositions.indexOf(newCorrectPosition);
    const indexOfOld = oldPositions.indexOf(oldCorrectPos);

    // Swap: posición vieja de correcta ↔ nueva posición de correcta
    [newPositions[indexOfOld], newPositions[indexOfNew]] = [newPositions[indexOfNew], newPositions[indexOfOld]];

    // Construir mapeo: newPositions[i] es donde va oldPositions[i]
    for (let i = 0; i < 4; i++) {
      mapping[oldPositions[i]] = newPositions[i];
    }

    // Crear nuevas opciones reordenadas
    const newOpciones: Record<string, string> = {};
    const newDistractores: Record<string, string> = {};
    const newExplicaciones: Record<string, string> = {};

    for (const oldPos of positions) {
      const newPos = mapping[oldPos];
      newOpciones[newPos] = item.opciones[oldPos];
      newDistractores[newPos] = item.distractores[oldPos];
      newExplicaciones[newPos] = item.explicaciones[oldPos];
    }

    return {
      ...item,
      opciones: newOpciones,
      respuesta_correcta: newCorrectPosition,
      distractores: newDistractores,
      explicaciones: newExplicaciones,
    };
  }

  /**
   * How hard the model should think for a given difficulty.
   *
   * Measured in production: at the default low effort, the verifier
   * rejected roughly half of generated items, and almost all of the
   * rejections were «alta» — the model marked a wrong option as correct
   * on hard items it had not reasoned through. «facil»/«media» passed
   * fine. So «alta» gets more reasoning (default medium, overridable via
   * OPENAI_REASONING_EFFORT_ALTA) and the rest keep the cheap, fast
   * default. Returning undefined means «use the configured default»,
   * which keeps the easy path exactly as it was.
   */
  private esfuerzoPara(dificultad: string): 'low' | 'medium' | 'high' | undefined {
    if (dificultad === 'alta') {
      return this.config.get<'low' | 'medium' | 'high'>('OPENAI_REASONING_EFFORT_ALTA') ?? 'medium';
    }
    return undefined;
  }

  private getCorrectiveMessageForValidation(errors: string[]): string {
    // Si los errores son sobre "Plantilla muy corta"
    if (errors[0] && errors[0].includes('Plantilla muy corta')) {
      return `ERROR CRÍTICO: La propiedad "plantilla" es INVÁLIDA.
LA PLANTILLA DEBE SER UN NOMBRE DESCRIPTIVO DE MÍNIMO 3 CARACTERES.
Ejemplos válidos: "suma simple", "problemas con context", "conversiones", "multiplicacion basica", etc.
NO devuelvas plantilla vacía ni "string" ni "plantilla sugerida".
Devuelve plantillas DESCRIPTIVAS de mínimo 3 caracteres.`;
    }
    
    // Si los errores son sobre tipos de distractores, dar mensaje específico
    if (errors[0] && errors[0].includes('tipo') && errors[0].includes('no permitido')) {
      return `ERROR: Tipos de distractores incorrectos. 
Los tipos deben coincidir EXACTAMENTE con los permitidos para el área.
Revisa el mensaje de error anterior y usa SOLO los tipos listados como "Permitidos".
Cada opción (A, B, C, D) debe tener UN SOLO tipo de distractor.`;
    }
    
    // Si son errores de opciones muy cortas
    if (errors[0] && errors[0].includes('muy corta')) {
      return `ERROR: Opciones MUY CORTAS.
CADA opción (A, B, C, D) DEBE tener MÍNIMO 5 caracteres significativos.
Las opciones deben ser frases o valores completos, no palabras sueltas.
Ejemplo correcto: "El valor de x es 15" (más de 5 caracteres).`;
    }

    // Mensaje genérico de validación
    return `Tu salida anterior no pasó validación.
Devuelve JSON VÁLIDO con EXACTAMENTE el esquema requerido.
Revisa los tipos de distractores y las longitudes de opciones.
Si n=1 devuelve objeto, si n>1 devuelve array de n objetos.`;
  }

  /**
   * Genera ítems ICFES y retorna salida normalizada
   * @param params Parámetros: area, dificultad, tema?, plantilla?, n
   * @param requestId ID de request para logging
   * @returns {items: Item[], rawModelOutput: string, parseStatus: 'OK'|'FAIL', parseError?: string}
   */
  async generate(
    params: { area: string; dificultad: string; tema?: string; plantilla?: string; n: number },
    requestId?: string,
    /** Whose request this is, so the spend lands on their quota. */
    userId?: string | null,
    /** How to tag this generation's spend. Omitted keeps the existing
        default; the background plan-stocking cron passes
        'generacion_dirigida' so its spend is budgeted on its own. */
    operacion?: Operacion,
  ): Promise<{
    items: any[];
    rawModelOutput: string;
    parseStatus: 'OK' | 'FAIL';
    parseError?: string;
  }> {
    const { area, dificultad, tema, plantilla, n } = params;
    const maxRetries = 1; // Solo 1 reintento como se especifica

    const developer = await this.promptLoader.loadDeveloper(area);
    const template = await this.promptLoader.loadUserTemplate(area);
    const userPrompt = this.promptLoader.fillUserTemplate(template, {
      AREA: area,
      DIFICULTAD: dificultad,
      TEMA: tema,
      PLANTILLA: plantilla,
      N: n,
    });

    // Real items from the official booklets, shown before the request.
    // Without them the model writes from its training memory, which is
    // the same memory any competitor has; the booklets are not.
    const ejemplos = await this.referencia.ejemplosPara({ area, tema, plantilla });
    const bloqueEjemplos = this.referencia.formatearEjemplos(ejemplos);
    if (ejemplos.length > 0) {
      console.log(`[${requestId}] ${ejemplos.length} ítems oficiales como referencia`);
    }

    let messages: Array<{ role: 'developer' | 'user'; content: string }> = [
      { role: 'developer', content: developer },
      ...(bloqueEjemplos ? [{ role: 'user' as const, content: bloqueEjemplos }] : []),
      { role: 'user', content: userPrompt },
    ];

    let lastRawOutput = '';
    let lastParseError = '';

    // Items that survived validation and verification, kept ACROSS
    // attempts. A retry used to start from an empty list and throw away
    // the items the first attempt had already generated, verified and
    // paid for: asking for 5, getting 3, then retrying and getting 1
    // returned 1 — the 3 were lost. Now each attempt adds to this, the
    // retry asks only for what is still missing, and a run of mixed
    // attempts keeps every good item.
    const acumulados: any[] = [];
    // Hashes of what is already accepted, so a retry that regenerates an
    // item identical to one already kept does not add it twice. The bank
    // dedup (findDuplicate) catches repeats of STORED items; this catches
    // repeats within this one run, before anything is stored.
    const hashesAcumulados = new Set<string>(
      acumulados.map((it) => hashQuestion(it.contexto, it.pregunta)),
    );

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        console.log(`[${requestId}] Attempt ${attempt + 1}/${maxRetries + 1}: calling OpenAI`);

        // Constrained to the item schema: the model cannot return a
        // markdown fence, prose around the object, or a missing field.
        const structured = await this.openai.createStructured<{ items: unknown[] }>(
          messages,
          {
            schema: ITEMS_JSON_SCHEMA as unknown as Record<string, unknown>,
            schemaName: 'items_icfes',
            esfuerzo: this.esfuerzoPara(dificultad),
            ...(operacion ? { operacion } : {}),
          },
          undefined,
          userId,
        );
        const respText = JSON.stringify(structured);
        lastRawOutput = respText;

        console.log(`[${requestId}] Raw output length: ${respText.length} chars`);

        // 1. Normalizar salida del modelo
        let normalized: any;
        try {
          normalized = this.normalizer.normalize(respText);
        } catch (normErr) {
          lastParseError = `Normalization failed: ${normErr.message}`;
          console.warn(`[${requestId}] ${lastParseError}`);
          if (attempt >= maxRetries) {
            // The retry's output was unparseable, but earlier attempts
            // may already have good items — do not lose them.
            if (acumulados.length > 0) {
              return {
                items: acumulados.map((item) => this.randomizeCorrectAnswerPosition(item)),
                rawModelOutput: respText,
                parseStatus: 'OK',
                parseError: `Se pidieron ${n} ítems y se entregaron ${acumulados.length}.`,
              };
            }
            return {
              items: [],
              rawModelOutput: respText,
              parseStatus: 'FAIL',
              parseError: lastParseError,
            };
          }
          // Reintento
          const msg = `Tu salida anterior no es JSON válido.
Devuelve SOLO JSON válido sin texto adicional.
${normErr.message}`;
          messages.push({ role: 'user', content: msg });
          continue;
        }

        // Asegurar que es array
        const candidates = Array.isArray(normalized) ? normalized : [normalized];

        // 2. Validar cada ítem.
        //
        // En dos fases. Antes esto era un solo `for ... await` que corría
        // la verificación (una llamada LLM lenta) de cada ítem EN SERIE:
        // N ítems tardaban N× el tiempo de una verificación, la causa
        // principal de que pedir 5 tardara minutos.
        //
        // Fase A (barata, en serie): los chequeos locales sin red —recorte,
        // schema, distractores, y el dedup DENTRO de este mismo lote por
        // hash—. Hacer el dedup intra-lote aquí, antes de verificar, es lo
        // que permite paralelizar la fase B sin que dos candidatos
        // idénticos del mismo lote pasen ambos (en serie se cazaban por
        // orden; en paralelo no).
        //
        // Fase B (cara, en paralelo con tope): findDuplicate (embedding +
        // consulta al banco) y verify (LLM cross-model), que son las dos
        // llamadas de red por ítem. Un tope de concurrencia evita disparar
        // N a la vez y chocar con los rate limits del proveedor.
        const validatedItems: any[] = [];
        const validationErrors: string[] = [];

        // Fase A. Cada entrada que sobrevive lleva su hash ya calculado.
        const listos: Array<{ indice: number; validated: any; hash: string }> = [];
        const hashesDelLote = new Set<string>();
        for (let i = 0; i < candidates.length; i++) {
          try {
            const trimmed = this.normalizer.trimFieldLengths(candidates[i]);
            const validated = ItemSchema.parse(trimmed);

            const distRes = this.validators.validateDistractorsByArea(area, validated.distractores);
            if (!distRes.valid) {
              throw new Error(`Distractores inválidos para ${area}: ${distRes.errors.join('; ')}`);
            }
            const correctRes = this.validators.validateCorrectAnswerType(
              validated.respuesta_correcta,
              validated.distractores,
            );
            if (!correctRes.valid) throw new Error(correctRes.error);

            const matchRes = this.validators.validateOpcionesDistractoresMatch(
              validated.opciones,
              validated.distractores,
            );
            if (!matchRes.valid) throw new Error(matchRes.error);

            // Dedup in-run: contra lo ya aceptado en intentos previos y
            // contra lo ya aceptado en ESTE lote. El bank dedup solo ve
            // ítems ALMACENADOS, así que un repetido dentro del pedido se
            // caza aquí, antes de pagar por verificarlo.
            const hash = hashQuestion(validated.contexto, validated.pregunta);
            if (hashesAcumulados.has(hash) || hashesDelLote.has(hash)) {
              throw new Error('duplicado: repetido en este mismo pedido');
            }
            hashesDelLote.add(hash);
            listos.push({ indice: i, validated, hash });
          } catch (itemErr) {
            validationErrors.push(`Ítem ${i}: ${itemErr.message}`);
          }
        }

        // Fase B. findDuplicate + verify en paralelo con tope. El orden de
        // `resultados` sigue al de `listos`, así que la recolección es
        // determinista.
        const concurrencia = this.config.get<number>('GEN_VERIFY_CONCURRENCY') ?? 3;
        const resultados = await mapConLimite(listos, concurrencia, async ({ indice, validated }) => {
          try {
            // Rejected before verification, which costs a request: an
            // item already in the bank is not worth checking again.
            const duplicate = await this.bank.findDuplicate(validated);
            if (duplicate) throw new Error(`duplicado: ${duplicate.reason}`);

            // Structural checks only prove the item is self-consistent.
            // Solving it independently is what catches an answer that is
            // confidently wrong.
            const verification = await this.verifier.verify(validated, userId);
            if (!verification.accepted) throw new Error(`verificación: ${verification.reason}`);

            return { ok: true as const };
          } catch (itemErr) {
            return { ok: false as const, error: `Ítem ${indice}: ${(itemErr as Error).message}` };
          }
        });

        // Recolectar en orden. Acumular el aceptado y recordar su hash,
        // igual que antes, para que un intento posterior no lo re-añada.
        for (let k = 0; k < listos.length; k++) {
          const r = resultados[k];
          if (r.ok) {
            const { validated, hash } = listos[k];
            validatedItems.push(validated);
            acumulados.push(validated);
            hashesAcumulados.add(hash);
          } else {
            validationErrors.push(r.error);
          }
        }

        // Diagnostic: always report the per-attempt breakdown — how many
        // the model returned, how many survived, and why the rest were
        // dropped. Without this the reasons are only logged when every
        // item fails, so a 5-asked-1-delivered run (the common one)
        // discards its reasons silently. Grouped by cause so a pattern
        // — all duplicates, all verifier rejections — is visible at a
        // glance rather than reconstructed from five separate lines.
        {
          const causa = (m: string) =>
            /duplicad/i.test(m) ? 'duplicado'
            : /verificaci/i.test(m) ? 'verificador'
            : /Distractores|correcta|opciones/i.test(m) ? 'distractores'
            : 'schema/otro';
          const conteo: Record<string, number> = {};
          for (const e of validationErrors) conteo[causa(e)] = (conteo[causa(e)] ?? 0) + 1;
          console.log(
            `[${requestId}] intento ${attempt + 1}: modelo=${candidates.length} pasaron=${validatedItems.length} descartados=${validationErrors.length} acumulado=${acumulados.length}/${n} ${JSON.stringify(conteo)}`,
          );
          if (validationErrors.length) {
            console.log(`[${requestId}] razones: ${validationErrors.join(' | ')}`);
          }
        }

        // 3. Enough already? Return the accumulated items — those from
        // this attempt and every earlier one. Checked against the total,
        // not this attempt, so a run of 3 then 2 reaches 5 and stops.
        if (acumulados.length >= n) {
          console.log(`[${requestId}] Successfully validated ${acumulados.length} items`);
          const randomizedItems = acumulados
            .slice(0, n)
            .map((item) => this.randomizeCorrectAnswerPosition(item));
          return {
            items: randomizedItems,
            rawModelOutput: respText,
            parseStatus: 'OK',
          };
        }

        // 4. Still short. On the last attempt, hand back what we have —
        // never nothing if anything passed. Asking for 5 and keeping 3
        // across attempts is the quality checks working, and three
        // verified questions beat "no se pudo generar".
        if (attempt >= maxRetries) {
          if (acumulados.length === 0) {
            lastParseError = `No items passed validation: ${validationErrors.join('; ')}`;
            console.warn(`[${requestId}] ${lastParseError}`);
            return {
              items: [],
              rawModelOutput: respText,
              parseStatus: 'FAIL',
              parseError: lastParseError,
            };
          }
          console.log(`[${requestId}] Devolviendo ${acumulados.length} de ${n} ítems pedidos`);
          const parciales = acumulados.map((item) => this.randomizeCorrectAnswerPosition(item));
          return {
            items: parciales,
            rawModelOutput: respText,
            parseStatus: 'OK',
            parseError: `Se pidieron ${n} ítems y se entregaron ${acumulados.length}.`,
          };
        }

        // Retry for ONLY what is still missing, not the whole n again:
        // the accepted items are kept, so asking for all n would just pay
        // to regenerate (and then in-run-dedup) work already done.
        const faltan = n - acumulados.length;
        const correctiveMsg =
          acumulados.length === 0
            ? this.getCorrectiveMessageForValidation(validationErrors)
            : `Las preguntas anteriores que pasaron validación ya quedaron guardadas. Genera ${faltan} pregunta(s) MÁS, distintas de las anteriores, con el mismo tema y dificultad. Devuelve un array JSON con EXACTAMENTE ${faltan} objeto(s), cada uno con las 10 propiedades (area, dificultad, plantilla, contexto, pregunta, opciones, respuesta_correcta, justificacion, tags, distractores, explicaciones).`;
        messages.push({ role: 'user', content: correctiveMsg });
        continue;
      } catch (err) {
        lastParseError = err.message || 'Unknown error';
        console.warn(`[${requestId}] Error on attempt ${attempt + 1}:`, lastParseError);

        if (attempt >= maxRetries) {
          // An attempt threw (e.g. the model call failed), but earlier
          // attempts may have already produced good items — hand those
          // back rather than losing them to a late failure.
          if (acumulados.length > 0) {
            console.log(`[${requestId}] Devolviendo ${acumulados.length} de ${n} tras error en último intento`);
            return {
              items: acumulados.map((item) => this.randomizeCorrectAnswerPosition(item)),
              rawModelOutput: lastRawOutput,
              parseStatus: 'OK',
              parseError: `Se pidieron ${n} ítems y se entregaron ${acumulados.length}.`,
            };
          }
          return {
            items: [],
            rawModelOutput: lastRawOutput,
            parseStatus: 'FAIL',
            parseError: lastParseError,
          };
        }

        // Agregar mensaje correctivo y reintentar
        const msg = this.getCorrectiveMessageForValidation([lastParseError]);
        messages.push({ role: 'user', content: msg });
      }
    }

    // Nunca debería llegar aquí. If it does, hand back anything kept.
    if (acumulados.length > 0) {
      return {
        items: acumulados.map((item) => this.randomizeCorrectAnswerPosition(item)),
        rawModelOutput: lastRawOutput,
        parseStatus: 'OK',
        parseError: `Se pidieron ${n} ítems y se entregaron ${acumulados.length}.`,
      };
    }
    return {
      items: [],
      rawModelOutput: lastRawOutput,
      parseStatus: 'FAIL',
      parseError: 'Unknown error: exhausted retries',
    };
  }

  /**
   * Generates a group of questions that share one stimulus (ADR 0038).
   *
   * A sibling of `generate`, not a replacement: the single-item path is
   * untouched. The questions are produced in one model call because
   * they have to agree with each other and with the shared text —
   * generating them separately is how they drift apart. Each question is
   * then verified the same way a lone item is, but the verifier is given
   * the stimulus as part of the context, exactly what the learner sees.
   *
   * The whole group is atomic: if fewer than two questions survive
   * validation and verification, the group is rejected rather than
   * stored, because a "group" of one is just an item that paid for a
   * passage it does not need. Returns the stimulus and the surviving
   * questions; the caller persists them with saveGroup.
   */
  async generateGroup(
    params: { area: string; dificultad: string; tema?: string; plantilla?: string; n: number },
    requestId?: string,
    userId?: string | null,
  ): Promise<{
    estimulo: Estimulo | null;
    items: any[];
    rawModelOutput: string;
    parseStatus: 'OK' | 'FAIL';
    parseError?: string;
  }> {
    const { area, dificultad, tema, plantilla, n } = params;
    const maxRetries = 1;

    const developer = await this.promptLoader.loadGrupoDeveloper(area);
    const template = await this.promptLoader.loadGrupoUserTemplate();
    const userPrompt = this.promptLoader.fillUserTemplate(template, {
      AREA: area,
      DIFICULTAD: dificultad,
      TEMA: tema,
      PLANTILLA: plantilla,
      N: n,
    });

    const ejemplos = await this.referencia.ejemplosPara({ area, tema, plantilla });
    const bloqueEjemplos = this.referencia.formatearEjemplos(ejemplos);

    const messages: Array<{ role: 'developer' | 'user'; content: string }> = [
      { role: 'developer', content: developer },
      ...(bloqueEjemplos ? [{ role: 'user' as const, content: bloqueEjemplos }] : []),
      { role: 'user', content: userPrompt },
    ];

    let lastRaw = '';
    let lastError = '';

    for (let attempt = 0; attempt <= maxRetries; attempt++) {
      try {
        const structured = await this.openai.createStructured<{ estimulo: unknown; items: unknown[] }>(
          messages,
          {
            schema: GRUPO_JSON_SCHEMA as unknown as Record<string, unknown>,
            schemaName: 'grupo_icfes',
            esfuerzo: this.esfuerzoPara(dificultad),
          },
          undefined,
          userId,
        );
        const respText = JSON.stringify(structured);
        lastRaw = respText;

        // The grouped shape as a whole: estimulo non-empty, 2..4 items,
        // one area. Field lengths are trimmed per item before parsing,
        // the same as the single path.
        const candidato = {
          estimulo: structured.estimulo,
          items: Array.isArray(structured.items)
            ? structured.items.map((it) => this.normalizer.trimFieldLengths(it))
            : structured.items,
        };

        const parsed = GrupoSchema.safeParse(candidato);
        if (!parsed.success) {
          lastError = `grupo inválido: ${parsed.error.issues.map((i) => i.message).join('; ')}`;
          if (attempt >= maxRetries) {
            return { estimulo: null, items: [], rawModelOutput: respText, parseStatus: 'FAIL', parseError: lastError };
          }
          messages.push({
            role: 'user',
            content: `Tu salida no cumple el esquema de grupo: ${lastError}. Devuelve un estímulo no vacío y entre 2 y 4 preguntas, todas de la misma área.`,
          });
          continue;
        }

        const estimulo = parsed.data.estimulo;
        const estimuloContexto = {
          texto: estimulo.texto ?? null,
          figura: (estimulo.figura ?? null) as FiguraSpec | null,
        };

        // Each question is checked the same way a lone item is —
        // per-area distractors, the correct option labelled "correcta",
        // options and distractors matching, not already in the bank —
        // and then solved independently WITH the stimulus in view.
        // Igual que en `generate`: fase A barata en serie (chequeos
        // locales), fase B cara en paralelo con tope (findDuplicate +
        // verify, las dos llamadas de red por pregunta). Antes corrían en
        // serie, N× el tiempo de una verificación.
        const aceptados: any[] = [];
        const errores: string[] = [];

        const listos: Array<{ indice: number; item: any }> = [];
        for (let i = 0; i < parsed.data.items.length; i++) {
          const item = parsed.data.items[i];
          try {
            const distRes = this.validators.validateDistractorsByArea(area, item.distractores);
            if (!distRes.valid) throw new Error(`distractores: ${distRes.errors.join('; ')}`);

            const correctRes = this.validators.validateCorrectAnswerType(item.respuesta_correcta, item.distractores);
            if (!correctRes.valid) throw new Error(correctRes.error);

            const matchRes = this.validators.validateOpcionesDistractoresMatch(item.opciones, item.distractores);
            if (!matchRes.valid) throw new Error(matchRes.error);

            listos.push({ indice: i, item });
          } catch (itemErr) {
            errores.push(`Pregunta ${i}: ${(itemErr as Error).message}`);
          }
        }

        const concurrenciaGrupo = this.config.get<number>('GEN_VERIFY_CONCURRENCY') ?? 3;
        const resultadosGrupo = await mapConLimite(listos, concurrenciaGrupo, async ({ indice, item }) => {
          try {
            const duplicate = await this.bank.findDuplicate(item);
            if (duplicate) throw new Error(`duplicado: ${duplicate.reason}`);

            const verification = await this.verifier.verify(item, userId, estimuloContexto);
            if (!verification.accepted) throw new Error(`verificación: ${verification.reason}`);

            return { ok: true as const };
          } catch (itemErr) {
            return { ok: false as const, error: `Pregunta ${indice}: ${(itemErr as Error).message}` };
          }
        });

        for (let k = 0; k < listos.length; k++) {
          const r = resultadosGrupo[k];
          if (r.ok) aceptados.push(listos[k].item);
          else errores.push(r.error);
        }

        // A group needs at least two questions to be a group. One
        // surviving question is not stored as a group: it would be a
        // stimulus read by a single item, which is just a heavier item.
        if (aceptados.length < 2) {
          lastError = `Un grupo necesita al menos 2 preguntas válidas; sobrevivieron ${aceptados.length}. ${errores.join('; ')}`;
          if (attempt >= maxRetries) {
            return { estimulo: null, items: [], rawModelOutput: respText, parseStatus: 'FAIL', parseError: lastError };
          }
          messages.push({
            role: 'user',
            content: `Solo ${aceptados.length} de las preguntas pasaron validación. Genera de nuevo el grupo: ${n} preguntas distintas, todas correctas y coherentes con el estímulo.`,
          });
          continue;
        }

        const randomizados = aceptados.map((item) => this.randomizeCorrectAnswerPosition(item));
        const parcial = randomizados.length !== n;
        return {
          estimulo,
          items: randomizados,
          rawModelOutput: respText,
          parseStatus: 'OK',
          parseError: parcial ? `Se pidieron ${n} preguntas y se entregaron ${randomizados.length}.` : undefined,
        };
      } catch (err) {
        lastError = err?.message || 'Unknown error';
        if (attempt >= maxRetries) {
          return { estimulo: null, items: [], rawModelOutput: lastRaw, parseStatus: 'FAIL', parseError: lastError };
        }
        messages.push({ role: 'user', content: `Error en la salida anterior: ${lastError}. Devuelve JSON válido con estimulo e items.` });
      }
    }

    return { estimulo: null, items: [], rawModelOutput: lastRaw, parseStatus: 'FAIL', parseError: 'exhausted retries' };
  }
}
