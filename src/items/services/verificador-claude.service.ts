import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import Anthropic from '@anthropic-ai/sdk';
import type { Verdict } from './answer-verifier.service';
import { CostosService } from '../../calidad/costos.service';

/**
 * Solves an item with a model from a different family than the one that
 * wrote it.
 *
 * A model checking its own work shares its blind spots: if it mis-solved
 * the question while generating, it tends to mis-solve it the same way
 * while verifying, and agreement then proves nothing. Two families fail
 * differently, so agreement between them is evidence rather than an echo.
 *
 * Unavailable when no Anthropic key is configured, and the caller falls
 * back to the single-family verifier.
 */

const SISTEMA = `Eres un evaluador experto del examen ICFES Saber 11 de Colombia.
Recibes una pregunta de opción múltiple con cuatro opciones.
Resuélvela por tu cuenta y responde cuál es la correcta.
Si la pregunta es ambigua, si más de una opción es defendible, o si
ninguna lo es, indícalo en el campo correspondiente.`;

const ESQUEMA_VEREDICTO = {
  type: 'object',
  properties: {
    respuesta: { type: 'string', enum: ['A', 'B', 'C', 'D'] },
    confianza: { type: 'string', enum: ['alta', 'media', 'baja'] },
    problema: {
      type: 'string',
      enum: ['ninguno', 'ambigua', 'varias_correctas', 'ninguna_correcta'],
    },
  },
  required: ['respuesta', 'confianza', 'problema'],
  additionalProperties: false,
} as const;

@Injectable()
export class VerificadorClaudeService {
  private readonly log = new Logger(VerificadorClaudeService.name);
  private readonly client: Anthropic | null;

  constructor(
    private readonly config: ConfigService,
    private readonly costos: CostosService,
  ) {
    const key = this.config.get<string>('ANTHROPIC_API_KEY');
    this.client = key ? new Anthropic({ apiKey: key }) : null;
    if (!key) {
      this.log.warn('ANTHROPIC_API_KEY not set: cross-family verification is off');
    }
  }

  get disponible(): boolean {
    return this.client !== null;
  }

  async resolver(prompt: string, userId?: string | null): Promise<Verdict> {
    if (!this.client) throw new Error('Anthropic client not configured');

    const modelo = this.config.get('ANTHROPIC_VERIFIER_MODEL') ?? 'claude-opus-5-5';
    const resp = await this.client.messages.create({
      model: modelo,
      max_tokens: 2048,
      system: SISTEMA,
      messages: [{ role: 'user', content: prompt }],
      // The schema constrains generation, so the reply cannot arrive as
      // prose that then has to be parsed out.
      output_config: {
        format: {
          type: 'json_schema',
          schema: ESQUEMA_VEREDICTO as unknown as Record<string, unknown>,
        },
      },
    } as Parameters<Anthropic['messages']['create']>[0]);

    /* Record the spend. This is the most expensive call per item
       (claude-opus-5-5) and it ran its own SDK client, so its cost never
       reached the quota — the day's spend was systematically
       under-counted whenever ANTHROPIC_API_KEY was set and this path was
       preferred over the OpenAI fallback. Anthropic reports usage as
       input/output tokens. */
    const usage = (resp as { usage?: { input_tokens?: number; output_tokens?: number } }).usage;
    await this.costos.registrar({
      userId: userId ?? null,
      operacion: 'verificar',
      modelo,
      tokensEntrada: usage?.input_tokens ?? 0,
      tokensSalida: usage?.output_tokens ?? 0,
    });

    const bloque = (resp as { content?: Array<{ type: string; text?: string }> }).content?.find(
      (b) => b.type === 'text',
    );
    if (!bloque?.text) throw new Error('empty response from the verifier');
    return JSON.parse(bloque.text) as Verdict;
  }
}

export default VerificadorClaudeService;
