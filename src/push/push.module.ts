import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PersistenceModule } from '../persistence/persistence.module';
import { PushController } from './push.controller';
import { PushService } from './push.service';
import { RecordatorioService } from './recordatorio.service';

/**
 * Browser notifications.
 *
 * `PushService` is exported because four other features send
 * through it — duels, friendships, the weekly report and the
 * reminder. They do not check whether the learner agreed; that
 * check lives inside `enviar`, so it cannot be forgotten by the
 * fifth.
 */
@Module({
  imports: [PersistenceModule, ConfigModule],
  controllers: [PushController],
  providers: [PushService, RecordatorioService],
  exports: [PushService],
})
export class PushModule {}
