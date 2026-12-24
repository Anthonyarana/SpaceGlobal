// Acceso y cierre de sesión. Va aparte de SessionsModule porque usa las cuentas (AccountsModule), que a su vez
// usan las sesiones para abrir la primera al registrarse.
import { Module } from '@nestjs/common';
import { AccountsModule } from '../accounts/accounts.module.js';
import { ActivityModule } from '../activity/activity.module.js';
import { OriginLimitModule } from '../infrastructure/http/origin-limit.module.js';
import { AttemptRepository } from './attempt.repository.js';
import { LoginService } from './login.service.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsModule } from './sessions.module.js';

@Module({
  imports: [AccountsModule, ActivityModule, OriginLimitModule, SessionsModule],
  controllers: [SessionsController],
  providers: [AttemptRepository, LoginService],
})
export class LoginModule {}
