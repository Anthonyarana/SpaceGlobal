// Lo que comparten el logo y las fotos de recursos: el volumen, el único turno de procesado y la limpieza diaria.
import { Module } from '@nestjs/common';
import { CleanupService } from './cleanup.service.js';
import { photoStoreProvider } from './photo-store.provider.js';
import { Turnstile } from './turn.js';

@Module({
  providers: [photoStoreProvider, { provide: Turnstile, useFactory: () => new Turnstile() }, CleanupService],
  exports: [photoStoreProvider, Turnstile],
})
export class ImagesModule {}
