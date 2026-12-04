import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { GeneracionDirigidaService } from './generacion-dirigida.service';
import { PersistenceModule } from '../persistence/persistence.module';
import { CalidadModule } from './calidad.module';
import { ItemsModule } from '../items/items.module';

/**
 * Targeted pre-generation (ADR 0039) lives in its own module, not in
 * CalidadModule, on purpose: its service needs ItemGeneratorService from
 * ItemsModule, and ItemsModule already imports CalidadModule. Adding
 * ItemsModule to CalidadModule would make the two import each other.
 * This module imports both and is imported by neither, so the graph
 * stays acyclic.
 */
@Module({
  imports: [PersistenceModule, CalidadModule, ItemsModule, ConfigModule],
  providers: [GeneracionDirigidaService],
  exports: [GeneracionDirigidaService],
})
export class GeneracionDirigidaModule {}
