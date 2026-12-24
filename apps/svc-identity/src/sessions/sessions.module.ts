import { Module } from '@nestjs/common';
import { AttemptRepository } from './attempt.repository.js';
import { SessionGuard } from './session.guard.js';
import { SessionService } from './session.service.js';

// AttemptRepository va aquí, y no en LoginModule, porque también lo usa el cambio de correo y contraseña de las
// cuentas (T068): la contraseña actual fallida cuenta para el bloqueo.
@Module({
  providers: [SessionService, SessionGuard, AttemptRepository],
  exports: [SessionService, SessionGuard, AttemptRepository],
})
export class SessionsModule {}
