import { Injectable, HttpException, HttpStatus } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';

@Injectable()
export class PromptLoaderService {
  private base = path.join(process.cwd(), 'prompts');

  async loadDeveloper(area: string): Promise<string> {
    const p = path.join(this.base, area, 'developer.txt');
    try {
      return await fs.readFile(p, 'utf-8');
    } catch (e) {
      throw new HttpException(`Missing developer prompt for area ${area}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  async loadUserTemplate(area: string): Promise<string> {
    const p = path.join(this.base, area, 'user_template.txt');
    try {
      return await fs.readFile(p, 'utf-8');
    } catch (e) {
      throw new HttpException(`Missing user_template prompt for area ${area}`, HttpStatus.INTERNAL_SERVER_ERROR);
    }
  }

  /**
   * The developer prompt for generating a group of questions that share
   * one stimulus (ADR 0038). It is the area's own developer prompt —
   * which carries the area's distractor types, templates and register —
   * with a shared suffix appended that describes the grouped output
   * shape. The per-area knowledge stays in one place; the grouped
   * contract is written once, in prompts/grupo_suffix.txt.
   */
  async loadGrupoDeveloper(area: string): Promise<string> {
    const developer = await this.loadDeveloper(area);
    const sufijo = await fs
      .readFile(path.join(this.base, 'grupo_suffix.txt'), 'utf-8')
      .catch(() => {
        throw new HttpException('Missing prompts/grupo_suffix.txt', HttpStatus.INTERNAL_SERVER_ERROR);
      });
    return `${developer}\n\n${sufijo}`;
  }

  /** The user-side request for a grouped generation. One template for
      every area; the area-specific content comes from the developer
      prompt loadGrupoDeveloper returns. */
  async loadGrupoUserTemplate(): Promise<string> {
    return fs.readFile(path.join(this.base, 'grupo_user_template.txt'), 'utf-8').catch(() => {
      throw new HttpException('Missing prompts/grupo_user_template.txt', HttpStatus.INTERNAL_SERVER_ERROR);
    });
  }

  fillUserTemplate(template: string, params: { AREA: string; DIFICULTAD: string; TEMA?: string; PLANTILLA?: string; N: number }) {
    let out = template;
    out = out.replace(/{{AREA}}/g, params.AREA);
    out = out.replace(/{{DIFICULTAD}}/g, params.DIFICULTAD);
    out = out.replace(/{{TEMA}}/g, params.TEMA || '');
    out = out.replace(/{{PLANTILLA}}/g, params.PLANTILLA || '');
    out = out.replace(/{{N}}/g, String(params.N));
    return out;
  }
}

export default PromptLoaderService;
