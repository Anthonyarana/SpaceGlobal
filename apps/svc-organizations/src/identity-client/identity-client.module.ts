import { Global, Module } from '@nestjs/common';
import { IdentityClient } from './identity-client.js';
import { SessionGuard } from './session.guard.js';

@Global()
@Module({
  providers: [IdentityClient, SessionGuard],
  exports: [IdentityClient, SessionGuard],
})
export class IdentityClientModule {}
